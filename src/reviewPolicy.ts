// When the Android app may ask for a Google Play review. Pure functions, no browser APIs, so
// tests/review.test.mjs runs them directly under Node.
//
// The caller asks only at a good moment: leaving the end screen of a finished round (won or lost).
// Never at launch, never during a round, never after an error. These rules add the rest: from the
// 2nd finished game on, at most once per Android version, and never twice within 90 days. Play
// itself limits how often its dialog really shows, and nobody is filtered by what they might rate.

export const MIN_FINISHED_GAMES = 2
export const BETWEEN_ASKS_MS = 90 * 24 * 60 * 60 * 1000

export interface ReviewState {
  /** Finished rounds this device played in (had a card when the round ended). */
  finishedGames: number
  /** The last round counted, `${roomCode}_${startedAtMs}`, so a round counts once. */
  lastRoundId: string | null
  lastAskedAt: number | null
  /** The Android versionCode the review was last asked in. */
  lastAskedVersion: number | null
}

export const EMPTY_REVIEW_STATE: ReviewState = {
  finishedGames: 0, lastRoundId: null, lastAskedAt: null, lastAskedVersion: null,
}

/** A finished round, counted once however often its end screen renders. */
export function countFinishedRound(state: ReviewState, roundId: string): ReviewState {
  if (state.lastRoundId === roundId) return state
  return { ...state, finishedGames: state.finishedGames + 1, lastRoundId: roundId }
}

/**
 * @param appVersion the Android app's versionCode, or null outside an Android build that can show
 *   the review (the browser, or an older app version without ReviewActivity).
 */
export function shouldAskForReview(state: ReviewState, appVersion: number | null, now: number): boolean {
  if (appVersion === null) return false
  if (state.finishedGames < MIN_FINISHED_GAMES) return false
  if (state.lastAskedVersion === appVersion) return false
  if (state.lastAskedAt !== null && now - state.lastAskedAt < BETWEEN_ASKS_MS) return false
  return true
}

export function markAsked(state: ReviewState, appVersion: number, now: number): ReviewState {
  return { ...state, lastAskedAt: now, lastAskedVersion: appVersion }
}

/** Reads the stored state; anything missing or malformed counts as nothing stored. */
export function parseReviewState(raw: string | null): ReviewState {
  if (!raw) return EMPTY_REVIEW_STATE
  try {
    const v = JSON.parse(raw) as Partial<ReviewState>
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
    return {
      finishedGames: num(v.finishedGames) ?? 0,
      lastRoundId: typeof v.lastRoundId === 'string' ? v.lastRoundId : null,
      lastAskedAt: num(v.lastAskedAt),
      lastAskedVersion: num(v.lastAskedVersion),
    }
  } catch {
    return EMPTY_REVIEW_STATE
  }
}

/** The `play_review` launch parameter the Android app adds (its versionCode), or null. */
export function parseAppVersion(value: string | null): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null
  const n = Number(value)
  return n > 0 ? n : null
}
