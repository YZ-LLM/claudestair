import { expect, mock, test } from 'claude-code/testing'

const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

// Invented models. The plugin must work with any names, so real ones do not appear here.
// The newest version of each line, as the API reports it
const VERSION = { pebble: '5-5', stone: '5-6', rock: '5-6', mountain: '5-2' }
const MODELS = ['rock-5-6', 'mountain-5-2', 'stone-5-6', 'pebble-5-5', 'rock-5-5']
const PRICES = { mountain: 40, stone: 10, pebble: 0.5, rock: 20 }

const titled = id => 'Claude ' + id[0].toUpperCase() + id.slice(1).replace('-', ' ').replace('-', '.')
const modelList = ids => JSON.stringify({ data: ids.map((id, i) => ({ id: `claude-${id}`, display_name: titled(id), line: id.split('-')[0], lifecycle: 'active', created_at: `2030-01-${28 - i}` })) })
const priceList = ids => ids.map(id => `| ${titled(id)} | $0.1 / MTok | $${PRICES[id.split('-')[0]] ?? 80} / MTok |`).join('\n')
const ok = text => ({ value: { status: 200, ok: true, headers: {}, text } })
const down = { value: { status: 503, ok: false, headers: {}, text: '' } }

function setup(on, answer, { models = MODELS, blocked = [], hasModelList = true, hasPrices = true, answers = VERSION, menu = 'mountain', context = 0 } = {}) {
  const seen = { chat: 's1', requests: [], probes: [], steps: [], notes: [], lines: [], menu, context, models, answers, versions: { ...VERSION }, clock: mock.clock(on, { now: 1e12 }) }
  let usd = 0
  mock.store(on, {})
  on('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' } }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: {}, cost: { usd } } }))
  on('http.fetch', ($, e) => {
    if (e.url.includes('/v1/models')) return hasModelList ? ok(modelList(seen.models)) : down
    return hasPrices ? ok(priceList(seen.models)) : down
  })
  on('session.messages', () => ({ value: [] }))
  on('session.id', () => ({ value: seen.chat }))
  on('session.model', () => ({ value: seen.menu }))
  on('ui.log', ($, e) => {
    seen.lines.push(e.text)
    return { value: undefined }
  })
  on('session.version', () => ({ value: { version: '2.1.355' } }))
  on('model.complete', ($, e) => {
    if (e.prompt !== 'Reply with OK.') {
      seen.requests.push(e)
      return { value: answer(e) }
    }
    seen.probes.push(e.model)
    const id = e.model.startsWith('claude-') ? e.model : seen.versions[e.model] && `claude-${e.model}-${seen.versions[e.model]}`
    const line = id?.split('-')[1]
    if (!id || blocked.includes(line)) return { value: { isAnswered: false, reason: 'api-error', status: 404, error: 'invalid_request', usage: { ...usage, input_tokens: 0, output_tokens: 0 } } }
    usd += (PRICES[line] ?? 80) / 1e6
    return { value: { isAnswered: true, text: 'OK', usage, model: id } }
  })
  on('prompt.submit', ($, e) => {
    seen.notes.push(e.context ?? [])
    return { text: e.text }
  })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* ($, e) {
    seen.steps.push({ model: e.model, effort: e.effort })
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn', usage: { ...usage, input_tokens: seen.context, model: e.model.startsWith('claude-') ? e.model : `claude-${e.model}-${answers[e.model] ?? '0'}` } }
  })
  return seen
}

// The classifier answers with a level: 1 is the easiest work, 4 the hardest.
const LEVEL = { pebble: 1, stone: 2, rock: 3, mountain: 4 }
const reply = (model, effort, more = {}) => ({ isAnswered: true, text: JSON.stringify({ level: LEVEL[model], effort, reason: 'demo', ...more }), usage })
const choice = (model, effort) => reply(model, effort)

async function send($, text, extra = {}) {
  await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...extra })
  await $.turn.start({ text, turnId: 't' })
}

