// Usage:
//   node eval/run.mjs routing <cheapest model> [repeats]     are the chosen steps sensible?
//   node eval/run.mjs names <cheapest model> [repeats]       are named models recognized?
//   node eval/run.mjs rules <cheapest model> [repeats]       are rules such as "only use X and Y" understood?
//   node eval/run.mjs projects <model,model,...> [task ...]  real bugs in a large project; models cheapest first
// Runs `claude -p --safe-mode`, so installed plugins do not take part. It uses your own Claude usage.
// `projects` also needs git and Python 3.12 or later. If your settings refuse the permission mode
// acceptEdits, set PERMISSION_MODE to one that may edit files.
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LEVEL_COUNT, instructions, parse, request } from '../hooks/classify.js'
import { EFFORTS, findNames, linesOf, mayHaveRule } from '../hooks/names.js'
import { extractSettings } from '../hooks/settings.js'
import { changeFor, rungFor } from '../hooks/stair.js'
import { REPO, TASKS } from './projects.mjs'
import { CATALOG, NAMES, ROUTING, RULES, isCode } from './prompts.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const tempDir = name => realpathSync(mkdtempSync(join(tmpdir(), `claudestair-${name}-`)))
const EMPTY = tempDir('empty')
const MAX_USD_PER_TASK = '3'

