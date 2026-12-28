#!/usr/bin/env node
// 通用会话导入：把一条 DSH 会话里「他说的」和「她说的」搬进指定记忆库。
//
//   node tools/import-session.mjs --session session-xxxx --bank 库名 --dry
//   node tools/import-session.mjs --session session-xxxx --bank 库名 --write
//   node tools/import-session.mjs --session session-xxxx --bank 库名 --write --organize
//
// 只写 --bank 指定的那一个库。库不存在直接报错，不猜、不回退、不碰别的库。
// 每次写盘前先做完整库快照备份（banks/<库>/backups/imports/...，永久留档）。
// 每条记录带 `> 来源：标题（会话id）`，并登记到 imports.json 的导入批次里。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { zstdText } from './zstd-log.mjs';
import { sourceLine, sessionTitle, normSessionId, sameSession, sourceSessionFromText } from './session-source.mjs';
import {
  memoryRoot,
  readImports,
  writeImports,
  hashTracked,
  createSnapshot,
  makeBatchId,
} from './importlib.mjs';
import { organizeDay } from './auto-organize.mjs';
import { ensureIndexFresh } from './embed-index.mjs';
import { findSessionsDir } from './adapters/dsh.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);

const sessionArg = String(val('--session', '')).trim();
const bankName = String(val('--bank', '')).trim();
const dry = has('--dry') || !has('--write');
const withThink = has('--with-think');
const json = has('--json');
const organize = has('--organize');
const force = has('--force');

const speak = (s) => {
  if (!json) console.log(s);
};
const stop = (msg, code = 1, extra = {}) => {
  if (json) console.log(JSON.stringify({ ok: false, error: msg, ...extra }));
  else console.error(msg);
  process.exit(code);
};

if (!sessionArg || !bankName) {
  stop('用法：node tools/import-session.mjs --session <会话id> --bank <库名> [--with-think] [--organize] [--dry|--write]');
}

const MEMORY = memoryRoot();
const BANKS = path.join(MEMORY, 'banks');
const bankDir = path.join(BANKS, bankName);
if (!fs.existsSync(bankDir)) {
  stop(`没有叫「${bankName}」的记忆库（${bankDir}）。`);
}

const FILE = path.join(bankDir, 'raw.md');
const MARK = path.join(bankDir, 'meta', '.imported.json');

function readMark() {
  try {
    const box = JSON.parse(fs.readFileSync(MARK, 'utf8'));
    return box && typeof box === 'object' ? box : {};
  } catch {
    return {};
  }
}

function readDoc() {
  if (!fs.existsSync(FILE)) return '# 原文档案\n\n';
  return fs.readFileSync(FILE, 'utf8');
}

// ── 找会话日志 ──────────────────────────────────────────────
const sessionsRoot = findSessionsDir();
function findLog() {
  if (!sessionsRoot || !fs.existsSync(sessionsRoot)) return null;
  const names = new Set([sessionArg]);
  if (sessionArg.startsWith('session-')) names.add(sessionArg.slice(8));
  else names.add(`session-${sessionArg}`);
  for (const ws of fs.readdirSync(sessionsRoot, { withFileTypes: true })) {
    if (!ws.isDirectory()) continue;
    const wsDir = path.join(sessionsRoot, ws.name);
    let kids = [];
    try { kids = fs.readdirSync(wsDir, { withFileTypes: true }); } catch { continue; }
    for (const k of kids) {
      if (!k.isDirectory() || !names.has(k.name)) continue;
      const p = path.join(wsDir, k.name, 'session.v4.jsonl.zstd');
      if (fs.existsSync(p)) return { path: p, id: k.name };
    }
  }
  return null;
}

const log = findLog();
if (!log) {
  if (json) console.log(JSON.stringify({ ok: false, skipped: true, error: `找不到会话日志：${sessionArg}` }));
  else console.log(`找不到会话日志：${sessionArg}（可能还没聊过）。`);
  process.exit(0);
}
const logPath = log.path;
const canonicalId = log.id;

