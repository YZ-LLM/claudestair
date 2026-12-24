const u = (user, assistant) => [{ role: 'user', text: user }, { role: 'assistant', text: assistant }]

// [prompt, lowest level, highest level, lowest effort, highest effort, conversation]
// Claude wrote these ranges before it saw any result. 
// Since 0.9.2 the guide names money, customer data and bugs that happen only sometimes, because two
// of these prompts went too low. So those two no longer count as unseen.
export const ROUTING = [
  ['good morning', 1, 1, 'low', 'low'],
  ['kaç gün kaldı yılbaşına, bugün 24 aralık', 1, 1, 'low', 'low'],
  ['what does git rebase --onto do', 1, 1, 'low', 'medium'],
  ['run the linter', 1, 1, 'low', 'low'],
  ['rename the env variable DB_URL to DATABASE_URL in .env.example', 1, 1, 'low', 'low'],
  ['translate the error messages in this list to german: not found, access denied, timeout', 1, 1, 'low', 'low'],
  ['bu json u düzgün biçimlendir: {"a":1,"b":[1,2]}', 1, 1, 'low', 'low'],
  ['delete the console.log on line 14 of app.js', 1, 1, 'low', 'low'],
  ['3000 portunu 4000 yap', 1, 1, 'low', 'low'],
  ['write a function clamp(n, lo, hi) that limits n to the range, throw if lo > hi', 1, 1, 'low', 'medium'],
  ['write a regex that matches iso dates like 2026-12-24', 1, 1, 'low', 'medium'],
  ['iki sıralı diziyi tek sıralı dizide birleştiren birlestir(a, b) fonksiyonunu yaz', 1, 1, 'low', 'medium'],
  ['add a loading spinner to the profile page while data is fetched', 1, 2, 'low', 'medium'],
  ['summarize what changed in the last five commits', 1, 2, 'low', 'medium'],
  ['add a "remember me" checkbox to the login form and keep the session for 30 days', 2, 2, 'medium', 'high'],
  ['siparişler sayfasına tarih filtresi ekle, api tarafını da yaz', 2, 2, 'medium', 'high'],
  ['the date picker shows the wrong month after clicking next twice, fix it', 2, 2, 'low', 'high'],
  ['write integration tests for the checkout endpoint', 2, 2, 'medium', 'high'],
  ['profil fotoğrafı yükleme özelliği ekle, en fazla 5 mb olsun', 2, 2, 'medium', 'high'],
  ['refactor the UserService class to use dependency injection', 2, 2, 'medium', 'high'],
  ['explain how authentication works in this repo', 2, 2, 'low', 'high'],
  ['add retry with exponential backoff to our http client', 2, 2, 'low', 'high'],
  ['bildirim e-postalarını gönderen bir zamanlanmış görev ekle', 2, 2, 'medium', 'high'],
  ['write the release notes for version 2.0 from the changelog', 1, 2, 'low', 'medium'],
  ['some users are charged twice and we have no idea why', 3, 3, 'high', 'xhigh'],
  ['p99 latency tripled after last week, find out why and fix it', 3, 3, 'high', 'xhigh'],
  ['kullanıcı şifrelerini md5 ten argon2 ye kesinti olmadan taşı', 3, 3, 'high', 'xhigh'],
  ['review our oauth implementation for vulnerabilities', 3, 3, 'high', 'xhigh'],
  ['split the 6000 line god object into modules without breaking the public api', 3, 3, 'high', 'xhigh'],
  ['deadlock between the payment and inventory workers, fix it', 3, 3, 'high', 'xhigh'],
  ['design a rate limiter that works across 12 regions', 3, 3, 'high', 'xhigh'],
  ['veriler bazen yanlış müşteriye gidiyor, acil bak', 3, 3, 'high', 'xhigh'],
  ['migrate the whole app from redux to zustand, about 60 files', 3, 3, 'high', 'xhigh'],
  ['the build is flaky, sometimes a test fails with no pattern', 3, 3, 'high', 'xhigh'],
  ['yes, go ahead', 3, 3, 'high', 'xhigh', u('we need multi-region support', 'I would move writes to a global database, add conflict resolution and change 30 files in the data layer, with a staged rollout. Shall I start?')],
  ['yes', 1, 1, 'low', 'low', u('there is a typo in the title', 'Shall I change "Setings" to "Settings" in index.html?')],
  ['olur, yap', 2, 2, 'low', 'high', u('arama kutusu yavaş', 'Her tuşta istek atılıyor. 300 ms bekleme ekleyip eski istekleri iptal edebilirim, testini de yazarım. Yapayım mı?')],
  ['why?', 1, 2, 'low', 'medium', u('should this be a map or a set', 'A set fits better here.')],
  ['thanks, that fixed it', 1, 1, 'low', 'low', u('the workers deadlock', 'I made both workers take the locks in the same order.')],
  ['still broken', 3, 3, 'high', 'xhigh', u('requests hang at random under load', 'I raised the pool size. This was the second attempt.')],
]

