"""Builds data.json from public sources and writes index.html from template.html + check.js.
  python -I build.py          read everything again (about 5 minutes)
  python -I build.py --page   only rebuild index.html
It reads source text over HTTPS. It never installs or runs the libraries."""
import json, re, sys, html, datetime, urllib.request, urllib.error, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE = Path(__file__).parent
DEP = 'https://developers.openai.com/api/docs/deprecations'
GH = 'https://raw.githubusercontent.com/'
SPRING_AUTO = 'auto-configurations/models/spring-ai-autoconfigure-model-openai/src/main/java/org/springframework/ai/model/openai/autoconfigure/OpenAiChatProperties.java'
SPRING_OPT = 'models/spring-ai-openai/src/main/java/org/springframework/ai/openai/OpenAiChatOptions.java'
LLAMA = 'llama-index-integrations/llms/llama-index-llms-openai/'
OAI_JS = GH + 'openai/openai-agents-js/v{v}/packages/agents-core/src/defaultModel.ts'
# reg: registry. names: package names that match. files: (url, regex), the first file that has the regex wins,
# except "stop": if that file exists, later ones are not tried. fix: (from version, line), last one that applies wins.
LIBS = [
 dict(id='langchain-openai', label='LangChain for Python', reg='pypi', names=['langchain-openai'], call='ChatOpenAI()',
  files=[(GH+'langchain-ai/langchain/langchain-openai=={v}/libs/partners/openai/langchain_openai/chat_models/base.py', r'model_name: str = Field\(\s*default="([^"]+)"')],
  fix=[('0', 'ChatOpenAI(model="NEW")')]),
 dict(id='@langchain/openai', label='LangChain for JavaScript', reg='npm', names=['@langchain/openai'], call='new ChatOpenAI()',
  files=[('https://unpkg.com/@langchain/openai@{v}/dist/chat_models/base.js', r'\n\s+model = "([^"]+)"'),
         ('https://unpkg.com/@langchain/openai@{v}/dist/chat_models.js', r'(?:\n\s+model = |"model", \{[^}]*?value: )"([^"]+)"')],
  fix=[('0', 'new ChatOpenAI({ model: "NEW" })')]),
 dict(id='llama-index-llms-openai', label='LlamaIndex for Python', reg='llama', names=['llama-index-llms-openai'], call='OpenAI()',
  files=[(GH+'run-llama/llama_index/{v}/'+LLAMA+'llama_index/llms/openai/base.py', r'DEFAULT_OPENAI_MODEL = "([^"]+)"')],
  fix=[('0', 'Settings.llm = OpenAI(model="NEW")')]),
 dict(id='mem0ai-py', label='Mem0 for Python', reg='pypi', names=['mem0ai'], call='Memory()',
  files=[(GH+'mem0ai/mem0/v{v}/mem0/llms/openai.py', r'self\.config\.model = "([^"]+)"')],
  fix=[('0', 'Memory.from_config({"llm": {"provider": "openai", "config": {"model": "NEW"}}})')]),
 dict(id='mem0ai-js', label='Mem0 for JavaScript', reg='npm', names=['mem0ai'], call='new Memory()',
  files=[('https://unpkg.com/mem0ai@{v}/dist/oss/index.js', r'OpenAILLM = class \{[\s\S]{0,600}?config\.model \|\| "([^"]+)"')],
  fix=[('0', 'new Memory({ llm: { provider: "openai", config: { model: "NEW" } } })')]),
 dict(id='crewai', label='CrewAI', reg='pypi', names=['crewai'], call='Agent()',
  files=[(GH+'crewAIInc/crewAI/{v}/'+p, r'\nDEFAULT_LLM_MODEL = "([^"]+)"') for p in
         ('lib/crewai/src/crewai/constants.py', 'lib/crewai/src/crewai/cli/constants.py', 'src/crewai/cli/constants.py')],
  fix=[('0', 'Agent(..., llm="NEW")')], env='MODEL'),
 dict(id='haystack-ai', label='Haystack', reg='pypi', names=['haystack-ai'], call='OpenAIChatGenerator()',
  files=[(GH+'deepset-ai/haystack/v{v}/haystack/components/generators/chat/openai.py', r' model: str = "([^"]+)"')],
  fix=[('0', 'OpenAIChatGenerator(model="NEW")')]),
 dict(id='openai-agents-py', label='OpenAI Agents SDK for Python', reg='pypi', names=['openai-agents'], call='Agent()',
  files=[(GH+'openai/openai-agents-python/v{v}/src/agents/models/default_models.py', r'OPENAI_DEFAULT_MODEL_ENV_VARIABLE_NAME,\s*"([^"]+)"', 'stop'),
         (GH+'openai/openai-agents-python/v{v}/src/agents/models/openai_provider.py', r'\nDEFAULT_MODEL: str = "([^"]+)"')],
  fix=[('0', 'Agent(..., model="NEW")')], env='OPENAI_DEFAULT_MODEL'),
 dict(id='openai-agents-js', label='OpenAI Agents SDK for JavaScript', reg='npm', names=['@openai/agents', '@openai/agents-core', '@openai/agents-openai'], call='new Agent()',
  files=[(OAI_JS, r"VARIABLE_NAME\]\?\.toLowerCase\(\)\s*\?\?\s*'([^']+)'", 'stop'),
         (GH+'openai/openai-agents-js/v{v}/packages/agents-openai/src/defaults.ts', r"DEFAULT_OPENAI_MODEL = '([^']+)'")],
  fix=[('0', 'new Agent({ ..., model: "NEW" })')], env='OPENAI_DEFAULT_MODEL'),
 dict(id='agno', label='Agno', reg='pypi', names=['agno'], call='Agent()',
  files=[(GH+'agno-agi/agno/v{v}/libs/agno/agno/agent/'+f, r'\.model = OpenAI\w+\(id="([^"]+)"\)') for f in ('agent.py', '_init.py')],
  fix=[('0', 'Agent(model=OpenAIChat(id="NEW"))')]),
 dict(id='graphiti-core', label='Graphiti', reg='pypi', names=['graphiti-core'], call='OpenAIClient()',
  files=[(GH+'getzep/graphiti/v{v}/graphiti_core/llm_client/'+f, r"\nDEFAULT_MODEL = '([^']+)'") for f in ('openai_base_client.py', 'openai_client.py')],
  fix=[('0', 'OpenAIClient(config=LLMConfig(model="NEW", small_model="NEW"))')]),
 dict(id='pipecat-ai', label='Pipecat', reg='pypi', names=['pipecat-ai'], call='OpenAILLMService()',
  files=[(GH+'pipecat-ai/pipecat/v{v}/src/pipecat/services/openai/llm.py', r'\n\s+model(?:: str)?\s?=\s?"([^"]+)"')],
  fix=[('0', 'OpenAILLMService(..., model="NEW")'), ('0.0.105', 'OpenAILLMService(..., settings=OpenAILLMService.Settings(model="NEW"))')]),
 dict(id='livekit-plugins-openai', label='LiveKit Agents for Python', reg='pypi', names=['livekit-plugins-openai'], call='openai.LLM()',
  files=[(GH+'livekit/agents/'+t+'@{v}/livekit-plugins/livekit-plugins-openai/livekit/plugins/openai/llm.py', r'def __init__\([^)]*?model: str \| ChatModels = "([^"]+)"') for t in ('livekit-agents', 'livekit-plugins-openai')],
  fix=[('0', 'openai.LLM(model="NEW")')]),
 dict(id='@livekit/agents-plugin-openai', label='LiveKit Agents for JavaScript', reg='npm', names=['@livekit/agents-plugin-openai'], call='new openai.LLM()',
  files=[('https://unpkg.com/@livekit/agents-plugin-openai@{v}/dist/llm.js', r'defaultLLMOptions = \{\s*model: "([^"]+)"')],
  fix=[('0', 'new openai.LLM({ model: "NEW" })')]),
 dict(id='spring-ai', label='Spring AI (Spring Boot starter)', reg='tags:spring-projects/spring-ai', names=['spring-ai-starter-model-openai', 'spring-ai-openai', 'spring-ai-bom'], call='the auto-configured ChatClient',
  files=[(GH+'spring-projects/spring-ai/v{v}/'+SPRING_AUTO, r'DEFAULT_CHAT_MODEL = "([^"]+)"'),
         (GH+'spring-projects/spring-ai/v{v}/'+SPRING_OPT, r'DEFAULT_CHAT_MODEL = ChatModel\.(GPT_\w+)\.')],
  fix=[('0', 'spring.ai.openai.chat.options.model=NEW'), ('2.0.0', 'spring.ai.openai.chat.model=NEW')]),
 dict(id='langchainrb', label='Langchain.rb', reg='tags:patterns-ai-core/langchainrb', names=['langchainrb'], call='Langchain::LLM::OpenAI.new',
  files=[(GH+'patterns-ai-core/langchainrb/{v}/lib/langchain/llm/openai.rb', r'chat_(?:completion_model_name|model): "([^"]+)"')],
  fix=[('0', 'Langchain::LLM::OpenAI.new(api_key: ..., default_options: { chat_completion_model_name: "NEW" })'), ('0.19.0', 'Langchain::LLM::OpenAI.new(api_key: ..., default_options: { chat_model: "NEW" })')]),
]
SPRING_ENUM = {'GPT_4_O': 'gpt-4o', 'GPT_4_O_MINI': 'gpt-4o-mini', 'GPT_5_MINI': 'gpt-5-mini', 'GPT_5_4_MINI': 'gpt-5.4-mini'}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'model-shutdown-check table builder'})
    for attempt in range(3):
        try:
            return urllib.request.urlopen(req, timeout=60).read().decode('utf8', 'replace')
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            if attempt == 2: raise
        except OSError:
            if attempt == 2: raise