const mark = readMark();
if (mark[canonicalId] && !force) {
  if (json) console.log(JSON.stringify({ ok: true, skipped: true, reason: '这条会话已经导过', sessionId: canonicalId, mark: mark[canonicalId] }));
  else console.log(`这条会话已经导过（${mark[canonicalId].at || '?'}），跳过。`);
  process.exit(0);
}

const title = sessionTitle(canonicalId) || sessionTitle(sessionArg) || '';
const srcLine = `> 来源：${title ? `${title}（${canonicalId}）` : canonicalId}`;

const localDay = (ms) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
const localHHMM = (ms) => new Date(ms + 8 * 3600 * 1000).toISOString().slice(11, 16);

function injected(t) {
  const s = String(t || '').trim();
  if (!s) return true;
  if (s.startsWith('［') || s.startsWith('【') || s.startsWith('<')) return true;
  if (s.startsWith('（QQ') || s.startsWith('（系统') || s.startsWith('（桥接')) return true;
  if (s.startsWith('Time sampled') || s.startsWith('Elapsed since') || s.startsWith('Current ')) return true;
  if (s.includes('Current working directory:') || s.includes('Current DSH file policy')) return true;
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

const rows = [];
let logText = '';
try {
  logText = zstdText(fs.readFileSync(logPath));
} catch (error) {
  stop(`解压会话日志失败：${(error && error.message) || error}`);
}
let order = 0;
for (const line of logText.split(/\r?\n/)) {
  if (!line.trim()) continue;
  let ev;
  try {
    ev = JSON.parse(line);
  } catch {
    continue;
  }
  const ms = Number(ev.time ?? 0);
  if (!ms) continue;

  if (ev.type === 'user/message') {
    const kind = ev.data?.source?.kind;
    if (kind && kind !== 'user') continue;
    const { text } = textOf(ev.data?.content);
    if (!text || injected(text)) continue;
    rows.push({ d: localDay(ms), t: localHHMM(ms), who: '主人', text, think: '', ms, order: order++ });
  } else if (ev.type === 'assistant/message') {
    const { text, think } = textOf(ev.data?.message?.content ?? ev.data?.content);
    if (!text) continue;
    rows.push({ d: localDay(ms), t: localHHMM(ms), who: '我', text, think, ms, order: order++ });
  }
}
rows.sort((a, b) => a.ms - b.ms || a.order - b.order);

if (rows.length === 0) {
  if (json) console.log(JSON.stringify({ ok: false, skipped: true, error: '这条会话里没有可搬的原话。', sessionId: canonicalId }));
  else console.log('这条会话里没有可搬的原话。');
  process.exit(0);
}

// 只跳过「同一条会话、同一句话」已经在原文里的；不能按文本跨会话去重，
// 不同对话里说过同一句短话要各自保留，靠来源标识区分。
const doc0 = readDoc();
const normText = (s) => String(s || '').replace(/\s+/g, '');
function existingEntries(doc) {
  const starts = [...doc.matchAll(/^\[(\d+)\] \d{2}:\d{2} .+$/gm)];
  const out = [];
  for (let i = 0; i < starts.length; i++) {
    const m = starts[i];
    const from = m.index;
    const to = i + 1 < starts.length ? starts[i + 1].index : doc.length;
    const block = doc.slice(from, to);
    const lines = block.split(/\n/);
    const body = lines.slice(1).filter((l) => !l.startsWith('>') && !/^## /.test(l)).join('\n').trim();
    const src = sourceSessionFromText(block);
    out.push({ seq: m[1], body, src });
  }
  return out;
}
const existing = existingEntries(doc0);
const sameSessionKeys = new Set([normSessionId(canonicalId), normSessionId(sessionArg)].filter(Boolean));
const existingSet = new Set(
  existing
    .filter((e) => e.src && sameSessionKeys.has(normSessionId(e.src)))
    .map((e) => normText(e.body)),
);
const fresh = rows.filter((r) => !existingSet.has(normText(r.text)));
const rowsToUse = fresh;

if (rowsToUse.length === 0) {
  if (json) console.log(JSON.stringify({ ok: true, skipped: true, reason: '这条会话的话都已经在原文里了', sessionId: canonicalId }));
  else console.log('这条会话的话都已经在原文里了，跳过。');
  if (!dry) {
    mark[canonicalId] = { at: new Date().toISOString(), entries: 0, sessionId: canonicalId };
    fs.mkdirSync(path.dirname(MARK), { recursive: true });
    fs.mkdirSync(path.dirname(MARK), { recursive: true });
fs.writeFileSync(MARK, `${JSON.stringify(mark, null, 2)}\n`, 'utf8');
  }
  process.exit(0);
}

// ── 编号：接在现有最大号后面 ─────────────────────────────────
const nums = [...doc0.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1]));
let no = nums.length ? Math.max(...nums) + 1 : 1;
const startNo = no;
const pad = (n) => String(n).padStart(4, '0');

