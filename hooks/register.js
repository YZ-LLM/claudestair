import { apply, describe, extractSettings } from './settings.js'
import { textsFor } from './texts.js'
import { isStale, learnModels, nameOf } from './catalog.js'
import { LEVEL_COUNT, instructions, parse, request, schema } from './classify.js'
import { findNames, linesOf, mayHaveRule } from './names.js'
import { changeFor, isStrongest, leastUse, needsPermission, neverChosen, rungFor, stairFor } from './stair.js'

// A second attempt gets more time.
const TIMEOUTS_MS = [8000, 12000]
const ASKS_IDENTITY = /modelsin|(?:hangi|ne|kaç|which|what)\s+(?:\p{L}+\s+)?(?:model|sürüm|version)|(?:sen kimsin|who are you)/iu

// Prompts the user wrote. Messages of other sessions, schedules and channels are not among them.
const TYPED = new Set([undefined, 'composer', 'bridge', 'sdk', 'unclassified'])
const isTypedPrompt = e => TYPED.has(e.origin?.kind) && !/^\s*<(?:cross-session-message|task-notification|system-reminder)/.test(e.text)

// Choices for prompts whose turn has not started yet. null: the session's own model.
const pending = new Map()
let lastChoice = null
// The choice of the running turn.
let turnChoice = null
// How much of this chat each model has in its cache, by name, e.g. "name 1.2" -> { tokens, at }
const cached = new Map()
let context = 0
const CACHE_MS = { plan: 55 * 60 * 1000, key: 5 * 60 * 1000 }

function noteUse(name, usage, at) {
  const tokens = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens + usage.output_tokens
  // The chat was compacted or cleared, so the old caches are worthless.
  if (tokens < context * 0.7) cached.clear()
  context = tokens
  cached.set(name, { tokens, at })
}

async function cachedNow($) {
  const now = await $.clock.now()
  const keep = catalog.isPlan ? CACHE_MS.plan : CACHE_MS.key
  return { context, cachedFor: name => (now - (cached.get(name)?.at ?? -Infinity) < keep ? cached.get(name).tokens : 0) }
}

// Picking the strongest line in the menu is the agreement to use it.
async function noteMenu($, model) {
  if (isStrongest(model, catalog.lines) && !(await $.store.get('agreed'))) await $.store.set('agreed', true)
}

// The setting, without the strongest and the smallest line as long as the user has not agreed to them.
async function withPermission($, active) {
  const setting = { ...active, never: neverChosen(catalog, active) }
  const waiting = needsPermission(catalog, { ...setting, isTrusted: setting.isTrusted || (await $.store.get('agreed')) })
  return { waiting, setting: waiting ? { ...setting, excluded: [...setting.excluded, { line: waiting.line }] } : setting }
}

// What is known about the models, and the running attempt to learn it.
let catalog = null
let learning = null

// The terminal and the desktop app can have different versions of Claude Code, and these can run different
// models under one name. So each version has its own entry; only the latest three are kept.
async function storeCatalog($) {
  const { version } = await $.session.version()
  const { [version]: _, ...others } = (await $.store.get('catalogs')) ?? {}
  await $.store.set('catalogs', Object.fromEntries([...Object.entries(others).slice(-2), [version, catalog]]))
}

async function learn($) {
  try {
    catalog = await learnModels($, catalog)
    if (catalog) await storeCatalog($)
  } catch {
    // The next prompt tries again.
  } finally {
    learning = null
  }
}

// Waits only the first time. Later the known models are used while a fresh look runs beside.
async function readCatalog($) {
  if (!catalog) {
    const stored = (await $.store.get('catalogs')) ?? {}
    catalog = stored[(await $.session.version()).version] ?? null
  }
  if (isStale(catalog, await $.clock.now())) learning ??= learn($)
  if (!catalog) await learning
  return catalog
}

// Why the last classification failed: "slow", "limit", "error" or "unreadable".
let problem = null

