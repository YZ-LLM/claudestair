import { apply, describe, extractSettings } from './settings.js'
import { textsFor } from './texts.js'
import { isStale, learnModels, nameOf } from './catalog.js'
import { instructions, parse, request, rungFor, schema } from './classify.js'
import { findNames } from './names.js'

const TIMEOUT_MS = 8000
const ASKS_IDENTITY = /modelsin|(?:hangi|ne|kaç|which|what)\s+(?:\p{L}+\s+)?(?:model|sürüm|version)|(?:sen kimsin|who are you)/iu

// Prompts the user wrote. Messages of other sessions, schedules and channels are not among them.
const TYPED = new Set([undefined, 'composer', 'bridge', 'sdk', 'unclassified'])
const isTypedPrompt = e => TYPED.has(e.origin?.kind) && !/^\s*<(?:cross-session-message|task-notification|system-reminder)/.test(e.text)

// Choices for prompts whose turn has not started yet. null: the session's own model.
const pending = new Map()
let lastChoice = null
// The choice of the running turn.
let turnChoice = null
// What is known about the models, and the running attempt to learn it.
let catalog = null
let learning = null

async function learn($) {
  try {
    catalog = await learnModels($, catalog)
    if (catalog) await $.store.set('catalog', catalog)
  } catch {
    // The next prompt tries again.
  } finally {
    learning = null
  }
}

// Waits only the first time. Later the known models are used while a fresh look runs beside.
async function readCatalog($) {
  catalog ??= (await $.store.get('catalog')) ?? null
  if (isStale(catalog, await $.clock.now())) learning ??= learn($)
  if (!catalog) await learning
  return catalog
}

async function classify($, e, text, options) {
  const messages = await $.session.messages()
  const answer = await $.model.complete({
    model: catalog.rungs[0].model,
    system: instructions(options),
    prompt: request(text, messages, lastChoice, e.attachments?.length ?? 0),
    schema: schema(options.named),
    effort: 'low',
    maxTokens: 300,
    timeoutMs: TIMEOUT_MS,
  })
  return answer.isAnswered ? parse(answer.text) : null
}

// A pinned model may have been retired since. Then the prompt is routed as usual.
const isUsable = pinned => Boolean(pinned) && [...catalog.lines.map(x => x.model), ...catalog.models.map(m => m.id)].includes(pinned.model)

// What the user clearly names is final. The classifier judges unclear mentions and fills in what is missing.
async function choose($, e, text, setting, isTyped, language) {
  const names = isTyped ? findNames(text, catalog) : { models: [] }
  const certain = names.models.filter(x => x.certain)
  let wanted = certain.length === 1 ? certain[0] : null
  const unclear = wanted ? [] : certain.length ? certain : names.models
  const pinned = isUsable(setting.pinned) ? { ...setting.pinned, effort: names.effort ?? setting.pinned.effort } : null
  let choice = null
  if (!(wanted ?? (unclear.length ? null : pinned))?.effort) {
    try {
      choice = await classify($, e, text, { named: unclear.map(x => x.model), language, isTyped })
    } catch {
      // The classifier could not be reached. The prompt must go through anyway.
    }
  }
  const spoken = isTyped && choice?.language ? choice.language : language
  wanted ??= unclear.find(x => x.model === choice?.requested) ?? null
  const fixed = wanted ?? pinned
  const texts = textsFor(spoken)
  let result = null
  if (fixed) {
    result = {
      model: fixed.model,
      effort: fixed.effort ?? names.effort ?? choice?.effort,
      reason: wanted ? texts.asked : texts.pinned,
      isNamed: Boolean(wanted),
    }
  } else if (choice) {
    result = { model: rungFor(choice.level, catalog.rungs, setting).model, effort: names.effort ?? choice.effort, reason: choice.reason }
  }
  if (result) result.level = choice?.level
  return { choice: result, language: spoken }
}

function line({ model, effort, reason }, texts) {
  const name = catalog.lines.find(x => x.model === model)?.name ?? nameOf(model, catalog.models)
  return { name, row: `${name} · ${effort ?? texts.sessionEffort} · ${reason}` }
}

const defaults = { off: false, pinned: null, lowest: undefined, highest: undefined }

// Settings of this chat override the global ones.
async function readSettings($) {
  const id = await $.session.id()
  const global = (await $.store.get('global')) ?? {}
  const chat = (await $.store.get('chat:' + id)) ?? {}
  return { id, global, chat, active: { ...defaults, ...global, ...chat } }
}

