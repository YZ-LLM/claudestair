import { MODELS, findNames } from './classify.js'

// Settings can be written as plain sentences, in English or in Turkish.
const THIS_CHAT = /(?<!\p{L})(?:(?:in |for |during )?this (?:chat|session|conversation)|bu (?:sohbet|konuşma|oturum|chat)\p{L}*(?: (?:için|boyunca))?|burada)(?!\p{L})/iu
// "in this chat, always use opus" is one sentence.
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
// A setting has no other words in it. "always use sonnet in tests" is work, not a setting.
const KNOWN_WORDS = /(?<!\p{L})(?:(?:claude|haiku|sonnet|opus|fable)(?:['’]?(?:[ydnt]?[aeıiuü]n?|l[ae]))?|\d+(?:[.-]\d+)?|low|medium|high|xhigh|max|please|only|the|as|to|be|is|at|with|in|for|all|every|chats?|sessions?|conversations?|efor\p{L}*|effort|model(?:i|in|ini|e|le)?|olarak|sohbet(?:lerde|te)|tüm|bütün|cevap|soruları)(?!\p{L})/giu

const isOnlySetting = c => [ALWAYS, LOWEST, HIGHEST, COMMAND, KNOWN_WORDS].reduce((s, r) => s.replace(r, ' ').trim(), c).replace(/[\s'’:·-]+/g, '') === ''

function parse(sentence) {
  const chat = THIS_CHAT.test(sentence)
  const c = sentence.replace(THIS_CHAT, ' ').replace(/(?<!\p{L})lütfen(?!\p{L})/iu, ' ').replace(/\s+/g, ' ').trim()
  const scope = chat ? 'chat' : 'global'
  if (TURN_OFF.test(c)) return { scope, change: { off: true } }
  if (TURN_ON.test(c)) return { scope, change: { off: false, pinned: null } }
  // Anything that is not purely an instruction about models is an ordinary prompt.
  if (!COMMAND.test(c) || !isOnlySetting(c)) return null
  const { models } = findNames(c)
  if (models.length !== 1) return null
  const [m] = models
  const family = MODELS.find(x => m.model.includes(x))
  if (LOWEST.test(c)) return { scope, change: { lowest: family } }
  if (HIGHEST.test(c)) return { scope, change: { highest: family } }
  if (chat || ALWAYS.test(c)) return { scope, change: { pinned: { model: m.model, effort: m.effort }, off: false } }
  return null
}

// Splits the setting sentences off the start of a prompt. rest: the work that is left.
// Later sentences do not count: they may be quoted text that the user wants to work on.
export function extractSettings(prompt) {
  const settings = []
  let rest = prompt.trimStart().replace(OPENING_COMMA, '$1')
  for (;;) {
    // The dot in a version number does not end a sentence.
    const part = /^(?:[^.!;,\n]|\.(?=\d))+(?:[.!;,\s]+|$)/.exec(rest)?.[0]
    const setting = part && part.length < 200 && parse(part.replace(/[.!;,\s]+$/, '').trim())
    if (!setting) break
    settings.push(setting)
    rest = rest.slice(part.length)
  }
  return { settings, rest: settings.length ? rest : prompt }
}

// If a new limit contradicts the old one, the new one wins.
export function apply(setting, change, active) {
  const merged = { ...setting, ...change }
  const rank = x => MODELS.indexOf(x)
  if (change.lowest && rank(change.lowest) > rank(active.highest)) merged.highest = change.lowest
  if (change.highest && rank(change.highest) < rank(active.lowest)) merged.lowest = change.highest
  return merged
}

export function describe({ scope, change }) {
  const where = scope === 'chat' ? 'in this chat' : 'in all chats'
  if (change.off) return `routing is off ${where}`
  if (change.pinned) return `always ${change.pinned.model}${change.pinned.effort ? ' ' + change.pinned.effort : ''} ${where}`
  if (change.lowest) return `lowest model is ${change.lowest} ${where}`
  if (change.highest) return `highest model is ${change.highest} ${where}`
  return `routing is on ${where}`
}
