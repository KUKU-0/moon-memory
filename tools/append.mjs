#!/usr/bin/env node
// 往原文档案写「一轮」。只增不改。
//
//   node append.mjs --think "…" --reply "…"                 # 默认从当前会话日志取最新原话（推荐）
//   node append.mjs --say-last --think "…" --reply "…"     # 同上，显式写
//   node append.mjs --say "你说的话" --think "她看到这句时想的" --reply "她的回复" --act "改了哪个文件"
//   node append.mjs --say-log 1940 --think "…"             # 按 seq 取某一条原话
//   node append.mjs --say "…" --dry                        # 只看会写成什么，不写盘
//
// 写出来的样子：
//   [0001] 21:00 主人
//   你说的话
//   > 想：她看到这句时想的
//
//   [0002] 21:00 我
//   她的回复
//   > 做：改了哪个文件
//
// 思考跟着「主人的话」走，因为那才是她想的时刻。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { zstdText } from './zstd-log.mjs';
import { BANK, assertCanWrite, touch, logWrite } from './bank.mjs';
import { sourceLine } from './session-source.mjs';
import { findSessionsDir, currentSessionId } from './adapters/dsh.mjs';
import { ensureIndexFresh } from './embed-index.mjs';

const FILE = join(BANK, 'raw.md');
const SRC_LINE = sourceLine(currentSessionId());

function clean(s) {
  return String(s ?? '').replace(/\r\n/g, '\n').trim();
}

// ── 参数 ──────────────────────────────────────────────
const args = { act: [] };
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    const next = argv[i + 1];
    const isValue = next !== undefined && !next.startsWith('--');
    if (k === 'act') { if (isValue) { args.act.push(clean(next)); i++; } }
    else if (isValue) { args[k] = next; i++; }
    else args[k] = true;
  }
}

const sayManual = clean(args.say);
const think = clean(args.think);
const replyManual = clean(args.reply);

// ── 原话从会话日志里抄（2026-11-29）──────────────────
// 手抄 --say 会不知不觉变成概括（第 382、398 条就是这么歪的）。
// --say-log <seq> / --reply-log <seq>：按 seq 从 DSH 的原始会话日志里取原文。
// 取的是机器写下的那一条，不是她事后复述的版本。
function sessionsRoot() {
  return findSessionsDir();
}

function findSessionFiles(prefix) {
  const root = sessionsRoot();
  const out = [];
  let projs = [];
  try { projs = readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const p of projs) {
    if (!p.isDirectory()) continue;
    const pd = join(root, p.name);
    let kids = [];
    try { kids = readdirSync(pd, { withFileTypes: true }); } catch { continue; }
    for (const k of kids) {
      if (!k.isDirectory()) continue;
      if (prefix && !k.name.includes(prefix)) continue;
      const f = join(pd, k.name, 'session.v4.jsonl.zstd');
      try { out.push({ file: f, mtime: statSync(f).mtimeMs }); } catch {}
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

function textOfEvent(ev) {
  const d = ev.data || {};
  const content = d.content ?? d.message?.content;
  const parts = [];
  if (Array.isArray(content)) {
    for (const c of content) if (c.type === 'text') parts.push(c.text);
  } else if (typeof d.text === 'string') parts.push(d.text);
  return parts.join('\n').trim();
}

function readLog(seq, role, prefix) {
  const want = Number(seq);
  if (!Number.isFinite(want)) throw new Error(`--say-log 要一个数字 seq，拿到「${seq}」`);
  const type = role === 'user' ? 'user/message' : 'assistant/message';
  for (const s of findSessionFiles(prefix)) {
    let raw;
    try { raw = zstdText(readFileSync(s.file)); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.includes(`"seq":${want},`)) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.seq !== want || ev.type !== type) continue;
      if (ev.type === 'user/message' && ev.data?.source?.kind === 'time-context') continue;
      const t = textOfEvent(ev);
      if (t) return t;
    }
  }
  throw new Error(`会话日志里找不到 seq=${want} 的${role === 'user' ? '主人' : '我'}的话（用 --log-session <id片段> 指定会话）`);
}

// 默认只认当前会话（DSH_SESSION_ID）；别的会话里 seq 会重号，串了就是别人的原话。
const logPrefix = args['log-session'] || currentSessionId();
// 最近一条「主人说的原话」——不用 seq，开口前自动取。
// 时间上下文（time-context）和系统注入不算他的原话，跳过。
function readLastUser(prefix) {
  for (const s of findSessionFiles(prefix)) {
    let raw;
    try { raw = zstdText(readFileSync(s.file)); } catch { continue; }
    let found = null;
    for (const line of raw.split('\n')) {
      if (!line.includes('"user/message"')) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type !== 'user/message') continue;
      const kind = ev.data?.source?.kind;
      if (kind !== 'user') continue;
      const t = textOfEvent(ev);
      if (t) found = t;
    }
    if (found) return found;
  }
  throw new Error('会话日志里找不到「主人说的话」（检查 DSH_SESSION_ID 或传 --log-session）');
}