async function step($, extra = {}) {
  const stream = $.turn.step({ turnId: 't', index: 0, model: 'session-model', effort: 'medium', messageCount: 1, ...extra })
  let s = await stream.next()
  while (s.done !== true) s = await stream.next()
}

test('a prompt goes to the chosen model and effort', async ($, on) => {
  const g = setup(on, () => choice('stone', 'high'))
  await send($, 'write the tests')
  await step($)
  await step($, { index: 1 })
  expect(g.requests[0].model).toBe('pebble')
  expect(g.steps).toEqual([{ model: 'stone', effort: 'high' }, { model: 'stone', effort: 'high' }])
})

test('a subagent keeps its own model', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'hello')
  await step($, { agentId: 'a1' })
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('without an answer from the classifier the session model stays', async ($, on) => {
  const g = setup(on, () => ({ isAnswered: false, reason: 'aborted', usage }))
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('the strongest model may be chosen without any setting', async ($, on) => {
  const g = setup(on, () => choice('mountain', 'high'))
  await send($, 'prove this')
  await step($)
  expect(g.steps).toEqual([{ model: 'mountain', effort: 'high' }])
})

test('a queued prompt does not change the choice of the running turn', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('second job') ? choice('rock', 'xhigh') : choice('pebble', 'low')))
  await send($, 'first job')
  await $.prompt.submit({ text: 'second job', wait: true, turnId: 't', origin: { kind: 'composer' } })
  await step($)
  await $.turn.start({ text: 'second job', turnId: 't2' })
  await step($, { turnId: 't2' })
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }, { model: 'rock', effort: 'xhigh' }])
})

test('/claudestair off stops routing', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  const reply = await $.command.run({ command: 'claudestair', args: 'off' })
  await send($, 'hello')
  await step($)
  expect(reply.text).toMatch(/is off/)
  expect(g.requests).toHaveLength(0)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('a named model may exceed the limit, and the classifier fills in the effort', async ($, on) => {
  const g = setup(on, () => choice('rock', 'high'))
  await send($, 'ask mountain 5.2: is phase 0 done')
  await step($)
  expect(g.steps).toEqual([{ model: 'claude-mountain-5-2', effort: 'high' }])
})

test('naming both model and effort skips the classifier', async ($, on) => {
  const g = setup(on, () => choice('rock', 'medium'))
  await send($, 'I want to ask mountain 5.2 max. did you review phase 0')
  await step($)
  expect(g.requests).toHaveLength(0)
  expect(g.notes[0][0]).toMatch(/Answer it yourself/)
  expect(g.steps).toEqual([{ model: 'claude-mountain-5-2', effort: 'max' }])
})

test('always use rock in this chat: later prompts go to rock', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'always use rock in this chat')
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'low' }])
})

test('a Turkish setting sentence with a typo still works', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'bu sohbette mervideni çalıştırma.')
  await send($, 'hello')
  await step($)
  expect(g.requests).toHaveLength(0)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('lowest and highest model limit the choices', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('hello') ? choice('pebble', 'low') : choice('mountain', 'high')))
  await send($, 'use stone as the lowest model\nset the highest model to rock')
  await send($, 'hello')
  await step($)
  await send($, 'prove this')
  await step($)
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }, { model: 'rock', effort: 'high' }])
})

test('the line shows the version number, and no second line when it was right', async ($, on) => {
  const g = setup(on, () => choice('stone', 'high'))
  await send($, 'write the tests')
  await step($)
  expect(g.lines).toEqual(['stone 5.6 · high · demo'])
})

test('a correction line appears when another version answers', async ($, on) => {
  const g = setup(on, () => choice('rock', 'high'), { answers: { ...VERSION, rock: '5-5' } })
  await send($, 'design the architecture')
  await step($)
  await step($, { index: 1 })
  expect(g.lines).toEqual(['rock 5.6 · high · demo', 'Answered by: rock 5.5'])
})

test('a sentence that contains work is not a setting', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'always use stone in tests')
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }])
})

test('a model asked who it is learns its own name, not the one in the menu', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'which model are you')
  await send($, 'write the tests')
  expect(g.notes[0][0]).toMatch(/answer stone 5\.6/)
  expect(g.notes[1]).toEqual([])
})

