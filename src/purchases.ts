// Google Play Billing through the Digital Goods API, available only inside the Android app (TWA
// with the Bubblewrap "playBilling" feature, Chrome 101+). In a normal browser every function here
// degrades to "not supported" and the win-count unlock path is the only one.
// https://developer.chrome.com/docs/android/trusted-web-activity/receive-payments-play-billing
import { auth } from './firebase'

const PLAY_BILLING = 'https://play.google.com/billing'

/** The purchase server (server/ in this repo): verifies, acknowledges and records Play purchases. */
const PURCHASE_API = (import.meta.env.VITE_PURCHASE_API_URL as string | undefined)?.replace(/\/$/, '')
  ?? 'https://api.bingo.lechdigital.nl'

/** One-time, non-consumable product that unlocks every premium card theme (docs/play-products.md). */
export const THEMES_ALL_SKU = 'themes_all'

interface ItemDetails {
  itemId: string
  title: string
  description?: string
  price: { currency: string; value: string }
}
interface PurchaseDetails {
  itemId: string
  purchaseToken: string
}
interface DigitalGoodsService {
  getDetails(itemIds: string[]): Promise<ItemDetails[]>
  listPurchases(): Promise<PurchaseDetails[]>
}

let servicePromise: Promise<DigitalGoodsService | null> | null = null

function getService(): Promise<DigitalGoodsService | null> {
  if (!servicePromise) {
    const w = window as unknown as {
      getDigitalGoodsService?: (method: string) => Promise<DigitalGoodsService | null>
    }
    servicePromise = typeof w.getDigitalGoodsService === 'function' && 'PaymentRequest' in window
      ? w.getDigitalGoodsService(PLAY_BILLING).then(s => s ?? null).catch(() => null)
      : Promise.resolve(null)
  }
  return servicePromise
}

/** True only inside the Play-installed Android app with Play Billing available. */
export async function isBillingSupported(): Promise<boolean> {
  return (await getService()) !== null
}

export interface StoreProduct {
  itemId: string
  title: string
  /** Localised price from Play, e.g. "€1.99" */
  price: string
  currency: string
  value: string
}

/** Play's localised details for the themes product, or null if unavailable. */
export async function getThemesProduct(): Promise<StoreProduct | null> {
  const svc = await getService()
  if (!svc) return null
  try {
    const [item] = await svc.getDetails([THEMES_ALL_SKU])
    if (!item) return null
    let price = `${item.price.value} ${item.price.currency}`
    try {
      price = new Intl.NumberFormat(undefined, { style: 'currency', currency: item.price.currency })
        .format(Number(item.price.value))
    } catch { /* keep the plain form */ }
    return { itemId: item.itemId, title: item.title, price, currency: item.price.currency, value: item.price.value }
  } catch {
    return null
  }
}

/** Purchases this Play account owns (survives reinstall and new devices). */
export async function listOwnedPurchases(): Promise<PurchaseDetails[]> {
  const svc = await getService()
  if (!svc) return []
  try {
    return await svc.listPurchases()
  } catch {
    return []
  }
}

/** How the purchase server answered (or didn't). Only 'verified' unlocks anything. */
export type ServerVerdict = 'verified' | 'rejected' | 'unavailable'

/**
 * True when the purchase server is up and configured (GET /health answers 200). While it is not deployed, not
 * reachable or missing a credential, the app does not offer the purchase at all, so nobody pays for something
 * that cannot be unlocked yet.
 */
export async function isPurchaseServerAvailable(timeoutMs = 5000): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${PURCHASE_API}/health`, { signal: controller.signal, cache: 'no-store' })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Asks the purchase server to verify the purchase with Google Play, acknowledge it and add the product to
 * users/{nickname}.entitlements. Nothing is unlocked unless this returns 'verified'.
 */
async function recordOnServer(nickname: string, purchaseToken: string): Promise<ServerVerdict> {
  try {
    const user = auth.currentUser
    if (!user) return 'unavailable'
    const res = await fetch(`${PURCHASE_API}/purchases/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ productId: THEMES_ALL_SKU, purchaseToken, nickname }),
    })
    if (res.ok) return 'verified'
    // 5xx and 429: try again later. 4xx: Google or the server said no (unknown, pending, not your nickname).
    return res.status >= 500 || res.status === 429 ? 'unavailable' : 'rejected'
  } catch {
    return 'unavailable'
  }
}

/** Thrown by buyThemes when the purchase server cannot verify purchases right now (the sheet is not opened). */
export class PurchasesUnavailableError extends Error {
  constructor() {
    super('The purchase server is not available')
    this.name = 'PurchasesUnavailableError'
  }
}

/**
 * Outcome of a purchase: 'cancelled' (no charge), 'verified' (the server granted the themes) or 'pending' (Play
 * took the order but the server has not verified it yet; it is retried by syncPurchases, and Play refunds it on
 * its own if it is never acknowledged within 3 days).
 */
export type BuyResult = 'cancelled' | 'verified' | 'pending'

/**
 * Runs the Play purchase sheet for the themes product. Checks the purchase server first and throws
 * PurchasesUnavailableError without opening the sheet if it is down. Throws on other errors.
 */
export async function buyThemes(nickname: string, product: StoreProduct): Promise<BuyResult> {
  if (!(await isPurchaseServerAvailable())) throw new PurchasesUnavailableError()
  const request = new PaymentRequest(
    [{ supportedMethods: PLAY_BILLING, data: { sku: THEMES_ALL_SKU } }],
    // Required by the Payment Request API; Play ignores it and charges the Play Console price
    { total: { label: product.title, amount: { currency: product.currency, value: product.value } } },
  )
  let response: PaymentResponse
  try {
    response = await request.show()
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return 'cancelled'
    throw e
  }
  const { purchaseToken } = response.details as { purchaseToken?: string }
  if (!purchaseToken) {
    await response.complete('fail')
    throw new Error('Play returned no purchase token')
  }
  // Verify and acknowledge on the server before closing the sheet, as Play recommends
  const verdict = await recordOnServer(nickname, purchaseToken)
  await response.complete('success')
  return verdict === 'verified' ? 'verified' : 'pending'
}

/**
 * Outcome of a restore: 'none' (this Play account owns nothing), 'verified' (the server has the purchase on the
 * user's profile; re-read the entitlements) or 'pending' (owned on Play, not verified by the server yet: stays
 * locked).
 */
export type SyncResult = 'none' | 'verified' | 'pending'

/**
 * Restores purchases: sends any themes purchase this Play account owns to the server if the profile does not
 * have the entitlement yet. Play's own list is never enough to unlock: only the server's entitlement is.
 */
export async function syncPurchases(nickname: string, serverEntitlements: string[]): Promise<SyncResult> {
  if (serverEntitlements.includes(THEMES_ALL_SKU)) return 'verified'
  const owned = (await listOwnedPurchases()).filter(p => p.itemId === THEMES_ALL_SKU)
  if (owned.length === 0) return 'none'
  for (const p of owned) {
    if (await recordOnServer(nickname, p.purchaseToken) === 'verified') return 'verified'
  }
  return 'pending'
}
