# Release 1.2.0 (4): checklist

Branch `feat/rules-and-theme-billing`. Everything below that changes something public is **for the owner to approve and
do**; nothing here has been deployed, uploaded or changed on a server. Steps marked (owner) need an account or a
decision only the owner has.

## Ready (checked on 2026-12-11)

| What | State |
|---|---|
| Web app | `npm run build` OK, `tsc --noEmit` clean |
| Firestore rules | 48/48 emulator tests (`npm run test:rules`) |
| Purchase server | 28/28 tests (`npm run test:server`), Docker image builds, container starts in ~30 MB, `/health` = 503 without credentials |
| Android | `android/app-release-signed.aab` 1.2.0 (4), target SDK 36, signed with the upload key (not in git) |
| Emulator run | AAB's APK installs and opens as a full-screen TWA. Branch web app (local, Firebase emulators): tour, full game (party mode, corners) to the win screen, win counted, free/locked themes, light mode, billing with the server absent |
| Store texts | `store-listing/listing.md` (en-GB, limits checked with `python3 store-listing/check.py`) |

Note: the TWA loads `https://meeting-bingo-a52cc.web.app`, so the Android app shows the new tour and billing only
after step 3 (hosting). Billing in a side-loaded build can't be tested: it needs a Play-installed build (step 7).

## Order

### 1. Purchase server prerequisites (owner, one-time; ~30 min plus up to 24 h for Play)
Details and exact values in `docs/play-products.md` → Owner setup.
1. Google Cloud console, project `meeting-bingo-a52cc` → IAM & Admin → Service accounts → Create `bingo-api`.
   Role on the project: **Cloud Datastore User** only.
2. APIs & Services → Library → **Google Play Android Developer API** → Enable (same project).
3. Play Console → Users and permissions → Invite `bingo-api@meeting-bingo-a52cc.iam.gserviceaccount.com` → App
   permissions → Called It! only → **View financial data, orders and cancellation survey responses** and **Manage orders
   and subscriptions**. No account-level permissions. (Can take up to 24 h to work.)
4. Create a JSON key → save as `~/dev/secrets/service-accounts/bingo-api.json`. Never commit or paste it.
5. **DNS** at the registrar: `A api.bingo.lechdigital.nl → 167.233.145.128` (optional `AAAA → 2a01:4f8:1c0c:6898::1`).
   Check: `getent hosts api.bingo.lechdigital.nl`.
6. **Edge**: PR in `lechdigital-infra` adding `edge/sites/bingo.caddy` (text in `docs/play-products.md`) → merge →
   Actions → Edge → Run workflow. Check: `curl -sI https://api.bingo.lechdigital.nl/health` answers (502 until step 2.1).
7. **Server folder** on lechdigital-prod: `/opt/bingo/.env` (mode 600, owner `deploy`) with
   `GOOGLE_PLAY_CREDENTIALS_JSON=` and `FIREBASE_CREDENTIALS_JSON=`, each the key from 1.4 on one line (`jq -c .`).
8. **GitHub secrets** in `Lech-Digital/meeting-bingo`: `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`.

### 2. Deploy the purchase server (owner approves)
1. Actions → **Server deploy (production)** → Run workflow, branch `feat/rules-and-theme-billing` (or `main` after
   step 3). It runs the tests, builds the image, starts `bingo-api` and waits for `/health` to report the commit.
2. Check: `curl -s https://api.bingo.lechdigital.nl/health` → `{"status":"ok","version":"0.1.0+<commit>"}`.
   `firestore-not-configured` / `play-not-configured` = a variable in `.env` is empty.
3. Later: add the `push` trigger described at the top of `.github/workflows/server-deploy.yml`.
The app is safe in any order: without a healthy server it simply doesn't offer the purchase.

### 3. Web app and Firestore rules (owner approves; do both within minutes)
1. Merge `feat/rules-and-theme-billing` into `main` and push. **This deploys the hosting automatically**
   (`deploy.yml` and `firebase-hosting-merge.yml` both run on push to `main`).
2. Right after: `npx firebase-tools deploy --only firestore:rules --project meeting-bingo-a52cc`.
   The new rules reject some writes of the old web app; tabs on the old version fail those until they reload.
3. Smoke test on https://meeting-bingo-a52cc.web.app: guest sign-in, tour, create a room, a second player joins, a
   win is recorded.

### 4. Play: upload 1.2.0 (4) to internal testing first (owner approves)
`~/dev/tools/bin/play-upload com.adziusmaster.meetingbingo android/app-release-signed.aab internal completed`
(rebuild first if anything in `android/` changed: `docs/PROGRESS.md`). Release notes: `store-listing/listing.md`.

### 5. Play product (owner, Play Console)
Monetize → Products → One-time products → create `themes_all` (values in `docs/play-products.md`), activate. Possible
only after step 4. Add license testers (Settings → License testing).

### 6. Test on a phone (owner's phone or a license tester, internal track)
Install from Play → buy with a test card → themes unlock (server verified) → reinstall → "Restore purchases" → refund
the test order in Play Console → within 6 h the themes lock again.

### 7. Production release (owner approves)
Promote the internal release to production (or upload with `production completed`). Data safety form: add
"Purchase history" (collected, not shared, for app functionality). Ads declaration: **No ads**.

### 8. Store listing (owner approves)
Play Console → Grow → Store presence → Main store listing (en-GB): paste title, short and full description from
`store-listing/listing.md`. The screenshots and feature graphic in `store-listing/` are unchanged and still match.
Send for review.
