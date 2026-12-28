#!/usr/bin/env node
// 给旧条目补一条「当时怎么想的」。
//
//   node tools/think.mjs --show --seq 9404        # 先看看这条有没有
//   node tools/think.mjs --seq 9404 --text "…"    # 补一条
//
// 为什么单独一个工具：老会话里的思考是"干活过程"，不是原话。
// 所以补进来的标成 `> 补想`，和 `> 想1`（当场想的）分开，将来一眼分得清。
//
// 铁律：只加不改。这一条已经有补想，就拒绝（要改自己想清楚再手动改）。

import fs from 'node:fs';
import path from 'node:path';
import { BANK } from './bank.mjs';
import { ensureIndexFresh } from './embed-index.mjs';

const FILE = path.join(BANK, 'raw.md');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);

const seq = val('--seq', '');
const text = val('--text', '');
const show = has('--show');

if (!seq) {
  console.error('用法：node tools/think.mjs --seq 9404 --text "当时在想什么"');
  console.error('      node tools/think.mjs --show --seq 9404');
  process.exit(1);
}

if (!fs.existsSync(FILE)) {
  console.error(`找不到 ${FILE}`);
  process.exit(1);
}

const doc = fs.readFileSync(FILE, 'utf8');
const lines = doc.split('\n');
const head = `[${seq}] `;
const start = lines.findIndex((l) => l.startsWith(head));
if (start === -1) {
  console.error(`原文里没有 [${seq}] 这一条。`);
  process.exit(1);
}

let end = lines.length;
for (let i = start + 1; i < lines.length; i++) {
  if (/^\[\d+\] /.test(lines[i]) || /^## /.test(lines[i])) { end = i; break; }
}
// 去掉尾部空行
let stop = end;
while (stop > start + 1 && lines[stop - 1].trim() === '') stop -= 1;

const block = lines.slice(start, stop);
const existing = block.filter((l) => l.startsWith('> 补想'));
const day = (block[0].match(/^\[(\d+)\] /) ? '' : '');
const dayMatch = doc.slice(0, doc.indexOf(block[0])).match(/^## (\d{4}-\d{2}-\d{2})/gm);
const dayStr = dayMatch ? dayMatch[dayMatch.length - 1].replace('## ', '') : '';
const mmdd = dayStr ? dayStr.slice(5) : '';

if (show) {
  console.log(block[0]);
  console.log(existing.length ? existing.join('\n') : '（还没有补想）');
  process.exit(0);
}

if (!text.trim()) {
  console.error('--text 不能为空。');
  process.exit(1);
}

if (existing.length) {
  console.error(`[${seq}] 已经有补想了：`);
  console.error(existing.join('\n'));
  console.error('只加不改——要换先手动删掉旧的那条。');
  process.exit(1);
}

const add = text.trim().split('\n').map((l, i) => (i === 0 ? `> 补想（${mmdd}）：${l}` : `> ${l}`));
const out = [...lines.slice(0, stop), ...add, ...lines.slice(stop)];
fs.writeFileSync(FILE, out.join('\n'), 'utf8');
try { await ensureIndexFresh(BANK, { create: false }); } catch {}
console.log(`已给 [${seq}] 补了一条（${mmdd}）。`);
