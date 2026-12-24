import { apply, describe, extractSettings } from './settings.js'
import { MODELS, allowedModels, displayName, findNames, fullName, instructions, parse, request, schema } from './classify.js'

const TIMEOUT_MS = 8000
const ASKS_IDENTITY = /modelsin|(?:hangi|ne|kaç|which|what)\s+(?:\p{L}+\s+)?(?:model|sürüm|version)|(?:sen kimsin|who are you)/iu

// Choices for prompts whose turn has not started yet. null: the session's own model.
const pending = new Map()
let lastChoice = null
// The choice of the running turn.
let turnChoice = null
// Versions that really answered bare names in this session, e.g. opus -> "opus 5.6"
const learned = new Map()

async function classify($, e, text, classifier, models, named) {
  const messages = await $.session.messages()
  const answer = await $.model.complete({
    model: classifier,
    system: instructions(models, named),
    prompt: request(text, messages, lastChoice, e.attachments?.length ?? 0),
    schema: schema(models, named),
    effort: 'low',
    maxTokens: 300,
    timeoutMs: TIMEOUT_MS,
  })
  return answer.isAnswered ? parse(answer.text, models) : null
}

// What the user clearly names is final. The classifier judges unclear mentions and fills in what is missing.
async function choose($, e, text, classifier, setting) {
  const names = findNames(text)
  const certain = names.models.filter(x => x.certain)
  let wanted = certain.length === 1 ? certain[0] : null
  const unclear = wanted ? [] : certain.length ? certain : names.models
  const pinned = setting.pinned ? { ...setting.pinned, effort: names.effort ?? setting.pinned.effort } : null
  let choice = null
  if (!(wanted ?? (unclear.length ? null : pinned))?.effort) {
    try {
      choice = await classify($, e, text, classifier, allowedModels(setting.highest, setting.lowest), unclear.map(x => x.model))
    } catch {
      // The classifier could not be reached. The prompt must go through anyway.
    }
  }
  wanted ??= unclear.find(x => x.model === choice?.requested) ?? null
  const fixed = wanted ?? pinned
  if (fixed) {
    return {
      model: fixed.model,
      effort: fixed.effort ?? names.effort ?? choice?.effort,
      reason: wanted ? 'you asked for this model' : 'you pinned this model',
      isNamed: Boolean(wanted),
    }
  }
  return choice && { model: choice.model, effort: names.effort ?? choice.effort, reason: choice.reason }
}

async function line($, { model, effort, reason }) {
  const name = learned.get(model) ?? fullName(model, (await $.session.version()).version)
  return { name, row: `${name} · ${effort ?? 'session effort'} · ${reason}` }
}

// Settings of this chat override the global ones.
async function readSettings($, defaults) {
  const id = await $.session.id()
  const global = (await $.store.get('global')) ?? {}
  const chat = (await $.store.get('chat:' + id)) ?? {}
  return { id, global, chat, active: { ...defaults, ...global, ...chat } }
}

async function writeSettings($, defaults, { scope, change }) {
  const { id, global, chat, active } = await readSettings($, defaults)
  if (scope === 'chat') {
    await $.store.set('chat:' + id, apply(chat, change, active))
    return
  }
  await $.store.set('global', apply(global, change, { ...defaults, ...global }))
  // The latest instruction wins, so the same setting of this chat is cleared.
  const rest = Object.fromEntries(Object.entries(chat).filter(([k]) => !(k in change)))
  await $.store.set('chat:' + id, rest)
}

export function register(on, options) {
  const classifier = options.classifier || 'haiku'
  const defaults = { off: false, pinned: null, lowest: 'haiku', highest: MODELS.includes(options.top_model) ? options.top_model : 'opus' }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'claudestair',
      description: 'Turn routing on or off, reset its settings, or show its status',
      argumentHint: '[on|off|reset]',
    })
    return next(e)
  })

  on('command.run', { command: 'claudestair' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off') await writeSettings($, defaults, { scope: 'global', change: { off: true } })
    if (arg === 'on') await writeSettings($, defaults, { scope: 'global', change: { off: false } })
    if (arg === 'reset') {
      await $.store.set('global', {})
      await $.store.set('chat:' + (await $.session.id()), {})
    }
    const { active } = await readSettings($, defaults)
    const pinned = active.pinned ? ` Pinned model: ${active.pinned.model}.` : ''
    const last = lastChoice ? (await line($, lastChoice)).row : 'none'
    return {
      text: `claudestair is ${active.off ? 'off' : 'on'}. Lowest: ${active.lowest}. Highest: ${active.highest}.${pinned} Last choice: ${last}`,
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
    const { settings, rest } = extractSettings(e.text)
    for (const s of settings) await writeSettings($, defaults, s)
    let event = e
    if (settings.length) {
      const summary = settings.map(describe).join(', ')
      $.ui.log(`Setting: ${summary}`)
      const note = rest
        ? 'Do not act on that part of the message; do the rest.'
        : 'Confirm it in one short sentence in the language of the user. Do not use tools.'
      event = { ...e, context: [...(e.context ?? []), `The claudestair plugin already applied this model routing setting: ${summary}. ${note}`] }
      if (!rest) {
        pending.set(e.text, { model: 'haiku', effort: 'low', reason: 'setting confirmed' })
        return next(event)
      }
    }
    const { active } = await readSettings($, defaults)
    if (active.off) {
      pending.set(e.text, null)
      return next(event)
    }
    const choice = await choose($, e, rest, classifier, active)
    pending.set(e.text, choice)
    if (choice) {
      const { name, row } = await line($, choice)
      choice.name = name
      lastChoice = choice
      $.ui.log(row)
    } else {
      $.ui.log('Could not classify, using the session model')
    }
    if (choice?.isNamed) {
      // Otherwise the model may read "ask fable" as a task and hand it to a subagent.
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
      const actual = displayName(result.usage.model)
      if (actual.startsWith(turnChoice.model + ' ')) learned.set(turnChoice.model, actual)
      // Corrects the line above the answer. A switch to a fallback model shows up here too.
      if (turnChoice.name && turnChoice.name !== actual) {
        turnChoice.name = actual
        $.ui.log(`Answered by: ${actual}`)
      }
    }
    return result
  })
}
