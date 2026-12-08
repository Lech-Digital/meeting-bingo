// Firestore rules tests. Run with: npm run test:rules (starts the Firestore emulator).
import { test, before, beforeEach, after, describe } from 'node:test'
import { readFileSync } from 'node:fs'
import {
  initializeTestEnvironment, assertFails, assertSucceeds,
} from '@firebase/rules-unit-testing'
import firebase from 'firebase/compat/app'
import 'firebase/compat/firestore'

firebase.firestore.setLogLevel('silent')
const ts = () => firebase.firestore.FieldValue.serverTimestamp()
const inc = n => firebase.firestore.FieldValue.increment(n)
const Timestamp = firebase.firestore.Timestamp

const WORDS = Array.from({ length: 30 }, (_, i) => `W${i}`)
const CARD = [...WORDS.slice(0, 12), 'FREE', ...WORDS.slice(12, 24)]
const STARTED_MS = 1_700_000_000_000

let env

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-bingo-rules',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => { await env.cleanup() })

const USERS = { uA: 'alice', uB: 'bob', uC: 'carol', uM: 'mallory' }

async function seed(extra = async () => {}) {
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore()
    for (const [uid, nickname] of Object.entries(USERS)) {
      await db.doc(`userNicks/${uid}`).set({ nickname })
      await db.doc(`users/${nickname}`).set({ nickname, uid, totalWins: 3 })
    }
    await db.doc('users/oldtimer').set({ nickname: 'oldtimer', totalWins: 7 }) // legacy, no uid
    await db.doc('rooms/ROOM1').set({
      code: 'ROOM1', words: WORDS, status: 'waiting', createdBy: 'alice', winner: null,
      wordsLocked: false, gameMode: 'classic', winCondition: 'line', markingMode: 'party',
    })
    for (const nick of ['alice', 'bob']) {
      await db.doc(`rooms/ROOM1/players/${nick}`).set({ nickname: nick, card: [], marked: [], hasWon: false })
    }
    await extra(db)
  })
}

const as = uid => env.authenticatedContext(uid).firestore()
const guest = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore()
const anon = () => env.unauthenticatedContext().firestore()

// Room in a running round, both players dealt
async function playing(db) {
  await db.doc('rooms/ROOM1').update({ status: 'playing', startedAt: Timestamp.fromMillis(STARTED_MS) })
  for (const nick of ['alice', 'bob']) {
    await db.doc(`rooms/ROOM1/players/${nick}`).update({ card: CARD, marked: Array(25).fill(false) })
  }
}
// Round over, bob won (room updated, his hasWon not yet set)
async function bobWon(db) {
  await playing(db)
  await db.doc('rooms/ROOM1').update({ status: 'ended', winner: 'bob' })
}

function winBatch(db, { nick = 'bob', winId = `ROOM1_${STARTED_MS}`, totalWins = inc(1), hasWon = true, withWin = true } = {}) {
  const b = db.batch()
  if (hasWon) b.update(db.doc(`rooms/ROOM1/players/${nick}`), { hasWon: true })
  b.set(db.doc(`users/${nick}`), { totalWins, lastWinRoom: 'ROOM1' }, { merge: true })
  if (withWin) b.set(db.doc(`wins/${winId}`), { nickname: nick, roomCode: 'ROOM1', wonAt: ts() })
  return b.commit()
}