def key(v): return [int(x) for x in v.split('.')]
def stable(vs): return sorted({v for v in vs if re.fullmatch(r'\d+(\.\d+)+', v)}, key=key)

def versions(lib):
    """-> list of (version, value for {v} in the url)"""
    kind, name = lib['reg'], lib['names'][0]
    if kind == 'pypi':
        rel = json.loads(get(f'https://pypi.org/pypi/{name}/json'))['releases']
        return [(v, v) for v in stable(v for v, f in rel.items() if f)]
    if kind == 'npm':
        return [(v, v) for v in stable(json.loads(get('https://registry.npmjs.org/' + name.replace('/', '%2F')))['versions'])]
    repo = 'run-llama/llama_index' if kind == 'llama' else kind[5:]
    refs = re.findall(r'refs/tags/([^\s^]+)$', get(f'https://github.com/{repo}.git/info/refs?service=git-upload-pack').replace('\0', '\n'), re.M)
    tags = stable(t.lstrip('v') for t in refs)
    if kind != 'llama': return [(v, v) for v in tags]
    # LlamaIndex tags the whole repo, so the package's own version is read from its pyproject at each tag
    main = json.loads(get(f'https://api.github.com/repos/{repo}/commits/main'))['sha']
    tags = ['v' + t for t in tags if key(t) >= [0, 10]] + [main]
    with ThreadPoolExecutor(4) as ex:
        toml = ex.map(lambda t: get(f'{GH}{repo}/{t}/{LLAMA}pyproject.toml'), tags)
    out = {}
    for t, s in zip(tags, toml):
        m = s and re.search(r'^version = "([\d.]+)"', s, re.M)
        if m: out.setdefault(m[1], t)
    return sorted(out.items(), key=lambda p: key(p[0]))

