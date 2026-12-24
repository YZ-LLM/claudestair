// Usage: node eval/run.mjs routing | names | repos [repeats]
// Runs `claude -p --safe-mode`, so installed plugins do not take part. It uses your own Claude usage.
import { execFile, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { EFFORTS, allowedModels, findNames, instructions, parse, request } from '../hooks/classify.js'
import { NAMES, ROUTING } from './prompts.mjs'
import { REPOS } from './repos.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const MODELS = allowedModels('opus')
const tempDir = name => realpathSync(mkdtempSync(join(tmpdir(), `claudestair-${name}-`)))
const EMPTY = tempDir('empty')

function claude({ model, effort, prompt, system, tools = '', cwd = EMPTY, env = {} }) {
  const args = ['-p', '--safe-mode', '--no-session-persistence', '--output-format', 'json', '--model', model, '--effort', effort, '--tools', tools]
  if (tools) args.push('--permission-mode', 'acceptEdits')
  if (system) args.push('--system-prompt', system)
  return new Promise(done => {
    const child = execFile('claude', args, { cwd, timeout: 900000, maxBuffer: 1 << 26, env: { ...process.env, ...env } }, (error, out) => {
      try {
        const j = JSON.parse(out)
        done({ text: j.result ?? '', error: j.is_error ? String(j.result) : null, ms: j.duration_ms, usd: j.total_cost_usd ?? 0, models: Object.keys(j.modelUsage ?? {}) })
      } catch {
        done({ text: '', error: String(error ?? out).slice(0, 300), ms: null, usd: 0, models: [] })
      }
    })
    child.stdin.end(prompt)
  })
}

async function pool(jobs, limit) {
  const results = []
  let i = 0
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < jobs.length) { const n = i++; results[n] = await jobs[n]() }
  }))
  return results
}

// The same call as in the plugin: low effort, no thinking.
async function classify(prompt, history = [], options = {}) {
  const r = await claude({ model: 'haiku', effort: 'low', system: instructions(MODELS, options), prompt: request(prompt, history, null, 0), env: { MAX_THINKING_TOKENS: '0' } })
  return { ...r, choice: r.error ? null : parse(r.text, MODELS) }
}

const save = (name, data) => writeFileSync(join(HERE, `result-${name}.json`), JSON.stringify(data, null, 2))
const sum = list => list.reduce((a, x) => a + x.usd, 0).toFixed(4)

async function routing(repeats) {
  const side = (x, lo, hi) => (x < lo ? 'too low' : x > hi ? 'too high' : 'ok')
  const rows = await pool(ROUTING.flatMap(([prompt, m1, m2, e1, e2, history]) => Array.from({ length: repeats }, () => async () => {
    const r = await classify(prompt, history)
    const m = MODELS.indexOf(r.choice?.model), e = EFFORTS.indexOf(r.choice?.effort)
    return { prompt, expected: `${m1}-${m2} ${e1}-${e2}`, chosen: r.choice, language: r.choice?.language, reason: r.choice?.reason, error: r.error, usd: r.usd,
      model: r.choice ? side(m, MODELS.indexOf(m1), MODELS.indexOf(m2)) : 'error',
      effort: r.choice ? side(e, EFFORTS.indexOf(e1), EFFORTS.indexOf(e2)) : 'error' }
  })), 4)
  save('routing', rows)
  const count = k => rows.reduce((o, x) => ({ ...o, [x[k]]: (o[x[k]] ?? 0) + 1 }), {})
  console.log({ calls: rows.length, model: count('model'), effort: count('effort'), usd: sum(rows) })
  for (const x of rows.filter((_, i) => i % repeats === 0)) console.log(`${x.language}: ${x.prompt.slice(0, 50)} -> ${x.reason}`)
  for (const x of rows) if (x.model !== 'ok' || x.effort !== 'ok') console.log(`${x.prompt} | expected ${x.expected} | chosen ${x.chosen ? `${x.chosen.model} ${x.chosen.effort}` : x.error} | model ${x.model}, effort ${x.effort}`)
}