// ── users / userNicks ──────────────────────────────────────────
describe('users and userNicks', () => {
  beforeEach(() => seed())

  function claim(db, uid, nickname) {
    const b = db.batch()
    b.set(db.doc(`userNicks/${uid}`), { nickname })
    b.set(db.doc(`users/${nickname}`), { nickname, uid, lastSeen: ts() }, { merge: true })
    return b.commit()
  }

  test('a new account claims a free nickname (Google or guest)', async () => {
    await assertSucceeds(claim(as('uN'), 'uN', 'newbie'))
    await assertSucceeds(claim(guest('g1'), 'g1', 'guesty'))
  })
  test('refreshing your own claim (lastSeen) works', async () => {
    await assertSucceeds(claim(as('uA'), 'uA', 'alice'))
  })
  test('changing your nickname to a free one works', async () => {
    await assertSucceeds(claim(as('uA'), 'uA', 'alice2'))
  })
  test('a legacy nickname without uid can be claimed', async () => {
    await assertSucceeds(claim(as('uN'), 'uN', 'oldtimer'))
  })
  test("claiming someone else's nickname is denied", async () => {
    await assertFails(claim(as('uM'), 'uM', 'alice'))
  })
  test('pointing userNicks at a nickname you do not own is denied', async () => {
    await assertFails(as('uM').doc('userNicks/uM').set({ nickname: 'alice' }))
    await assertFails(as('uM').doc('userNicks/uA').set({ nickname: 'mallory' }))
  })
  test('an unauthenticated client cannot claim', async () => {
    await assertFails(anon().doc('userNicks/x').set({ nickname: 'x' }))
  })
  test('owner updates theme, achievements, blocked users', async () => {
    const db = as('uA')
    await assertSucceeds(db.doc('users/alice').set({ selectedTheme: 'forest' }, { merge: true }))
    await assertSucceeds(db.doc('users/alice').set(
      { achievements: firebase.firestore.FieldValue.arrayUnion('first_win') }, { merge: true }))
    await assertSucceeds(db.doc('users/alice').set(
      { blockedUsers: firebase.firestore.FieldValue.arrayUnion('mallory') }, { merge: true }))
  })
  test("writing another user's doc is denied", async () => {
    await assertFails(as('uM').doc('users/alice').set({ selectedTheme: 'forest' }, { merge: true }))
  })
  test('setting totalWins directly is denied', async () => {
    await assertFails(as('uA').doc('users/alice').set({ totalWins: 99 }, { merge: true }))
    await assertFails(as('uA').doc('users/alice').set({ totalWins: inc(1), lastWinRoom: 'ROOM1' }, { merge: true }))
  })
  test('a new user doc cannot start with wins', async () => {
    const db = as('uN')
    const b = db.batch()
    b.set(db.doc('userNicks/uN'), { nickname: 'newbie' })
    b.set(db.doc('users/newbie'), { nickname: 'newbie', uid: 'uN', totalWins: 50 })
    await assertFails(b.commit())
  })
  test('entitlements and legacy purchasedThemes are server-only', async () => {
    await assertFails(as('uA').doc('users/alice').set({ entitlements: ['themes_all'] }, { merge: true }))
    await assertFails(as('uA').doc('users/alice').set({ purchasedThemes: ['sunset'] }, { merge: true }))
  })
  test('anyone can read profiles', async () => {
    await assertSucceeds(anon().doc('users/alice').get())
  })
})

