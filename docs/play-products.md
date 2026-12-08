# Google Play products and billing setup

The game is always free. The only product is an optional cosmetic: an instant unlock of the
premium card themes, which also unlock for free by winning (Sunset 5, Ocean 10, Midnight Rose 25,
Arctic 50 wins).

## Product to create in Play Console

Monetize with Play → Products → **One-time products** → Create one-time product.

| Field | Value |
|---|---|
| Product ID | `themes_all` (permanent, must match `THEMES_ALL_SKU` in `src/purchases.ts` and `PRODUCTS` in `functions/purchases.js`) |
| Type | One-time product, non-consumable (the app never calls `consume`) |
| Purchase option | Buy (one-time purchase), backwards compatible |
| Default price | EUR 1.99 (let Play convert for other countries) |
| Tax category | Digital app sales (default) |

**Name and description**

| Language | Name | Description |
|---|---|---|
| English (en-US), default | Premium card themes | Unlock Sunset, Ocean, Midnight Rose and Arctic card themes right away. Cosmetic only: every theme also unlocks for free as you win games. |
| Polish (pl-PL) | Motywy premium kart | Odblokuj od razu motywy kart Sunset, Ocean, Midnight Rose i Arctic. Tylko wygląd: każdy motyw odblokujesz też za darmo, wygrywając gry. |

Activate the product after saving. Products can only be created once an AAB that declares the
billing permission has been uploaded to any track: version 1.2.0 (4), built from `android/` with
the `playBilling` feature, does that (the Play Billing library adds `com.android.vending.BILLING`).

## How it works

1. **Android app only.** Inside the TWA, `window.getDigitalGoodsService('https://play.google.com/billing')`
   is available (Bubblewrap feature `playBilling`, Chrome 101+). In a browser it is not, and the
   buy button is hidden.
2. **Buy.** Settings → Card Themes → "Unlock all premium themes · <price>" opens the Play sheet
   through Payment Request (`supportedMethods: 'https://play.google.com/billing'`, `data.sku`).
3. **Verify and acknowledge on the server.** The app sends the purchase token to the callable Cloud
   Function `verifyPlayPurchase`, which checks it with the Google Play Developer API
   (`purchases.products.get`), acknowledges it (`purchases.products.acknowledge`; Play refunds
   purchases that are not acknowledged within 3 days) and adds `themes_all` to
   `users/{nickname}.entitlements`. Clients cannot write `entitlements` (Firestore rules).
4. **Restore.** On every start, and with "Restore purchases", the app calls `listPurchases()`.
   Owning `themes_all` on this Play account unlocks the themes, and a purchase the server has not
   recorded yet is sent to the function again. This covers reinstalls, new devices and a
   failed verification.
5. One purchase can unlock at most 5 app accounts (`purchases/{sha256(token)}`), e.g. a guest
   account and a later Google account of the same person.

## Owner setup (one-time)

1. **Blaze plan** for Firebase project `meeting-bingo-a52cc` (Cloud Functions need it).
2. **Enable the Google Play Android Developer API** in Google Cloud for the project:
   APIs & Services → Library → "Google Play Android Developer API" → Enable.
3. **Give the function's service account access in Play Console.** Second-generation functions run
   as the Compute Engine default service account, `<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`
   (project number in Firebase console → Project settings). In Play Console → Users and permissions →
   Invite new users → that e-mail → App permissions → Called It! → grant **View financial data,
   orders and cancellation survey responses** and **Manage orders and subscriptions**.
   No key file is needed: the function uses its runtime credentials. Permissions can take up to
   24 hours to apply.
4. **Deploy the function:** `cd functions && npm ci && cd .. && npx firebase-tools deploy --only functions --project meeting-bingo-a52cc`.
   Note that `firebase.json` now has a `functions` block, so a plain `npx firebase-tools deploy`
   also deploys functions.
5. **Deploy the Firestore rules** (they make `entitlements` server-only):
   `npx firebase-tools deploy --only firestore:rules --project meeting-bingo-a52cc`.
6. **Create the product** above and add license testers (Settings → License testing) to buy
   without being charged.
7. **Build and upload 1.2.0 (4)** from `android/` as described in `docs/PROGRESS.md`.

## Not covered yet

- Refunds: a refunded purchase disappears from `listPurchases()`, but the server entitlement stays.
  To revoke it, add Real-time developer notifications or a scheduled check of the Voided Purchases API.
- Web purchases (Stripe) are not implemented. Browser users unlock themes by winning.
