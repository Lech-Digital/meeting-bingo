# Progress and open work

Last updated: 2026-12-11

## Direction
Pivot from "bingo for work meetings" to **party bingo for any occasion with friends**: movie nights, matches, TV shows, parties, and meetings too. The goal is to become popular.

- **Always free:** no gameplay feature is ever paywalled.
- **Money:** only from optional content (event packs around €0.99, bundles, cosmetics).
- **New name:** **Called It! Party Bingo**.

## Done (2026-12-11, same branch, not deployed): ready for release 1.2.0 (4)
Release order and the steps that need the owner: `docs/RELEASE-1.2.0.md`. Changes: `CHANGELOG.md`.
- Billing is safe while the purchase server is not deployed: no purchase is offered unless `/health` is 200, and only
  the server's entitlement unlocks (Play's own purchase list no longer does). Refunds now lock the themes again.
- Server: CORS allows the app's `GET /health`; the image builds again (vulnerable transitive package pinned).
- First-run "How to play" tour; the lobby no longer pops up the keyboard on phones.
- All ad code removed; privacy policy covers in-app purchases.
- Store listing rewritten for search (meeting bingo, buzzword bingo, remote meeting game); web title and description.
- Signed AAB 1.2.0 (4) built and checked on the emulator.

## Done (2026-12-08, branch `feat/rules-and-theme-billing`, not deployed)
- **Firestore rules locked down** (`firestore.rules`, 48 emulator tests in `tests/`, `npm run test:rules`):
  - Rooms: only the host edits words and settings, starts and resets a round; a player can only end
    a running round with themselves as the winner; nobody can set someone else as winner.
  - Players: join as yourself with an empty card; one card per round, dealt from the room's words;
    `hasWon` only for the room's winner; leave yourself or be removed by the host.
  - Wins: one doc per round (`{roomCode}_{startedAtMs}`), only by the winner, in the batch that sets
    their `hasWon`; `totalWins` only goes up by one in that batch.
  - Nicknames: `userNicks` and `users` are written in one batch, and the nickname must end up owned by
    the caller's uid (before, anyone could point their uid at another nickname and act as them).
  - Chat, reactions: room players only, as themselves, with size limits. Reports now work (they were
    denied by the old rules).
- **Premium themes on Google Play** (optional instant unlock, product `themes_all`, EUR 1.99): Digital
  Goods API in the Android app; verification and acknowledgement on our own server, a small .NET
  API in `server/` (`https://api.bingo.lechdigital.nl`, deployed like Okiva; no Firebase Blaze
  plan needed; `npm run test:server`, 22 tests). Product and owner setup:
  `docs/play-products.md`. Android 1.2.0 (4) prepared in `android/` with the `playBilling` feature
  (not built or uploaded).

## Done (2026-11-19)
- **Party marking** (commit `7d2b9c9`), the fix for "how do I know they really won?":
  - **Calls are public:** a tap calls the tile for the whole room, and every card with that tile gets it.
  - **Objection and vote:** anyone can object within 20s, then the room votes; ties and 30s timeouts go to the objector.
  - **Host override:** the host can confirm or overturn any call.
  - **Extras:** "Bingo on hold" banner, calls and overturned counts per player, receipts on the win screen.
  - **Honour mode** (self-marking) is still available when creating a room.
  - **Enforced server-side:** Firestore rules cover who can call, object, vote and rule (25 emulator tests passing).
- **Bug fixes in production:**
  - New users could fail to claim a nickname (two writes raced against each other).
  - "Play again" was broken in multiplayer rooms (the rules blocked the host from resetting cards).
- **Rename** to Called It! Party Bingo in the app header, login screen, page title, PWA manifest, share text and privacy policy. Package name `com.adziusmaster.meetingbingo` and the manifest `id` are unchanged.
- **Deployed:** the hosting via push to main, and the Firestore rules manually.
- **Play Store listing assets** are ready in `store-listing/`:
  - `listing.md`: name, short and full description, category, tags.
  - Six phone screenshots (1080×1920) with captions.
  - Feature graphic (1024×500) and a full-bleed 512px icon.

## Open: next steps
1. **Publish the Play Store listing.** Not done yet, because Claude in Chrome wasn't connected (`/chrome` wasn't available in that session).
   - In Play Console: Grow → Store presence → Main store listing → paste the text from `store-listing/listing.md`.
   - Upload the icon, the feature graphic and the 6 screenshots, replacing the old ones.
   - Save → Publishing overview → Send changes for review.
   - Category: Game → Board; tags: Bingo, Party, Multiplayer, Casual, Board.