async function names(repeats) {
  const rows = await pool(NAMES.flatMap(([prompt, expected]) => Array.from({ length: repeats }, () => async () => {
    const { models } = findNames(prompt)
    const certain = models.filter(x => x.certain)
    if (certain.length === 1) return { prompt, expected, got: certain[0].model, by: 'rule', usd: 0 }
    const candidates = (certain.length ? certain : models).map(x => x.model)
    if (!candidates.length) return { prompt, expected, got: null, by: 'rule', usd: 0 }
    const r = await classify(prompt, [], { named: candidates })
    return { prompt, expected, got: candidates.includes(r.choice?.requested) ? r.choice.requested : null, by: 'classifier', choice: r.choice, error: r.error, usd: r.usd }
  })), 4)
  save('names', rows)
  console.log({ calls: rows.length, right: rows.filter(x => x.got === x.expected).length, usd: sum(rows) })
  for (const x of rows) if (x.got !== x.expected || x.error) console.log(`${x.prompt} | expected ${x.expected} | got ${x.got} (${x.by}) ${x.error ?? ''}`)
}

// Runs the hidden test in a separate Node process that may only read the project folder.
export function check(name, dir) {
  const box = tempDir('check')
  const testFile = join(box, 'test.mjs')
  writeFileSync(join(box, 'repos.mjs'), readFileSync(join(HERE, 'repos.mjs')))
  writeFileSync(testFile, `import { REPOS } from './repos.mjs'
await REPOS.find(r => r.name === ${JSON.stringify(name)}).test(f => import(${JSON.stringify(pathToFileURL(dir).href)} + '/' + f))
process.exit(0)`)
  const flag = process.allowedNodeEnvironmentFlags.has('--permission') ? '--permission' : '--experimental-permission'
  return new Promise(done => {
    const child = spawn(process.execPath, [flag, `--allow-fs-read=${box}`, `--allow-fs-read=${box}/*`, `--allow-fs-read=${dir}`, `--allow-fs-read=${dir}/*`, testFile], { cwd: box, env: {}, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', d => (err += d))
    const timer = setTimeout(() => { err = 'timed out'; child.kill('SIGKILL') }, 20000)
    child.on('close', code => { clearTimeout(timer); done({ passed: code === 0, why: code === 0 ? null : err.slice(0, 600) }) })
  })
}

export function writeRepo(repo) {
  const dir = tempDir(repo.name)
  mkdirSync(dir, { recursive: true })
  for (const [file, text] of Object.entries(repo.files)) writeFileSync(join(dir, file), text)
  return dir
}

async function repos(repeats) {
  const picks = await pool(REPOS.map(r => () => classify(r.prompt)), 4)
  const arms = REPOS.flatMap((repo, i) => {
    const chosen = picks[i].choice
    if (!chosen) return []
    const cheapest = { model: 'haiku', effort: 'low' }
    const same = chosen.model === 'haiku' && chosen.effort === 'low'
    return [{ repo, arm: 'chosen', ...chosen }, ...(same ? [] : [{ repo, arm: 'haiku low', ...cheapest }])]
  })
  const rows = await pool(arms.flatMap(a => Array.from({ length: repeats }, () => async () => {
    const dir = writeRepo(a.repo)
    // No shell: the model can only read and edit files.
    const r = await claude({ model: a.model, effort: a.effort, prompt: a.repo.prompt, tools: 'Read,Edit,Write,Glob,Grep', cwd: dir })
    const t = r.error ? { passed: null, why: r.error } : await check(a.repo.name, dir)
    return { repo: a.repo.name, arm: a.arm, rung: `${a.model} ${a.effort}`, dir, ...t, usd: r.usd, ms: r.ms, models: r.models, text: r.text }
  })), 4)
  save('repos', rows)
  for (const a of arms) {
    const mine = rows.filter(x => x.repo === a.repo.name && x.arm === a.arm)
    console.log(`${a.repo.name} | ${a.arm} = ${a.model} ${a.effort} | ${mine.filter(x => x.passed).length}/${mine.length} | $${sum(mine)}`)
  }
  for (const x of rows) if (!x.passed) console.log(`FAILED ${x.repo} ${x.arm}: ${x.why?.replace(/\s+/g, ' ').slice(0, 300)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const mode = { routing, names, repos }[process.argv[2]]
  if (!mode) throw new Error('Usage: node eval/run.mjs routing | names | repos [repeats]')
  await mode(Number(process.argv[3] ?? 2))
}
