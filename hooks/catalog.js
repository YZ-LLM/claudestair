// Learns which models exist, so that no model name has to be written in this plugin.
// A "line" is a family of models. A "rung" is a step of the stair: a line that this account can use.

const MODELS_URL = 'https://api.anthropic.com/v1/models?limit=1000'
const PRICES_URL = 'https://platform.claude.com/docs/en/about-claude/pricing.md'
const DAY_MS = 24 * 60 * 60 * 1000

// "Claude Name 1.2" -> "name 1.2"
const shortName = displayName => displayName.replace(/^claude\s+/i, '').toLowerCase()

export function parseModels(json) {
  return (JSON.parse(json).data ?? [])
    .filter(m => m.line && m.lifecycle !== 'retired')
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .map(m => ({ id: m.id, line: m.line.toLowerCase(), name: shortName(m.display_name) }))
}

// Reads rows such as "| Claude Name 1.2 | $1 / MTok | ... | $5 / MTok |".
export function parsePrices(markdown) {
  const rows = new Map()
  for (const row of markdown.split('\n')) {
    const name = /^\|\s*Claude ([a-z]+ \d+(?:\.\d+)?)([^|]*)\|/i.exec(row)
    const prices = [...row.matchAll(/\$(\d+(?:\.\d+)?)/g)]
    if (!name || prices.length < 2 || rows.has(name[1].toLowerCase())) continue
    rows.set(name[1].toLowerCase(), { price: Number(prices.at(-1)[1]), isOpen: !/retired|limited/i.test(name[2]) })
  }
  return rows
}

async function readModels($) {
  try {
    const auth = await $.session.authorize()
    if (!auth) return []
    const headers = { 'anthropic-version': '2026-10-21', ...(auth.kind === 'bearer' ? { 'anthropic-beta': 'oauth-2025-04-20' } : {}) }
    const reply = await $.http.fetch(MODELS_URL, { auth: auth.handle, headers, timeoutMs: 10000 })
    return reply.ok ? parseModels(reply.text) : []
  } catch {
    return []
  }
}

async function readPrices($) {
  try {
    const reply = await $.http.fetch(PRICES_URL, { timeoutMs: 10000 })
    return reply.ok ? parsePrices(reply.text) : new Map()
  } catch {
    return new Map()
  }
}

async function spent($) {
  return (await $.session.usage()).cost?.usd ?? 0
}

// "claude-name-1-2-20300101" -> "name 1.2"
export function nameOf(id, models) {
  const plain = id.replace(/-20\d{6}$/, '')
  const known = models.find(m => m.id.replace(/-20\d{6}$/, '') === plain)
  return known?.name ?? plain.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/-(\d+)$/, ' $1')
}

// Asks for a one-word answer. This shows that the account may use the model, which version
// answers and, if the price list is missing, what it costs.
async function probe($, model, models, prices) {
  try {
    const before = await spent($)
    const reply = await $.model.complete({ model, prompt: 'Reply with OK.', effort: 'low', maxTokens: 100, timeoutMs: 20000 })
    const u = reply.usage
    if (!reply.model || !u?.output_tokens) return null
    const name = nameOf(reply.model, models)
    // Output has always cost five times as much as input, so this gives the output price.
    const units = u.input_tokens + 1.25 * u.cache_creation_input_tokens + 0.1 * u.cache_read_input_tokens + 5 * u.output_tokens
    const price = prices.get(name)?.price ?? (await spent($) - before) / units * 5e6
    return { model, name, price }
  } catch {
    return null
  }
}

// The name of a line runs its newest model. A Claude Code too old to know the line gets the full id.
async function probeLine($, line, models, prices) {
  const newest = models.find(m => m.line === line).id
  for (const model of [line, newest]) {
    const rung = await probe($, model, models, prices)
    // A name that Claude Code does not know may be answered by some other model.
    if (rung?.name.split(' ')[0] === line) return { line, ...rung }
  }
  return null
}

const versionOf = name => (/(\d+(?:\.\d+)?)$/.exec(name)?.[1] ?? '0').split('.').map(Number)
export function isUpTo(name, limit) {
  const [a, b] = [versionOf(name), versionOf(limit)]
  return a[0] < b[0] || (a[0] === b[0] && (a[1] ?? 0) <= (b[1] ?? 0))
}

// Older versions that are cheaper than every newer one of their line. The others are never worth
// choosing: a newer version does the same work at least as well for the same price or less.
export function cheaperOlder(newest, models, prices) {
  const older = models
    .filter(m => m.line === newest.line && !isUpTo(newest.name, m.name) && prices.has(m.name))
    .sort((a, b) => (isUpTo(a.name, b.name) ? 1 : -1))
  const found = []
  let lowest = newest.price
  for (const m of older) {
    const { price } = prices.get(m.name)
    if (price >= lowest) continue
    lowest = price
    found.push(m)
  }
  return found
}

// Cheapest first. Two lines at one price are the same step.
export const sortRungs = rungs => [...rungs]
  .sort((a, b) => a.price - b.price)
  .filter((r, i, all) => i === 0 || r.price > all[i - 1].price)

export const isStale = (catalog, now) => !catalog || now - catalog.checkedAt > DAY_MS

// Returns the old catalog if nothing new could be learned, and null if nothing is known at all.
// models: every version of the lines that this account can use. lines: the newest one of each line.
// steps: the lines and cheaper older versions. rungs: the steps that differ in price.
export async function learnModels($, old) {
  const now = await $.clock.now()
  const prices = await readPrices($)
  // An API key pays for every model alike.
  const isPlan = (await $.session.authorize().catch(() => null))?.kind === 'bearer'
  let models = await readModels($)
  if (!models.length) {
    models = [...prices].filter(([, p]) => p.isOpen).map(([name]) => ({ id: `claude-${name.replace(/[ .]/g, '-')}`, line: name.split(' ')[0], name }))
  }
  if (!models.length) return old
  const seen = [(await $.session.version()).version, ...models.map(m => m.id)].join(' ')
  const known = old?.seen === seen ? old.lines : []
  const lines = [...known]
  // The most that a listed line costs that this account cannot use.
  let missing = 0
  const older = old?.seen === seen ? old.steps.filter(s => !known.some(x => x.model === s.model)) : []
  for (const line of new Set(models.map(m => m.line))) {
    if (known.some(x => x.line === line)) continue
    const rung = await probeLine($, line, models, prices)
    if (!rung) {
      missing = Math.max(missing, prices.get(models.find(m => m.line === line).name)?.price ?? 0)
      continue
    }
    lines.push(rung)
    for (const m of cheaperOlder(rung, models, prices)) {
      const step = await probe($, m.id, models, prices)
      if (step?.name === m.name) older.push({ line, ...step })
    }
  }
  if (!lines.length) return old
  lines.sort((a, b) => a.price - b.price)
  const steps = [...lines, ...older]
  return { models: models.filter(m => lines.some(x => x.line === m.line)), lines, steps, rungs: sortRungs(steps), seen, isPlan, isTopMissing: missing > lines.at(-1).price, checkedAt: now }
}
