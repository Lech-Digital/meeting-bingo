// Party mode: tiles are marked by room-level "calls" that the other players can dispute.
// A call's effective state is derived from its stored fields plus the clock, so no server
// process is needed to confirm calls when their objection window runs out.

import type { Call, Player } from './types'

/** How long other players have to object after a call is made. */
export const OBJECTION_WINDOW_MS = 20_000
/** How long a disputed call stays open for voting before it resolves on the votes cast. */
export const VOTE_WINDOW_MS = 30_000
/** Minimum time between two calls by the same player. */
export const CALL_COOLDOWN_MS = 3_000

export type CallState = 'pending' | 'voting' | 'confirmed' | 'rejected'

/** Deterministic Firestore doc ID for a word, so the same event can only be called once at a time. */
export function callIdForWord(word: string): string {
  const s = word.trim().toLowerCase()
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return 'w' + (h >>> 0).toString(16).padStart(8, '0')
}

export function sameWord(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

/** Votes with the caller counted as "yes" and the objector as "no". */
export function tallyVotes(call: Call): { yes: number; no: number } {
  const votes: Record<string, boolean> = { ...(call.votes ?? {}) }
  votes[call.calledBy] = true
  if (call.disputedBy) votes[call.disputedBy] = false
  const values = Object.values(votes)
  return { yes: values.filter(v => v).length, no: values.filter(v => !v).length }
}

/**
 * The effective state of a call.
 * - The host's ruling (status confirmed/rejected) always wins.
 * - An undisputed call confirms once its objection window has passed.
 * - A disputed call resolves as soon as a majority is reached, or on the votes cast once
 *   the vote window closes. Ties go to the objector.
 */
export function getCallState(call: Call, voterCount: number, now: number): CallState {
  if (call.status === 'confirmed' || call.status === 'rejected') return call.status
  if (call.status === 'open') {
    return now - call.calledAtMs < OBJECTION_WINDOW_MS ? 'pending' : 'confirmed'
  }
  const { yes, no } = tallyVotes(call)
  const n = Math.max(voterCount, yes + no)
  if (yes > n / 2) return 'confirmed'
  if (no >= n / 2) return 'rejected'
  if (now - (call.disputedAtMs ?? now) >= VOTE_WINDOW_MS) return yes > no ? 'confirmed' : 'rejected'
  return 'voting'
}

/** Milliseconds left in the call's current window (objection or vote), or 0. */
export function msLeft(call: Call, now: number): number {
  if (call.status === 'open') return Math.max(0, call.calledAtMs + OBJECTION_WINDOW_MS - now)
  if (call.status === 'disputed') return Math.max(0, (call.disputedAtMs ?? now) + VOTE_WINDOW_MS - now)
  return 0
}

export interface ResolvedCall extends Call {
  state: CallState
}

export function resolveCalls(calls: Call[], voterCount: number, now: number): ResolvedCall[] {
  return calls.map(c => ({ ...c, state: getCallState(c, voterCount, now) }))
}

/** Marks for a card given a set of called words. FREE is always marked. */
export function markedFromWords(card: string[], words: string[]): boolean[] {
  const set = new Set(words.map(w => w.trim().toLowerCase()))
  return card.map(w => w === 'FREE' || set.has(w.trim().toLowerCase()))
}

export function wordsInState(calls: ResolvedCall[], states: CallState[]): string[] {
  return calls.filter(c => states.includes(c.state)).map(c => c.word)
}

/** Replaces each player's self-reported marks with marks derived from confirmed calls. */
export function playersWithCallMarks(players: Player[], confirmedWords: string[]): Player[] {
  return players.map(p =>
    p.card?.length === 25 ? { ...p, marked: markedFromWords(p.card, confirmedWords) } : p
  )
}

export interface CallRecord {
  calls: number
  overturned: number
}

/** Per-player track record: calls made and calls the room overturned. */
export function callRecords(calls: ResolvedCall[]): Record<string, CallRecord> {
  const rec: Record<string, CallRecord> = {}
  const get = (n: string) => (rec[n] ??= { calls: 0, overturned: 0 })
  for (const c of calls) {
    get(c.calledBy).calls++
    if (c.state === 'rejected') get(c.calledBy).overturned++
    for (const n of c.rejectedBy ?? []) {
      get(n).calls++
      get(n).overturned++
    }
  }
  return rec
}