async function writeSettings($, { scope, change }) {
  const { id, global, chat, active } = await readSettings($)
  if (scope === 'chat') {
    await $.store.set('chat:' + id, apply(chat, change, active, catalog?.rungs ?? []))
    return
  }
  await $.store.set('global', apply(global, change, { ...defaults, ...global }, catalog?.rungs ?? []))
  // The latest instruction wins, so the same setting of this chat is cleared.
  const rest = Object.fromEntries(Object.entries(chat).filter(([k]) => !(k in change)))
  await $.store.set('chat:' + id, rest)
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'claudestair',
      description: 'Turn routing on or off, reset its settings, or show its status',
      argumentHint: '[on|off|reset]',
    })
    // Not awaited: the session must not wait for this.
    void readCatalog($).catch(() => {})
    return next(e)
  })

  on('command.run', { command: 'claudestair' }, async ($, e) => {
    await readCatalog($)
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') await writeSettings($, { scope: 'global', change: { off: true } })
    if (arg === 'on') await writeSettings($, { scope: 'global', change: { off: false } })
    if (arg === 'reset') {
      await $.store.set('global', {})
      await $.store.set('chat:' + (await $.session.id()), {})
    }
    const { active } = await readSettings($)
    const texts = textsFor(await $.store.get('language'))
    const last = lastChoice && catalog ? line(lastChoice, texts).row : null
    return {
      text: texts.status({ off: active.off, lowest: active.lowest ?? catalog?.rungs[0].line, highest: active.highest ?? catalog?.rungs.at(-1).line, pinned: active.pinned?.model, last }),
      isTextDisplayOnly: true,
    }
  })

  on('prompt.submit', async ($, e, next) => {
    // A background notification is not new work; it continues with the previous choice.
    if (e.origin?.kind === 'task-notification') return next(e)
    if (e.command) {
      pending.set(e.text, null)
      return next(e)
    }
    const isTyped = isTypedPrompt(e)
    await readCatalog($)
    const known = (await $.store.get('language')) ?? null
    let language = known
    const { settings, rest } = isTyped ? extractSettings(e.text, catalog) : { settings: [], rest: e.text }
    for (const s of settings) await writeSettings($, s)
    let event = e
    if (settings.length) {
      // A setting sentence is either Turkish or English.
      language = /(?<!\p{L})(?:sohbet|kullan|çalış|kapat|aç(?!\p{L})|seç|olsun|yap)/iu.test(e.text) ? 'Turkish' : (language ?? 'English')
      const texts = textsFor(language)
      const summary = settings.map(s => describe(s, texts)).join(', ')
      $.ui.log(`${texts.setting}: ${summary}`)
      const note = rest
        ? 'Do not act on that part of the message; do the rest.'
        : 'Confirm it in one short sentence in the language of the user. Do not use tools.'
      event = { ...e, context: [...(e.context ?? []), `The claudestair plugin already applied this model routing setting: ${summary}. ${note}`] }
      if (!rest) {
        pending.set(e.text, catalog ? { model: catalog.rungs[0].model, effort: 'low', reason: texts.confirmed } : null)
        return next(event)
      }
    }
    const { active } = await readSettings($)
    if (active.off) {
      pending.set(e.text, null)
      return next(event)
    }
    if (!catalog) {
      pending.set(e.text, null)
      $.ui.log(textsFor(language).failed)
      return next(event)
    }
    const chosen = await choose($, e, rest, active, isTyped, language)
    const { choice } = chosen
    if (chosen.language && chosen.language !== known) await $.store.set('language', chosen.language)
    const texts = textsFor(chosen.language)
    pending.set(e.text, choice)
    if (choice) {
      const { name, row } = line(choice, texts)
      choice.name = name
      choice.answeredBy = texts.answeredBy
      lastChoice = choice
      $.ui.log(row)
    } else {
      $.ui.log(texts.failed)
    }
    if (choice?.isNamed) {
      // Otherwise the model may read "ask <model>" as a task and hand it to a subagent.
      const note = `The claudestair plugin already routed this message to the model the user named (${choice.model}), and you are that model. Answer it yourself; do not pass it to another model or subagent just because the user named one.`
      event = { ...event, context: [...(event.context ?? []), note] }
    }
    if (choice && ASKS_IDENTITY.test(rest)) {
      // The system prompt names the model selected in the menu, so the routed model would claim to be it.
      const note = `The claudestair plugin routed this message to ${choice.name} (effort: ${choice.effort ?? 'session default'}). The model name in the system prompt is the one selected in the menu, not the one answering now. If the user asks which model you are, answer ${choice.name}.`
      event = { ...event, context: [...(event.context ?? []), note] }
    }
    return next(event)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined && pending.has(e.text)) {
      turnChoice = pending.get(e.text)
      pending.delete(e.text)
    } else if (e.agentId === undefined && e.text) {
      turnChoice = lastChoice
    }
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    // Subagents keep their own model.
    if (e.agentId !== undefined) return yield* next(e)
    const step = turnChoice ? { ...e, model: turnChoice.model, effort: turnChoice.effort ?? e.effort } : e
    const result = yield* next(step)
    if (turnChoice && result?.usage?.model) {
      const actual = nameOf(result.usage.model, catalog.models)
      const known = catalog.lines.find(x => x.model === turnChoice.model)
      if (known && actual.startsWith(known.line + ' ')) known.name = actual
      // Corrects the line above the answer. A switch to a fallback model shows up here too.
      if (turnChoice.name && turnChoice.name !== actual) {
        turnChoice.name = actual
        $.ui.log(`${turnChoice.answeredBy}: ${actual}`)
      }
    }
    return result
  })
}