def page(url):  # the link a person opens
    m = re.match(re.escape(GH) + r'([^/]+/[^/]+)/(.+?)/((?:libs|lib|src|llama-index-integrations|mem0|haystack|packages|graphiti_core|livekit-plugins|auto-configurations|models)/.*)', url)
    return f'https://github.com/{m[1]}/blob/{m[2]}/{m[3]}' if m else url

def read(lib, ref):
    for url, rx, *stop in lib['files']:
        url = url.format(v=ref); text = get(url)
        if text is None: continue
        m = re.search(rx, text)
        if m:
            model = SPRING_ENUM[m[1]] if m[1].startswith('GPT_') else m[1]
            line = text[:m.start(1)].count('\n') + 1
            return model, page(url) + f'#L{line}'
        if stop: return None
    return None

def table(lib):
    vs = versions(lib); got = {}
    def at(i):
        if i not in got: got[i] = read(lib, vs[i][1])
        return got[i]
    val = lambda i: (at(i) or [None])[0]
    # read the first and last release of every minor line, then halve every gap where the answer changes
    marks = sorted({i for i, (v, _) in enumerate(vs) if i in (0, len(vs)-1) or key(vs[i-1][0])[:2] != key(v)[:2] or key(vs[i+1][0])[:2] != key(v)[:2]})
    with ThreadPoolExecutor(4) as ex: list(ex.map(at, marks))
    def halve(a, b):
        if b - a > 1 and val(a) != val(b):
            m = (a + b) // 2; halve(a, m); halve(m, b)
    for a, b in zip(marks, marks[1:]): halve(a, b)
    rows = []
    for i in sorted(got):
        if got[i] is None: rows.append(None); continue
        model, src = got[i]
        if rows and rows[-1] and rows[-1]['model'] == model: rows[-1].update(to=vs[i][0], src=src)
        else: rows.append({'from': vs[i][0], 'to': vs[i][0], 'model': model, 'src': src})
    print(f"{lib['id']}: {len(vs)} releases, {len(got)} read", *(f"{r['from']}..{r['to']}={r['model']}" for r in rows if r), sep='\n   ', flush=True)
    return {**{k: lib[k] for k in ('id', 'label', 'names', 'call', 'fix')}, 'env': lib.get('env'),
            'eco': {'pypi': 'py', 'llama': 'py', 'npm': 'js'}.get(lib['reg'], 'jvm' if 'spring' in lib['id'] else 'rb'),
            'latest': vs[-1][0], 'rows': [r for r in rows if r]}

