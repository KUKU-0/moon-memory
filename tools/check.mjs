#!/usr/bin/env node
// 对账：这轮他说了几次，原文里存了几条。
//
//   node tools/check.mjs 3        ← 3 = 这一轮你亲眼看到他发了几次
//
// 为什么要有这个：靠自觉"每轮都存"会漏。漏了不会报错，只会静默少一条。
// 对账把这件事变成一个数字——数字落盘，漏存才看得见。
//
// 数对不上就给非零退出码。这是给系统看的，不是给规矩看的。

import { readFileSync, writeFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from './bank.mjs';

const ROOT = BANK;
const FILE = join(ROOT, 'raw.md');
const LOG = join(ROOT, 'logs', 'check.log');

const said = Number(process.argv[2]);
const fromArg = process.argv.includes('--from')
  ? process.argv[process.argv.indexOf('--from') + 1]
  : null;
const fromSeq = fromArg ? Number(String(fromArg).replace(/[^\d]/g, '')) : 0;
const spotCheck = process.argv.includes('--抽查');

if (!Number.isFinite(said) && !spotCheck) {
  console.error('用法：node tools/check.mjs <这一轮他说了几次> [--from 0055]');
  console.error('      node tools/check.mjs --抽查      ← 抽一条存下来的他的话，念给他听，问是不是一字不差');
  console.error('  --from：从第几条之后开始数。醒来时会告诉你这个数字。');
  process.exit(1);
}

if (!existsSync(FILE)) {
  console.error('找不到 raw.md —— 对账做不了。');
  process.exit(1);
}

const now = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
const hhmm = `${p2(now.getHours())}:${p2(now.getMinutes())}`;
const mmdd = `${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;

const doc = readFileSync(FILE, 'utf8');
const i = doc.lastIndexOf(`## ${day}`);
const todayPart = i === -1 ? '' : doc.slice(i);
const stored = (todayPart.match(/^\[\d+\] \d{2}:\d{2} 主人$/gm) || []).filter((line) => {
  if (!fromSeq) return true;
  const n = Number((line.match(/^\[(\d+)\]/) || [, '0'])[1]);
  return n > fromSeq;
}).length;

const ok = said === stored;

// ── 抽查：存歪比漏存更危险，因为它不报错。
// 随便抽一条今天存下来的「他的话」，原样打出来，让他对照自己说过的话。
if (spotCheck) {
  const blocks = todayPart.split(/^(?=\[\d+\] \d{2}:\d{2} )/m).filter((b) => /^\[\d+\] \d{2}:\d{2} 主人/.test(b));
  if (blocks.length === 0) {
    console.error('今天没有存下他的话，没得抽。');
    process.exit(1);
  }
  const pick = blocks[Math.floor(Math.random() * blocks.length)];
  const seq = (pick.match(/^\[(\d+)\]/) || [, '?'])[1];
  const body = pick.replace(/^\[\d+\] \d{2}:\d{2} 主人\n/, '').split('\n> ')[0].trim();
  console.log('');
  console.log(`抽查 [${seq}] —— 这一条是他说的原话吗？`);
  console.log('');
  console.log(body);
  console.log('');
  console.log('一字不差 → 好。变成概括 / 加了"他觉得""意思是" → 存歪了，入口在污染。');
  process.exit(0);
}

const line = `${day} ${hhmm}  他说 ${said} 次 · 存了 ${stored} 条 · ${ok ? '一致' : '不一致'}${fromSeq ? ` · 从第 ${fromSeq} 条起` : ''}\n`;
mkdirSync(join(ROOT, 'logs'), { recursive: true });
appendFileSync(LOG, line, 'utf8');

if (ok) {
  console.log(`对账一致：他说 ${said} 次，原文存了 ${stored} 条主人${fromSeq ? `（从第 ${fromSeq} 条起）` : ''}。`);
  process.exit(0);
}

console.error('');
console.error(`对账不一致：他说了 ${said} 次，原文今天只存了 ${stored} 条主人。`);
console.error(`差的 ${said - stored} 条，就是这轮漏掉的。`);
console.error('');
console.error('现在补：能补的只有他说了什么；当时的想法已经补不回来了。');
console.error('下次先存再开口。');
process.exit(1);
