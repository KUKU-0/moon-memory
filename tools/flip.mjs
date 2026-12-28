#!/usr/bin/env node
// 负记忆：所有「不能再用」的东西。
//
//   node tools/flip.mjs
//
// 四类，来源都在原文里，不用另外记：
//   ① 我改主意  —— 「再想 [编号]」
//   ② 我判错    —— `> 错：`
//   ③ 他否掉的  —— `> 不：`（他说过"别这样"，不是还没想好）
//   ④ 外部事实变了 —— `> 过时：`（版本、端口、配置）
//
// 第四类最容易害人：按旧配置办事不报错，只是全都不对。

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { BANK } from './bank.mjs';

const ROOT = BANK;
const FILE = join(ROOT, 'raw.md');

if (!existsSync(FILE)) {
  console.error('找不到 raw.md —— 不是"还没有"，是这个路径不对。');
  process.exit(1);
}

const doc = readFileSync(FILE, 'utf8');
const entries = [];
let day = null;
let cur = null;

for (const line of doc.split('\n')) {
  const d = line.match(/^## (\d{4}-\d{2}-\d{2})/);
  if (d) { day = d[1]; cur = null; continue; }

  const m = line.match(/^\[(\d+)\] (\d{2}:\d{2}) (.+)$/);
  if (m) {
    cur = { seq: m[1], time: m[2], day, who: m[3].trim(), body: [], think: [], veto: '', wrong: '', stale: '' };
    entries.push(cur);
    continue;
  }
  if (!cur) continue;

  const t = line.match(/^> 想(\d?)(?:（(\d{2}-\d{2})）)?：(.*)$/);
  if (t) { cur.think.push({ n: t[1] || '1', at: t[2] || '', text: t[3] }); continue; }
  const v = line.match(/^> 不：(.*)$/);
  if (v) { cur.veto = v[1]; continue; }
  const w = line.match(/^> 错：(.*)$/);
  if (w) { cur.wrong = w[1]; continue; }
  const s = line.match(/^> 过时：(.*)$/);
  if (s) { cur.stale = s[1]; continue; }
  if (line.startsWith('> ')) continue;
  if (line.trim()) cur.body.push(line.trim());
}

const bySeq = new Map(entries.map((e) => [e.seq, e]));
const textOf = (e) => e.body.join(' ').slice(0, 100);

const groups = new Map([
  ['我改主意', []],
  ['我判错', []],
  ['他否掉的', []],
  ['外部事实变了', []],
]);

// ① 再想（同一个目标合并成一条）
const againMap = new Map();
for (const e of entries) {
  const again = e.body.join(' ').match(/^再想\s*\[(\d+)\]/);
  if (!again) continue;
  if (!againMap.has(again[1])) againMap.set(again[1], []);
  againMap.get(again[1]).push(e);
}
for (const [target, laters] of againMap) groups.get('我改主意').push({ target, laters });
// ② 判错
for (const e of entries) {
  if (e.wrong) groups.get('我判错').push({ target: e.seq, later: null, note: e.wrong });
  else if (!/^再想/.test(e.body.join(' ')) && /判错|判断错|看错了|说错了/.test(e.body.join(' '))) {
    groups.get('我判错').push({ target: e.seq, later: null, note: textOf(e) });
  }
}
// ③ 他否掉的
for (const e of entries) if (e.veto) groups.get('他否掉的').push({ target: e.seq, later: null, note: e.veto });
// ④ 过时
for (const e of entries) if (e.stale) groups.get('外部事实变了').push({ target: e.seq, later: null, note: e.stale });

const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
if (!total) {
  console.log('负记忆：空的。');
  console.log('（没人改过口，也可能只是还没回头看过。）');
  process.exit(0);
}

console.log(`负记忆（${total} 条）—— 这些是「不能再用」的东西`);
console.log('');

for (const [name, items] of groups) {
  if (!items.length) continue;
  console.log(`──── ${name}（${items.length}）────`);
  for (const it of items) {
    const src = bySeq.get(it.target);
    if (it.laters) {
      console.log(`[${it.target}]${src ? ` ${src.day} ${src.who}：${textOf(src)}` : ''}`);
      for (const later of it.laters) {
        for (const t of later.think) {
          console.log(`  → 想${t.n}（${t.at || later.day}）：${t.text.slice(0, 100)}`);
        }
        if (!later.think.length) console.log(`  → ${textOf(later)}`);
      }
    } else {
      console.log(`[${it.target}]${src ? ` ${src.day} ${src.who}` : ''}：${it.note}`);
    }
    console.log('');
  }
}

console.log('用到一条旧判断之前，先看一眼它是不是在这张表上。');