def models():
    md = get(DEP + '.md'); out = {}; anchor = ''
    # this table is about regions and speed tiers of models that keep running, so its names are not retired models
    md, n = re.subn(r'(?s)## Feature and endpoint deprecations.*?(?=\n## )', '', md); assert n == 1, 'OpenAI page changed: read it by hand'
    for line in md.splitlines():
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        d = re.match(r'\*\*(\w{3} \d+, \d{4})\*\*', cells[0])
        if not line.startswith('|') or not d: continue
        a = re.search(r'<a id="([^"]+)"', cells[1]); anchor = a[1] if a else anchor
        repl = next((c for c in cells[2:-1] if 'Deprecated' not in c), '')
        for m in re.findall(r'`([^`]+)`', cells[1]):
            if not re.fullmatch(r'[a-z0-9][\w.-]+', m): continue
            out.setdefault(m, {'date': datetime.datetime.strptime(d[1], '%b %d, %Y').date().isoformat(),
                               'to': re.findall(r'`([a-z][\w.-]+)`', repl), 'src': f'{DEP}#{anchor}'})
    assert out['gpt-4o']['date'] == '2027-01-14' and len(out) > 80, 'OpenAI page changed: read it by hand'
    return out

def day(iso): d = datetime.date.fromisoformat(iso); return f'{d.day} {d:%B %Y}'

def build_page():
    data = json.loads((HERE/'data.json').read_text('utf8')); models_ = data['models']; e = html.escape
    rows = []
    for l in data['libs']:
        r = l['rows'][-1]; m = models_.get(r['model'])
        if r['to'] != l['latest']: continue
        rows.append((m['date'] if m else '9999', f"<tr><th scope=row>{e(l['label'])}<small>{e(l['names'][0])} {r['to']}</small></th><td><a href=\"{e(r['src'])}\" rel=noreferrer><code>{e(r['model'])}</code></a></td>"
                    + (f"<td><a href=\"{e(m['src'])}\" rel=noreferrer>{day(m['date'])}</a></td></tr>" if m else '<td>no date announced</td></tr>')))
    groups = {}
    for name, m in models_.items():
        if m['date'] > data['read']: groups.setdefault((m['date'], tuple(m['to']), m['src']), []).append(name)
    dates = ''.join(f"<tr><th scope=row><a href=\"{e(src)}\" rel=noreferrer>{day(d)}</a></th><td>{' '.join(f'<code>{e(n)}</code>' for n in names)}</td><td>{' or '.join(f'<code>{e(t)}</code>' for t in to) or 'see the page'}</td></tr>"
                    for (d, to, src), names in sorted(groups.items()))
    out = (HERE/'template.html').read_text('utf8')
    for mark, value in {'/*CHECK*/': (HERE/'check.js').read_text('utf8'), '<!--LIBS-->': ''.join(r for _, r in sorted(rows)), '<!--DATES-->': dates, '<!--READ-->': day(data['read']),
                        '<!--COUNT-->': str(len(data['libs'])), '/*DATA*/': json.dumps(data, separators=(',', ':')).replace('<', '\\u003c')}.items():
        assert mark in out, mark
        out = out.replace(mark, value)
    (HERE/'site/index.html').write_text(out, 'utf8', newline='\n')

if __name__ == '__main__':
    if '--page' not in sys.argv:
        out = {'read': datetime.date.today().isoformat(), 'page': DEP, 'models': models(), 'libs': [table(l) for l in LIBS]}
        (HERE/'data.json').write_text(json.dumps(out, indent=1), 'utf8', newline='\n')
    build_page()
