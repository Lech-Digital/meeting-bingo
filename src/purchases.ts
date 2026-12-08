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

/**
 * Asks the purchase server to verify the purchase with Google Play, acknowledge it and add the product to
 * users/{nickname}.entitlements. Returns false if that failed (it is retried on the next start).
 */
async function recordOnServer(nickname: string, purchaseToken: string): Promise<boolean> {
  try {
    const user = auth.currentUser
    if (!user) return false
    const res = await fetch(`${PURCHASE_API}/purchases/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await user.getIdToken()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ productId: THEMES_ALL_SKU, purchaseToken, nickname }),
    })
    return res.ok
  } catch {
    return false
  }
}

/**
 * Runs the Play purchase sheet for the themes product. Resolves true when the user now owns it
 * (even if the server could not record it yet: that is retried by syncPurchases on next start).
 * Resolves false when the user cancelled. Throws on other errors.
 */
export async function buyThemes(nickname: string, product: StoreProduct): Promise<boolean> {
  const request = new PaymentRequest(
    [{ supportedMethods: PLAY_BILLING, data: { sku: THEMES_ALL_SKU } }],
    // Required by the Payment Request API; Play ignores it and charges the Play Console price
    { total: { label: product.title, amount: { currency: product.currency, value: product.value } } },
  )
  let response: PaymentResponse
  try {
    response = await request.show()
  } catch (e) {
    if ((e as DOMException)?.name === 'AbortError') return false
    throw e
  }
  const { purchaseToken } = response.details as { purchaseToken?: string }
  if (!purchaseToken) {
    await response.complete('fail')
    throw new Error('Play returned no purchase token')
  }
  // Verify and acknowledge on the server before closing the sheet, as Play recommends
  await recordOnServer(nickname, purchaseToken)
  await response.complete('success')
  return true
}

/**
 * Restores purchases: returns true if this Play account owns the themes product, and makes sure
 * the server has verified and recorded it on the user's profile.
 */
export async function syncPurchases(nickname: string, serverEntitlements: string[]): Promise<boolean> {
  const owned = (await listOwnedPurchases()).filter(p => p.itemId === THEMES_ALL_SKU)
  if (owned.length === 0) return false
  if (!serverEntitlements.includes(THEMES_ALL_SKU)) {
    for (const p of owned) {
      if (await recordOnServer(nickname, p.purchaseToken)) break
    }
  }
  return true
}