// ── rooms ──────────────────────────────────────────────────────
describe('rooms', () => {
  beforeEach(() => seed())

  const newRoom = (createdBy, extra = {}) => ({
    code: 'ROOM2', words: WORDS, status: 'waiting', createdBy, winner: null, wordsLocked: false,
    gameMode: 'classic', winCondition: 'line', markingMode: 'party', createdAt: ts(), ...extra,
  })

  test('create a room as yourself', async () => {
    await assertSucceeds(as('uC').doc('rooms/ROOM2').set(newRoom('carol')))
  })
  test('create a room for someone else, or already playing/won, is denied', async () => {
    await assertFails(as('uC').doc('rooms/ROOM2').set(newRoom('alice')))
    await assertFails(as('uC').doc('rooms/ROOM2').set(newRoom('carol', { status: 'playing' })))
    await assertFails(as('uC').doc('rooms/ROOM2').set(newRoom('carol', { winner: 'carol' })))
    await assertFails(anon().doc('rooms/ROOM2').set(newRoom('carol')))
  })
  test('host edits words and starts the round', async () => {
    const db = as('uA')
    await assertSucceeds(db.doc('rooms/ROOM1').update({ words: WORDS.slice(0, 26) }))
    await assertSucceeds(db.doc('rooms/ROOM1').update({ status: 'playing', startedAt: ts() }))
  })
  test('starting with a made-up startedAt is denied', async () => {
    await assertFails(as('uA').doc('rooms/ROOM1').update({ status: 'playing', startedAt: Timestamp.fromMillis(5) }))
  })
  test('a player or outsider cannot edit words, settings or start', async () => {
    for (const uid of ['uB', 'uC']) {
      const db = as(uid)
      await assertFails(db.doc('rooms/ROOM1').update({ words: ['x'] }))
      await assertFails(db.doc('rooms/ROOM1').update({ winCondition: 'blackout' }))
      await assertFails(db.doc('rooms/ROOM1').update({ status: 'playing', startedAt: ts() }))
      await assertFails(db.doc('rooms/ROOM1').update({ createdBy: 'bob' }))
    }
  })
  test('the host cannot change createdBy or code', async () => {
    await assertFails(as('uA').doc('rooms/ROOM1').update({ createdBy: 'bob' }))
    await assertFails(as('uA').doc('rooms/ROOM1').update({ code: 'X' }))
  })
  test('words are fixed while a round runs', async () => {
    await seed(playing)
    await assertFails(as('uA').doc('rooms/ROOM1').update({ words: WORDS.slice(0, 26) }))
  })
  test('a dealt player claims the win for themselves (transaction)', async () => {
    await seed(playing)
    const db = as('uB')
    await assertSucceeds(db.runTransaction(async tx => {
      const snap = await tx.get(db.doc('rooms/ROOM1'))
      if (snap.data().winner) throw new Error('taken')
      tx.update(db.doc('rooms/ROOM1'), { status: 'ended', winner: 'bob' })
    }))
  })
  test('claiming the win for someone else, without a card, twice, or by the host for a friend is denied', async () => {
    await seed(playing)
    await assertFails(as('uB').doc('rooms/ROOM1').update({ status: 'ended', winner: 'alice' }))
    await assertFails(as('uC').doc('rooms/ROOM1').update({ status: 'ended', winner: 'carol' }))
    await assertFails(as('uA').doc('rooms/ROOM1').update({ status: 'ended', winner: 'bob' }))
    await assertSucceeds(as('uA').doc('rooms/ROOM1').update({ status: 'ended', winner: 'alice' }))
    await assertFails(as('uB').doc('rooms/ROOM1').update({ status: 'ended', winner: 'bob' }))
  })
  test('claiming the win while waiting is denied', async () => {
    await assertFails(as('uB').doc('rooms/ROOM1').update({ status: 'ended', winner: 'bob' }))
  })
  test('host plays again (reset); players cannot', async () => {
    await seed(bobWon)
    await assertFails(as('uB').doc('rooms/ROOM1').update({ status: 'waiting', winner: null, wordsLocked: true, calledWords: [] }))
    await assertSucceeds(as('uA').doc('rooms/ROOM1').update({ words: WORDS }))
    await assertSucceeds(as('uA').doc('rooms/ROOM1').update({ status: 'waiting', winner: null, wordsLocked: true, calledWords: [] }))
  })
  test('rooms cannot be deleted', async () => {
    await assertFails(as('uA').doc('rooms/ROOM1').delete())
  })
})