const byDay = new Map();
for (const r of rowsToUse) {
  if (!byDay.has(r.d)) byDay.set(r.d, []);
  byDay.get(r.d).push(r);
}

function entryLines(r, seq) {
  const out = [`[${pad(seq)}] ${r.t} ${r.who}`, r.text, srcLine];
  if (withThink && r.think) {
    out.push(`> 想1（${r.d.slice(5)}）：${r.think.replace(/\n/g, '\n> ')}`);
  }
  return out;
}

// 按天分组，并在当天按原始时间排进已有条目之间；不重排已有条目的编号。
const newByDay = new Map();
for (const [d, list] of [...byDay.entries()].sort()) {
  const sorted = list.slice().sort((a, b) => a.t.localeCompare(b.t) || a.order - b.order);
  const blocks = [];
  for (const r of sorted) {
    const seq = no++;
    blocks.push({ time: r.t, lines: entryLines(r, seq), seq: pad(seq), ms: r.ms, order: r.order });
  }
  newByDay.set(d, blocks);
}
const entrySeqs = [];

const ENTRY_RE = /^\[(\d+)\]\s+(\d{2}:\d{2})\s+(.+)$/;
function splitDaySectionLines(lines, start, end) {
  const headers = [];
  for (let i = start + 1; i < end; i++) {
    const m = ENTRY_RE.exec(lines[i]);
    if (m) headers.push({ idx: i, time: m[2], header: lines[i] });
  }
  const prelude = [];
  const chunks = [];
  if (!headers.length) {
    for (let i = start + 1; i < end; i++) if (lines[i].trim()) prelude.push(lines[i]);
    return { prelude, chunks };
  }
  for (let i = start + 1; i < headers[0].idx; i++) if (lines[i].trim()) prelude.push(lines[i]);
  for (let k = 0; k < headers.length; k++) {
    const from = headers[k].idx;
    const to = k + 1 < headers.length ? headers[k + 1].idx : end;
    const chunk = lines.slice(from, to);
    while (chunk.length && chunk[chunk.length - 1].trim() === '') chunk.pop();
    chunks.push({ time: headers[k].time, lines: chunk });
  }
  return { prelude, chunks };
}

function insertBlocksForDay(doc, day, blocks) {
  let lines = doc.split('\n');
  let headings = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/.exec(lines[i]);
    if (m) headings.push({ day: m[1], idx: i });
  }
  let hit = headings.find((h) => h.day === day);
  if (!hit) {
    const newLines = [`## ${day}`, ''];
    const sorted = blocks.slice().sort((a, b) => a.time.localeCompare(b.time) || a.order - b.order);
    for (const b of sorted) {
      newLines.push(...b.lines, '');
    }
    let at;
    const later = headings.find((h) => h.day > day);
    if (later) at = later.idx;
    else {
      // 文件末尾：保证前面有空行
      while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
      if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
      at = lines.length;
    }
    lines.splice(at, 0, ...newLines);
    return lines.join('\n');
  }
  const start = hit.idx;
  const next = headings.find((h) => h.idx > start);
  const end = next ? next.idx : lines.length;
  const { prelude, chunks } = splitDaySectionLines(lines, start, end);
  for (const b of blocks) chunks.push({ time: b.time, lines: b.lines });
  // 稳定排序：同一时间的已有条目在前（因为追加的 blocks 在后面）
  chunks.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const section = [lines[start], ''];
  for (const p of prelude) section.push(p);
  if (prelude.length) section.push('');
  for (const c of chunks) {
    section.push(...c.lines, '');
  }
  while (section.length && section[section.length - 1].trim() === '') section.pop();
  section.push('');
  lines.splice(start, end - start, ...section);
  return lines.join('\n');
}

