// Lists every package that ships inside the app, with its license. Run after changing dependencies.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
// Parts of the window are bundled from development packages, so they ship too.
const bundled = ['node_modules/react', 'node_modules/react-dom', 'node_modules/scheduler', 'node_modules/electron', 'node_modules/@fontsource-variable/literata', 'node_modules/@fontsource-variable/instrument-sans'];
const ship = Object.entries(lock).filter(([k, v]) => k.startsWith('node_modules/') && (!v.dev || bundled.includes(k)) && !(v.optional && !/canvas-win32-x64/.test(k)));
const rows = [];
const texts = [];
for (const [k, v] of ship) {
  const name = k.split('node_modules/').at(-1);
  const dir = path.join(root, k);
  const pkg = existsSync(path.join(dir, 'package.json')) ? JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) : {};
  const license = v.license ?? (typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? pkg.licenses?.[0]?.type) ?? 'See the package';
  rows.push(`| ${name} | ${v.version} | ${license} |`);
  const file = existsSync(dir) && readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.|$|-)/i.test(f));
  if (file) texts.push(`## ${name} ${v.version}\n\n\`\`\`\n${readFileSync(path.join(dir, file), 'utf8').trim()}\n\`\`\``);
}
writeFileSync(path.join(root, 'THIRD-PARTY.md'), `# Software and fonts used by VistaFlix Studio Screenwriter

These packages are part of the installed app. Electron also contains Chromium and Node.js; their notices are in \`LICENSES.chromium.html\` in the folder where the app is installed.

The screenplay font is Courier Prime by Quote-Unquote Apps, and the Editor Guide font is Source Sans 3 by Adobe, both under the SIL Open Font License 1.1. English text recognition uses the Tesseract language data, under the Apache License 2.0. The built-in example adapts "An Occurrence at Owl Creek Bridge" by Ambrose Bierce (1890), which is in the public domain.

| Package | Version | License |
| --- | --- | --- |
${rows.sort().join('\n')}

# License texts

${texts.join('\n\n')}
`);
console.log(`${rows.length} packages, ${texts.length} license texts`);
