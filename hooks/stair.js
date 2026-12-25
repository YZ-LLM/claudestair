import { isUpTo, sortRungs } from './catalog.js'

// excluded: [{ line, upTo }]. With upTo, a newer version of the line is welcome.
const isExcluded = (rung, excluded) => (excluded ?? []).some(x => x.line === rung.line && (!x.upTo || isUpTo(rung.name, x.upTo)))

// The steps that the settings allow, cheapest first. Settings that rule out everything are ignored.
export function stairFor(steps, { lowest, highest, excluded } = {}) {
  const pricesOf = line => steps.filter(x => x.line === line).map(x => x.price)
  const [low, high] = [pricesOf(lowest), pricesOf(highest)]
  const allowed = sortRungs(steps.filter(x => !isExcluded(x, excluded)
    && (!low.length || x.price >= Math.min(...low))
    && (!high.length || x.price <= Math.max(...high))))
  return allowed.length ? allowed : sortRungs(steps)
}

// Spreads the difficulty levels evenly over the lines. If the line has a cheaper older version, that one
// does the work that needs little thinking. If the step is not allowed, the next higher one is taken,
// or the highest allowed one.
export function rungFor({ level, effort }, levelCount, { lines, steps }, setting) {
  const all = sortRungs(lines)
  const newest = all[Math.round((level - 1) * (all.length - 1) / (levelCount - 1))]
  const target = ['low', 'medium'].includes(effort) ? sortRungs(steps.filter(x => x.line === newest.line))[0] : newest
  const allowed = stairFor(steps, setting)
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