2. **AAB 1.1.0 (3) sent for review on 2026-12-08** (production, full rollout). Fixes the Play policy issue
   "App must target Android 16 (API level 36)" and renames the launcher to "Called It!". Not tested on a phone yet.
   - The TWA project now lives in `android/` (Bubblewrap 1.28.1, `android/twa-manifest.json`; target and compile
     SDK 36, min 24). Next AAB: raise `appVersionCode`/`appVersionName` in `twa-manifest.json`, run
     `npx @bubblewrap/cli@1.28.1 update --skipVersionUpgrade` in `android/`, then build and sign:
     `ANDROID_HOME=~/android-sdk ./gradlew bundleRelease`, copy `app/build/outputs/bundle/release/app-release.aab`
     and sign it with `jarsigner` (keystore below). `bubblewrap build` rejects the SDK folder layout on this box.
   - **Hand-made native parts** that `bubblewrap update` overwrites, so re-add them after it (check `git diff`):
     `ReviewActivity.java` and its `<activity>` in `AndroidManifest.xml`, the `play_review` parameter in
     `LauncherActivity.getLaunchingUrl()`, and `com.google.android.play:review` in `app/build.gradle` (in-app review).
   - Upload: `~/dev/tools/bin/play-upload com.adziusmaster.meetingbingo <file.aab> production completed`.
   - **Upload keystore:** `~/keystores/meetingbingo-upload.keystore`
     (alias `my-key-alias`; store and key password in `~/keystores/meetingbingo-upload.pass.txt`, PWABuilder's notes in
     `meetingbingo-upload.info.txt`). `~/keystores` links to `~/dev/secrets/keystores` (mode 700). Upload key SHA-256
     `F3:A3:D5:20:…:48:11:01`; the `assetlinks.json` fingerprint `CA:4F:B2:…` is Play's app signing key, so it stays as is.
3. **After a PC reset:**
   - `npm ci`
   - `npx firebase-tools login` (needed for rules deploys)
   - Restore the keystore from the backup of `~/dev/secrets` (see above).

## Known issues / tech debt
- **Wins can still be farmed by colluding accounts:** the rules prove that a win doc belongs to the
  room's winner and is counted once per round, but they can't check that the round was real (a
  host with a second account, or honour mode self-marks). A fully trustworthy leaderboard needs a
  server (e.g. the purchase server in `server/`) that ends rounds and writes wins (clients would lose write access to `wins`,
  `totalWins` and the room's `winner`).
- **Profiles are public:** `users/{nickname}` (uid, blocked users) is readable by anyone.
- **Default content is still corporate:** the default word list (`DEFAULT_WORDS`) and the first category are workspace buzzwords.
- **Franchise names in free packs:** Star Wars, GoT, etc. are tolerable as free fan lists but must never be sold or used in store metadata.

## Roadmap (from the game-design review)
**Biggest design problem:** the game ends at the first bingo, so in a 2-hour film the night is over at minute 30.

### Next (about 2 weeks)
- **Guest join without sign-in:** Firebase Anonymous Auth, a name per room, upgrade to Google later. QR code join, aiming for under 15 seconds from link to first tile.
- **Podium scoring:** the game continues after the first line, with 🥇 first line, 🥈 second line and 💀 full house.
- **"Marek needs: SOMEONE CRIES" banner:** a public one-away alert (`getOneAwayCells` exists).
- **Occasion picker for hosts:** Movie night, Match day, TV, Party, Meetings, Custom, setting the pack, theme and defaults.
- **Event-style hero packs,** with no trademarks: generic Movie Night, Match Day, Reality TV, Christmas Movies.

### By month 2
- **Shareable recap image** with awards (Most Objected, Robbed, Cursed Card, Prophet).
- **Odds-tiered tiles** (likely, maybe, longshot) with balanced dealing.
- **Write-in predictions:** each player writes predictions that get dealt into other players' cards.
- **Late join and "Run it back":** keep the room and the scores.
- **TV mode:** `/tv?room=` with QR code and live feed.
- **Private pack creation** and sharing by link.
- **Groups with monthly seasons,** plus push reminders.
- **Paid packs, "host buys, everyone plays":** a generic SKU registry, entitlements checked server-side.
- **Optional "Party rules" toggle:** forfeits, kept off the storefront because of the age rating.

### By month 6
- **Public live rooms for big events,** called by an operator from an admin console.
- **"Tonight's Card" and ghost crowds** for solo play.
- **AI pack generator,** free and rate-limited.
- **Store and payments:** iOS build (Capacitor) and Stripe on the web.
- **Public pack catalogue** with moderation, then a creator revenue share.
- **Optional extras:** a Party Pass, and SEO pages for seasonal "bingo printable" searches.

### Ideas rejected (and why)
- **Bots:** bingo against bots is just a lottery.
- **Daily Wordle-style card:** it needs a real event, so it was replaced by "Tonight's Card".
- **Speech-recognition auto-marking:** it isn't truly on-device in a TWA, fails in noisy rooms, and takes away the fun of noticing.

### Metrics to watch
- Time from tapping the link to the first tile.
- Guests per room.
- Share of guests who go on to host.
- Recap shares per game.
- Share of groups that replay within 14 days.
