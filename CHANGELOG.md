# Changelog

Versions are the Android app's (`android/twa-manifest.json`, `appVersionName (appVersionCode)`). The web app ships with
the same changes when `main` is deployed.

## 1.2.0 (4), not released yet

Branch `feat/rules-and-theme-billing`. Release steps: `docs/RELEASE-1.2.0.md`.

### Added
- "How to play" tour: four short steps shown once on a new device, and again from the "?" button in the lobby.
- Premium card themes as an optional one-time Google Play purchase (`themes_all`, EUR 1.99) in the Android app. Themes
  still unlock for free by winning (Sunset 5, Ocean 10, Midnight Rose 25, Arctic 50 wins).
- Purchase server (`server/`, .NET 10, `api.bingo.lechdigital.nl`): verifies and acknowledges Play purchases and
  records the entitlement; takes the themes back when a purchase is refunded or charged back (checks Play's voided
  purchases every 6 hours).
- Android: Play Billing in the TWA (`playBilling`), target SDK 36.
- Android: Google Play's in-app review, asked when leaving the end screen of a finished game, from the 2nd finished
  game on, at most once per app version and not again within 90 days (`src/reviewPolicy.ts`). The TWA opens a
  transparent native `ReviewActivity` through an app link; the web app only does so inside an Android build that has
  it (the launch URL carries `play_review=<versionCode>`). Needs the AAB rebuilt from this branch.

### Changed
- Firestore rules locked down: only the host edits a room and starts or resets a round, wins are recorded once per
  round by the real winner, nicknames are owned by one account, chat and reactions only by room players.
- Purchases unlock only after the server has verified them. While the server is not reachable the app does not offer
  the purchase and says so; a purchase that cannot be verified yet stays locked with a clear message and is retried on
  every visit to Settings (Play refunds it by itself if it is never acknowledged within 3 days).
- Store listing rewritten for search (meeting bingo, buzzword bingo, remote meeting game); web page title and
  description to match.
- Privacy policy: in-app purchases through Google Play, no ads.

### Removed
- All advertising code (AdSense banner, `ads.txt`). The app has no ads.

### Fixed
- The purchase server image did not build: a transitive package (`Microsoft.Bcl.Cryptography` 10.0.2) has a
  high-severity advisory (CVE-2026-128145); pinned to 10.0.16.

## 1.1.0 (3), 2026-12-08, production
- Targets Android 16 (API level 36), as Google Play requires.
- Launcher name "Called It!"; app renamed to Called It! Party Bingo.
- Guest play without a Google account.
- Party marking: public calls, objections, room votes and host rulings.

## 1.0.0 (1)
- First release as Meeting Bingo.