async function classify($, e, text, options) {
  const messages = await $.session.messages()
  for (const timeoutMs of TIMEOUTS_MS) {
    const choice = await classifyOnce($, e, text, messages, timeoutMs, options)
    if (choice) return choice
    if (problem === 'limit') return null
  }
  return null
}

async function classifyOnce($, e, text, messages, timeoutMs, options) {
  const answer = await $.model.complete({
    model: catalog.rungs[0].model,
    system: instructions(options),
    prompt: request(text, messages, lastChoice, e.attachments?.length ?? 0),
    schema: schema(options.named, options.lines),
    effort: 'low',
    // Far more than the answer needs, in case a future model always thinks first.
    maxTokens: 2000,
    timeoutMs,
  })
  const choice = answer.isAnswered ? parse(answer.text) : null
  if (!choice) problem = answer.reason === 'aborted' ? 'slow' : answer.error === 'rate_limit' ? 'limit' : answer.reason === 'api-error' ? 'error' : 'unreadable'
  return choice
}

// A pinned model may have been retired since. Then the prompt is routed as usual.
const isUsable = pinned => Boolean(pinned) && [...catalog.lines.map(x => x.model), ...catalog.models.map(m => m.id)].includes(pinned.model)

// The rule about models that a prompt contains. scope "prompt": it holds for this prompt alone.
function ruleIn(choice, wanted, { global, active }) {
  const rule = choice?.rule
  // "use X" asks one model for this prompt. The classifier must not turn that into a lasting rule.
  if (!rule || (wanted && rule.names.length === 1)) return null
  // Coding work can sound like a rule: "the api must never return X, fix the config".
  if (choice.code && rule.scope !== 'prompt') return null
  const change = changeFor(rule, catalog.lines, rule.scope === 'all' ? { ...defaults, ...global } : active)
  if (!change || (rule.scope === 'prompt' && !change.excluded)) return null
  return { scope: rule.scope === 'all' ? 'global' : rule.scope, change }
}

// What the user clearly names is final. The classifier judges unclear mentions and fills in what is missing.
async function choose($, e, text, settings, isTyped, language) {
  const names = isTyped ? findNames(text, catalog) : { models: [] }
  const certain = names.models.filter(x => x.certain)
  let wanted = certain.length === 1 ? certain[0] : null
  const unclear = wanted ? [] : certain.length ? certain : names.models
  const withEffort = pinned => (isUsable(pinned) ? { ...pinned, effort: names.effort ?? pinned.effort } : null)
  const lines = isTyped && !wanted?.effort && mayHaveRule(text, catalog) ? linesOf(catalog) : []
  let choice = null
  if (lines.length || !(wanted ?? (unclear.length ? null : withEffort(settings.active.pinned)))?.effort) {
    try {
      choice = await classify($, e, text, { named: unclear.map(x => x.model), lines, language, isTyped, isLarge: /ultracode|workflow/i.test(text) })
    } catch {
      // The prompt must go through anyway.
      problem = 'error'
    }
  }
  const spoken = isTyped && choice?.language ? choice.language : language
  const rule = ruleIn(choice, wanted, settings)
  // The names belong to the rule then, not to a request.
  if (rule) wanted = null
  else wanted ??= unclear.find(x => x.model === choice?.requested) ?? null
  const setting = rule ? apply(settings.active, rule.change, settings.active, catalog.lines) : settings.active
  const pinned = withEffort(setting.pinned)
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
  } else if (choice?.code && !setting.code && !rule) {
    return { choice: null, language: spoken, rule: null, isCode: true }
  } else if (choice) {
    const permitted = (await withPermission($, setting)).setting
    const effort = names.effort ?? choice.effort
    const target = rungFor(choice.level, LEVEL_COUNT, catalog.lines, permitted)
    const step = leastUse(target, effort, catalog.lines, permitted, await cachedNow($))
    result = { model: step.model, effort, reason: step === target ? choice.reason : texts.kept }
  }
  if (result) result.level = choice?.level
  return { choice: result, language: spoken, rule: rule?.scope === 'prompt' ? null : rule }
}

