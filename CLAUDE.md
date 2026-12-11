# Called It! Party Bingo (formerly Meeting Bingo) — Claude Code Project Context

## What this is
Real-time multiplayer bingo with friends for any occasion: movie nights, matches, TV shows, parties and work meetings. Players join a room, get a unique 5×5 card from the room's word list, and mark tiles when the thing happens. First to complete a line (or other win condition) wins. Renamed from "Meeting Bingo" in Nov 2026; the package name and repo names did not change.

Progress, open work and the product roadmap: see `docs/PROGRESS.md`.

Deployed at: https://meeting-bingo-a52cc.web.app  
Play Store package: `com.adziusmaster.meetingbingo`  
GitHub: https://github.com/Lech-Digital/meeting-bingo (work directly on `main`, no PRs)

## Stack
- **Frontend:** React 18 + TypeScript + Vite
- **UI:** Material UI v6 (dark theme by default, switchable to light)
- **Database:** Firebase Firestore (real-time subscriptions)
- **Auth:** Firebase Auth with Google Sign-In (popup + redirect fallback for TWA)
- **Hosting:** Firebase Hosting
- **PWA:** vite-plugin-pwa with service worker
- **Android:** TWA (Trusted Web Activity) via PWABuilder

## MUI v6 rules — always follow these
- All styles go in `sx={}` — never use `style=` for MUI components
- Use `slotProps={{ htmlInput: { ... } }}` — NOT `inputProps`
- Button variant overrides use `variants: [{ props: { variant, color }, style }]` — NOT `containedPrimary` in `styleOverrides`
- Theme is created with `createAppTheme(mode: 'dark' | 'light')` in `src/theme.ts`
- `ThemeProvider` and `CssBaseline` live in `App.tsx`, not `main.tsx`

## Hardcoded color rule
Never use bare `rgba(255,255,255,...)` or `rgba(0,0,0,...)` for borders/backgrounds in game components — always use `useTheme()` and branch on `palette.mode === 'dark'`. Both themes must look good.

## Project structure
```
src/
  pages/
    LoginPage.tsx       # Google Sign-In → nick claim → welcome-back
    LobbyPage.tsx       # Create/join room (with room settings: mode + win condition)
    GamePage.tsx        # Main game controller — owns all state + subscriptions
    SettingsPage.tsx    # Sound, theme, dark/light, nick change, sign out
  components/
    HowToPlayTour.tsx   # First-run 4-step tour (localStorage bingo_tour_seen), reopened from the lobby's "?" button
    game/
      BingoBoard.tsx    # 5×5 grid with tile animations, theme support, pending/voting call states
      PlayingView.tsx   # Board + scoreboard + reaction bar + chat panel
      WaitingView.tsx   # Pre-game lobby (word editor / locked word list)
      EndedView.tsx     # Win screen + confetti + near-miss boards + post-game stats
      GameHeader.tsx    # Sticky app bar — room code, avatar, sound toggle, share
      Scoreboard.tsx    # Live tile count per player
      PlayersPanel.tsx  # Player list in waiting room
      WordEditor.tsx    # Word list textarea + category quick-picks
      LeaderboardPanel.tsx  # 8-hour + all-time leaderboard tabs
      CallsFeed.tsx     # Party mode: recent calls with Objection / vote / host ruling buttons
      CallPrompt.tsx    # Party mode: bottom bar for a fresh call (Objection!) or a vote
      ChatPanel.tsx     # In-game room chat
      PostGameStats.tsx # End-screen stats (closest player, total tiles, etc.)
      EmojiReactions.tsx   # Floating emoji overlay
      AchievementToast.tsx # Slide-in achievement unlock notification
  firebase.ts     # All Firestore + Auth operations
  calls.ts        # Party mode logic: call states, objection/vote windows, marks from calls
  types.ts        # Shared TypeScript interfaces
  constants.ts    # DEFAULT_WORDS + word category packs + WORD_CATEGORIES map
  sounds.ts       # Web Audio API — playClick, playBingo, isSoundEnabled, setSoundEnabled
  haptics.ts      # navigator.vibrate wrappers — hapticClick, hapticWin
  achievements.ts # Achievement definitions (ACHIEVEMENTS array + AchievementDef type)
  themes.ts       # Card theme definitions (CARD_THEMES array + CardTheme type)
  theme.ts        # MUI theme factory — createAppTheme(mode)
  App.tsx         # Page router + ThemeProvider + global state (theme, sound)
  main.tsx        # Entry point — just renders <App />
  vite-env.d.ts   # /// <reference types="vite/client" /> for import.meta.env
public/
  privacy.html                # Privacy policy (required for Play Store)
  .well-known/assetlinks.json # TWA digital asset link
```

## Firestore data model
```
rooms/{code}
  code, createdBy, status ('waiting'|'playing'|'ended'), words[], winner,
  wordsLocked, gameMode ('classic' only; legacy), winCondition ('line'|'corners'|'x_pattern'|'blackout'),
  markingMode ('party'|'honour'; missing on old rooms = honour), calledWords[] (legacy), createdAt, startedAt

  calls/{callIdForWord(word)}          # party mode; one doc per word
    word, calledBy, calledAt, status ('open'|'disputed'|'confirmed'|'rejected'),
    disputedBy, disputedAt, votes{nickname: bool}, resolvedBy (host), rejectedBy[] (earlier overturned callers)

  players/{nickname}
    nickname, card[], marked[], hasWon, joinedAt

  messages/{id}
    nickname, text, sentAt

  reactions/{id}
    nickname, emoji, sentAt

users/{nickname}
  nickname, uid, lastSeen, totalWins, lastWinRoom, achievements[], selectedTheme, blockedUsers[],
  entitlements[] (server-only, Play products)

userNicks/{uid}
  nickname

wins/{roomCode}_{startedAtMs}
  nickname, roomCode, wonAt

purchases/{sha256(token)}   (server-only)
  productId, orderId, uids[], nicknames[]

reports/{id}
  reportedBy, roomCode, messageId, offenderNickname, text, reportedAt

achievements/{nickname}/unlocked/{achievementId}  (optional subcollection approach)
```

