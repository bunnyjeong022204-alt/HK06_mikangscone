import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
// Each annotation lives on its interaction handler. Rebuilds drop removed handlers' tips.
const files = ['src/app.js', 'src/basic-note.js', 'electron/main.js',
  'pet/src/renderer/main.ts', 'pet/src/renderer/EmptyRosterPaper.ts'];
const tips = [];
const ids = new Set();
for (const file of files) {
  const source = fs.readFileSync(path.join(project, file), 'utf8');
  for (const match of source.matchAll(/\/\/ @pet-tip (\S+) (.+)$/gm)) {
    const [, id, instruction] = match;
    if (ids.has(id)) throw new Error('Duplicate pet tip: ' + id);
    ids.add(id);
    tips.push({ id, instruction: instruction.trim() });
  }
}
// Tips registered directly by renderer gestures and memo-tab bindings share this catalogue.
const required = new Set(ids);
for (const file of ['src/app.js', 'pet/src/renderer/main.ts']) {
  const source = fs.readFileSync(path.join(project, file), 'utf8');
  for (const pattern of [/id:\s*'([^']+)',\s*instruction:/g, /registerGesture\('([^']+)'/g, /onGesture\('[^']+',\s*'([^']+)'/g]) {
    for (const match of source.matchAll(pattern)) required.add(match[1]);
  }
}
const dialogue = JSON.parse(fs.readFileSync(path.join(project, 'pet/src/renderer/guideDialogue.json'), 'utf8'));
const speakers = ['basic-memoring', 'mono-cat', 'vintage-teddy', 'block-dino', 'coral-otter', 'pastel-octopus'];
for (const id of required) {
  const lines = speakers.map(speaker => dialogue[id]?.[speaker]?.trim());
  if (lines.some(line => !line) || new Set(lines).size !== speakers.length) {
    throw new Error('Write a distinct guide line for each pet in guideDialogue.json: ' + id);
  }
}
const dest = path.join(project, 'dist-pet/main/hidden-guides.json');
fs.mkdirSync(path.dirname(dest), {recursive:true});
fs.writeFileSync(dest, JSON.stringify(tips, null, 2) + '\n');
