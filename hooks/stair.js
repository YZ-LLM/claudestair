import { isUpTo, sortRungs } from './catalog.js'

// excluded: [{ line, upTo }]. With upTo, a newer version of the line is welcome.
const isExcluded = (rung, excluded) => (excluded ?? []).some(x => x.line === rung.line && (!x.upTo || isUpTo(rung.name, x.upTo)))

const smallest = lines => sortRungs(lines)[0].line
const strongest = lines => sortRungs(lines).at(-1).line

// Some plans do not include the strongest line and bill it to paid credits. No official way tells whether this
// is so. On a subscription it is therefore chosen only if the user picked it in the menu before or allowed it.
// The agreement also covers a stronger line that appears later. Returns the line that waits, or null.
export function needsPermission({ lines, isPlan, isTopMissing }, { isTrusted, excluded = [] }) {
  const top = strongest(lines)
  if (!isPlan || isTopMissing || isTrusted || lines.length < 2 || excluded.some(x => x.line === top)) return null
  return sortRungs(lines).at(-1)
}

// The smallest line only checks the prompts. It answers one only if the user named or allowed it.
export const neverChosen = ({ lines, isSmallestMissing }, { isSmallestAllowed }) => (isSmallestAllowed || isSmallestMissing || lines.length < 2 ? null : smallest(lines))

export const isStrongest = (model, lines) => model.toLowerCase().includes(strongest(lines))

// The steps that the settings allow, cheapest first. Settings that rule out everything are ignored,
// but the line in "never" stays out even then.
export function stairFor(lines, { lowest, highest, excluded, never } = {}) {
  const priceOf = line => lines.find(x => x.line === line)?.price
  const candidates = lines.filter(x => x.line !== never)
  const allowed = sortRungs(candidates.filter(x => !isExcluded(x, excluded) && !(x.price < priceOf(lowest)) && !(x.price > priceOf(highest))))
  return allowed.length ? allowed : sortRungs(candidates)
}

// Guesses for one prompt: how many requests it takes and how many tokens the model writes.
const WORK = { low: [1, 800], medium: [4, 3000], high: [12, 10000], xhigh: [25, 25000], max: [40, 50000] }

// What a prompt takes from the limit, in the price of one input token. Reading the chat from the cache
// costs 0.025, writing it to the cache 1.25 and output 5. These ratios were measured on subscriptions.
function useOf(step, effort, context, cached) {
  const [requests, output] = WORK[effort]
  return step.price * (1.25 * Math.max(0, context - cached) + 0.025 * context * requests + 5 * output)
}

// A model that has not seen the chat yet must first read all of it, and that can use more of the limit than
// the smaller model saves. So a stronger model that already knows the chat is kept if that uses less.
// The strongest line is never kept for this reason, because plans limit it separately.
export function leastUse(target, effort, lines, setting, { context, cachedFor }) {
  const top = Math.max(...lines.map(x => x.price))
  const use = x => useOf(x, effort, context, cachedFor(x.name))
  return stairFor(lines, setting)
    .filter(x => x.price > target.price && x.price < top)
    .reduce((best, x) => (use(x) < use(best) ? x : best), target)
}

// Spreads the difficulty levels evenly over all lines. If the step is not allowed, the next higher one is
// taken, or the highest allowed one.
export function rungFor(level, levelCount, lines, setting) {
  const all = sortRungs(lines)
  const target = all[Math.round((level - 1) * (all.length - 1) / (levelCount - 1))]
  const allowed = stairFor(lines, setting)
  return allowed.find(x => x.price >= target.price) ?? allowed.at(-1)
}

// A rule about models as the classifier reports it: { kind, names, newer, scope }.
// Returns the setting it changes, or null if it makes no sense.
export function changeFor({ kind, names, newer }, lines, active) {
  const known = new RegExp(`^(?:claude[ -])?(${lines.map(x => x.line).join('|')})(?:[ -]?(\\d+(?:[.-]\\d+)?))?$`, 'i')
  const models = names.map(n => known.exec(n.trim())).filter(Boolean).map(m => ({ line: m[1].toLowerCase(), version: m[2]?.replace('-', '.') }))
  const isNamed = line => models.some(m => m.line === line)
  const agreed = { ...(isNamed(strongest(lines)) ? { isTrusted: true } : {}), ...(isNamed(smallest(lines)) ? { isSmallestAllowed: true } : {}) }
  if (kind === 'allow' && !names.length) return { excluded: [], lowest: null, highest: null, pinned: null, isTrusted: true, isSmallestAllowed: true }
  if (!models.length) return null
  if (kind === 'always') return models.length === 1 ? { pinned: { model: models[0].line }, off: false } : null
  if (kind === 'lowest') return { lowest: models[0].line, ...(models[0].line === smallest(lines) ? { isSmallestAllowed: true } : {}) }
  if (kind === 'highest') return { highest: models[0].line, ...agreed }
  // Only the lines known today are ruled out, so a line that appears later may still be used.
  if (kind === 'only') return { excluded: lines.filter(x => !isNamed(x.line)).map(x => ({ line: x.line })), lowest: null, highest: null, pinned: null, ...agreed }
  const others = (active.excluded ?? []).filter(x => !isNamed(x.line))
  if (kind === 'allow') return { excluded: others, ...agreed }
  if (kind !== 'not') return null
  const ruledOut = models.map(m => {
    const upTo = m.version ? `${m.line} ${m.version}` : newer ? lines.find(x => x.line === m.line).name : undefined
    return { line: m.line, ...(upTo ? { upTo } : {}) }
  })
  return { excluded: [...others, ...ruledOut], ...(isNamed(active.pinned?.model) ? { pinned: null } : {}) }
}