function claude({ model, effort, prompt, system, tools = '', cwd = EMPTY, env = {} }) {
  const args = ['-p', '--safe-mode', '--no-session-persistence', '--output-format', 'json', '--model', model, '--effort', effort, '--tools', tools]
  if (tools) args.push('--permission-mode', process.env.PERMISSION_MODE ?? 'acceptEdits', '--max-budget-usd', MAX_USD_PER_TASK)
  if (system) args.push('--system-prompt', system)
  return new Promise(done => {
    const child = execFile('claude', args, { cwd, timeout: 1800000, maxBuffer: 1 << 26, env: { ...process.env, ...env } }, (error, out) => {
      try {
        const j = JSON.parse(out)
        done({ text: j.result ?? '', error: j.is_error ? String(j.result ?? j.subtype) : null, ms: j.duration_ms, turns: j.num_turns, usd: j.total_cost_usd ?? 0, models: Object.keys(j.modelUsage ?? {}), denied: (j.permission_denials ?? []).map(x => x.tool_name).filter(x => x === 'Edit' || x === 'Write') })
      } catch {
        done({ text: '', error: String(error ?? out).slice(0, 300), ms: null, usd: 0, models: [], denied: [] })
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
async function classify(model, prompt, history = [], options = {}) {
  const r = await claude({ model, effort: 'low', system: instructions(options), prompt: request(prompt, history, null, 0), env: { MAX_THINKING_TOKENS: '0' } })
  return { ...r, choice: r.error ? null : parse(r.text) }
}

const save = (name, data) => writeFileSync(join(HERE, `result-${name}.json`), JSON.stringify(data, null, 2))
const sum = list => list.reduce((a, x) => a + x.usd, 0).toFixed(4)

async function routing(model, repeats = 2) {
  const side = (x, lo, hi) => (x < lo ? 'too low' : x > hi ? 'too high' : 'ok')
  const rows = await pool(ROUTING.flatMap(([prompt, l1, l2, e1, e2, history]) => Array.from({ length: repeats }, () => async () => {
    const { choice, error, usd } = await classify(model, prompt, history)
    return { prompt, expected: `${l1}-${l2} ${e1}-${e2}`, choice, error, usd,
      code: !choice ? 'error' : [null, choice.code].includes(isCode(prompt)) ? 'ok' : choice.code ? 'wrongly coding' : 'wrongly not coding',
      level: choice ? side(choice.level, l1, l2) : 'error',
      effort: choice ? side(EFFORTS.indexOf(choice.effort), EFFORTS.indexOf(e1), EFFORTS.indexOf(e2)) : 'error' }
  })), 6)
  save('routing', rows)
  const count = k => rows.reduce((o, x) => ({ ...o, [x[k]]: (o[x[k]] ?? 0) + 1 }), {})
  console.log({ calls: rows.length, level: count('level'), effort: count('effort'), code: count('code'), usd: sum(rows) })
  for (const x of rows) if (x.level !== 'ok' || x.effort !== 'ok' || x.code !== 'ok') console.log(`${x.prompt} | expected ${x.expected} | chosen ${x.choice ? `${x.choice.level} ${x.choice.effort}` : x.error} | level ${x.level}, effort ${x.effort}, ${x.code}`)
  for (const x of rows.filter((_, i) => i % (repeats * 5) === 0)) console.log(`${x.choice?.language}: ${x.prompt.slice(0, 50)} -> ${x.choice?.reason}`)
}

async function names(model, repeats = 2) {
  const rows = await pool(NAMES.flatMap(([prompt, expected]) => Array.from({ length: repeats }, () => async () => {
    const { models } = findNames(prompt, CATALOG)
    const certain = models.filter(x => x.certain)
    if (certain.length === 1) return { prompt, expected, got: certain[0].model, by: 'rule', usd: 0 }
    const candidates = (certain.length ? certain : models).map(x => x.model)
    if (!candidates.length) return { prompt, expected, got: null, by: 'rule', usd: 0 }
    const r = await classify(model, prompt, [], { named: candidates, lines: linesOf(CATALOG) })
    return { prompt, expected, got: candidates.includes(r.choice?.requested) ? r.choice.requested : null, by: 'classifier', error: r.error, usd: r.usd }
  })), 6)
  save('names', rows)
  console.log({ calls: rows.length, right: rows.filter(x => x.got === x.expected).length, usd: sum(rows) })
  for (const x of rows) if (x.got !== x.expected || x.error) console.log(`${x.prompt} | expected ${x.expected} | got ${x.got} (${x.by}) ${x.error ?? ''}`)
}

async function rules(model, repeats = 2) {
  const rows = await pool(RULES.flatMap(([prompt, scope, expected]) => Array.from({ length: repeats }, () => async () => {
    const [setting] = extractSettings(prompt, CATALOG).settings
    if (setting) return { prompt, expected: [scope, expected], got: [setting.scope === 'chat' ? 'chat' : 'all', setting.change], by: 'pattern', usd: 0 }
    if (!mayHaveRule(prompt, CATALOG)) return { prompt, expected: [scope, expected], got: [null, null], by: 'pattern', usd: 0 }
    const named = findNames(prompt, CATALOG).models.map(x => x.model)
    const r = await classify(model, prompt, [], { named, lines: linesOf(CATALOG) })
    const change = r.choice?.rule && !(r.choice.code && r.choice.rule.scope !== 'prompt') ? changeFor(r.choice.rule, CATALOG.lines, {}) : null
    return { prompt, expected: [scope, expected], got: change ? [r.choice.rule.scope, change] : [null, null], by: 'classifier', rule: r.choice?.rule, error: r.error ?? (r.choice ? null : r.text), usd: r.usd }
  })), 6)
  // Only the fields that the example names are compared.
  const isRight = ({ expected: [scope, change], got }) => scope === got[0] && (!change || Object.entries(change).every(([k, v]) => JSON.stringify(got[1][k]) === JSON.stringify(v)))
  save('rules', rows)
  console.log({ calls: rows.length, right: rows.filter(isRight).length, usd: sum(rows) })
  for (const x of rows) if (!isRight(x) || x.error) console.log(`${x.prompt} | expected ${JSON.stringify(x.expected)} | got ${JSON.stringify(x.got)} (${x.by}) ${JSON.stringify(x.rule) ?? ''} ${x.error ?? ''}`)
}

// One bare clone and one Python environment serve all tasks.
export function prepare(box) {
  const git = join(box, 'repo.git'), python = join(box, 'venv', 'bin', 'python')
  if (!existsSync(git)) execFileSync('git', ['clone', '-q', '--bare', '--filter=blob:none', REPO, git])
  if (!existsSync(python)) {
    execFileSync(process.env.PYTHON ?? 'python3', ['-m', 'venv', join(box, 'venv')])
    execFileSync(python, ['-m', 'pip', 'install', '-q', 'asgiref>=3.9.1', 'sqlparse', 'jinja2'])
  }
  return { git, python }
}

export function writeProject({ git }, { name, commit }) {
  const dir = tempDir(name)
  extract(git, `${commit}^`, dir)
  return dir
}

function extract(git, revision, dir, ...paths) {
  execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', git, 'archive', revision, ...paths], { maxBuffer: 1 << 30 }), maxBuffer: 1 << 30 })
}

// Puts the official tests in place, then runs them without network and without writing elsewhere.
export function check({ git, python }, { commit, tests }, dir) {
  extract(git, commit, dir, 'tests')
  const temp = join(dir, 'tmp-tests')
  mkdirSync(temp, { recursive: true })
  const args = [join(dir, 'tests/runtests.py'), '--parallel', '1', '--verbosity', '1', ...tests]
  const profile = `(version 1)(allow default)(deny network*)(deny file-write*)(allow file-write* (subpath ${JSON.stringify(dir)}) (subpath "/dev"))`
  const [command, all] = process.platform === 'darwin' ? ['sandbox-exec', ['-p', profile, python, ...args]] : [python, args]
  return new Promise(done => execFile(command, all, { cwd: join(dir, 'tests'), timeout: 600000, maxBuffer: 1 << 26, env: { PATH: process.env.PATH, PYTHONPATH: dir, TMPDIR: temp, PYTHONDONTWRITEBYTECODE: '1', LANG: 'en_US.UTF-8' } }, (error, out, err) => {
    const failed = [...err.matchAll(/^(?:FAIL|ERROR|UNEXPECTED SUCCESS): (.*)$/gm)].map(m => m[1])
    done({ passed: !error, why: error ? (failed.join('; ') || err.slice(-400)) : null })
  }))
}

async function projects(list, ...only) {
  const rungs = list.split(',').map((model, i) => ({ line: model, model, name: model, price: i + 1 }))
  const box = process.env.CLAUDESTAIR_BOX ?? tempDir('projects')
  const env = prepare(box)
  const tasks = TASKS.filter(t => !only.length || only.includes(t.name))
  const jobs = []
  for (const [i, { choice, error }] of (await pool(tasks.map(t => () => classify(rungs[0].model, t.prompt)), 4)).entries()) {
    if (!choice) throw new Error(`classifier: ${error}`)
    const arms = { chosen: { model: rungFor(choice, LEVEL_COUNT, { lines: rungs, steps: rungs }).model, effort: choice.effort }, strong: { model: rungFor({ level: 3, effort: 'high' }, LEVEL_COUNT, { lines: rungs, steps: rungs }).model, effort: 'high' }, smallest: { model: rungs[0].model, effort: 'low' } }
    const steps = new Map()
    for (const [arm, s] of Object.entries(arms)) {
      const key = `${s.model} ${s.effort}`
      // Two arms at the same step share one run.
      steps.set(key, { ...s, key, arms: [...(steps.get(key)?.arms ?? []), arm] })
    }
    for (const s of steps.values()) jobs.push({ task: tasks[i], ...s })
  }
  const rows = []
  await pool(jobs.map(j => async () => {
    const dir = writeProject(env, j.task)
    // No shell: the model can only read, search and edit files.
    const r = await claude({ model: j.model, effort: j.effort, prompt: j.task.prompt, tools: 'Read,Edit,Write,Glob,Grep', cwd: dir })
    if (r.denied.length) throw new Error(`${j.task.name}: ${r.denied.join(', ')} was denied, so this run says nothing about the model`)
    const t = await check(env, j.task, dir)
    rows.push({ task: j.task.name, arms: j.arms, step: j.key, dir, ...t, error: r.error, usd: r.usd, ms: r.ms, turns: r.turns, models: r.models, text: r.text })
    save('projects', rows)
    console.log(`${j.task.name} | ${j.arms.join('+')} = ${j.key} | ${t.passed ? 'solved' : 'NOT solved'} | $${r.usd.toFixed(3)} | ${Math.round((r.ms ?? 0) / 1000)} s | ${r.turns} turns ${r.error ?? ''}${t.why ? ' | ' + t.why.slice(0, 200) : ''}`)
  }), 4)
  for (const arm of ['chosen', 'strong', 'smallest']) {
    const mine = rows.filter(x => x.arms.includes(arm))
    console.log(`${arm}: ${mine.filter(x => x.passed).length}/${mine.length} solved, $${sum(mine)}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const mode = { routing, names, rules, projects }[process.argv[2]]
  if (!mode || !process.argv[3]) throw new Error('Usage: node eval/run.mjs routing|names|rules <cheapest model> [repeats] | projects <model,model,...> [task ...]')
  await mode(process.argv[3], ...process.argv.slice(4).map(x => (/^\d+$/.test(x) ? Number(x) : x)))
}