// 主入口 `memo say --think … --reply …` 不写 --say 时，按约定从当前会话取
// 主人最新那句原话；显式 --say / --say-log / --again 仍优先按原样处理。
const autoSay =
  !('say' in args) && !('say-log' in args) && !('say-last' in args) && !args.again;
const say = clean(
  args['say-log'] ? readLog(args['say-log'], 'user', logPrefix)
    : (args['say-last'] || autoSay) ? readLastUser(logPrefix)
    : sayManual,
);
const reply = clean(args['reply-log'] ? readLog(args['reply-log'], 'me', args['log-session'] || currentSessionId()) : replyManual);
const again = args.again ? String(args.again).padStart(4, '0') : '';
const veto = clean(args.no);      // 他否掉了什么（"别做成插件"）
const stale = clean(args.stale);  // 哪条外部事实过时了（版本/端口/配置变了）
const wrong = clean(args.wrong);  // 我判错了什么（没写"再想"也算）
const acts = args.act.filter(Boolean);

if (!say && !again) {
  console.error('缺原话：默认应从会话日志取；读不到时请显式传 --say "…"（或者用 --again <序号> 写“再想”）');
  process.exit(1);
}

// ── 时间 ──────────────────────────────────────────────
const now = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const day = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
const hhmm = `${p2(now.getHours())}:${p2(now.getMinutes())}`;

// 写权：只读会话、超活跃窗的旧会话，一律挡在这里（--dry 不写盘，放行）
if (!args.dry) assertCanWrite('append');

// ── 读旧档 ────────────────────────────────────────────
mkdirSync(dirname(FILE), { recursive: true });
let doc = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '# 原文档案\n';
if (!doc.endsWith('\n')) doc += '\n';

let last = 0;
for (const m of doc.matchAll(/^\[(\d+)\]/gm)) {
  const n = Number(m[1]);
  // 9001 起是「补记」专用号段（11-24 以前那些日子），不参与正常编号。
  if (n < 9000) last = Math.max(last, n);
}
const next = () => String(++last).padStart(4, '0');

if (!doc.includes(`## ${day}`)) doc += `\n## ${day}\n`;

// ── 拼这一轮 ──────────────────────────────────────────
// 思考紧贴在这条原文下面，空行都不要。
// 每次想都标第几次 + 日期，第三次看也不会混。
let block;
if (again) {
  // 再想：只写她自己那一条，没有“主人”那一块
  const n = countThinks(doc, again) + 2; // 原来那条是 想1
  block = `\n[${next()}] ${hhmm} 我\n再想 [${again}]\n`;
  if (SRC_LINE) block += `${SRC_LINE}\n`;
  block += `> 想${n}（${day.slice(5)}）：${(think || reply || '').replace(/\n/g, '\n> ')}\n`;
} else {
  block = `\n[${next()}] ${hhmm} 主人\n${say}\n`;
  if (SRC_LINE) block += `${SRC_LINE}\n`;
  if (think) block += `> 想1（${day.slice(5)}）：${think.replace(/\n/g, '\n> ')}\n`;
  if (veto) block += `> 不：${veto.replace(/\n/g, '\n> ')}\n`;
  if (reply) {
    block += `\n[${next()}] ${hhmm} 我\n${reply}\n`;
    if (SRC_LINE) block += `${SRC_LINE}\n`;
    if (acts.length) block += `> 做：${acts.join('、')}\n`;
    if (wrong) block += `> 错：${wrong.replace(/\n/g, '\n> ')}\n`;
    if (stale) block += `> 过时：${stale.replace(/\n/g, '\n> ')}\n`;
  }
}

function countThinks(text, seq) {
  const re = new RegExp(`再想 \\[${seq}\\]`, 'g');
  return (text.match(re) || []).length;
}

if (args.dry) {
  console.log('【--dry】没写盘。这一轮本来会写成：\n' + block);
  process.exit(0);
}

writeFileSync(FILE, doc + block, 'utf8');
// 顺手把位置卡的「读到哪」对齐——这是记账，不是判断，不该靠人记得去改。
// （卡上别的格还是她自己写。）
const CARD = join(BANK, 'where.md');
if (existsSync(CARD)) {
  const card = readFileSync(CARD, 'utf8');
  const hhmm2 = `${p2(now.getHours())}:${p2(now.getMinutes())}`;
  const next = card.replace(
    /^读到哪：.*$/m,
    `读到哪：第 ${last} 条 / ${day.slice(5)} ${hhmm2}`,
  );
  if (next !== card) writeFileSync(CARD, next, 'utf8');
}

console.log(`写入 ${day} ${hhmm}（到第 ${last} 条）`);
try { await ensureIndexFresh(BANK, { create: true }); } catch {}
touch();
logWrite(`写入 [${last}]`);