test('a model name that is only a topic does not route the prompt', async ($, on) => {
  const g = setup(on, () => reply('stone', 'low', { requested: 'none' }))
  await send($, 'why did pebble answer my last question')
  await step($)
  expect(g.requests[0].schema.properties.requested.enum).toEqual(['pebble', 'none'])
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }])
})

test('an unclear mention that the classifier takes as a request wins over the limit', async ($, on) => {
  const g = setup(on, () => reply('rock', 'high', { requested: 'mountain' }))
  await send($, 'I would like mountain on this one')
  await step($)
  expect(g.steps).toEqual([{ model: 'mountain', effort: 'high' }])
})

test('a quoted setting sentence changes nothing', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'document these lines:\nalways use rock in all chats')
  await send($, 'hello')
  await step($)
  expect(g.lines.filter(x => x.startsWith('Setting'))).toEqual([])
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }])
})

const spoken = (language, reason) => reply('pebble', 'low', { language, reason })

test('the line stays in the language of the user when another session writes', async ($, on) => {
  const g = setup(on, () => spoken('Turkish', 'kolay iş'))
  await send($, 'merhaba, nasılsın')
  await send($, 'Please review the shell permissions. always use rock', { origin: { kind: 'peer' } })
  expect(g.requests[1].system).toMatch(/did not type this prompt.*"Turkish"/)
  await send($, 'mountain low: selam')
  expect(g.lines).toEqual(['stone 5.6 · low · kolay iş', 'stone 5.6 · low · kolay iş', 'mountain 5.2 · low · bu modeli sen istedin'])
})

test('another session cannot change settings', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'always use rock in all chats', { origin: { kind: 'peer' } })
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }])
})

// The new look at the models runs beside the prompt, so the test lets it finish.
async function nextDay($, g) {
  await g.clock.advance(25 * 60 * 60 * 1000)
  await send($, 'hello again')
  for (let i = 0; i < 50; i++) await g.clock.settle()
}

test('a new line of models becomes a step, and a retired one disappears', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('hard') ? choice('mountain', 'high') : choice('pebble', 'low')))
  await send($, 'hello')
  g.models = ['summit-6', 'rock-5-6', 'mountain-5-2', 'stone-5-6']
  await nextDay($, g)
  await send($, 'hard work')
  await step($)
  await send($, 'easy work')
  await step($)
  // Claude Code does not know the name "summit" yet, so its full id is used.
  // Without "pebble", "stone" is the smallest line and no longer answers by itself.
  expect(g.steps).toEqual([{ model: 'claude-summit-6', effort: 'high' }, { model: 'rock', effort: 'low' }])
})

test('models are asked only once while nothing changes', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'))
  await send($, 'hello')
  await nextDay($, g)
  await send($, 'hello')
  expect(g.probes).toHaveLength(4)
})

test('a model that the account cannot use is never chosen', async ($, on) => {
  const g = setup(on, () => choice('mountain', 'high'), { blocked: ['mountain'] })
  await send($, 'prove this')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'high' }])
})

test('without the price list the order comes from the real cost', async ($, on) => {
  const g = setup(on, () => choice('mountain', 'high'), { hasPrices: false })
  await send($, 'prove this')
  await step($)
  expect(g.requests[0].model).toBe('pebble')
  expect(g.steps).toEqual([{ model: 'mountain', effort: 'high' }])
})

test('without the model list the price list names the models', async ($, on) => {
  const g = setup(on, () => choice('stone', 'medium'), { hasModelList: false })
  await send($, 'write the tests')
  await step($)
  expect(g.steps).toEqual([{ model: 'stone', effort: 'medium' }])
})

