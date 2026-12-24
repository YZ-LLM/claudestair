// Finds the models and effort levels that a prompt names. The model names come from the catalog.
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const EFFORT_NAMES = {
  low: 'low', düşük: 'low', medium: 'medium', orta: 'medium', high: 'high', yüksek: 'high', xhigh: 'xhigh', max: 'max', maksimum: 'max',
}
const EFFORT_PATTERN = Object.keys(EFFORT_NAMES).join('|')
const END = "(?![\\p{L}\\p{N}-])"
// Next to a requested model "effort: high" counts too. On its own it may be a line of code.
const EFFORT_NEAR_MODEL = new RegExp(`(?<![\\p{L}\\p{N}])(?:(${EFFORT_PATTERN}) +(?:efor|effort)|(?:efor|effort)\\p{L}* *[:=]? *(${EFFORT_PATTERN})${END})`, 'iu')
const EFFORT_ALONE = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:with|at|use|using) (${EFFORT_PATTERN}) effort|(${EFFORT_PATTERN}) efor(?:la|da| ile))(?!\\p{L})`, 'iu')
// "don't use X" and "X kullanma" name a model without asking for it.
const UNWANTED_BEFORE = /(?:(?:don['’]?t|do not|never) (?:use|ask|pick)|without|not|except|instead of|rather than|avoid)\s+(?:the\s+)?(?:claude[ -])?$/iu
const UNWANTED_AFTER = /^\s*(?:\p{L}+\s+)?(?:kullanma|sorma|olmasın|değil|hariç|olmadan|yerine)(?!\p{L})/iu

// Model names can also be ordinary words, and they appear in code.
// Only these forms are taken as a request at once. The classifier judges every other mention.
// "write a <name>" means a thing, and "claude-<name>-1-2" inside a sentence is a value in code.
const THING_BEFORE = /(?:(?<!\p{L})(?:an?|bir)\s+(?:\p{L}+\s+)?|claude-)$/iu
const NAME_ALONE_BEFORE = /(?:^|\n)\s*(?:claude[ -])?$/iu
const NAME_ALONE_AFTER = /^\s*(?:$|[:,.!\n])/u
const ASK_BEFORE = /(?<!\p{L})(?:ask|let)\s+(?:claude[ -])?$/iu
const USE_BEFORE = /(?:^|[\n.!,;:]\s*)(?:please\s+)?use\s+(?:claude[ -])?$/iu
const USE_AFTER = /^\s*(?:$|[:,.!\n]|(?:to|at|for this|for it|here|now)(?!\p{L}))/iu
const ASK_AFTER = /^\s*(?:modeli(?:ne)?\s+)?(?:y?[ea]\s+)?(?:sor|sorar mısın|sormak|soralım|sorsana|kullan(?=\s*(?:$|[.,:!\n]))|(?:yap|çöz|cevapla|yanıtla|bak|düşün|incele|yaz)s[ıiuü]n|ile (?:yap|çöz|cevapla|yanıtla|incele|düzelt|yaz))(?!\p{L})/iu

export const linesOf = catalog => [...new Set((catalog?.models ?? []).map(m => m.line))]

// Matches "name", "name 1.2", "claude-name-1-2 max" and Turkish suffixes such as "name'e".
const namePattern = lines => new RegExp(
  `(?<![\\p{L}\\p{N}])(${lines.join('|')})(?:[ -]?(\\d{1,2}(?:[.-]\\d{1,2})?)(?![\\d.,]*\\d))?(?:['’]?\\p{L}{1,3}(?![\\p{L}\\p{N}]))?(?:[ ,]+(?:ile +)?(${EFFORT_PATTERN})${END})?`, 'giu')

// Whether the prompt may contain a rule about which models to use. The classifier then looks for one.
export function mayHaveRule(prompt, catalog) {
  return prompt.length < 1000 && new RegExp(`(?<![\\p{L}\\p{N}])(?:model|${linesOf(catalog).join('|')})`, 'iu').test(prompt)
}

function isRequest(before, after) {
  return (NAME_ALONE_BEFORE.test(before) && NAME_ALONE_AFTER.test(after))
    || ASK_BEFORE.test(before)
    || (USE_BEFORE.test(before) && USE_AFTER.test(after))
    || ASK_AFTER.test(after)
}

const effortIn = (pattern, text) => {
  const m = pattern.exec(text)
  return m ? EFFORT_NAMES[(m[1] ?? m[2]).toLowerCase()] : undefined
}

// Names inside code and pasted text do not count.
// certain: the wording asks for the model. Otherwise it may be only a topic.
export function findNames(prompt, catalog) {
  const text = prompt
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<pasted_content[\s\S]*?<\/pasted_content[^>]*>/g, ' ')
  const effort = effortIn(EFFORT_ALONE, text)
  const lines = linesOf(catalog)
  if (!lines.length) return { models: [], effort }
  const found = new Map()
  for (const m of text.matchAll(namePattern(lines))) {
    const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length)
    if (UNWANTED_AFTER.test(after) || UNWANTED_BEFORE.test(before)) continue
    const line = m[1].toLowerCase()
    const version = m[2]?.replace('-', '.')
    const model = catalog.models.find(x => version && x.name === `${line} ${version}`)?.id ?? catalog.lines.find(x => x.line === line).model
    const own = EFFORT_NAMES[m[3]?.toLowerCase()]
    const certain = Boolean(own) || isRequest(before, after)
    if (!certain && THING_BEFORE.test(before)) continue
    const previous = found.get(line)
    // If a model is named twice, the more specific mention wins.
    found.set(line, {
      line,
      model: !version && previous ? previous.model : model,
      effort: own ?? previous?.effort,
      certain: certain || Boolean(previous?.certain),
    })
  }
  const near = effortIn(EFFORT_NEAR_MODEL, text)
  return { models: [...found.values()].map(x => ({ ...x, effort: x.effort ?? near })), effort }
}
