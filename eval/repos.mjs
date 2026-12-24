import assert from 'node:assert/strict'

// Small projects. The model edits the files, then `test` runs on the result. The model never sees `test`.
export const REPOS = [
  {
    name: 'rename',
    prompt: 'Rename the function getUsr to getUser everywhere in this project.',
    files: {
      'users.mjs': "const users = new Map([[1, { id: 1, name: 'Ada' }]])\nexport function getUsr(id) {\n  return users.get(id) ?? null\n}\n",
      'greet.mjs': "import { getUsr } from './users.mjs'\nexport const greet = id => `Hello ${getUsr(id)?.name ?? 'stranger'}`\n",
      'index.mjs': "export { getUsr } from './users.mjs'\nexport { greet } from './greet.mjs'\n",
    },
    async test(load) {
      const m = await load('index.mjs')
      assert.equal(m.getUser(1).name, 'Ada')
      assert.equal(m.getUsr, undefined)
      assert.equal(m.greet(1), 'Hello Ada')
    },
  },
  {
    name: 'pagination',
    prompt: 'Add pagination to listProducts in api.mjs: it should accept page and pageSize in the query (defaults 1 and 20, pageSize at most 100) and return { items, page, pageSize, total, totalPages }. Follow the way the other endpoint validates its query. The search filter must keep working.',
    files: {
      'validate.mjs': "export class BadRequest extends Error {}\nexport function positiveInt(value, name, fallback) {\n  if (value === undefined) return fallback\n  const n = Number(value)\n  if (!Number.isInteger(n) || n < 1) throw new BadRequest(`${name} must be a positive integer`)\n  return n\n}\n",
      'store.mjs': "export const products = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, name: i % 2 ? `Chair ${i + 1}` : `Table ${i + 1}` }))\nexport const orders = Array.from({ length: 7 }, (_, i) => ({ id: i + 1 }))\n",
      'api.mjs': "import { products, orders } from './store.mjs'\nimport { BadRequest, positiveInt } from './validate.mjs'\n\nexport function listOrders(query) {\n  const limit = positiveInt(query.limit, 'limit', 5)\n  if (limit > 50) throw new BadRequest('limit must be at most 50')\n  return { items: orders.slice(0, limit) }\n}\n\nexport function listProducts(query) {\n  const search = (query.search ?? '').toLowerCase()\n  return { items: products.filter(p => p.name.toLowerCase().includes(search)) }\n}\n",
    },
    async test(load) {
      const { listProducts, listOrders } = await load('api.mjs')
      const { BadRequest } = await load('validate.mjs')
      const a = listProducts({})
      assert.deepEqual([a.items.length, a.page, a.pageSize, a.total, a.totalPages], [20, 1, 20, 45, 3])
      const b = listProducts({ page: '3', pageSize: '20' })
      assert.deepEqual([b.items.length, b.items[0].id], [5, 41])
      const c = listProducts({ search: 'chair', pageSize: '10', page: '3' })
      assert.deepEqual([c.items.length, c.total, c.totalPages], [2, 22, 3])
      assert.equal(listProducts({ page: '9' }).items.length, 0)
      for (const q of [{ page: '0' }, { page: 'x' }, { pageSize: '101' }, { pageSize: '-1' }]) assert.throws(() => listProducts(q), BadRequest)
      assert.equal(listOrders({}).items.length, 5)
    },
  },
  {
    name: 'coupon',
    prompt: 'When a customer uses a percentage coupon, the lines on the invoice sometimes do not add up to the total, off by one cent. Fix it. The discount on the total is the correct one.',
    files: {
      'money.mjs': "export const roundCents = n => Math.round(n)\n",
      'invoice.mjs': "import { roundCents } from './money.mjs'\n\n// Prices are integer cents. lines: [{ name, cents }]\nexport function invoice(lines, percent) {\n  const subtotal = lines.reduce((s, l) => s + l.cents, 0)\n  const discount = roundCents(subtotal * percent / 100)\n  const items = lines.map(l => ({ name: l.name, cents: l.cents - roundCents(l.cents * percent / 100) }))\n  return { items, discount, total: subtotal - discount }\n}\n",
    },
    async test(load) {
      const { invoice } = await load('invoice.mjs')
      for (const [cents, pct] of [[[333, 333, 334], 10], [[5, 5, 5, 5], 10], [[1, 1, 1], 50], [[999, 1, 250], 33], [[100], 15], [[], 10], [[0, 0, 7], 25], [[105, 105, 105], 50]]) {
        const r = invoice(cents.map((c, i) => ({ name: 'n' + i, cents: c })), pct)
        const sub = cents.reduce((a, b) => a + b, 0)
        assert.equal(r.discount, Math.round(sub * pct / 100))
        assert.equal(r.total, sub - r.discount)
        assert.equal(r.items.reduce((a, l) => a + l.cents, 0), r.total)
        r.items.forEach((l, i) => {
          assert.equal(l.name, 'n' + i)
          assert.ok(Number.isInteger(l.cents) && l.cents >= 0 && l.cents <= cents[i])
          assert.ok(Math.abs(l.cents - cents[i] * (1 - pct / 100)) <= 1.0001)
        })
      }
    },
  },
  {
    name: 'timezone',
    prompt: 'Some orders show up on the wrong day in the daily report, but only for some shops. Find out why and fix it.',
    files: {
      'shops.mjs': "export const shops = {\n  ist: { name: 'Istanbul', timeZone: 'Europe/Istanbul' },\n  nyc: { name: 'New York', timeZone: 'America/New_York' },\n  lon: { name: 'London', timeZone: 'Europe/London' },\n}\n",
      'dates.mjs': "// Returns the day of an order as YYYY-MM-DD.\nexport function dayOf(iso) {\n  return new Date(iso).toISOString().slice(0, 10)\n}\n\nexport function isWeekend(iso) {\n  const d = new Date(iso).getUTCDay()\n  return d === 0 || d === 6\n}\n",
      'report.mjs': "import { shops } from './shops.mjs'\nimport { dayOf, isWeekend } from './dates.mjs'\n\n// orders: [{ shop, at, cents }], at is a UTC ISO string\nexport function dailyReport(orders) {\n  const rows = {}\n  for (const o of orders) {\n    const key = `${shops[o.shop].name} ${dayOf(o.at)}`\n    rows[key] ??= { count: 0, cents: 0, weekend: isWeekend(o.at) }\n    rows[key].count++\n    rows[key].cents += o.cents\n  }\n  return rows\n}\n",
    },
    async test(load) {
      const { dailyReport } = await load('report.mjs')
      const r = dailyReport([
        { shop: 'ist', at: '2026-12-18T22:30:00Z', cents: 1 },
        { shop: 'nyc', at: '2026-12-19T03:00:00Z', cents: 2 },
        { shop: 'lon', at: '2026-07-03T23:30:00Z', cents: 3 },
        { shop: 'lon', at: '2026-12-18T23:30:00Z', cents: 4 },
        { shop: 'nyc', at: '2026-12-18T20:00:00Z', cents: 5 },
      ])
      assert.deepEqual(r, {
        'Istanbul 2026-12-19': { count: 1, cents: 1, weekend: true },
        'New York 2026-12-18': { count: 2, cents: 7, weekend: false },
        'London 2026-07-04': { count: 1, cents: 3, weekend: true },
        'London 2026-12-18': { count: 1, cents: 4, weekend: false },
      })
    },
  },
  {
    name: 'balance',
    prompt: 'Account balances are sometimes wrong when the system is busy. We cannot reproduce it. Find the cause and fix it. Transfers between different accounts must still run at the same time.',
    files: {
      'db.mjs': "const rows = new Map()\nconst wait = () => new Promise(r => setTimeout(r, 2))\nexport const db = {\n  async read(id) { await wait(); return rows.get(id) ?? 0 },\n  async write(id, value) { await wait(); rows.set(id, value) },\n}\n",
      'lock.mjs': "const tails = new Map()\n\n// Runs fn while holding the lock for key.\nexport async function withLock(key, fn) {\n  const previous = tails.get(key)\n  if (previous) await previous\n  const run = fn()\n  tails.set(key, run.catch(() => {}))\n  return run\n}\n",
      'bank.mjs': "import { db } from './db.mjs'\nimport { withLock } from './lock.mjs'\n\nexport const balance = id => db.read(id)\n\nexport function deposit(id, amount) {\n  return withLock(id, async () => db.write(id, (await db.read(id)) + amount))\n}\n\nexport function transfer(from, to, amount) {\n  return withLock(from, async () => {\n    const a = await db.read(from)\n    if (a < amount) throw new Error('insufficient funds')\n    await db.write(from, a - amount)\n    await db.write(to, (await db.read(to)) + amount)\n  })\n}\n",
    },
    async test(load) {
      const { balance, deposit, transfer } = await load('bank.mjs')
      await Promise.all(Array.from({ length: 30 }, () => deposit('a', 10)))
      assert.equal(await balance('a'), 300)
      await deposit('b', 300)
      await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? transfer('a', 'b', 7) : transfer('b', 'a', 3))).concat(Array.from({ length: 10 }, () => deposit('b', 1))))
      assert.deepEqual([await balance('a'), await balance('b')], [260, 350])
      await assert.rejects(transfer('a', 'b', 1e6), /insufficient/)
      await transfer('a', 'a', 10)
      assert.equal(await balance('a'), 260)
      const pairs = Array.from({ length: 40 }, (_, i) => ['x' + i, 'y' + i])
      await Promise.all(pairs.map(([x]) => deposit(x, 5)))
      const t = Date.now()
      await Promise.all(pairs.map(([x, y]) => transfer(x, y, 5)))
      assert.ok(Date.now() - t < 250, 'independent transfers must run in parallel')
      for (const [x, y] of pairs) assert.deepEqual([await balance(x), await balance(y)], [0, 5])
    },
  },
  {
    name: 'leak',
    prompt: 'The server runs out of memory after about two days. Find the causes and fix them without changing what callers see.',
    files: {
      'bus.mjs': "import { EventEmitter } from 'node:events'\nexport const bus = new EventEmitter()\nbus.setMaxListeners(0)\n",
      'cache.mjs': "// Caches values for ttl milliseconds.\nexport function createCache(ttl, now = Date.now) {\n  const entries = new Map()\n  return {\n    get(key) {\n      const e = entries.get(key)\n      if (!e || now() - e.at > ttl) return undefined\n      return e.value\n    },\n    set(key, value) { entries.set(key, { value, at: now() }) },\n    get size() { return entries.size },\n  }\n}\n",
      'session.mjs': "import { bus } from './bus.mjs'\n\nexport const open = new Set()\n\nexport function openSession(user, send) {\n  const onNews = text => send(`${user}: ${text}`)\n  bus.on('news', onNews)\n  const session = {\n    user,\n    close() { open.delete(session) },\n  }\n  open.add(session)\n  return session\n}\n",
      'server.mjs': "import { bus } from './bus.mjs'\nimport { createCache } from './cache.mjs'\nimport { openSession } from './session.mjs'\n\nexport function createServer({ load, now }) {\n  const cache = createCache(1000, now)\n  return {\n    cache,\n    async page(url) {\n      let html = cache.get(url)\n      if (html === undefined) {\n        html = await load(url)\n        cache.set(url, html)\n      }\n      return html\n    },\n    connect: openSession,\n    publish(text) { bus.emit('news', text) },\n  }\n}\n",
    },
    async test(load) {
      const { createServer } = await load('server.mjs')
      const { bus } = await load('bus.mjs')
      let t = 0, loads = 0
      const s = createServer({ now: () => t, load: async u => { loads++; return 'page ' + u } })
      for (let i = 0; i < 5000; i++) { t += 10; await s.page('/p?id=' + i) }
      assert.ok(s.cache.size <= 1000, 'expired entries must go, size ' + s.cache.size)
      loads = 0
      t += 5000
      await s.page('/a'); await s.page('/a')
      assert.equal(loads, 1)
      t += 1001
      assert.equal(await s.page('/a'), 'page /a')
      assert.equal(loads, 2)
      const got = []
      const one = s.connect('ada', m => got.push(m))
      for (let i = 0; i < 100; i++) s.connect('u' + i, () => {}).close()
      assert.equal(bus.listenerCount('news'), 1)
      s.publish('hi')
      one.close(); one.close()
      s.publish('again')
      assert.deepEqual(got, ['ada: hi'])
    },
  },
]
