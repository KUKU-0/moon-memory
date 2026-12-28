#!/usr/bin/env node
// 每天跑一次：缩 → 收尾 → 报个数。
//
//   node tools/daily.mjs

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { BANK } from './bank.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = BANK;
const failures = [];

function run(script) {
  const r = spawnSync(process.execPath, [join(HERE, script)], { stdio: 'inherit' });
  if (r.error || r.status !== 0) {
    failures.push(script);
    console.log(`（${script} 出错，退出码 ${r.error ? r.error.message : r.status}）`);
  }
}

console.log('──── 缩 ────');
run('shrink.mjs');

console.log('');
console.log('──── 收尾 ────');
run('close.mjs');

console.log('');
console.log('──── 今天写了几条 ────');
{
  const p = join(ROOT, 'raw.md');
  if (existsSync(p)) {
    const doc = readFileSync(p, 'utf8');
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const i = doc.lastIndexOf(`## ${today}`);
    const n = i === -1 ? 0 : (doc.slice(i).match(/^\[\d+\]/gm) || []).length;
    if (n === 0) console.log(`  ⚠ 今天 0 条。要么没聊，要么每轮忘了存——后者是永久的损失。`);
    else console.log(`  今天 ${n} 条`);
  }
}

if (failures.length) {
  console.error(`✗ 收尾没做完：${failures.join('、')} 出错。`);
  process.exitCode = 1;
}

console.log('');
console.log('──── 现在多大 ────');
for (const f of ['raw.md', 'memory.md', 'where.md']) {
  const p = join(ROOT, f);
  if (existsSync(p)) {
    const size = statSync(p).size;
    const kb = (size / 1024).toFixed(1);
    console.log(`  ${f.padEnd(12)} ${kb} KB`);
  } else {
    console.log(`  ${f.padEnd(12)} （还没有）`);
  }
}
