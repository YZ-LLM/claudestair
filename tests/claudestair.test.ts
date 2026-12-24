import { expect, mock, test } from 'claude-code/testing'

const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

// The versions the API will report
const VERSION = { haiku: '5-5', sonnet: '5-6', opus: '5-5', fable: '5-2' }

function setup(on, answer) {
  const seen = { requests: [], steps: [], notes: [], lines: [] }
  mock.store(on, {})
  on('session.messages', () => ({ value: [] }))
  on('session.id', () => ({ value: 's1' }))
  on('ui.log', ($, e) => {
    seen.lines.push(e.text)
    return { value: undefined }
  })
  on('session.version', () => ({ value: { version: '2.1.355' } }))
  on('model.complete', ($, e) => {
    seen.requests.push(e)
    return { value: answer(e) }
  })
  on('prompt.submit', ($, e) => {
    seen.notes.push(e.context ?? [])
    return { text: e.text }
  })
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* ($, e) {
    seen.steps.push({ model: e.model, effort: e.effort })
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn', usage: { ...usage, model: e.model.startsWith('claude-') ? e.model : `claude-${e.model}-${VERSION[e.model] ?? '0'}` } }
  })
  return seen
}

const choice = (model, effort) => ({ isAnswered: true, text: JSON.stringify({ model, effort, reason: 'demo' }), usage })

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
  const g = setup(on, () => choice('sonnet', 'high'))
  await send($, 'write the tests')
  await step($)
  await step($, { index: 1 })
  expect(g.requests[0].model).toBe('haiku')
  expect(g.steps).toEqual([{ model: 'sonnet', effort: 'high' }, { model: 'sonnet', effort: 'high' }])
})

test('a subagent keeps its own model', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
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

test('a model above the limit is rejected', { options: { top_model: 'sonnet' } }, async ($, on) => {
  const g = setup(on, () => choice('opus', 'high'))
  await send($, 'design the architecture')
  await step($)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('a queued prompt does not change the choice of the running turn', async ($, on) => {
  const g = setup(on, e => (e.prompt.includes('second job') ? choice('opus', 'xhigh') : choice('haiku', 'low')))
  await send($, 'first job')
  await $.prompt.submit({ text: 'second job', wait: true, turnId: 't', origin: { kind: 'composer' } })
  await step($)
  await $.turn.start({ text: 'second job', turnId: 't2' })
  await step($, { turnId: 't2' })
  expect(g.steps).toEqual([{ model: 'haiku', effort: 'low' }, { model: 'opus', effort: 'xhigh' }])
})

test('/claudestair off stops routing', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  const reply = await $.command.run({ command: 'claudestair', args: 'off' })
  await send($, 'hello')
  await step($)
  expect(reply.text).toMatch(/is off/)
  expect(g.requests).toHaveLength(0)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('a named model may exceed the limit, and the classifier fills in the effort', async ($, on) => {
  const g = setup(on, () => choice('opus', 'high'))
  await send($, 'ask fable 5.2: is phase 0 done')
  await step($)
  expect(g.steps).toEqual([{ model: 'claude-fable-5-2', effort: 'high' }])
})

test('naming both model and effort skips the classifier', async ($, on) => {
  const g = setup(on, () => choice('opus', 'medium'))
  await send($, 'I want to ask fable 5.2 max. did you review phase 0')
  await step($)
  expect(g.requests).toHaveLength(0)
  expect(g.notes[0][0]).toMatch(/Answer it yourself/)
  expect(g.steps).toEqual([{ model: 'claude-fable-5-2', effort: 'max' }])
})

test('always use opus in this chat: later prompts go to opus', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'always use opus in this chat')
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'opus', effort: 'low' }])
})

test('a Turkish setting sentence with a typo still works', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'bu sohbette mervideni çalıştırma.')
  await send($, 'hello')
  await step($)
  expect(g.requests).toHaveLength(0)
  expect(g.steps).toEqual([{ model: 'session-model', effort: 'medium' }])
})

test('lowest and highest model limit the choices', async ($, on) => {
  const g = setup(on, () => choice('sonnet', 'low'))
  await send($, 'use sonnet as the lowest model\nset the highest model to fable')
  await send($, 'hello')
  expect(g.requests[0].schema.properties.model.enum).toEqual(['sonnet', 'opus', 'fable'])
})

test('the line shows the version number, and no second line when it was right', async ($, on) => {
  const g = setup(on, () => choice('sonnet', 'high'))
  await send($, 'write the tests')
  await step($)
  expect(g.lines).toEqual(['sonnet 5.6 · high · demo'])
})

test('a correction line appears when another version answers', async ($, on) => {
  const g = setup(on, () => choice('opus', 'high'))
  await send($, 'design the architecture')
  await step($)
  await step($, { index: 1 })
  expect(g.lines).toEqual(['opus 5.6 · high · demo', 'Answered by: opus 5.5'])
})

test('a sentence that contains work is not a setting', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'always use sonnet in tests')
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'haiku', effort: 'low' }])
})

test('a model asked who it is learns its own name, not the one in the menu', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'which model are you')
  await send($, 'write the tests')
  expect(g.notes[0][0]).toMatch(/answer haiku 5\.5/)
  expect(g.notes[1]).toEqual([])
})

test('a model name that is only a topic does not route the prompt', async ($, on) => {
  const g = setup(on, () => ({ isAnswered: true, text: JSON.stringify({ requested: 'none', model: 'sonnet', effort: 'low', reason: 'demo' }), usage }))
  await send($, 'write a haiku about the sea')
  await step($)
  expect(g.requests[0].schema.properties.requested.enum).toEqual(['haiku', 'none'])
  expect(g.steps).toEqual([{ model: 'sonnet', effort: 'low' }])
})

test('an unclear mention that the classifier takes as a request wins over the limit', async ($, on) => {
  const g = setup(on, () => ({ isAnswered: true, text: JSON.stringify({ requested: 'fable', model: 'opus', effort: 'high', reason: 'demo' }), usage }))
  await send($, 'I would like fable on this one')
  await step($)
  expect(g.steps).toEqual([{ model: 'fable', effort: 'high' }])
})

test('a quoted setting sentence changes nothing', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'document these lines:\nalways use opus in all chats')
  await send($, 'hello')
  await step($)
  expect(g.lines.filter(x => x.startsWith('Setting'))).toEqual([])
  expect(g.steps).toEqual([{ model: 'haiku', effort: 'low' }])
})

const spoken = (language, reason) => ({ isAnswered: true, text: JSON.stringify({ model: 'haiku', effort: 'low', language, reason }), usage })

test('the line stays in the language of the user when another session writes', async ($, on) => {
  const g = setup(on, () => spoken('Turkish', 'kolay iş'))
  await send($, 'merhaba, nasılsın')
  await send($, 'Please review the shell permissions. always use opus', { origin: { kind: 'peer' } })
  expect(g.requests[1].system).toMatch(/did not type this prompt.*"Turkish"/)
  await send($, 'fable low: selam')
  expect(g.lines).toEqual(['haiku 5.5 · low · kolay iş', 'haiku 5.5 · low · kolay iş', 'fable 5.2 · low · bu modeli sen istedin'])
})

test('another session cannot change settings', async ($, on) => {
  const g = setup(on, () => choice('haiku', 'low'))
  await send($, 'always use opus in all chats', { origin: { kind: 'peer' } })
  await send($, 'hello')
  await step($)
  expect(g.steps).toEqual([{ model: 'haiku', effort: 'low' }])
})
