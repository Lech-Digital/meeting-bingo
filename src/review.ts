// Google Play's in-app review in the Android app (a TWA). The web page can't call Play directly,
// so it opens the app's own transparent ReviewActivity with an intent link; the activity asks Play
// (android/app/src/main/java/.../ReviewActivity.java). When to ask: src/reviewPolicy.ts.
import {
  countFinishedRound, markAsked, parseAppVersion, parseReviewState, shouldAskForReview,
  type ReviewState,
} from './reviewPolicy'

const STATE_KEY = 'bingo_review'
// Per tab on purpose: only the TWA's own tab knows it runs inside an app that can show the review.
// localStorage would leak that into an ordinary Chrome tab on the same phone.
const APP_VERSION_KEY = 'bingo_play_review'
const REVIEW_INTENT =
  'intent://review#Intent;scheme=calledit;package=com.adziusmaster.meetingbingo;end'

function load(): ReviewState {
  try { return parseReviewState(localStorage.getItem(STATE_KEY)) } catch { return parseReviewState(null) }
}

function save(state: ReviewState): void {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)) } catch { /* storage off */ }
}

function appVersion(): number | null {
  try { return parseAppVersion(sessionStorage.getItem(APP_VERSION_KEY)) } catch { return null }
}

/** On startup: remember the Android app's `play_review` launch parameter for this tab. */
export function rememberAppVersion(): void {
  try {
    const version = parseAppVersion(new URLSearchParams(window.location.search).get('play_review'))
    if (version !== null) sessionStorage.setItem(APP_VERSION_KEY, String(version))
  } catch { /* storage off */ }
}

/** The end screen of a round this player played in. */
export function noteFinishedRound(roundId: string): void {
  const state = load()
  const next = countFinishedRound(state, roundId)
  if (next !== state) save(next)
}

/**
 * Call from the click that leaves the end screen (a user gesture: Chrome opens an app link only
 * from one). Does nothing in the browser or when the rules say no; never throws.
 */
export function maybeAskForReview(): void {
  try {
    const version = appVersion()
    const state = load()
    const now = Date.now()
    if (version === null || !shouldAskForReview(state, version, now)) return
    // Counted before Play is asked: Play may decide not to show its dialog, and never says.
    save(markAsked(state, version, now))
    window.location.href = REVIEW_INTENT
  } catch { /* a review prompt never breaks leaving a game */ }
}
