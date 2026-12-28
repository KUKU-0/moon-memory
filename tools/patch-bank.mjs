import fs from 'node:fs';

const files = ['append.mjs', 'check.mjs', 'close.mjs', 'daily.mjs', 'flip.mjs', 'search.mjs', 'shrink.mjs', 'wake.mjs'];

for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  const before = s;
  s = s.replace(/const ROOT = join\(HERE, '\.\.'\);/, 'const ROOT = BANK;');
  s = s.replace(/join\(HERE, '\.\.', '/g, "join(BANK, '");
  if (!s.includes("from './bank.mjs'")) {
    s = s.replace(
      /(\n)(const HERE = dirname\(fileURLToPath\(import\.meta\.url\)\);)/,
      "$1import { BANK } from './bank.mjs';$1$2",
    );
  }
  if (s !== before) {
    fs.writeFileSync(f, s);
    console.log('改了 ' + f);
  }
}