## Marking modes
- **Party (default for new rooms):** A tap calls the tile for the whole room (`calls/` doc). Every card with that word gets it. Others can object within 20s; a disputed call goes to a room vote (majority; ties and 30s timeout go to the objector). The host can confirm/overturn any call. Call state is derived client-side from stored fields + clock (`getCallState` in `calls.ts`); marks come only from confirmed calls and `player.marked` is ignored. Firestore rules enforce who may call/object/vote/rule.
- **Honour:** Players self-mark; `player.marked[]` is updated on tile click.
- Old "Called" mode (host calls words) was removed; `calledWords[]` is a leftover.

## Win conditions
- **Line:** Any row, column, or diagonal (12 possible lines)
- **Corners:** All 4 corner tiles [0, 4, 20, 24]
- **X Pattern:** Both diagonals complete [0,6,12,18,24] + [4,8,12,16,20]
- **Blackout:** All 25 tiles marked

Use `checkWinCondition(marked, condition)` and `getWinConditionCells(marked, condition)` — NOT the legacy `checkWin()` / `getWinningCells()` (kept for backwards compat only).

## Card themes
6 themes: Navy Night (free), Forest (free), Sunset (5 wins), Ocean (10 wins), Midnight Rose (25 wins), Arctic (50 wins). Unlocked by total win count, or all at once in the Android app by the optional Play product `themes_all` (`src/purchases.ts`, `server/`, `docs/play-products.md`). Selected theme stored in `users/{nickname}.selectedTheme` and applied in `BingoBoard`. Light mode always overrides tile text color for readability.

## Achievements (8 total)
`first_win`, `quick_draw` (≤8 tiles), `veteran` (10 wins), `legend` (50 wins), `underdog` (win with fewer tiles than someone else), `called_winner` (win in called mode), `hat_trick` (3 wins in one day), `blackout` (win with blackout condition). Stored in `users/{nickname}.achievements[]`. Shown as toasts on unlock.

## No ads
The app has no ads, ever. The old AdSense banner and `ads.txt` were removed in 1.2.0; don't add ad SDKs or scripts.

## Deploy workflow
- Pushing `main` deploys **hosting only** (GitHub Action).
- **Firestore rules are NOT deployed by CI.** There are no Cloud Functions (the project stays on the Spark plan).
- **Purchase server** (`server/`, .NET 10, `https://api.bingo.lechdigital.nl`): Actions → Server deploy (production); setup in `docs/play-products.md`.
- **Firestore rules:** After changing `firestore.rules`: `npx firebase-tools deploy --only firestore:rules --project meeting-bingo-a52cc`.
- Manual full deploy: `npm run build && npx firebase-tools deploy`.
- `dist/` is tracked; don't commit local build output.
Firebase project: `meeting-bingo-a52cc`

## TWA / Play Store notes
- `public/.well-known/assetlinks.json` must stay — it's required for TWA verification
- Google Sign-In uses popup with redirect fallback (`signInWithRedirect`) for TWA because popups are blocked
- `handleRedirectResult()` is called on App mount to complete pending redirects
- Privacy policy required by Play Store: `https://meeting-bingo-a52cc.web.app/privacy.html`

## Monetization plan
- **Rule: the game is always free. No gameplay feature is ever behind a paywall.**
- Money only from optional content: event/occasion packs (~€0.99), bundles, cosmetics
- Never use trademarked event or franchise names in paid packs or store metadata ("Big Game", not "Super Bowl")
- Cosmetics are paid: premium card themes (Sunset, Ocean, Midnight Rose, Arctic)
- Unlock paths: win milestones (always), or Google Play Billing instant unlock in the Android app (`themes_all`)
- Only the server's `users/{nickname}.entitlements` unlocks paid content; Play's own purchase list never does. While the
  purchase server's `/health` is not 200 the app doesn't offer the purchase (`src/purchases.ts`)
- Play purchases are verified and acknowledged by `server/` (not Cloud Functions: no Blaze plan)
- Future: Stripe for web
- "Host unlocks = everyone in room sees it" model for win animations (future)

## Known Firebase rules
Rooms: only the host edits words/settings and starts or resets a round; a player may only end a running round with themselves as the winner. Player docs: owner only (card dealt once per round from the room's words), plus the host clearing cards. Wins: one per round (`{roomCode}_{startedAtMs}`), written by the winner in the same batch as their `hasWon` and `totalWins + 1`. `userNicks` + `users` are claimed in one batch. `users.entitlements` and `purchases/` are server-only. Remaining limits: see `docs/PROGRESS.md`.

## Testing rules and multiplayer locally
Rules tests and multi-player browser runs use the Firestore + Auth emulators (`firebase-tools@13`; v14+ needs Java 21). `npm run test:rules` and `npm run test:server` start the emulator themselves (Firestore on port 8180, Auth 9199: 8080 is taken on the dev box). For browser runs, temporarily connect the app to the emulators and expose `signInAnonymously` on `window`; never commit that hook.
