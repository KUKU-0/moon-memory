#!/usr/bin/env node
// 把旧记忆卡里「新原文里没有」的记录导入原文。
// 只增不改：插入到对应日期的小节，给新编号和来源；写前整库快照；
// 导入后对受影响日期做摘录式补缺，保证 shrink --check 不报漏条。
//
//   node tools/import-memory-card.mjs --jsonl <memory-card-full.jsonl> --bank-dir <dir> [--write]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createSnapshot, readImports, writeImports, makeBatchId, hashTracked } from './importlib.mjs';
import { organizeDay } from './auto-organize.mjs';
import { ensureIndexFresh } from './embed-index.mjs';

const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : '';
};
const jsonl = arg('--jsonl');
const bankDir = arg('--bank-dir');
const write = argv.includes('--write');
if (!jsonl || !bankDir) {
  console.error('用法：node tools/import-memory-card.mjs --jsonl <memory-card-full.jsonl> --bank-dir <库目录> [--write]');
  process.exit(1);
}

const origFile = join(bankDir, 'raw.md');
if (!existsSync(origFile)) {
  console.error(`找不到 ${origFile}`);
  process.exit(1);
}
const doc = readFileSync(origFile, 'utf8');
const rows = readFileSync(jsonl, 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l));

const has = (r) => {
  const text = String(r.text || '');
  const title = String(r.title || '');
  return (text && doc.includes(text)) || (title && doc.includes(title));
};
const marker = (r) => `旧记忆卡（QQ · ${r.id}）`;
const missing = rows.filter((r) => !has(r) && !doc.includes(marker(r)));
if (!missing.length) {
  console.log(JSON.stringify({ ok: true, imported: 0, entries: 0, reason: '没有缺失记录' }, null, 2));
  process.exit(0);
}

const plus8 = (iso) => {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return { day: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) };
};

const planned = [];
for (const r of missing) {
  const { day, time } = plus8(r.createdAt);
  const src = `> 来源：${marker(r)}`;
  if (r.source === 'qq-owner' || r.speaker === '主人') {
    planned.push({ day, time, who: '主人', body: String(r.text || '').trim(), src });
    if (String(r.botReply || '').trim()) {
      planned.push({ day, time, who: '我', body: String(r.botReply || '').trim(), src });
    }
  } else {
    planned.push({ day, time, who: '我', body: String(r.text || '').trim(), src });
  }
}

let maxSeq = 0;
for (const m of doc.matchAll(/^\[(\d+)\]/gm)) maxSeq = Math.max(maxSeq, Number(m[1]));
let no = maxSeq + 1;
const pad = (n) => String(n).padStart(4, '0');
const blocksByDay = new Map();
for (const p of planned) {
  const seq = pad(no++);
  const lines = [`[${seq}] ${p.time} ${p.who}`, p.body, p.src];
  if (!blocksByDay.has(p.day)) blocksByDay.set(p.day, []);
  blocksByDay.get(p.day).push({ seq, time: p.time, lines });
}

function splitDaySectionLines(lines, start, end) {
  const re = /^\[(\d+)\]\s+(\d{2}:\d{2})\s+(.+)$/;
  const headers = [];
  for (let i = start + 1; i < end; i++) {
    const m = re.exec(lines[i]);
    if (m) headers.push({ idx: i, time: m[2] });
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

function insertBlocksForDay(text, day, blocks) {
  const lines = text.split('\n');
  const headings = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^##\s+(\d{4}-\d{2}-\d{2})\s*$/.exec(lines[i]);
    if (m) headings.push({ day: m[1], idx: i });
  }
  const hit = headings.find((h) => h.day === day);
  if (!hit) {
    const newLines = [`## ${day}`, ''];
    for (const b of blocks.slice().sort((a, b2) => a.time.localeCompare(b2.time))) newLines.push(...b.lines, '');
    const later = headings.find((h) => h.day > day);
    let at;
    if (later) at = later.idx;
    else {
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
  chunks.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const section = [lines[start], ''];
  for (const p of prelude) section.push(p);
  if (prelude.length) section.push('');
  for (const c of chunks) section.push(...c.lines, '');
  while (section.length && section[section.length - 1].trim() === '') section.pop();
  section.push('');
  lines.splice(start, end - start, ...section);
  return lines.join('\n');
}

let nextDoc = doc;
for (const [day, blocks] of [...blocksByDay.entries()].sort()) nextDoc = insertBlocksForDay(nextDoc, day, blocks);
const entrySeqs = [...blocksByDay.values()].flat().map((b) => b.seq);

if (!write) {
  console.log(JSON.stringify({ ok: true, dryRun: true, records: missing.length, entries: entrySeqs.length, days: [...blocksByDay.keys()], entriesList: planned }, null, 2));
  process.exit(0);
}

const batchId = makeBatchId();
const snap = createSnapshot(bankDir, { kind: 'imports', batchId, reason: 'memory-card-import' });
writeFileSync(origFile, nextDoc, 'utf8');
const organized = [];
for (const day of [...blocksByDay.keys()].sort()) organized.push(organizeDay(bankDir, day));
const box = readImports(bankDir);
box.batches[batchId] = {
  id: batchId,
  status: 'active',
  sessionId: 'memory-card-import',
  title: '旧记忆卡（QQ）',
  importedAt: new Date().toISOString(),
  days: [...blocksByDay.keys()].sort(),
  entries: entrySeqs.slice(),
  startNo: entrySeqs[0],
  endNo: entrySeqs[entrySeqs.length - 1],
  count: entrySeqs.length,
  records: missing.map((r) => r.id),
  backupDir: snap.dir,
  preHashes: snap.manifest.hashes,
  postHashes: hashTracked(bankDir),
  organized,
};
writeImports(bankDir, box);
try { await ensureIndexFresh(bankDir, { create: true }); } catch {}
console.log(JSON.stringify({ ok: true, imported: missing.length, entries: entrySeqs.length, days: [...blocksByDay.keys()].sort(), seqs: entrySeqs, batchId, backupDir: snap.dir, organized }, null, 2));
