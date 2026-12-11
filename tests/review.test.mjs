// In-app review rules. Run with: npm run test:review (plain Node, no emulator).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_REVIEW_STATE, BETWEEN_ASKS_MS, countFinishedRound, shouldAskForReview, markAsked,
  parseReviewState, parseAppVersion,
} from '../src/reviewPolicy.ts'

const NOW = Date.UTC(2026, 11, 20, 18)
const DAY = 24 * 60 * 60 * 1000
const games = n => ({ ...EMPTY_REVIEW_STATE, finishedGames: n })

test('asks from the second finished game on, inside the Android app', () => {
  assert.equal(shouldAskForReview(games(2), 5, NOW), true)
  assert.equal(shouldAskForReview(games(7), 5, NOW), true)
})

test('never after the first game only', () => {
  assert.equal(shouldAskForReview(games(0), 5, NOW), false)
  assert.equal(shouldAskForReview(games(1), 5, NOW), false)
})

test('never in the browser or an app version without the review', () => {
  assert.equal(shouldAskForReview(games(10), null, NOW), false)
})

test('at most once per app version, however long ago', () => {
  const asked = markAsked(games(10), 5, NOW - 400 * DAY)
  assert.equal(shouldAskForReview(asked, 5, NOW), false)
})

test('a new version waits out the 90-day cool-down', () => {
  const asked = markAsked(games(10), 5, NOW - 30 * DAY)
  assert.equal(shouldAskForReview(asked, 6, NOW), false)
  assert.equal(shouldAskForReview(asked, 6, NOW - 30 * DAY + BETWEEN_ASKS_MS), true)
})

test('a clock moved back before the last ask does not ask', () => {
  const asked = markAsked(games(10), 5, NOW + 5 * DAY)
  assert.equal(shouldAskForReview(asked, 6, NOW), false)
})

test('a round counts once, however often its end screen renders', () => {
  let s = countFinishedRound(EMPTY_REVIEW_STATE, 'ABCD_1')
  s = countFinishedRound(s, 'ABCD_1')
  assert.equal(s.finishedGames, 1)
  s = countFinishedRound(s, 'ABCD_2')
  assert.equal(s.finishedGames, 2)
  assert.equal(shouldAskForReview(s, 5, NOW), true)
})

test('stored state survives a round trip and ignores junk', () => {
  const s = markAsked(countFinishedRound(games(3), 'R_1'), 5, NOW)
  assert.deepEqual(parseReviewState(JSON.stringify(s)), s)
  assert.deepEqual(parseReviewState('not json'), EMPTY_REVIEW_STATE)
  assert.deepEqual(parseReviewState(null), EMPTY_REVIEW_STATE)
  assert.equal(parseReviewState('{"finishedGames":"9"}').finishedGames, 0)
})

test('the launch parameter must be a positive version code', () => {
  assert.equal(parseAppVersion('4'), 4)
  assert.equal(parseAppVersion(null), null)
  assert.equal(parseAppVersion('0'), null)
  assert.equal(parseAppVersion('4; drop'), null)
  assert.equal(parseAppVersion(''), null)
})
