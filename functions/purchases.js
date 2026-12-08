// Google Play purchase verification for store products (premium card themes).
// The Android app buys through the Digital Goods API; the client sends the purchase token here,
// we check it with the Google Play Developer API, acknowledge it (Play refunds purchases that are
// not acknowledged within 3 days) and record the entitlement on users/{nickname}.
import { createHash } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'

export const PACKAGE_NAME = 'com.adziusmaster.meetingbingo'
/** In-app products that can be granted. Keep in sync with src/purchases.ts and docs/play-products.md. */
export const PRODUCTS = new Set(['themes_all'])
/** One Play purchase may unlock a few accounts of the same person (reinstall, guest → Google). */
export const MAX_ACCOUNTS_PER_PURCHASE = 5

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications'

export class PurchaseError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code // an HttpsError code
  }
}

/**
 * Google Play Developer API client. `getAccessToken` returns an OAuth token with the
 * https://www.googleapis.com/auth/androidpublisher scope.
 */
export function playPublisher(getAccessToken, fetchImpl = fetch) {
  async function call(method, productId, token, suffix = '') {
    const url = `${API}/${PACKAGE_NAME}/purchases/products/${encodeURIComponent(productId)}`
      + `/tokens/${encodeURIComponent(token)}${suffix}`
    const res = await fetchImpl(url, {
      method,
      headers: { Authorization: `Bearer ${await getAccessToken()}`, 'Content-Type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
    })
    if (res.status === 400 || res.status === 404 || res.status === 410) {
      throw new PurchaseError('not-found', 'Unknown purchase token')
    }
    if (!res.ok) {
      throw new PurchaseError('unavailable', `Play Developer API returned ${res.status}`)
    }
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }
  return {
    getProductPurchase: (productId, token) => call('GET', productId, token),
    acknowledge: (productId, token) => call('POST', productId, token, ':acknowledge'),
  }
}

/**
 * Verifies a purchase and grants the product to the caller's nickname.
 * Returns the user's entitlements after the grant.
 */
export async function verifyAndGrant({ db, publisher, uid, productId, purchaseToken }) {
  if (!uid) throw new PurchaseError('unauthenticated', 'Sign in first')
  if (typeof productId !== 'string' || !PRODUCTS.has(productId)) {
    throw new PurchaseError('invalid-argument', 'Unknown product')
  }
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4096) {
    throw new PurchaseError('invalid-argument', 'Bad purchase token')
  }

  const nickSnap = await db.doc(`userNicks/${uid}`).get()
  const nickname = nickSnap.exists ? nickSnap.get('nickname') : null
  if (typeof nickname !== 'string') throw new PurchaseError('failed-precondition', 'Pick a nickname first')
  const userRef = db.doc(`users/${nickname}`)
  const userSnap = await userRef.get()
  if (!userSnap.exists || userSnap.get('uid') !== uid) {
    throw new PurchaseError('permission-denied', 'Nickname is not owned by this account')
  }

  const purchase = await publisher.getProductPurchase(productId, purchaseToken)
  // purchaseState: 0 purchased, 1 cancelled, 2 pending
  if (purchase.purchaseState !== 0) {
    throw new PurchaseError('failed-precondition',
      purchase.purchaseState === 2 ? 'Payment is still pending' : 'Purchase was cancelled')
  }

  // Acknowledge first: Play refunds unacknowledged purchases after 3 days. If this fails nothing
  // is granted and the app retries on its next start.
  // acknowledgementState: 0 not yet acknowledged, 1 acknowledged
  if (purchase.acknowledgementState !== 1) {
    await publisher.acknowledge(productId, purchaseToken)
  }

  // Bind the token to at most a few accounts so a leaked token can't unlock everyone
  const tokenId = createHash('sha256').update(purchaseToken).digest('hex')
  const purchaseRef = db.doc(`purchases/${tokenId}`)
  await db.runTransaction(async tx => {
    const snap = await tx.get(purchaseRef)
    const uids = snap.exists ? (snap.get('uids') ?? []) : []
    if (!uids.includes(uid) && uids.length >= MAX_ACCOUNTS_PER_PURCHASE) {
      throw new PurchaseError('permission-denied', 'This purchase is already used by too many accounts')
    }
    tx.set(purchaseRef, {
      productId,
      orderId: purchase.orderId ?? null,
      uids: FieldValue.arrayUnion(uid),
      nicknames: FieldValue.arrayUnion(nickname),
      updatedAt: FieldValue.serverTimestamp(),
      ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    }, { merge: true })
    tx.set(userRef, { entitlements: FieldValue.arrayUnion(productId) }, { merge: true })
  })

  const after = await userRef.get()
  return { entitlements: after.get('entitlements') ?? [] }
}
