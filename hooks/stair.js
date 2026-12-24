import { sortRungs } from './catalog.js'

const versionOf = name => (/(\d+(?:\.\d+)?)$/.exec(name)?.[1] ?? '0').split('.').map(Number)
const isUpTo = (name, limit) => {
  const [a, b] = [versionOf(name), versionOf(limit)]
  return a[0] < b[0] || (a[0] === b[0] && (a[1] ?? 0) <= (b[1] ?? 0))
}

// excluded: [{ line, upTo }]. With upTo, a newer version of the line is welcome.
const isExcluded = (rung, excluded) => (excluded ?? []).some(x => x.line === rung.line && (!x.upTo || isUpTo(rung.name, x.upTo)))

// The steps that the settings allow, cheapest first. Settings that rule out everything are ignored.
export function stairFor(lines, { lowest, highest, excluded } = {}) {
  const priceOf = line => lines.find(x => x.line === line)?.price
  const steps = sortRungs(lines.filter(x => !isExcluded(x, excluded) && !(x.price < priceOf(lowest)) && !(x.price > priceOf(highest))))
  return steps.length ? steps : sortRungs(lines)
}

// Spreads the difficulty levels evenly over all steps. If the step is not allowed, the next higher one is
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
  if (kind === 'allow' && !names.length) return { excluded: [], lowest: null, highest: null, pinned: null }
  if (!models.length) return null
  if (kind === 'always') return models.length === 1 ? { pinned: { model: models[0].line }, off: false } : null
  if (kind === 'lowest') return { lowest: models[0].line }
  if (kind === 'highest') return { highest: models[0].line }
  // Only the lines known today are ruled out, so a line that appears later may still be used.
  if (kind === 'only') return { excluded: lines.filter(x => !isNamed(x.line)).map(x => ({ line: x.line })), lowest: null, highest: null, pinned: null }
  const others = (active.excluded ?? []).filter(x => !isNamed(x.line))
  if (kind === 'allow') return { excluded: others }
  if (kind !== 'not') return null
  const ruledOut = models.map(m => {
    const upTo = m.version ? `${m.line} ${m.version}` : newer ? lines.find(x => x.line === m.line).name : undefined
    return { line: m.line, ...(upTo ? { upTo } : {}) }
  })
  return { excluded: [...others, ...ruledOut], ...(isNamed(active.pinned?.model) ? { pinned: null } : {}) }
}
