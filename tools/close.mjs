#!/usr/bin/env node
// 收尾：把位置卡的「更新于」和「读到哪」自动对齐到档案的最新一条。
// 其他字段不动——那些得她自己写。
//
//   node tools/close.mjs

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BANK, touch, logWrite } from './bank.mjs';

const ROOT = BANK;
const ARCHIVE = join(ROOT, 'raw.md');
const CARD = join(ROOT, 'where.md');

const p2 = (n) => String(n).padStart(2, '0');
const now = new Date();
const mmdd = `${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
const hhmm = `${p2(now.getHours())}:${p2(now.getMinutes())}`;

// 档案最后一条
let lastSeq = '?';
let lastWhen = `${mmdd} ${hhmm}`;
if (existsSync(ARCHIVE)) {
  const doc = readFileSync(ARCHIVE, 'utf8');
  const seqs = [...doc.matchAll(/^\[(\d+)\] (\d{2}:\d{2})/gm)];
  if (seqs.length) {
    const m = seqs[seqs.length - 1];
    lastSeq = m[1];
    // 找它属于哪一天
    const before = doc.slice(0, m.index);
    const days = [...before.matchAll(/^## (\d{4})-(\d{2})-(\d{2})/gm)];
    const d = days.length ? `${days[days.length - 1][2]}-${days[days.length - 1][3]}` : mmdd;
    lastWhen = `${d} ${m[2]}`;
  }
}

if (!existsSync(CARD)) {
  console.error('找不到 where.md —— 位置卡不在，收尾没法做。');
  process.exit(1);
}

// 覆盖之前先留一份旧的：醒来时要拿它算「上次到现在变了哪几项」
const prev = join(ROOT, 'state', 'where.prev.md');
mkdirSync(join(ROOT, 'state'), { recursive: true });
writeFileSync(prev, readFileSync(CARD, 'utf8'), 'utf8');

let lines = readFileSync(CARD, 'utf8').split('\n');
let hasUpdated = false;
let hasRead = false;

lines = lines.map((l) => {
  if (/^更新于 /.test(l)) { hasUpdated = true; return `更新于 ${mmdd} ${hhmm}`; }
  if (/^读到哪：/.test(l)) { hasRead = true; return `读到哪：第 ${lastSeq} 条 / ${lastWhen}`; }
  return l;
});

if (!hasUpdated) lines.unshift(`更新于 ${mmdd} ${hhmm}`, '');
if (!hasRead) lines.push(`读到哪：第 ${lastSeq} 条 / ${lastWhen}`);

writeFileSync(CARD, lines.join('\n'), 'utf8');
touch();
logWrite('收尾（对齐位置卡）');
console.log(`位置卡对齐了：更新于 ${mmdd} ${hhmm}，读到哪 第 ${lastSeq} 条`);
console.log('');
console.log('还有三格得她自己填：正在做 / 卡在 / 没做完的');
