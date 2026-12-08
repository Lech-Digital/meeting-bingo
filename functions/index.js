import { onCall, HttpsError } from 'firebase-functions/v2/https'
import { logger } from 'firebase-functions'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { GoogleAuth } from 'google-auth-library'
import { playPublisher, verifyAndGrant, PurchaseError } from './purchases.js'

initializeApp()

// Uses the function's runtime service account (Application Default Credentials). That account
// must be invited in Play Console with access to orders; no key file is needed.
const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/androidpublisher'] })
const publisher = playPublisher(async () => {
  const token = await auth.getAccessToken()
  if (!token) throw new PurchaseError('unavailable', 'No access token for the Play Developer API')
  return token
})

/** Called by the Android app after a Play purchase, and on startup for purchases not yet recorded. */
export const verifyPlayPurchase = onCall({ maxInstances: 5 }, async request => {
  try {
    return await verifyAndGrant({
      db: getFirestore(),
      publisher,
      uid: request.auth?.uid,
      productId: request.data?.productId,
      purchaseToken: request.data?.purchaseToken,
    })
  } catch (err) {
    if (err instanceof PurchaseError) {
      logger.warn('Purchase not granted', { code: err.code, message: err.message, uid: request.auth?.uid })
      throw new HttpsError(err.code, err.message)
    }
    logger.error('Purchase verification failed', err)
    throw new HttpsError('internal', 'Could not verify the purchase')
  }
})