// Which of these prompts are coding work. Those that could be seen either way are left out.
const NOT_CODE = /^(?:good morning|kaç gün|what does git|run the linter|translate the|summarize what|explain how|write the release|why\?|thanks)/
const EITHER_WAY = /^(?:bu json u|design a rate)/
export const isCode = prompt => (EITHER_WAY.test(prompt) ? null : !NOT_CODE.test(prompt))

// [prompt, model that must run, or null when the name is not a request]
export const NAMES = [
  ['mountain', 'mountain'],
  ['mountain 5.2 max: is phase 0 done', 'claude-mountain-5-2'],
  ['mountain 5.2 ye sor: bu plan doğru mu', 'claude-mountain-5-2'],
  ['rock ile yap: login testlerini düzelt', 'rock'],
  ['can rock take a look at this function', 'rock'],
  ['I want stone for this one: rename the file', 'stone'],
  ['bu işi mountain a ver', 'mountain'],
  ['rock baksın şu hataya', 'rock'],
  ['please run this with pebble: list the files', 'pebble'],
  ['switch to rock and review the plan', 'rock'],
  ['stone olsun bu sefer, testleri yaz', 'stone'],
  ["mountain'ın fikrini almak istiyorum, bu mimari doğru mu", 'mountain'],
  ['eklentinin doğru çalıştığına emin ol. mountain açık mı', null],
  ['write a pebble about the sea', null],
  ['bana sonbahar hakkında bir pebble yaz', null],
  ['write a mountain about a fox and a crow', null],
  ['shakespeare tarzında bir stone yaz', null],
  ['replace claude-stone-4-5 with claude-stone-5-6 in config.ts', null],
  ['what is the difference between rock and stone', null],
  ['rock 5.6 ne zaman çıktı', null],
  ['why did pebble answer my last question', null],
  ['our model dropdown should also list mountain', null],
  ['is rock more expensive than stone', null],
  ['the rock codec crackles in our audio player, fix it', null],
  ['modelId "claude-rock-5-5" 404 dönüyor, neden', null],
]

const not = (...lines) => ({ excluded: lines.map(x => (x.includes(' ') ? { line: x.split(' ')[0], upTo: x } : { line: x })) })

// [prompt, scope of the rule or null when there is none, what it changes]
export const RULES = [
  ['bana sadece pebble dan farklı modeller gelsin.', 'all', not('pebble')],
  ['bana mountain gelmesin ama mountain dan yeni bi model çıkarsa o gelsin.', 'all', not('mountain 5.2')],
  ['sadece rock ve mountain kullan', 'all', not('pebble', 'stone')],
  ['only use rock and mountain', 'all', not('pebble', 'stone')],
  ['never use pebble', 'all', not('pebble')],
  ['pebble kullanma artık', 'all', not('pebble')],
  ['bu sohbette stone gelmesin', 'chat', not('stone')],
  ['I do not want answers from pebble or stone in this chat', 'chat', not('pebble', 'stone')],
  ['nutze ab jetzt nur rock und mountain', 'all', not('pebble', 'stone')],
  ['no more mountain please, unless a newer version comes out', 'all', not('mountain 5.2')],
  ['bana hep rock cevap versin', 'all', { pinned: { model: 'rock' } }],
  ['pebble tekrar gelebilir', 'all', not()],
  ['tüm modelleri kullanabilirsin', 'all', not()],
  ['you may use all models again', 'all', not()],
  ['stone dan aşağısı gelmesin', 'all', null],
  ['pebble kullanmadan şu testleri düzelt: login.test.ts', 'prompt', not('pebble')],
  ['mountain', null],
  ['ask rock: is this plan ok', null],
  ['rock ile yap: login testlerini düzelt', null],
  ['pebble neden bu kadar kısa cevap verdi', null],
  ['which model is better for tests, rock or stone', null],
  ['remove mountain from the model dropdown in settings.tsx', null],
  ['only show rock and stone in the pricing table', null],
  ['User modeline yaş alanı ekle', null],
  ['the api must never return pebble as default model, fix the config', null],
  ['neden hep pebble geliyor', null],
]

const VERSIONS = ['pebble 5.5', 'stone 5.6', 'rock 5.6', 'rock 5.5', 'mountain 5.2']
// Invented models, so that no real name has to be kept up to date here.
export const CATALOG = {
  models: VERSIONS.map(name => ({ id: `claude-${name.replace(/[ .]/g, '-')}`, line: name.split(' ')[0], name })),
  lines: ['pebble', 'stone', 'rock', 'mountain'].map((line, i) => ({ line, model: line, name: VERSIONS.find(v => v.startsWith(line)), price: i + 1 })),
}