let doc = doc0;
const organized = [];
for (const [d, blocks] of [...newByDay.entries()].sort()) {
  for (const b of blocks) entrySeqs.push(b.seq);
  doc = insertBlocksForDay(doc, d, blocks);
}

consoleSummary();
function consoleSummary() {
  speak(`库：${bankName}   会话：${canonicalId}${title ? `「${title}」` : ''}`);
  speak(`来源：${logPath}`);
  speak(`天数：${newByDay.size}   条目：${rowsToUse.length}   编号：${pad(startNo)} ~ ${pad(no - 1)}`);
}

if (dry) {
  speak('（预览，没有写盘。确认后加 --write）');
  if (json) console.log(JSON.stringify({
    ok: true,
    dry: true,
    bank: bankName,
    sessionId: canonicalId,
    title,
    days: [...newByDay.keys()],
    entries: rowsToUse.length,
    startNo: pad(startNo),
    endNo: pad(no - 1),
  }));
  process.exit(0);
}

const batchId = makeBatchId();
// 导入前完整库快照（永久留档）。
const snap = createSnapshot(bankDir, {
  kind: 'imports',
  reason: 'import',
  batchId,
  sessionId: canonicalId,
  title,
  before: '导入旧对话之前',
});
fs.writeFileSync(FILE, doc, 'utf8');

mark[canonicalId] = {
  at: new Date().toISOString(),
  entries: rowsToUse.length,
  startNo,
  endNo: no - 1,
  batchId,
  sessionId: canonicalId,
  title,
};
fs.mkdirSync(path.dirname(MARK), { recursive: true });
fs.writeFileSync(MARK, `${JSON.stringify(mark, null, 2)}\n`, 'utf8');

if (organize) {
  const days = [...newByDay.keys()].sort();
  for (const d of days) {
    try {
      const res = organizeDay(bankDir, d);
      organized.push(res);
    } catch (error) {
      organized.push({ day: d, error: String((error && error.message) || error) });
    }
  }
}

const box = readImports(bankDir);
box.batches[batchId] = {
  id: batchId,
  status: 'active',
  sessionId: canonicalId,
  sessionArg,
  title,
  importedAt: new Date().toISOString(),
  days: [...newByDay.keys()].sort(),
  entries: entrySeqs.slice(),
  startNo: pad(startNo),
  endNo: pad(no - 1),
  count: rowsToUse.length,
  backupDir: path.relative(bankDir, snap.dir).replace(/\\/g, '/'),
  preHashes: snap.manifest.hashes,
  postHashes: hashTracked(bankDir),
  organized,
};
writeImports(bankDir, box);
try { await ensureIndexFresh(bankDir, { create: true }); } catch {}

speak(`已写入 ${FILE}`);
speak(`备份存档：${snap.dir}`);
speak(`批次：${batchId}`);
if (organize) {
  const done = organized.filter((x) => x.added > 0).length;
  speak(`已自动整理记忆条：${done}/${organized.length} 天`);
}
if (json) {
  console.log(JSON.stringify({
    ok: true,
    dry: false,
    bank: bankName,
    sessionId: canonicalId,
    sessionArg,
    title,
    batchId,
    days: [...newByDay.keys()].sort(),
    entries: rowsToUse.length,
    entrySeqs,
    backupDir: path.relative(bankDir, snap.dir).replace(/\\/g, '/'),
    organized,
  }));
}
