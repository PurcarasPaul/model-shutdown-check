#!/usr/bin/env node
// node cli.js package.json requirements.txt .env ...   Reads the files, prints the answer, sends nothing.
const fs = require('fs'), path = require('path'), { check } = require('./check.js');
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
const today = new Date().toISOString().slice(0, 10), files = process.argv.slice(2);
if (!files.length) { console.error('Usage: node cli.js <file> [more files]'); process.exit(2); }
const say = s => s.state === 'dead' ? `${s.id} was shut down on ${s.date}` : s.state === 'dying' ? `${s.id} stops on ${s.date} (${s.days} days)` : `${s.id}: no shutdown date on OpenAI's list, read ${data.read}`;
let bad = false;
for (const file of files) {
  const r = check(fs.readFileSync(file, 'utf8'), data, today);
  console.log(`\n${file}`);
  for (const l of r.libs) {
    console.log(`  ${l.name} ${l.version}, when your code names no model:`);
    if (l.why) console.log(`    unknown. ${l.why}`);
    if (l.partial) console.log(`    before ${l.partial}: unknown`);
    for (const o of l.options) {
      bad ||= o.status.state !== 'listed-nowhere';
      console.log(`    ${o.from} to ${o.to}: ${say(o.status)}${o.fix ? `\n      change to: ${o.fix}` : ''}\n      ${o.src}`);
    }
  }
  for (const s of r.models) {
    bad ||= s.state !== 'listed-nowhere';
    console.log(`  line ${s.lines.map(l => l.n).join(', ')}: ${say(s)}${s.to ? `, move to ${s.to}` : ''}\n      ${s.src}`);
  }
  for (const n of r.notes) console.log(`  ${n}`);
  if (!r.libs.length && !r.models.length && !r.notes.length) console.log('  unknown: no library from our table and no model name found.');
  if (r.azure) console.log('  Azure has its own dates: https://learn.microsoft.com/azure/ai-services/openai/concepts/model-retirements');
}
process.exit(bad ? 1 : 0);
