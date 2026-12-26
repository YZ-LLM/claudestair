import { findNames, linesOf } from './names.js'
import { changeFor } from './stair.js'

// Settings can be written as plain sentences, in English or in Turkish.
const THIS_CHAT = /(?<!\p{L})(?:(?:in |for |during )?this (?:chat|session|conversation)|bu (?:sohbet|konuşma|oturum|chat)\p{L}*(?: (?:için|boyunca))?|burada)(?!\p{L})/iu
// "in this chat, always use X" is one sentence.
const OPENING_COMMA = new RegExp(`^(${THIS_CHAT.source}|from now on|bundan sonra),`, 'iu')
const NAME_EN = '(?:claude ?stairs?|(?:the )?(?:effort )?(?:ladder|stairs?))'
// Accepts common typos of "merdiven" too.
const NAME_TR = '(?:claude ?stair\\p{L}*(?:[\'’]\\p{L}+)?|(?:efor )?mer(?:div|vid|idv|dvi)\\p{L}*)'
const TURN_OFF = new RegExp(`^(?:(?:turn off|switch off|disable|stop|pause|don['’]?t (?:use|run)|do not (?:use|run)) ${NAME_EN}|(?:turn|switch) ${NAME_EN} off|${NAME_TR} (?:çalıştırma|kullanma|kapat|kapalı olsun|durdur|çalışmasın|devre dışı bırak))$`, 'iu')
const TURN_ON = new RegExp(`^(?:(?:turn on|switch on|enable|start|resume|use|run) ${NAME_EN}|(?:turn|switch) ${NAME_EN} (?:back )?on|${NAME_TR} (?:yeniden |tekrar )?(?:çalıştır|kullan|aç|açık olsun|başlat|çalışsın))$`, 'iu')
const ALWAYS = /(?<!\p{L})(?:always|from now on|her zaman|hep|sürekli|daima|yalnızca|sadece|artık|bundan sonra)(?!\p{L})/iu
const LOWEST = /(?<!\p{L})(?:(?:the )?(?:lowest|minimum|smallest|cheapest)|at least|en (?:düşük|az|küçük|alt))(?!\p{L})/iu
const HIGHEST = /(?<!\p{L})(?:(?:the )?(?:highest|maximum|largest|top)|at most|en (?:yüksek|çok|fazla|büyük|üst)|maksimum)(?!\p{L})/iu
const COMMAND = /^(?:please )?(?:always |only |from now on,? )?(?:use|pick|choose|select|set|make|keep)(?!\p{L})|(?:^|\s)(?:kullan|seç|olsun|yap|ayarla|çalış|çalışsın|cevaplasın|yanıtlasın|yapsın)$/iu
// A setting has no other words in it. "always use X in tests" is work, not a setting.
const KNOWN_WORDS = /(?<!\p{L})(?:claude|\d+(?:[.-]\d+)?|low|medium|high|xhigh|max|please|only|the|as|to|be|is|at|with|in|for|all|every|chats?|sessions?|conversations?|efor\p{L}*|effort|model(?:i|in|ini|e|le)?|olarak|sohbet(?:lerde|te)|tüm|bütün|cevap|soruları)(?!\p{L})/giu

function isOnlySetting(sentence, lines) {
  const names = new RegExp(`(?<!\\p{L})(?:${lines.join('|')})(?:['’]?(?:[ydnt]?[aeıiuü]n?|l[ae]))?(?!\\p{L})`, 'giu')
  return [names, ALWAYS, LOWEST, HIGHEST, COMMAND, KNOWN_WORDS].reduce((s, r) => s.replace(r, ' ').trim(), sentence).replace(/[\s'’:·-]+/g, '') === ''
}

const ONLY = /(?<!\p{L})(?:only|sadece|yalnızca)(?!\p{L})/iu

function parse(sentence, catalog) {
  const chat = THIS_CHAT.test(sentence)
  const c = sentence.replace(THIS_CHAT, ' ').replace(/(?<!\p{L})lütfen(?!\p{L})/iu, ' ').replace(/\s+/g, ' ').trim()
  const scope = chat ? 'chat' : 'global'
  if (TURN_OFF.test(c)) return { scope, change: { off: true } }
  if (TURN_ON.test(c)) return { scope, change: { off: false, pinned: null } }
  // Anything that is not purely an instruction about models is an ordinary prompt.
  if (!COMMAND.test(c)) return null
  const lines = linesOf(catalog)
  if (!lines.length || !isOnlySetting(c, lines)) return null
  const { models } = findNames(c, catalog)
  if (models.length !== 1) return null
  const [m] = models
  if (LOWEST.test(c)) return { scope, change: changeFor({ kind: 'lowest', names: [m.line] }, catalog.lines, {}) }
  if (HIGHEST.test(c)) return { scope, change: changeFor({ kind: 'highest', names: [m.line] }, catalog.lines, {}) }
  // Models that appear later may join, unlike with "always".
  if (ONLY.test(c) && m.model === m.line && !m.effort) return { scope, change: changeFor({ kind: 'only', names: [m.line] }, catalog.lines, {}) }
  if (chat || ALWAYS.test(c)) return { scope, change: { pinned: { model: m.model, effort: m.effort }, off: false } }
  return null
}

// Splits the setting sentences off the start of a prompt. rest: the work that is left.
// Later sentences do not count: they may be quoted text that the user wants to work on.
export function extractSettings(prompt, catalog) {
  const settings = []
  let rest = prompt.trimStart().replace(OPENING_COMMA, '$1')
  for (;;) {
    // The dot in a version number does not end a sentence.
    const part = /^(?:[^.!;,\n]|\.(?=\d))+(?:[.!;,\s]+|$)/.exec(rest)?.[0]
    const setting = part && part.length < 200 && parse(part.replace(/[.!;,\s]+$/, '').trim(), catalog)
    if (!setting) break
    settings.push(setting)
    rest = rest.slice(part.length)
  }
  return { settings, rest: settings.length ? rest : prompt }
}

// If a new limit contradicts the old one, the new one wins.
export function apply(setting, change, active, lines) {
  const merged = { ...setting, ...change }
  const rank = line => lines.find(x => x.line === line)?.price
  if (change.lowest && active.highest && rank(change.lowest) > rank(active.highest)) merged.highest = change.lowest
  if (change.highest && active.lowest && rank(change.highest) < rank(active.lowest)) merged.lowest = change.highest
  return merged
}

export function describe({ scope, change }, texts) {
  const where = scope === 'chat' ? texts.thisChat : texts.allChats
  if (change.off) return where(texts.off)
  if (change.pinned) return where(texts.always(change.pinned.model.replace(/^claude-/, '') + (change.pinned.effort ? ' ' + change.pinned.effort : '')))
  if (change.excluded) {
    const names = change.excluded.map(x => x.upTo ? texts.untilNewer(x.upTo) : x.line).join(', ')
    return where(names ? texts.excluded(names) : texts.allAllowed)
  }
  if (change.lowest) return where(texts.lowest(change.lowest))
  if (change.highest) return where(texts.highest(change.highest))
  return where(texts.on)
}