test('if nothing is known the session model answers', async ($, on) => {
  const g = setup(on, () => choice('stone', 'medium'), { hasModelList: false, hasPrices: false })
  await send($, 'write the tests')
  await step($)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('"write a <name>" asks for a thing, not for a model', async ($, on) => {
  const g = setup(on, () => choice('stone', 'low'))
  await send($, 'write a pebble about the sea')
  await send($, 'replace claude-rock-5-5 with claude-rock-5-6 in config.ts')
  expect(g.requests.map(r => 'requested' in r.schema.properties)).toEqual([false, false])
})

const RULE = { names: [], newer: false, scope: 'all' }
const withRule = (rule, level) => reply(level, 'low', { rule: { ...RULE, ...rule } })

test('only these models: easy work goes to the smaller one, and a line that appears later may join', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('sadece') ? withRule({ kind: 'only', names: ['rock', 'mountain'] }, 'pebble') : e.prompt.includes('hard') ? choice('mountain', 'high') : choice('pebble', 'low')))
  await send($, 'sadece rock ve mountain kullan')
  await step($)
  await send($, 'easy work')
  await step($)
  g.models = ['summit-6', ...MODELS]
  await nextDay($, g)
  await send($, 'hard work')
  await step($)
  expect(g.lines[0]).toBe('Setting: not used: pebble, stone in all chats')
  expect(g.steps).toEqual([{ model: 'rock', effort: 'low' }, { model: 'rock', effort: 'low' }, { model: 'claude-summit-6', effort: 'high' }])
})

test('not this model, but a newer version of it is welcome', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('gelmesin') ? withRule({ kind: 'not', names: ['mountain'], newer: true }, 'pebble') : choice('mountain', 'high')))
  await send($, 'mountain gelmesin ama daha yenisi çıkarsa gelsin')
  await send($, 'hard work')
  await step($)
  g.models = ['mountain-6', ...MODELS]
  g.versions.mountain = '6'
  await nextDay($, g)
  await send($, 'hard work')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'high' }, { model: 'mountain', effort: 'high' }])
})

test('a rule for one prompt is not kept', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('without') ? withRule({ kind: 'not', names: ['stone'], scope: 'prompt' }, 'pebble') : choice('pebble', 'low')))
  await send($, 'fix the typo without stone')
  await step($)
  await send($, 'fix the other typo')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'low' }, { model: 'stone', effort: 'low' }])
})

test('a ruled out model still answers when it is asked by name', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('never') ? withRule({ kind: 'not', names: ['rock'] }, 'pebble') : choice('pebble', 'low')))
  await send($, 'never use rock')
  await send($, 'ask rock: is this ok')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'low' }])
})

test('a request to one model does not become a lasting rule', async ($, on) => {
  const g = setup(on, () => withRule({ kind: 'always', names: ['rock'] }, 'pebble'))
  await send($, 'ask rock: is this ok')
  await step($)
  expect(g.lines).toEqual(['rock 5.6 · low · you asked for this model'])
})

test('a failed check is tried once more, and the line says why it failed', async ($, on) => {
  let calls = 0
  const g = setup(on, () => (++calls === 2 ? choice('stone', 'low') : { isAnswered: false, reason: 'aborted', usage }))
  await send($, 'write the tests')
  await step($)
  await send($, 'write more tests')
  await step($)
  expect(g.requests).toHaveLength(4)
  expect(g.steps).toEqual([{ model: 'stone', effort: 'low' }, { model: 'session-model', effort: 'medium' }])
  expect(g.lines[1]).toBe('Could not choose (the check took too long), using the session model')
})

test('coding work stays with the model of the menu until it is turned on', async ($, on) => {
  const g = setup(on, () => reply('pebble', 'low', { code: true }))
  await send($, 'fix the typo in app.js')
  await step($)
  await send($, 'ask rock: fix the typo in app.js')
  await step($)
  await $.command.run({ command: 'claudestair', args: 'code on' })
  await send($, 'fix the typo in app.js')
  await step($)
  expect(g.lines[0]).toBe('Coding work, your own model from the menu does it')
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }, { model: 'rock', effort: 'low' }, { model: 'stone', effort: 'low' }])
})

