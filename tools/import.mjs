#!/usr/bin/env node
// 从 DSH 老会话日志里，把以前的原话搬进原文档案。
//
//   node tools/import.mjs --day 2026-10-29 --dry          # 先看，不写
//   node tools/import.mjs --from 2026-10-27 --to 2026-11-24 --write
//
// 只搬「他说的」和「她说的」；桥接注入的身份块、工具结果、中间步骤都丢掉。
// 编号从 9001 起（0–8999 留给日常，两条号段永远不撞）。
//
// 这不是"替她写回忆"——是把当时真实说过的话原样搬过来。搬运和编造是两件事。

import fs from 'node:fs';
import path from 'node:path';
import { zstdText } from './zstd-log.mjs';

import { BANK } from './bank.mjs';
import { sourceLine } from './session-source.mjs';
import { ensureIndexFresh } from './embed-index.mjs';

const FILE = path.join(BANK, 'raw.md');

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);

const dayArg = val('--day', null);
const from = val('--from', dayArg);
const to = val('--to', dayArg);
const dry = has('--dry') || !has('--write');
const withThink = has('--with-think');
const startNo = Number(val('--start', 9001));
const SESSION_DIR = val('--session-dir', process.env.MEMO_SESSION_DIR || '');

if (!from || !to || !SESSION_DIR) {
  console.error('用法：node tools/import.mjs --session-dir <旧会话日志目录> --day 2026-10-29 --dry');
  console.error('      node tools/import.mjs --session-dir <旧会话日志目录> --from 2026-10-27 --to 2026-11-24 --write');
  console.error('也可以设置环境变量 MEMO_SESSION_DIR 代替 --session-dir');
  process.exit(1);
}

const localDay = (ms) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
const localHHMM = (ms) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(11, 16);

// 桥接/平台注入的方块不是他说的话
function injected(t) {
  const s = t.trim();
  if (!s) return true;
  if (s.startsWith('［') || s.startsWith('【') || s.startsWith('<')) return true;
  if (s.startsWith('（QQ') || s.startsWith('（系统') || s.startsWith('（桥接')) return true;
  // 平台每轮贴的运行时快照 / 系统提醒 / 记忆页，都不是他的话
  if (s.startsWith('Current ') || s.includes('Current working directory:')
      || s.includes('Current DSH file policy') || s.includes('Approval prompts are disabled')) return true;
  if (s.includes('<system-reminder>') || s.includes('<hindsight_page') || s.includes('浏览器时区')) return true;
  if (s.includes('［她的人设］') || s.includes('【会话令牌】') || s.includes('【当前唤醒】')) return true;
  return false;
}

function textOf(content) {
  if (!Array.isArray(content)) return { text: '', think: '' };
  let text = '';
  let think = '';
  for (const c of content) {
    if (c?.type === 'text' && c.text) text += (text ? '\n' : '') + c.text;
    if (c?.type === 'reasoning' && c.text) think += (think ? '\n' : '') + c.text;
  }
  return { text: text.trim(), think: think.trim() };
}

const files = fs.readdirSync(SESSION_DIR)
  .map((f) => ({ f, m: fs.statSync(path.join(SESSION_DIR, f)).mtimeMs }))
  .sort((a, b) => b.m - a.m);
const target = path.join(SESSION_DIR, files[0].f);

const rows = [];
const logText = zstdText(fs.readFileSync(target));
for (const line of logText.split(/\r?\n/)) {
  if (!line.trim()) continue;
  let ev;
  try { ev = JSON.parse(line); } catch { continue; }
  const ms = Number(ev.time ?? 0);
  if (!ms) continue;
  const d = localDay(ms);
  if (d < from || d > to) continue;

  if (ev.type === 'user/message') {
    const { text } = textOf(ev.data?.content);
    if (injected(text)) continue;
    rows.push({ d, t: localHHMM(ms), who: '主人', text });
  } else if (ev.type === 'assistant/message') {
    const { text, think } = textOf(ev.data?.message?.content ?? ev.data?.content);
    if (!text) continue; // 只有工具调用的步骤，不是"她说了什么"
    rows.push({ d, t: localHHMM(ms), who: '我', text, think });
  }
}

