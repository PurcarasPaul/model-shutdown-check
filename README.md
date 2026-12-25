# GPT-4o API deprecation date: 14 January 2027. Which OpenAI model does my app use?

If your code never names a model, your library picked one for you. Some of those are already switched off, and `gpt-4o`, `gpt-4o-mini`, `gpt-4.1` and `gpt-4.1-mini` stop in the API on **14 January 2027**.

**Check yours: https://model-shutdown-check.pages.dev**

Paste a package file, a config or an error message. You get the model, its switch-off date and the line to change. Your text stays in the browser. The site counts page opens and checks, without cookies, and never sees what you paste.

Already got `404 model_not_found`, "The model `gpt-4o` has been deprecated"? [The line to change, per library](https://model-shutdown-check.pages.dev/model-has-been-deprecated).

## In a terminal or in CI

Needs Node.js, no packages to install.

```
git clone https://github.com/PurcarasPaul/model-shutdown-check
node model-shutdown-check/cli.js package.json requirements.txt .env
```

It exits with 1 when it finds a model that is switched off or has a date, so it can stop a build.

## Libraries it knows

LangChain (Python, JavaScript), LlamaIndex, Mem0 (Python, JavaScript), CrewAI, Spring AI, Haystack, Pipecat, LiveKit Agents (Python, JavaScript), Langchain.rb and others. The page has the full list. It reads `package.json`, `package-lock.json`, `requirements.txt`, `uv.lock`, `pom.xml`, `.env`, plain code and error text.

## Where the answers come from

- Dates and replacements: [OpenAI's deprecations page](https://developers.openai.com/api/docs/deprecations). Its table is copied to `data.json` with the date it was read.
- What a library picks: that library's published source code. Every row in `data.json` links to the exact line.
- Not in the table means the answer is "unknown". It doesn't guess.

## What it can't see

- Voice, image and embedding defaults. It covers the default chat model only.
- A model set in a dashboard, in another file or in your hosting settings.
- Every single release. The first and last release of each version line were read, plus each change found between them.
- Azure, which has [its own dates](https://learn.microsoft.com/azure/ai-services/openai/concepts/model-retirements).

## Can't change it yourself?

[Open an issue](https://github.com/PurcarasPaul/model-shutdown-check/issues) and say what your app is built with. Wrong or missing row? Same place. Issues are public, so leave out API keys and passwords.

## Work on it

- `node test.js` runs the offline checks, then checks real public files.
- `python -I build.py` rereads all sources (about 5 minutes) and writes `data.json` and `site/index.html`.
- `python -I build.py --page` only rebuilds the page.

Not affiliated with OpenAI or the libraries named here. MIT licence.
