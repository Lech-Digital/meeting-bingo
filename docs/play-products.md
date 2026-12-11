# Google Play products and billing setup

The game is always free. The only product is an optional cosmetic: an instant unlock of the
premium card themes, which also unlock for free by winning (Sunset 5, Ocean 10, Midnight Rose 25,
Arctic 50 wins).

## Product to create in Play Console

Monetize with Play → Products → **One-time products** → Create one-time product.

| Field | Value |
|---|---|
| Product ID | `themes_all` (permanent, must match `THEMES_ALL_SKU` in `src/purchases.ts` and `PurchaseBook.Products` in `server/src/Bingo.Api/Purchases/PurchaseBook.cs`) |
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
3. **Verify and acknowledge on our server.** The app posts `{productId, purchaseToken, nickname}`
   with the user's Firebase ID token to `POST https://api.bingo.lechdigital.nl/purchases/verify`
   (`server/`, a small .NET API like Okiva's and PurePrep's; URL overridable with
   `VITE_PURCHASE_API_URL`). The server checks the ID token against Google's keys (guests allowed),
   checks that the nickname belongs to the caller (`userNicks/{uid}` and `users/{nickname}.uid`),
   looks the purchase up with the Google Play Developer API (`purchases.products.get`),
   acknowledges it (Play refunds purchases not acknowledged within 3 days) and only then adds
   `themes_all` to `users/{nickname}.entitlements`. Clients cannot write `entitlements`
   (Firestore rules); the server writes with a service account, which bypasses the rules.
4. **Restore.** On every start, and with "Restore purchases", the app calls `listPurchases()`.
   Owning `themes_all` on this Play account unlocks the themes, and a purchase the server has not
   recorded yet is sent again. This covers reinstalls, new devices and a failed verification.
5. One purchase can unlock at most 5 app accounts (`purchases/{sha256(token)}`), e.g. a guest
   account and a later Google account of the same person.
6. No Firebase Blaze plan is needed: the game stays on Spark (Firestore, Auth, Hosting).

## Owner setup (one-time)

Same pattern as Okiva (`Okiva/DEPLOY.md`) and `lechdigital-infra/docs/add-a-project.md`.

| What | Value |
|---|---|
| API | `https://api.bingo.lechdigital.nl` → container `bingo-api:8080` |
| Server folder | `/opt/bingo` (`.env`; the deploy copies `deploy/docker-compose.prod.yml` there) |
| Container | `bingo-api` (192 MB), no database |

Step-by-step release order for 1.2.0, with what needs the owner: `docs/RELEASE-1.2.0.md`.

1. **One service account for the server** (recommended: a new one, not `play-publisher`).
   `play-publisher` is the local release tool's account and can upload builds and edit the store
   listing; a key on an internet-facing server should only be able to read and acknowledge
   orders. In Google Cloud console, project `meeting-bingo-a52cc` → IAM & Admin → Service
   accounts → Create: `bingo-api` (`bingo-api@meeting-bingo-a52cc.iam.gserviceaccount.com`).
   - **Firestore:** grant it the role **Cloud Datastore User** (`roles/datastore.user`) on the project.
     Nothing else.
   - **Play:** in the same project, APIs & Services → Library → **Google Play Android Developer API**
     → Enable. Then Play Console → Users and permissions → Invite new users → the account's
     e-mail → App permissions → add Called It! only → **View financial data, orders and
     cancellation survey responses** and **Manage orders and subscriptions**. No account-level
     permissions. It can take up to 24 hours before the API accepts it.
   - Create a JSON key (Keys → Add key → JSON) and keep it in `~/dev/secrets/service-accounts/bingo-api.json`.
     Never commit or paste it anywhere else. If the organisation blocks key creation
     (`iam.disableServiceAccountKeyCreation`), allow it for this project.
   - The same key goes into both variables below. Two separate accounts (one for Play, one for
     Firestore) work too: the server reads them separately.
2. **DNS:** A record `api.bingo.lechdigital.nl` → `167.233.145.128` (AAAA → `2a01:4f8:1c0c:6898::1` if wanted).
3. **Edge:** in `lechdigital-infra`, add `edge/sites/bingo.caddy`:
   ```
   # Called It! Party Bingo: Google Play purchase checks.
   api.bingo.lechdigital.nl {
   	reverse_proxy bingo-api:8080
   }
   ```
   PR → merge → Actions → Edge → Run workflow.
4. **Server folder and secrets** (on the server, never printed, never in git):
   ```sh
   sudo mkdir -p /opt/bingo && cd /opt/bingo
   sudo sh -c 'umask 077; touch .env'
   sudo chown -R deploy:deploy /opt/bingo
   ```
   `.env` holds, each JSON key on one line (`jq -c . key.json`):
   ```
   GOOGLE_PLAY_CREDENTIALS_JSON=
   FIREBASE_CREDENTIALS_JSON=
   ```
   (Optional: `EDGE_SUBNET` if `docker network inspect lechdigital_edge` is not `172.20.0.0/16`.)
   While either is empty, `/health` answers 503 and no purchase is accepted.
5. **GitHub secrets** in `meeting-bingo`: `DEPLOY_SSH_KEY` (the deploy user's key, as for the other
   apps) and `ssh-keyscan -t ed25519,rsa 167.233.145.128 | gh secret set DEPLOY_KNOWN_HOSTS`.
6. **Deploy, in this order:**
   1. Merge the branch to `main`: the hosting deploys automatically with the new web app.
   2. Right after, deploy the Firestore rules:
      `npx firebase-tools deploy --only firestore:rules --project meeting-bingo-a52cc`.
      The new rules reject some writes of the old web app (nickname claim, win recording), so
      keep the gap between the two short. Tabs that still run the old cached version fail those
      writes until they reload.
   3. Actions → **Server deploy (production)** → Run workflow. It runs the server tests, builds the
      image, starts it on the server and waits until `https://api.bingo.lechdigital.nl/health`
      reports the commit. Then add the `push` trigger described at the top of
      `.github/workflows/server-deploy.yml`.
   4. Build and upload Android 1.2.0 (4) from `android/` (see `docs/PROGRESS.md`). Play only lets you
      create the product once a build with the billing permission is uploaded to any track.
   5. Create and activate `themes_all` (above), add license testers (Settings → License testing),
      and test a purchase, a reinstall (restore) and "Restore purchases" on a phone.

## Safe while the server is not deployed

- Before opening the Play sheet the app calls `GET /health`; unless it answers 200 (deployed, both credentials set) the
  buy button is hidden and Settings says "In-app purchases are not available right now. Every theme still unlocks for
  free as you win games." Nobody can pay for something that cannot be verified.
- A purchase Play reports but the server has not verified stays locked, with a message that it unlocks once confirmed
  (retried on every visit to Settings). Unacknowledged purchases are refunded by Play after 3 days.

## Refunds

The server checks Play's Voided Purchases API every 6 hours (`Refunds:IntervalHours`, `server/src/Bingo.Api/Purchases/Refunds.cs`)
and removes `themes_all` from every nickname a refunded or charged-back purchase unlocked; `purchases/{hash}` gets
`revokedAt`. This uses the same Play permission as verification (view financial data).

## Not covered yet

- Web purchases (Stripe) are not implemented. Browser users unlock themes by winning.