test('coding work that sounds like a rule changes no setting', async ($, on) => {
  const g = setup(on, () => reply('stone', 'low', { code: true, rule: { ...RULE, kind: 'not', names: ['pebble'] } }))
  await send($, 'the api must never return pebble as default model, fix the config')
  await step($)
  expect(g.lines).toEqual(['Coding work, your own model from the menu does it'])
})

test('the strongest line waits for permission until the user picked or allowed it', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('may answer') ? withRule({ kind: 'allow', names: ['mountain'] }, 'pebble') : choice('mountain', 'high')), { menu: 'stone' })
  await send($, 'prove this')
  await step($)
  const status = await $.command.run({ command: 'claudestair', args: '' })
  expect(status.text).toMatch(/mountain 5\.2 waits for your permission/)
  await send($, 'mountain may answer')
  await send($, 'prove this')
  await step($)
  expect(g.steps).toEqual([{ model: 'rock', effort: 'high' }, { model: 'mountain', effort: 'high' }])
})

test('in a long chat a stronger model that knows the chat is kept if that uses less', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('analysis') ? choice('rock', 'medium') : e.prompt.includes('summary') ? choice('stone', 'medium') : choice('pebble', 'low')), { context: 100000 })
  await send($, 'an analysis')
  await step($)
  await send($, 'a summary')
  await step($)
  await send($, 'thanks')
  await step($)
  await g.clock.advance(2 * 60 * 60 * 1000)
  await send($, 'a summary')
  await step($)
  expect(g.steps.map(x => x.model)).toEqual(['rock', 'rock', 'rock', 'stone'])
  expect(g.lines[1]).toBe('rock 5.6 · medium · switching in this long chat would use more')
})

test('in a short chat the smaller model is taken', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('analysis') ? choice('rock', 'medium') : choice('stone', 'medium')), { context: 3000 })
  await send($, 'an analysis')
  await step($)
  await send($, 'a summary')
  await step($)
  expect(g.steps.map(x => x.model)).toEqual(['rock', 'stone'])
})

test('the smallest line never answers by itself, only when it is named or allowed', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('may answer') ? withRule({ kind: 'allow', names: ['pebble'] }, 'pebble') : choice('pebble', 'low')))
  await send($, 'hello')
  await step($)
  const status = await $.command.run({ command: 'claudestair', args: '' })
  expect(status.text).toMatch(/Models: stone 5\.6, rock 5\.6, mountain 5\.2\./)
  await send($, 'ask pebble: hello')
  await step($)
  await send($, 'hello')
  await step($)
  await send($, 'pebble may answer')
  await send($, 'hello')
  await step($)
  expect(g.requests[0].model).toBe('pebble')
  expect(g.steps.map(x => x.model)).toEqual(['stone', 'pebble', 'stone', 'pebble'])
})

test('rules that leave nothing do not bring the smallest line back', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('never') ? withRule({ kind: 'not', names: ['stone', 'rock', 'mountain'] }, 'pebble') : choice('pebble', 'low')))
  await send($, 'never use stone, rock and mountain')
  await send($, 'hello')
  await step($)
  expect(g.steps.map(x => x.model)).toEqual(['stone'])
})

test('if the smallest line cannot be used, the next one may still answer', async ($, on) => {
  const g = setup(on, () => choice('pebble', 'low'), { blocked: ['pebble'] })
  await send($, 'hello')
  await step($)
  expect(g.steps.map(x => x.model)).toEqual(['stone'])
})

test('chat off and chat on change only this chat', async ($, on) => {
  const g = setup(on, () => choice('stone', 'low'))
  const run = async args => (await $.command.run({ command: 'claudestair', args })).text
  const hello = async chat => {
    g.chat = chat
    await send($, 'hello')
    await step($)
    return g.steps.at(-1).model
  }
  expect(await run('chat off')).toMatch(/is off in this chat, on in the others\./)
  expect(await hello('s1')).toBe('session-model')
  expect(await hello('s2')).toBe('stone')
  expect(await run('off')).toMatch(/is off\./)
  expect(await run('chat on')).toMatch(/is on in this chat, off in the others\./)
  expect(await hello('s2')).toBe('stone')
  expect(await hello('s3')).toBe('session-model')
})