// ── players ────────────────────────────────────────────────────
describe('players', () => {
  beforeEach(() => seed())

  const empty = nick => ({ nickname: nick, card: [], marked: [], hasWon: false, joinedAt: ts() })

  test('join as yourself (also as a guest)', async () => {
    await assertSucceeds(as('uC').doc('rooms/ROOM1/players/carol').set(empty('carol')))
    const g = guest('g1')
    const b = g.batch()
    b.set(g.doc('userNicks/g1'), { nickname: 'guesty' })
    b.set(g.doc('users/guesty'), { nickname: 'guesty', uid: 'g1' })
    await b.commit()
    await assertSucceeds(g.doc('rooms/ROOM1/players/guesty').set(empty('guesty')))
  })
  test('join as someone else, with a card, or as a winner is denied', async () => {
    await assertFails(as('uC').doc('rooms/ROOM1/players/mallory').set(empty('mallory')))
    await assertFails(as('uC').doc('rooms/ROOM1/players/carol').set({ ...empty('carol'), card: CARD }))
    await assertFails(as('uC').doc('rooms/ROOM1/players/carol').set({ ...empty('carol'), hasWon: true }))
    await assertFails(as('uC').doc('rooms/NOPE/players/carol').set(empty('carol')))
  })
  test('deal your own card from the room words while playing', async () => {
    await seed(async db => { await db.doc('rooms/ROOM1').update({ status: 'playing', startedAt: Timestamp.fromMillis(STARTED_MS) }) })
    const marked = Array(25).fill(false); marked[12] = true
    await assertSucceeds(as('uB').doc('rooms/ROOM1/players/bob').update({ card: CARD, marked }))
  })
  test('a card with foreign words, wrong size, while waiting, or a re-deal is denied', async () => {
    const bad = [...CARD]; bad[0] = 'EASY WIN'
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ card: CARD })) // waiting
    await seed(async db => { await db.doc('rooms/ROOM1').update({ status: 'playing', startedAt: Timestamp.fromMillis(STARTED_MS) }) })
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ card: bad }))
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ card: CARD.slice(0, 24) }))
    await seed(playing)
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ card: [...CARD].reverse() }))
  })
  test("honour mode: mark your own tiles, not someone else's", async () => {
    await seed(playing)
    const m = Array(25).fill(false); m[0] = true
    await assertSucceeds(as('uB').doc('rooms/ROOM1/players/bob').update({ marked: m }))
    await assertFails(as('uB').doc('rooms/ROOM1/players/alice').update({ marked: m }))
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ marked: [true] }))
  })
  test('hasWon only for the room winner', async () => {
    await seed(playing)
    await assertFails(as('uB').doc('rooms/ROOM1/players/bob').update({ hasWon: true }))
    await seed(bobWon)
    await assertSucceeds(as('uB').doc('rooms/ROOM1/players/bob').update({ hasWon: true }))
    await assertFails(as('uA').doc('rooms/ROOM1/players/alice').update({ hasWon: true }))
  })
  test('host clears every card between rounds; others cannot', async () => {
    await seed(bobWon)
    const clear = { card: [], marked: [], hasWon: false }
    await assertFails(as('uB').doc('rooms/ROOM1/players/alice').update(clear))
    await assertSucceeds(as('uA').doc('rooms/ROOM1/players/bob').update(clear))
    await assertSucceeds(as('uA').doc('rooms/ROOM1/players/alice').update(clear))
  })
  test('leave yourself or be removed by the host; nobody else', async () => {
    await assertFails(as('uC').doc('rooms/ROOM1/players/bob').delete())
    await assertSucceeds(as('uB').doc('rooms/ROOM1/players/bob').delete())
    await seed()
    await assertSucceeds(as('uA').doc('rooms/ROOM1/players/bob').delete())
  })
})

