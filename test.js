// node test.js   Offline checks, then real public files at fixed commits (kept in .cache after the first run).
const assert = require('assert'), fs = require('fs'), path = require('path'), { check, parseSpec } = require('./check.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8')), DAY = '2026-12-22';
const run = (t, day = DAY) => check(t, data, day);
const lib = (t, day) => run(t, day).libs[0], first = t => lib(t).options.map(o => o.status.id);

// ranges
assert.deepEqual(parseSpec('^0.3.1'), { lo: '0.3.1', hi: '0.4' }); assert.deepEqual(parseSpec('^1.2'), { lo: '1.2', hi: '2' });
assert.deepEqual(parseSpec('~1.2.3'), { lo: '1.2.3', hi: '1.3' }); assert.deepEqual(parseSpec('~=1.4.2'), { lo: '1.4.2', hi: '1.5' });
assert.equal(parseSpec('>=1.0,<2.0').hi, '2.0'); assert.deepEqual(parseSpec('==1.2.3'), { exact: '1.2.3' }); assert.equal(parseSpec('github:a/b'), null);
// a library that picks for you, exact, range, unknown
assert.deepEqual(first('haystack-ai==2.10.0'), ['gpt-4o-mini']);
assert.equal(lib('haystack-ai==2.10.0').options[0].fix, 'OpenAIChatGenerator(model="gpt-6-luna")');
assert.deepEqual(first('crewai[tools]>=0.150,<2'), ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-6-luna']);
assert.match(lib('haystack-ai==99.0.0').why, /newer than the last one/);
assert.match(lib('"dependencies": {"@langchain/openai": "workspace:*"}').why, /could not match this version/);
assert.deepEqual(first('crewai = "^0.150"'), ['gpt-4o-mini']);
assert.deepEqual(first('{"dependencies":{"mem0ai":"3.0.1"}}'), ['gpt-5-mini']); assert.deepEqual(first('mem0ai==0.1.100'), ['gpt-4o-mini']);
assert.equal(run('{"dependencies":{\n  "@langchain/openai": "^0.2.5"\n}}').libs.length, 1); assert.equal(lib('livekit-plugins-openai~=0.7').partial, '0.8.0');
assert.equal(run('langchain-openai-extras==1.0\nmy-crewai==1.0').libs.length, 0);
// dates: the day before, the day itself
assert.equal(run('gpt-4o', '2027-01-13').models[0].state, 'dying'); assert.equal(run('gpt-4o', '2027-01-14').models[0].state, 'dead');
// names in text and errors; no family guessing
const err = run("Error code: 404 - The model `gpt-5-mini` has been deprecated, code: model_not_found").models[0];
assert.deepEqual([err.id, err.state, err.date, err.to], ['gpt-5-mini', 'dead', '2026-12-11', 'gpt-6.1-terra']);
assert.equal(run('MODEL=gpt-6-luna').models[0].state, 'listed-nowhere'); assert.equal(run('model: gpt-4o-2099-01-01').models[0].state, 'listed-nowhere');
assert.equal(run('ft:gpt-4o-mini-2024-07-18:org::abc').models[0].state, 'dying'); assert.equal(run('openai/gpt-4o').models[0].id, 'gpt-4o');
assert.equal(run('"integrity": "sha512-o1/o3+gpt-4o=="').models.length, 0); assert.equal(run('gpt-tokenizer==1 and o1 visa').models.length, 0);
assert.equal(run('"model": "o3"').models[0].id, 'o3');
assert.equal(run('A=1\nM="gpt-4o" # sk-abcdefghijklmnopqrstuv').models[0].lines[0].now, 'M="gpt-6-luna" # [key hidden]'); assert(run('sk-abcdefghijklmnopqrstuv').key);
assert(!run('constructor __proto__ gpt-4').models.some(m => m.id === 'constructor'));
// a replacement is never itself on the shutdown list, and every row has a source
for (const id in data.models) { const s = run(`"${id}"`).models[0]; if (s && s.to) assert(!(s.to in data.models), id + ' -> ' + s.to); assert(data.models[id].src.startsWith('https://developers.openai.com/')); }
for (const l of data.libs) { assert(l.rows.length, l.id); for (const r of l.rows) assert.match(r.src, /^https:\/\/(github\.com|unpkg\.com)\/.+#L\d+$/); }
// the page: one word per event goes to our own counter, never the pasted text
const page = fs.readFileSync(path.join(__dirname, 'site/index.html'), 'utf8');
assert.match(page, /default-src 'none'; connect-src 'self'/); assert(!/XMLHttpRequest|sendBeacon|localStorage|cookie|<img|src="http/.test(page));
assert.equal(page.match(/\bfetch\(/g).length, 1); assert.match(page, /const count = word => .*body: word/); assert.deepEqual(page.match(/\bcount\([^)]*\)/g), ["count('check')", "count('open')"]);
assert(!Object.keys(data.models).some(m => !/\d|^(ada|babbage|curie|davinci)$|^gpt-|latest|stable|computer-use/.test(m)), 'a name that is not a model');
// the error page is written by hand: this fails when OpenAI's table no longer says what it says
const errorPage = fs.readFileSync(path.join(__dirname, 'site/model-has-been-deprecated.html'), 'utf8');
const stops = Object.keys(data.models).filter(m => data.models[m].date === '2027-01-14');
assert.equal(stops.length, 9);
for (const m of stops) { assert(errorPage.includes(m), m); assert.deepEqual(data.models[m].to, ['gpt-6-luna']); }
for (const m of ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini']) assert.equal(run(`The model \`${m}\` has been deprecated`, '2027-01-14').models[0].state, 'dead');
const words = fs.readFileSync(path.join(__dirname, 'functions/n.js'), 'utf8');
for (const w of ['error', 'error-search', 'error-copy', 'order']) assert(errorPage.includes(`'${w}'`) && words.includes(`"${w}"`), w);
console.log('offline checks passed');

(async () => {
  const cache = path.join(__dirname, '.cache'); fs.mkdirSync(cache, { recursive: true });
  let n = 0;
  for (const [url, want] of Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'real-files.json'), 'utf8')))) {
    const f = path.join(cache, `${n++}.txt`);
    if (!fs.existsSync(f)) { const r = await fetch(url); assert(r.ok, `${r.status} ${url}`); fs.writeFileSync(f, await r.text()); }
    const r = run(fs.readFileSync(f, 'utf8'));
    const got = [...r.libs.map(l => `${l.name} ${l.version} -> ${l.options.map(o => o.status.id).join('|') || 'unknown'}`), ...r.models.map(m => `line ${m.lines[0].n}: ${m.id}`)];
    if (process.argv.includes('--show')) console.log(url.split('/').slice(3, 5).join('/'), path.basename(url), got, r.notes);
    else assert.deepEqual(got, want, url);
  }
  if (!process.argv.includes('--show')) console.log(`${n} real public files passed`);
})();
