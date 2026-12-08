// Runs against the Firestore emulator: npm run test:functions (from the repo root).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { verifyAndGrant, playPublisher, MAX_ACCOUNTS_PER_PURCHASE } from '../purchases.js'

initializeApp({ projectId: 'demo-bingo-functions' })
const db = getFirestore()
const TOKEN = 'play-token-abcdefghijklmnop'

function fakePublisher(purchase) {
  const calls = { acknowledged: 0 }
  return {
    calls,
    getProductPurchase: async (productId, token) => {
      if (token !== TOKEN || productId !== 'themes_all') {
        const e = new Error('Unknown purchase token'); e.code = 'not-found'; throw e
      }
      return purchase
    },
    acknowledge: async () => { calls.acknowledged++ },
  }
}

async function clear() {
  for (const c of ['users', 'userNicks', 'purchases']) {
    const snap = await db.collection(c).get()
    await Promise.all(snap.docs.map(d => d.ref.delete()))
  }
}

async function user(uid, nickname) {
  await db.doc(`userNicks/${uid}`).set({ nickname })
  await db.doc(`users/${nickname}`).set({ nickname, uid, totalWins: 1 })
}

beforeEach(async () => {
  await clear()
  await user('uA', 'alice')
})

const run = (publisher, extra = {}) =>
  verifyAndGrant({ db, publisher, uid: 'uA', productId: 'themes_all', purchaseToken: TOKEN, ...extra })

test('a completed purchase is acknowledged and granted', async () => {
  const pub = fakePublisher({ purchaseState: 0, acknowledgementState: 0, orderId: 'GPA.1' })
  const res = await run(pub)
  assert.deepEqual(res.entitlements, ['themes_all'])
  assert.equal(pub.calls.acknowledged, 1)
  const user = (await db.doc('users/alice').get()).data()
  assert.deepEqual(user.entitlements, ['themes_all'])
  assert.equal(user.totalWins, 1)
})

test('an acknowledged purchase is granted without acknowledging again (restore)', async () => {
  const pub = fakePublisher({ purchaseState: 0, acknowledgementState: 1 })
  await run(pub)
  await run(pub)
  assert.equal(pub.calls.acknowledged, 0)
})

test('pending and cancelled purchases are not granted', async () => {
  await assert.rejects(run(fakePublisher({ purchaseState: 2 })), { code: 'failed-precondition' })
  await assert.rejects(run(fakePublisher({ purchaseState: 1 })), { code: 'failed-precondition' })
  assert.equal((await db.doc('users/alice').get()).get('entitlements'), undefined)
})

test('unknown tokens and products are rejected', async () => {
  const pub = fakePublisher({ purchaseState: 0, acknowledgementState: 1 })
  await assert.rejects(run(pub, { purchaseToken: 'someone-elses-token-xyz' }), { code: 'not-found' })
  await assert.rejects(run(pub, { productId: 'theme_free_money' }), { code: 'invalid-argument' })
  await assert.rejects(run(pub, { uid: undefined }), { code: 'unauthenticated' })
})

test('a nickname owned by another account is rejected', async () => {
  await db.doc('userNicks/uM').set({ nickname: 'alice' })
  const pub = fakePublisher({ purchaseState: 0, acknowledgementState: 1 })
  await assert.rejects(run(pub, { uid: 'uM' }), { code: 'permission-denied' })
})

test('one purchase unlocks at most a few accounts', async () => {
  const pub = fakePublisher({ purchaseState: 0, acknowledgementState: 1 })
  for (let i = 0; i < MAX_ACCOUNTS_PER_PURCHASE; i++) {
    await user(`u${i}`, `nick${i}`)
    await run(pub, { uid: `u${i}` })
  }
  await user('uX', 'extra')
  await assert.rejects(run(pub, { uid: 'uX' }), { code: 'permission-denied' })
  await run(pub, { uid: 'u0' }) // an account already bound keeps working
})

test('the Play API client calls the documented endpoints', async () => {
  const seen = []
  const fakeFetch = async (url, opts) => {
    seen.push([opts.method, url, opts.headers.Authorization])
    return { ok: true, status: 200, text: async () => (opts.method === 'GET' ? '{"purchaseState":0}' : '') }
  }
  const api = playPublisher(async () => 'tok', fakeFetch)
  assert.deepEqual(await api.getProductPurchase('themes_all', 'a/b'), { purchaseState: 0 })
  await api.acknowledge('themes_all', 'a/b')
  const base = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.adziusmaster.meetingbingo/purchases/products/themes_all/tokens/a%2Fb'
  assert.deepEqual(seen, [['GET', base, 'Bearer tok'], ['POST', `${base}:acknowledge`, 'Bearer tok']])
  const notFound = playPublisher(async () => 'tok', async () => ({ ok: false, status: 410 }))
  await assert.rejects(notFound.getProductPurchase('themes_all', 'x'), { code: 'not-found' })
})