// ── wins and totalWins ─────────────────────────────────────────
describe('wins and totalWins', () => {
  test('the winner records the win once: hasWon + totalWins + wins doc', async () => {
    await seed(bobWon)
    await assertSucceeds(winBatch(as('uB')))
    let total
    await env.withSecurityRulesDisabled(async ctx => { total = (await ctx.firestore().doc('users/bob').get()).data().totalWins })
    if (total !== 4) throw new Error(`totalWins should be 4, got ${total}`)
    // Second attempt: hasWon is already true
    await assertFails(winBatch(as('uB'), { hasWon: false }))
    await assertFails(winBatch(as('uB'), { hasWon: false, withWin: false }))
  })
  test('a solo win (no wins doc) still counts once', async () => {
    await seed(bobWon)
    await assertSucceeds(winBatch(as('uB'), { withWin: false }))
  })
  test('a non-winner cannot record a win', async () => {
    await seed(bobWon)
    await assertFails(winBatch(as('uA'), { nick: 'alice' }))
    await assertFails(as('uA').doc(`wins/ROOM1_${STARTED_MS}`).set({ nickname: 'alice', roomCode: 'ROOM1', wonAt: ts() }))
  })
  test('a win doc for someone else, with a random ID, a fake time, or without hasWon is denied', async () => {
    await seed(bobWon)
    const db = as('uB')
    await assertFails(db.collection('wins').add({ nickname: 'bob', roomCode: 'ROOM1', wonAt: ts() }))
    await assertFails(winBatch(db, { winId: 'ROOM1_1' }))
    await assertFails(db.doc(`wins/ROOM1_${STARTED_MS}`).set({ nickname: 'bob', roomCode: 'ROOM1', wonAt: ts() }))
    const b = db.batch()
    b.update(db.doc('rooms/ROOM1/players/bob'), { hasWon: true })
    b.set(db.doc(`wins/ROOM1_${STARTED_MS}`), { nickname: 'bob', roomCode: 'ROOM1', wonAt: Timestamp.fromMillis(1) })
    await assertFails(b.commit())
    const c = db.batch()
    c.update(db.doc('rooms/ROOM1/players/bob'), { hasWon: true })
    c.set(db.doc(`wins/ROOM1_${STARTED_MS}`), { nickname: 'alice', roomCode: 'ROOM1', wonAt: ts() })
    await assertFails(c.commit())
  })
  test('totalWins cannot jump by more than one', async () => {
    await seed(bobWon)
    await assertFails(winBatch(as('uB'), { totalWins: inc(5) }))
  })
  test('no wins while the round is still running', async () => {
    await seed(playing)
    await assertFails(winBatch(as('uB')))
  })
  test('wins cannot be edited or deleted; anyone can read them', async () => {
    await seed(bobWon)
    await assertSucceeds(winBatch(as('uB')))
    await assertFails(as('uB').doc(`wins/ROOM1_${STARTED_MS}`).set({ nickname: 'bob', roomCode: 'ROOM1', wonAt: ts() }))
    await assertFails(as('uB').doc(`wins/ROOM1_${STARTED_MS}`).delete())
    await assertSucceeds(anon().collection('wins').get())
  })
})