rows.sort((a, b) => (a.d === b.d ? a.t.localeCompare(b.t) : a.d.localeCompare(b.d)));

if (!rows.length) {
  console.log(`${from} ~ ${to} 没有可搬的内容。`);
  process.exit(0);
}

const byDay = new Map();
for (const r of rows) {
  if (!byDay.has(r.d)) byDay.set(r.d, []);
  byDay.get(r.d).push(r);
}

// ── 只看思考（不动文件）：把某一区间里她自己当时的推演摊出来 ──
// 编号按「原文里这一天第 N 条」对齐，和写进去的顺序一致。
if (has('--think')) {
  const doc = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '';
  const fileDays = new Map();
  for (const part of doc.split(/^## /m).slice(1)) {
    const d = part.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    fileDays.set(d, [...part.matchAll(/^\[(\d+)\] /gm)].map((m) => m[1]));
  }
  let shown = 0;
  for (const [d, list] of [...byDay.entries()].sort()) {
    const seqs = fileDays.get(d) || [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r.think) continue;
      const seq = seqs[i] || '????';
      shown += 1;
      console.log(`[${seq}] ${d} ${r.t} 我`);
      console.log(`   她说：${r.text.replace(/\s+/g, ' ').slice(0, 50)}`);
      console.log(`   思考：${r.think.slice(0, 800).replace(/\n/g, '\n         ')}`);
      console.log('');
    }
  }
  if (!shown) console.log('这个区间里没有带思考的条目。');
  process.exit(0);
}

let no = startNo;
const blocks = [];
for (const [d, list] of [...byDay.entries()].sort()) {
  const out = [`## ${d}`, ''];
  for (const r of list) {
    out.push(`[${String(no++)}] ${r.t} ${r.who}`);
    out.push(r.text);
    const src = sourceLine(val('--session', process.env.DSH_SESSION_ID || path.basename(SESSION_DIR)));
    if (src) out.push(src);
    if (withThink && r.think) out.push(`> 想1（${d.slice(5)}）：${r.think.replace(/\n/g, '\n> ')}`);
    out.push('');
  }
  blocks.push(out.join('\n'));
}

const body = blocks.join('\n');

console.log(`来源：${files[0].f}`);
console.log(`区间：${from} ~ ${to}`);
console.log(`天数：${byDay.size}   条目：${rows.length}   编号：${String(startNo).padStart(4, '0')} ~ ${String(no - 1).padStart(4, '0')}`);
console.log('');
const firstDay = [...byDay.keys()].sort()[0];
console.log('── 预览（第一天）──');
console.log(blocks[0].split('\n').slice(0, 14).join('\n'));

if (dry) {
  console.log('');
  console.log('（这是预览，没有写盘。确认后加 --write）');
  process.exit(0);
}

if (!fs.existsSync(FILE)) {
  console.error(`找不到 ${FILE}`);
  process.exit(1);
}
const doc = fs.readFileSync(FILE, 'utf8');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const bakDir = path.join(BANK, 'backups', 'legacy');
fs.mkdirSync(bakDir, { recursive: true });
const bakFile = path.join(bakDir, `raw.md.bak-${stamp}-import`);
fs.writeFileSync(bakFile, doc, 'utf8');

// 插在第一个「## 日期」之前；没有就插在文件头之后
const idx = doc.search(/^## \d{4}-\d{2}-\d{2}/m);
const head = idx === -1 ? doc : doc.slice(0, idx);
const tail = idx === -1 ? '' : doc.slice(idx);
fs.writeFileSync(FILE, `${head}${body}\n${tail}`, 'utf8');
try { await ensureIndexFresh(BANK, { create: true }); } catch {}

console.log('');
console.log(`已写入 ${FILE}（备份 ${path.basename(bakFile)}）`);