function line({ model, effort, reason }, texts) {
  const name = catalog.lines.find(x => x.model === model)?.name ?? nameOf(model, catalog.models)
  return { name, row: `${name} · ${effort ?? texts.sessionEffort} · ${reason}` }
}

const defaults = { off: false, pinned: null, lowest: null, highest: null, excluded: [], isTrusted: false, isSmallestAllowed: false, code: false }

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
    await $.store.set('chat:' + id, apply(chat, change, active, catalog?.lines ?? []))
    return
  }
  await $.store.set('global', apply(global, change, { ...defaults, ...global }, catalog?.lines ?? []))
  // The latest instruction wins, so the same setting of this chat is cleared.
  const rest = Object.fromEntries(Object.entries(chat).filter(([k]) => !(k in change)))
  await $.store.set('chat:' + id, rest)
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'claudestair',
      description: 'Turn routing on or off, reset its settings, or show its status',
      argumentHint: '[on|off|chat on|chat off|code on|code off|reset]',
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
    if (arg === 'chat off') await writeSettings($, { scope: 'chat', change: { off: true } })
    if (arg === 'chat on') await writeSettings($, { scope: 'chat', change: { off: false } })
    if (arg === 'code on') await writeSettings($, { scope: 'global', change: { code: true } })
    if (arg === 'code off') await writeSettings($, { scope: 'global', change: { code: false } })
    if (arg === 'reset') {
      await $.store.set('global', {})
      await $.store.set('chat:' + (await $.session.id()), {})
    }
    const { active, global } = await readSettings($)
    const texts = textsFor(await $.store.get('language'))
    const permission = catalog && await withPermission($, active)
    const last = lastChoice && catalog ? line(lastChoice, texts).row : null
    return {
      text: texts.status({ off: active.off, isOnlyHere: active.off !== Boolean(global.off), code: active.code, steps: catalog && stairFor(catalog.lines, permission.setting).map(x => x.name).join(', '), waiting: permission?.waiting ? texts.needsPermission(permission.waiting) : '', pinned: active.pinned?.model, last }),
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
        pending.set(e.text, catalog ? { model: stairFor(catalog.lines, (await withPermission($, (await readSettings($)).active)).setting)[0].model, effort: 'low', reason: texts.confirmed } : null)
        return next(event)
      }
    }
    const current = await readSettings($)
    if (current.active.off) {
      pending.set(e.text, null)
      return next(event)
    }
    if (!catalog) {
      pending.set(e.text, null)
      $.ui.log(textsFor(language).failed('models'))
      return next(event)
    }
    await noteMenu($, await $.session.model())
    const chosen = await choose($, e, rest, current, isTyped, language)
    const { choice } = chosen
    if (chosen.language && chosen.language !== known) await $.store.set('language', chosen.language)
    const texts = textsFor(chosen.language)
    if (chosen.rule) {
      await writeSettings($, chosen.rule)
      const summary = describe(chosen.rule, texts)
      $.ui.log(`${texts.setting}: ${summary}`)
      const note = `The claudestair plugin already applied this model routing setting: ${summary}. If the message asks for nothing else, confirm it in one short sentence in the language of the user, without tools.`
      event = { ...event, context: [...(event.context ?? []), note] }
    }
    pending.set(e.text, choice)
    if (choice) {
      const { name, row } = line(choice, texts)
      choice.name = name
      choice.answeredBy = texts.answeredBy
      lastChoice = choice
      $.ui.log(row)
    } else {
      $.ui.log(chosen.isCode ? texts.code : texts.failed(problem))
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
    if (catalog && e.model) await noteMenu($, e.model)
    const step = turnChoice ? { ...e, model: turnChoice.model, effort: turnChoice.effort ?? e.effort } : e
    const result = yield* next(step)
    if (catalog && result?.usage?.model) noteUse(nameOf(result.usage.model, catalog.models), result.usage, await $.clock.now())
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