// ── chat, reactions, reports ───────────────────────────────────
describe('messages, reactions, reports', () => {
  beforeEach(() => seed())

  test('a player sends chat and reactions as themselves', async () => {
    const db = as('uB')
    await assertSucceeds(db.collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: 'hi', sentAt: ts() }))
    await assertSucceeds(db.collection('rooms/ROOM1/reactions').add({ nickname: 'bob', emoji: '\u{1F525}', sentAt: ts() }))
  })
  test('impersonation, outsiders, long or empty texts, extra fields are denied', async () => {
    await assertFails(as('uB').collection('rooms/ROOM1/messages').add({ nickname: 'alice', text: 'hi', sentAt: ts() }))
    await assertFails(as('uC').collection('rooms/ROOM1/messages').add({ nickname: 'carol', text: 'hi', sentAt: ts() }))
    await assertFails(as('uB').collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: 'x'.repeat(501), sentAt: ts() }))
    await assertFails(as('uB').collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: '', sentAt: ts() }))
    await assertFails(as('uB').collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: 'hi', sentAt: ts(), admin: true }))
    await assertFails(as('uC').collection('rooms/ROOM1/reactions').add({ nickname: 'carol', emoji: 'x', sentAt: ts() }))
    await assertFails(as('uB').collection('rooms/ROOM1/reactions').add({ nickname: 'alice', emoji: 'x', sentAt: ts() }))
    await assertFails(anon().collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: 'hi', sentAt: ts() }))
  })
  test('messages cannot be edited or deleted', async () => {
    const ref = await as('uB').collection('rooms/ROOM1/messages').add({ nickname: 'bob', text: 'hi', sentAt: ts() })
    await assertFails(as('uB').doc(ref.path).update({ text: 'edited' }))
    await assertFails(as('uA').doc(ref.path).delete())
  })
  test('report a message as yourself; reports are not readable', async () => {
    const report = { reportedBy: 'carol', roomCode: 'ROOM1', messageId: 'm1', offenderNickname: 'mallory', text: 'rude', reportedAt: ts() }
    await assertSucceeds(as('uC').collection('reports').add(report))
    await assertFails(as('uC').collection('reports').add({ ...report, reportedBy: 'alice' }))
    await assertFails(as('uC').collection('reports').get())
  })
  test('purchases are server-only', async () => {
    await assertFails(as('uA').doc('purchases/x').get())
    await assertFails(as('uA').doc('purchases/x').set({ uids: ['uA'] }))
  })
})

// ── party mode calls (regression) ──────────────────────────────
describe('calls', () => {
  beforeEach(() => seed(playing))

  const call = (by, word) => ({ word, calledBy: by, calledAt: ts(), status: 'open', votes: {}, rejectedBy: [] })

  test('call a word on your card; not one off it, not as someone else', async () => {
    await assertSucceeds(as('uB').doc('rooms/ROOM1/calls/w0').set(call('bob', 'W0')))
    await assertFails(as('uB').doc('rooms/ROOM1/calls/w29').set(call('bob', 'W29')))
    await assertFails(as('uB').doc('rooms/ROOM1/calls/w1').set(call('alice', 'W1')))
    await assertFails(as('uC').doc('rooms/ROOM1/calls/w2').set(call('carol', 'W2')))
  })
  test('object, vote, host ruling', async () => {
    await as('uB').doc('rooms/ROOM1/calls/w0').set(call('bob', 'W0'))
    await assertFails(as('uB').doc('rooms/ROOM1/calls/w0').update({ status: 'disputed', disputedBy: 'bob', disputedAt: ts(), votes: { bob: false } }))
    await assertSucceeds(as('uA').doc('rooms/ROOM1/calls/w0').update({ status: 'disputed', disputedBy: 'alice', disputedAt: ts(), votes: { alice: false } }))
    await assertSucceeds(as('uB').doc('rooms/ROOM1/calls/w0').update(new firebase.firestore.FieldPath('votes', 'bob'), true))
    await assertFails(as('uB').doc('rooms/ROOM1/calls/w0').update(new firebase.firestore.FieldPath('votes', 'alice'), true))
    await assertFails(as('uB').doc('rooms/ROOM1/calls/w0').update({ status: 'confirmed', resolvedBy: 'bob' }))
    await assertSucceeds(as('uA').doc('rooms/ROOM1/calls/w0').update({ status: 'confirmed', resolvedBy: 'alice' }))
  })
  test('caller withdraws an open call; the host clears calls; others cannot delete', async () => {
    await as('uB').doc('rooms/ROOM1/calls/w0').set(call('bob', 'W0'))
    await as('uB').doc('rooms/ROOM1/calls/w1').set(call('bob', 'W1'))
    await assertFails(as('uC').doc('rooms/ROOM1/calls/w0').delete())
    await assertSucceeds(as('uB').doc('rooms/ROOM1/calls/w0').delete())
    await assertSucceeds(as('uA').doc('rooms/ROOM1/calls/w1').delete())
  })
})
