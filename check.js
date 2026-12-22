// The whole checker. No network, no storage. Same file for the page, the command line and the tests.
const verParts = v => v.split('.').map(Number);
function cmp(a, b) {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const bump = (parts, i) => parts.slice(0, i).concat(parts[i] + 1).join('.');

// "^1.2", ">=1,<2", "~> 0.19", "1.2.3" -> {lo, hi, loOpen, hiClosed} or {exact}; null = cannot read it
function parseSpec(spec, looseIsRange) {
  spec = spec.trim();
  if (!spec || spec === '*' || spec === 'latest') return { lo: '0' };
  if (spec.includes('||')) return null;
  const out = { lo: '0' };
  for (const part of spec.split(/\s*,\s*|\s+(?=[<>=^~!])/)) {
    const m = /^(\^|~>|~=|~|===?|>=|<=|>|<|!=)?\s*v?(\d+(?:\.\d+)*)(\.[*x])?$/.exec(part.trim());
    if (!m) return null;
    const [, op = looseIsRange ? '^' : '==', v, wild] = m, p = verParts(v);
    if (op === '!=') continue;
    if (/^=/.test(op)) {
      if (!wild) return { exact: v };
      out.lo = v; out.hi = bump(p, p.length - 1);
    } else if (op === '^') {
      let i = p.findIndex(n => n > 0); if (i < 0) i = p.length - 1;
      out.lo = v; out.hi = bump(p, i);
    } else if (op === '~') { out.lo = v; out.hi = bump(p, Math.min(1, p.length - 1)); }
    else if (op === '~=' || op === '~>') { out.lo = v; out.hi = bump(p, Math.max(0, p.length - 2)); }
    else if (op[0] === '>') { out.lo = v; out.loOpen = op === '>'; }
    else { out.hi = v; out.hiClosed = op === '<='; }
  }
  return out;
}

// Every place a package can be written. Locked versions win over ranges.
function findPackage(text, name) {
  const n = esc(name), locked = [], ranges = [];
  const all = (re, list) => { for (const m of text.matchAll(re)) list.push(m[1]); };
  all(new RegExp(`"node_modules/(?:[^"]*/node_modules/)?${n}":\\s*\\{\\s*"version":\\s*"([^"]+)"`, 'g'), locked);           // package-lock.json
  all(new RegExp(`^"?${n}@[^\\n]*:\\s*\\n\\s+"?version"?:?\\s+"?([^"\\s]+)`, 'gm'), locked);                                  // yarn.lock
  all(new RegExp(`^\\s*'?/?${n}@(\\d[\\w.-]*)[^\\n]*:`, 'gm'), locked);                                                       // pnpm-lock.yaml
  all(new RegExp(`"${n}":\\s*\\["${n}@([\\w.-]+)"`, 'g'), locked);                                                            // bun.lock
  all(new RegExp(`^name = "${n}"\\r?\\nversion = "([^"]+)"`, 'gm'), locked);                                                  // poetry.lock, uv.lock
  all(new RegExp(`"${n}":\\s*\\{[^{}]*?"version":\\s*"==([^"]+)"`, 'g'), locked);                                             // Pipfile.lock
  all(new RegExp(`^ {4}${n} \\((\\d[\\w.]*)\\)`, 'gm'), locked);                                                              // Gemfile.lock
  if (!locked.length) {
    all(new RegExp(`"${n}":\\s*"([^"]*)"`, 'g'), ranges);                                                                     // package.json
    all(new RegExp(`^[ \\t-]*["']?${n}(?:\\[[^\\]]*\\])?[ \\t]*((?:[=<>~!]=?=?[ \\t]*[\\d][\\w.*]*[ \\t,]*)*)(?=["';#\\s]|$)(?!["']?[ \\t]*[:=][ \\t]*["'{])`, 'gm'), ranges); // requirements.txt, pyproject list
    for (const m of text.matchAll(new RegExp(`^"?${n}"?\\s*=\\s*(?:"([^"]*)"|\\{[^}]*version\\s*=\\s*"([^"]*)")`, 'gm'))) ranges.push('poetry:' + (m[1] ?? m[2])); // poetry
    for (const m of text.matchAll(new RegExp(`^\\s*gem ["']${n}["'](?:,\\s*["']([^"']+)["'])?`, 'gm'))) ranges.push(m[1] || '');  // Gemfile
  }
  return { locked: [...new Set(locked)], ranges: [...new Set(ranges.map(s => s.trim()))] };
}

function findSpring(text) {
  if (!/spring-ai/.test(text) || !/spring-ai-(?:starter-model-openai|openai)\b/.test(text)) return null;
  const m = /<spring-ai\.version>\s*([\d.]+)[^<]*</.exec(text)
    || /<artifactId>spring-ai-(?:bom|openai|starter-model-openai)<\/artifactId>\s*<version>\s*([\d.]+)[^<]*</.exec(text)
    || /spring-ai-(?:bom|openai|starter-model-openai):([\d.]+)/.exec(text)
    || /spring-?ai-?version['"]?\]?\s*(?:,|=|:)?\s*['"]([\d.]+)/i.exec(text);
  // milestones and snapshots are not in the table
  if (!m || /^[-.]?(?:SNAPSHOT|M\d|RC\d)/i.test(text.slice(m.index + m[0].indexOf(m[1]) + m[1].length))) return { locked: [m ? 'pre-release' : 'version not found'], ranges: [] };
  return { locked: [m[1]], ranges: [] };
}

function modelStatus(id, data, today) {
  const base = id.replace(/^ft:/, '').split(':')[0];
  const row = Object.hasOwn(data.models, base) ? data.models[base] : null;
  if (!row) return { id, state: 'listed-nowhere', src: data.page };
  const days = Math.round((Date.parse(row.date) - Date.parse(today)) / 864e5);
  let to = row.to[0];
  for (let i = 0; i < 5 && to && Object.hasOwn(data.models, to); i++) to = data.models[to].to[0]; // the replacement may be retired too
  return { id, state: days <= 0 ? 'dead' : 'dying', date: row.date, days, to: to || null, src: row.src };
}

function rowsFor(lib, spec) {
  if (spec.exact) return lib.rows.filter(r => cmp(spec.exact, r.from) >= 0 && cmp(spec.exact, r.to) <= 0);
  return lib.rows.filter(r => {
    const lo = cmp(r.to, spec.lo), hi = spec.hi ? cmp(r.from, spec.hi) : -1;
    return (spec.loOpen ? lo > 0 : lo >= 0) && (spec.hiClosed ? hi <= 0 : hi < 0);
  });
}
const fixLine = (lib, version, to) => {
  const rule = lib.fix.filter(f => cmp(version, f[0]) >= 0).pop() || lib.fix[0];
  return rule[1].replaceAll('NEW', to);
};

function check(text, data, today) {
  const out = { key: /\b(?:sk-[\w-]{16,}|AKIA[A-Z0-9]{16}|ghp_\w{20,}|AIza[\w-]{30,})/.test(text), azure: /azure/i.test(text), libs: [], models: [], notes: [] };
  const isJs = /"(?:dev|peer)?[dD]ependencies"\s*:|"lockfileVersion"|^lockfileVersion:|^# yarn lockfile/m.test(text);

  for (const lib of data.libs) {
    if (lib.names[0] === 'mem0ai' && (lib.eco === 'js') !== isJs) continue; // same name on npm and PyPI
    let found = null;
    if (lib.id === 'spring-ai') found = findSpring(text);
    else for (const name of lib.names) { const f = findPackage(text, name); if (f.locked.length || f.ranges.length) { found = f; break; } }
    if (!found) continue;
    for (const raw of found.locked.length ? found.locked : found.ranges) {
      const poetry = raw.startsWith('poetry:'), shown = raw.replace('poetry:', '');
      const spec = found.locked.length ? (/^\d+(?:\.\d+)*$/.test(raw) ? { exact: raw } : null) : parseSpec(shown, poetry);
      const rows = spec ? rowsFor(lib, spec) : [];
      const f = { lib: lib.label, name: lib.id === 'spring-ai' ? 'spring-ai' : lib.names[0], version: shown || 'any version', exact: !!(spec && spec.exact), call: lib.call, env: lib.env, options: [] };
      for (const r of rows) {
        const status = modelStatus(r.model, data, today);
        f.options.push({ from: r.from, to: r.to, src: r.src, status, newest: r.to === lib.latest, fix: status.to && fixLine(lib, spec.exact || r.from, status.to) });
      }
      if (rows.length && !spec.exact && cmp(spec.lo, rows[0].from) < 0) f.partial = rows[0].from;
      if (!rows.length) f.why = !spec ? 'We could not match this version. It is a pre-release, a link, an unusual range, or it is set in another file.'
        : spec.exact && cmp(spec.exact, lib.latest) > 0 ? `This version is newer than the last one we read (${lib.latest}, on ${data.read}).`
        : 'We did not find a default model in the source of this version.';
      out.libs.push(f);
    }
  }

  // model names written out in the text
  const seen = new Map();
  text.split(/\r?\n/).forEach((line, i) => {
    if (/integrity|sha\d{3}|resolved "|"resolved"|checksum/i.test(line)) return;
    for (const m of line.matchAll(/(?<![\w@./-])(?:openai[/:])?((?:ft:)?(?:gpt-[\w.-]*\w|chatgpt-[\w.-]*\w|o[134](?:-[\w.-]*\w)?|tts-1[\w.-]*|whisper-1|dall-e-[23]|sora-2[\w.-]*|computer-use-preview[\w-]*|codex-mini-latest|(?:babbage|davinci)-002)(?::[\w:-]+)?)(?![\w/@-])/g)) {
      const id = m[1], base = id.replace(/^ft:/, '').split(':')[0], known = Object.hasOwn(data.models, base);
      if (/^o\d$/.test(id) && !/["'`=:]\s*(?:openai\/)?$/.test(line.slice(0, m.index + m[0].length - id.length))) continue;
      if (!known && !/^(?:gpt-\d|gpt-(?:image|audio|realtime|live)|o\d-|tts|chatgpt-)/.test(base)) continue;
      if (/^gpt-oss/.test(base)) continue;
      if (!seen.has(id)) { const s = modelStatus(id, data, today); s.lines = []; seen.set(id, s); out.models.push(s); }
      const s = seen.get(id);
      if (s.lines.length < 20) s.lines.push({ n: i + 1, now: s.to ? line.slice(0, m.index) + m[0].replace(id, s.to) + line.slice(m.index + m[0].length) : null });
    }
  });
  for (const s of out.models) for (const l of s.lines) if (l.now) l.now = l.now.trim().replace(/\b(?:sk-|ghp_|AIza|AKIA)[\w-]+/g, '[key hidden]').slice(0, 200);

  const has = n => { const f = findPackage(text, n); return f.locked.length || f.ranges.length; };
  if (has('llama-index') && !out.libs.some(l => l.name === 'llama-index-llms-openai'))
    out.notes.push('llama-index installs llama-index-llms-openai, and that package picks the model. Run "pip freeze" and paste the result to see its version.');
  if (has('openai') && !out.libs.length && !out.models.length)
    out.notes.push('The openai package has no default chat model: the name is written in your own code or settings. Paste the file that calls it.');
  if (!out.models.length && /model_not_found|has been deprecated/.test(text))
    out.notes.push('This error does not name a model we recognise. Paste the full message, including the part that says which model.');
  return out;
}
if (typeof module !== 'undefined') module.exports = { check, parseSpec, cmp };
