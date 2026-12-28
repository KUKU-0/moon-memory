#!/usr/bin/env node
// 把「会话日志里有、原文里没有」的原话补进去。只增不改。
//
//   node sync.mjs --dry            # 只看缺哪几条，不写盘
//   node sync.mjs                  # 补进去（原话照抄，不编「想」）
//   node sync.mjs --log-session <id片段>   # 指定会话（默认当前 DSH_SESSION_ID）
//
// 为什么要它：2026-12-02 夜里出事——开口前忘了落盘，五十分钟的原话全丢了。
// 「记得每轮跑一次 memo say」靠不住，那就让机器自己对账。
// 它只补**原话**；没有「想」的那几条写成「补存：当时没记」，不替当时的自己编想法。

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { zstdText } from './zstd-log.mjs';

import { BANK, assertCanWrite, touch, logWrite } from './bank.mjs';
import { sourceLine } from './session-source.mjs';
import { findSessionsDir, currentSessionId } from './adapters/dsh.mjs';
import { ensureIndexFresh } from './embed-index.mjs';

const FILE = join(BANK, 'raw.md');
const argv = process.argv.slice(2);
const dry = argv.includes('--dry');
const idx = argv.indexOf('--log-session');
const prefix = idx >= 0 ? argv[idx + 1] : currentSessionId();

const clean = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();
const norm = (s) => clean(s).replace(/\s+/g, '');

function sessionsRoot() {
  return findSessionsDir();
}

function findSessionFile(prefix) {
  const root = sessionsRoot();
  let best = null;
  let projs = [];
  try { projs = readdirSync(root, { withFileTypes: true }); } catch { return null; }
  for (const p of projs) {
    if (!p.isDirectory()) continue;
    const pd = join(root, p.name);
    let kids = [];
    try { kids = readdirSync(pd, { withFileTypes: true }); } catch { continue; }
    for (const k of kids) {
      if (!k.isDirectory()) continue;
      if (prefix && !k.name.includes(prefix)) continue;
      const f = join(pd, k.name, 'session.v4.jsonl.zstd');
      try {
        const m = statSync(f).mtimeMs;
        if (!best || m > best.mtime) best = { file: f, mtime: m };
      } catch {}
    }
  }
  return best?.file ?? null;
}

function textOf(ev) {
  const d = ev.data || {};
  const content = d.content ?? d.message?.content;
  const parts = [];
  if (Array.isArray(content)) {
    for (const c of content) if (c.type === 'text' && typeof c.text === 'string') parts.push(c.text);
  } else if (typeof d.text === 'string') parts.push(d.text);
  return clean(parts.join('\n'));
}

const file = findSessionFile(prefix);
if (!file) {
  console.error(`找不到会话日志（prefix=${prefix || '(空)'}）。用 --log-session <id片段> 指定。`);
  process.exit(1);
}

let raw;
try {
  raw = zstdText(readFileSync(file));
} catch (e) {
  console.error(`解压会话日志失败：${e.message}`);
  process.exit(1);
}

// 机器注入的那些不算「谁说的话」：系统提醒、时间上下文、人设注入、策略变更、工具结果占位。
const NOISE = [
  '<system-reminder>', 'system-reminder', '<available_skills>',
  'The user changed the approval policy', 'The user changed the file policy',
  '【当前时间】', '［身份］', '［她的人设］', '# 鲸鱼工作区须知',
  '📦 [acp-stored', 'This session is being continued',
  '人设依据：', '【生物钟】你醒了', '【主动找主人', '【目的回合',
];
function isNoise(t) {
  const s = t.trimStart();
  return NOISE.some((n) => s.startsWith(n)) || s.includes('system-reminder');
}

const msgs = [];
for (const line of raw.split('\n')) {
  if (!line.startsWith('{')) continue;
  let ev;
  try { ev = JSON.parse(line); } catch { continue; }
  if (ev.type !== 'user/message' && ev.type !== 'assistant/message') continue;
  if (ev.type === 'user/message' && ev.data?.source?.kind === 'time-context') continue;
  const t = textOf(ev);
  if (!t || isNoise(t)) continue;
  msgs.push({ seq: ev.seq, role: ev.type === 'user/message' ? '主人' : '我', text: t, ts: ev.timestamp || ev.ts || null });
}

const archive = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
const haystack = norm(archive);
// 原文里已有的一律跳过（原话是逐字抄的，去空白后必能对上）
const missing = msgs.filter((m) => !haystack.includes(norm(m.text)));

if (!missing.length) {
  console.log(`对齐：会话 ${msgs.length} 条，原文一条不缺。`);
  process.exit(0);
}

console.log(`会话 ${msgs.length} 条，原文缺 ${missing.length} 条：`);
for (const m of missing.slice(0, 12)) {
  console.log(`  #${m.seq} ${m.role} ${m.text.replace(/\s+/g, ' ').slice(0, 60)}`);
}
if (missing.length > 12) console.log(`  ……另有 ${missing.length - 12} 条`);

if (dry) {
  console.log('（--dry，没写盘）');
  process.exit(0);
}

assertCanWrite();

const ids = [...archive.matchAll(/^\[(\d{4})\]/gm)].map((m) => Number(m[1]));
let next = (ids.length ? Math.max(...ids) : 0) + 1;
const pad = (n) => String(n).padStart(4, '0');

const now = new Date();
const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
const head = `\n## ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}\n`;
const needHead = !archive.includes(`## ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);

const srcLine = sourceLine(prefix || '');
let out = '';
for (const m of missing) {
  out += `\n[${pad(next++)}] ${hm} ${m.role}\n${m.text}\n`;
  if (srcLine) out += `${srcLine}\n`;
  out += '> 想1（补存）：当时没记，这里不替她编。\n';
}

writeFileSync(FILE, archive + (needHead ? head : '\n') + out.replace(/^\n/, ''), 'utf8');
try { await ensureIndexFresh(BANK, { create: false }); } catch {}
touch();
logWrite(`sync 补 ${missing.length} 条（${file}）`);
console.log(`已补 ${missing.length} 条，编号到 ${pad(next - 1)}。`);
