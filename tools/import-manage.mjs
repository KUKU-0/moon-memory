#!/usr/bin/env node
// 查看 / 撤回旧对话导入批次。
//
//   node tools/import-manage.mjs --bank 库名 --list [--json]
//   node tools/import-manage.mjs --bank 库名 --batch imp-xxxx --dry
//   node tools/import-manage.mjs --bank 库名 --batch imp-xxxx --write [--json]
//   node tools/import-manage.mjs --bank 库名 --session session-xxxx --write
//
// 撤回两种模式：
//   - direct-rollback：当前库仍等于该批次导入后的状态（期间没有别的正常写入），
//     直接恢复该批次导入前的完整快照。
//   - targeted：期间已有别的写入，不能整库覆盖；按来源/批次条目定向移除，
//     受影响日期的记忆条段重建（自动摘录剩余条目），位置卡需人工复核。
import fs from 'node:fs';
import path from 'node:path';
import {
  memoryRoot,
  readImports,
  writeImports,
  hashTracked,
  sameHashes,
  createSnapshot,
  restoreSnapshotFiles,
} from './importlib.mjs';
import { organizeDay } from './auto-organize.mjs';
import { ensureIndexFresh } from './embed-index.mjs';
import { sourceSessionFromText, normSessionId, sameSession } from './session-source.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const bankName = String(val('--bank', '')).trim();
const batchArg = String(val('--batch', '')).trim();
const sessionArg = String(val('--session', '')).trim();
const dry = has('--dry') || !has('--write');
const json = has('--json');
const listOnly = has('--list');

const speak = (s) => { if (!json) console.log(s); };
const stop = (msg, code = 1, extra = {}) => {
  if (json) console.log(JSON.stringify({ ok: false, error: msg, ...extra }));
  else console.error(msg);
  process.exit(code);
};

if (!bankName) stop('用法：node tools/import-manage.mjs --bank <库名> [--list | --batch <批次id> | --session <会话id>] [--dry|--write] [--json]');
const bankDir = path.join(memoryRoot(), 'banks', bankName);
if (!fs.existsSync(bankDir)) stop(`没有叫「${bankName}」的记忆库（${bankDir}）。`);

const FILE = path.join(bankDir, 'raw.md');
const NOTES = path.join(bankDir, 'memory.md');
const MARK = path.join(bankDir, 'meta', '.imported.json');

const box = readImports(bankDir);
const allBatches = Object.values(box.batches || {}).sort((a, b) => String(b.importedAt || '').localeCompare(String(a.importedAt || '')));

if (listOnly) {
  const rows = allBatches.map((b) => ({
    id: b.id,
    status: b.status || 'active',
    sessionId: b.sessionId,
    title: b.title || '',
    importedAt: b.importedAt || '',
    days: b.days || [],
    count: b.count ?? (b.entries ? b.entries.length : 0),
    backupDir: b.backupDir || '',
  }));
  if (json) {
    console.log(JSON.stringify({ ok: true, bank: bankName, batches: rows }));
  } else {
    console.log(`库「${bankName}」的导入批次（${rows.length}）：`);
    if (!rows.length) console.log('  （还没有）');
    for (const b of rows) {
      console.log(`  ${b.id}  [${b.status}]  ${b.title || '（无标题）'}  ${b.count || 0} 条  ${b.importedAt}`);
      console.log(`      会话 ${b.sessionId}   备份 ${b.backupDir || '（无）'}`);
    }
  }
  process.exit(0);
}

let targets = [];
if (batchArg) {
  const b = box.batches[batchArg];
  if (!b) stop(`没有这个导入批次：${batchArg}`);
  targets = [b];
} else if (sessionArg) {
  targets = allBatches.filter((b) => (b.status || 'active') === 'active' &&
    (sameSession(b.sessionId, sessionArg) || sameSession(b.sessionArg, sessionArg)));
  if (!targets.length) stop(`没有这个会话的进行中导入批次：${sessionArg}`);
} else {
  stop('要指定 --list、--batch <批次id> 或 --session <会话id>。');
}

const activeTargets = targets.filter((b) => (b.status || 'active') === 'active');
if (!activeTargets.length) {
  if (json) console.log(JSON.stringify({ ok: true, skipped: true, reason: '批次已经不是进行中状态', bank: bankName, batches: targets.map((b) => ({ id: b.id, status: b.status })) }));
  else console.log('这个批次已经撤回或结束了，无需再次处理。');
  process.exit(0);
}

const currentHashes = hashTracked(bankDir);
const single = activeTargets.length === 1 ? activeTargets[0] : null;
const canDirect = Boolean(single && single.postHashes && sameHashes(currentHashes, single.postHashes) && single.backupDir && fs.existsSync(path.join(bankDir, single.backupDir)));

if (dry) {
  const mode = canDirect ? 'direct-rollback' : 'targeted';
  const plan = {
    ok: true,
    dry: true,
    bank: bankName,
    mode,
    batches: activeTargets.map((b) => ({ id: b.id, sessionId: b.sessionId, entries: b.count ?? (b.entries || []).length, backupDir: b.backupDir || '' })),
    reason: canDirect
      ? '当前库仍等于导入后的状态，可整库恢复导入前快照'
      : '导入后已有其他写入，只能按来源/批次定向移除并重建受影响记忆条',
  };
  if (json) console.log(JSON.stringify(plan));
  else {
    console.log(`预览：${mode}`);
    console.log(`库：${bankName}`);
    for (const b of activeTargets) console.log(`  批次 ${b.id}  会话 ${b.sessionId}  ${b.count ?? (b.entries || []).length} 条`);
    console.log(`  ${plan.reason}`);
    console.log('（预览，没有写盘。确认后加 --write）');
  }
  process.exit(0);
}

// 撤回本身也会改库，先留一份撤回前的完整快照（永久留档）。
const beforeSnap = createSnapshot(bankDir, {
  kind: 'rollbacks',
  reason: 'retract',
  batchId: activeTargets.map((b) => b.id).join('+').slice(0, 80),
  before: '撤回导入之前',
});

function writeMark(mark) {
  fs.mkdirSync(path.dirname(MARK), { recursive: true });
  fs.writeFileSync(MARK, `${JSON.stringify(mark, null, 2)}\n`, 'utf8');
}
function readMark() {
  try {
    const m = JSON.parse(fs.readFileSync(MARK, 'utf8'));
    return m && typeof m === 'object' ? m : {};
  } catch {
    return {};
  }
}

const result = {
  ok: true,
  dry: false,
  bank: bankName,
  mode: canDirect ? 'direct-rollback' : 'targeted',
  batches: activeTargets.map((b) => b.id),
  removedEntries: 0,
  affectedDays: [],
  warnings: [],
  backupBefore: path.relative(bankDir, beforeSnap.dir).replace(/\\/g, '/'),
};

if (canDirect) {
  const snapDir = path.join(bankDir, single.backupDir);
  restoreSnapshotFiles(snapDir, bankDir);
  for (const b of activeTargets) {
    b.status = 'rolled_back';
    b.rolledBackAt = new Date().toISOString();
    b.rollbackMode = 'direct-rollback';
    b.rollbackBackup = result.backupBefore;
  }
  writeImports(bankDir, box);
  speak(`已直接回滚到导入前快照：${single.backupDir}`);
  speak('（旧对话条目已移除，原文 / 记忆条 / where / .imported.json 恢复为导入前状态）');
  result.restoredFrom = single.backupDir;
  if (json) console.log(JSON.stringify(result));
  process.exit(0);
}

// ── targeted：按来源/批次定向移除 ─────────────────────────────
const removeSeq = new Set();
const removeSessions = new Set();
for (const b of activeTargets) {
  for (const e of b.entries || []) removeSeq.add(String(Number(String(e).replace(/^0+/, '') || '0')));
  for (const sid of [b.sessionId, b.sessionArg].filter(Boolean)) removeSessions.add(normSessionId(sid));
}

const doc0 = fs.existsSync(FILE) ? fs.readFileSync(FILE, 'utf8') : '';
const ENTRY_RE = /^\[(\d+)\]\s+(\d{2}:\d{2})\s+(.+)$/;

function splitSections(text, headingRe) {
  const lines = text.split(/\r?\n/);
  const heads = [];
  for (let i = 0; i < lines.length; i++) {
    const m = headingRe.exec(lines[i]);
    if (m) heads.push({ idx: i, day: m[1] });
  }
  const headLines = heads.length ? lines.slice(0, heads[0].idx) : lines;
  const sections = [];
  for (let k = 0; k < heads.length; k++) {
    const from = heads[k].idx;
    const to = k + 1 < heads.length ? heads[k + 1].idx : lines.length;
    sections.push({ day: heads[k].day, lines: lines.slice(from, to) });
  }
  return { headLines, sections };
}

function splitEntryChunks(lines) {
  const heading = lines[0];
  const headers = [];
  for (let i = 1; i < lines.length; i++) {
    const m = ENTRY_RE.exec(lines[i]);
    if (m) headers.push({ idx: i, seq: m[1], time: m[2] });
  }
  const prelude = [];
  const chunks = [];
  if (!headers.length) {
    for (let i = 1; i < lines.length; i++) if (lines[i].trim()) prelude.push(lines[i]);
    return { heading, prelude, chunks };
  }
  for (let i = 1; i < headers[0].idx; i++) if (lines[i].trim()) prelude.push(lines[i]);
  for (let k = 0; k < headers.length; k++) {
    const from = headers[k].idx;
    const to = k + 1 < headers.length ? headers[k + 1].idx : lines.length;
    const chunk = lines.slice(from, to);
    while (chunk.length && chunk[chunk.length - 1].trim() === '') chunk.pop();
    chunks.push({ seq: headers[k].seq, time: headers[k].time, lines: chunk });
  }
  return { heading, prelude, chunks };
}

const origParsed = splitSections(doc0, /^##\s+(\d{4}-\d{2}-\d{2})\s*$/);
const affectedDays = new Set();
const keptSections = [];
for (const sec of origParsed.sections) {
  const { heading, prelude, chunks } = splitEntryChunks(sec.lines);
  const kept = [];
  for (const c of chunks) {
    const raw = c.lines.join('\n');
    const src = sourceSessionFromText(raw);
    const seqNum = String(Number(c.seq.replace(/^0+/, '') || '0'));
    const drop = removeSeq.has(seqNum) || (src && removeSessions.has(normSessionId(src)));
    if (drop) {
      result.removedEntries += 1;
      affectedDays.add(sec.day);
    } else {
      kept.push(c);
    }
  }
  if (chunks.length && !kept.length && !prelude.length) {
    continue;
  }
  const out = [heading, ''];
  for (const p of prelude) out.push(p);
  if (prelude.length) out.push('');
  for (const c of kept) out.push(...c.lines, '');
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  out.push('');
  keptSections.push({ day: sec.day, lines: out });
}
const newDoc = `${origParsed.headLines.join('\n').trimEnd()}\n\n${keptSections.map((s) => s.lines.join('\n')).join('\n')}\n`;
fs.writeFileSync(FILE, newDoc, 'utf8');

// 记忆条：含被移除条目的段整段丢掉（混合段也丢，剩余条目稍后自动补齐）；不受影响的段保留。
const remainingDays = new Set([...newDoc.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]));
const notes0 = fs.existsSync(NOTES) ? fs.readFileSync(NOTES, 'utf8') : '# 记忆条\n\n';
const noteParsed = splitSections(notes0, /^##\s+(\d{4}-\d{2}-\d{2})\s*$/);
const keptNotes = [];

function parseCovered(header) {
  const out = [];
  for (const m of header.matchAll(/\[(\d+)\](?:\s*[～~-]\s*\[(\d+)\])?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(String(i).padStart(4, '0'));
  }
  return out;
}

for (const sec of noteParsed.sections) {
  if (!affectedDays.has(sec.day)) {
    keptNotes.push(sec);
    continue;
  }
  if (!remainingDays.has(sec.day)) {
    continue;
  }
  const lines = sec.lines;
  const out = [lines[0]];
  let block = [];
  const flush = () => {
    if (!block.length) return;
    const head = block[0];
    const sm = /^###\s*段\s*\d+\s*·\s*收了\s*(.+?)\s*$/.exec(head);
    if (sm) {
      const covered = parseCovered(sm[1]);
      if (covered.some((s) => removeSeq.has(String(Number(s.replace(/^0+/, '') || '0'))))) {
        block = [];
        return;
      }
    }
    out.push(...block, '');
    block = [];
  };
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^###\s*段\s*\d+\s*·\s*收了/.test(l) || /^###\s*无\s*$/.test(l.trim())) {
      flush();
      block = [l];
    } else {
      if (!block.length) {
        if (l.trim()) out.push(l);
      } else block.push(l);
    }
  }
  flush();
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  out.push('');
  keptNotes.push({ day: sec.day, lines: out });
}
keptNotes.sort((a, b) => a.day.localeCompare(b.day));
const noteHead = noteParsed.headLines.join('\n').trimEnd() || '# 记忆条';
const newNotes = `${noteHead}\n\n${keptNotes.map((s) => s.lines.join('\n').trimEnd()).join('\n\n')}\n`;
fs.writeFileSync(NOTES, newNotes, 'utf8');

// 移除 `.imported.json` 里对应会话的标记，允许以后重新手动导入。
const mark = readMark();
for (const key of Object.keys(mark)) {
  if (removeSessions.has(normSessionId(key))) delete mark[key];
}
writeMark(mark);

// 受影响的日期重新补齐未覆盖条目（自动摘录剩余原文）。
for (const d of [...affectedDays].sort()) {
  if (!remainingDays.has(d)) continue;
  try {
    organizeDay(bankDir, d);
  } catch {
    // 单日整理失败不阻断撤回
  }
}

for (const b of activeTargets) {
  b.status = 'retracted';
  b.retractedAt = new Date().toISOString();
  b.rollbackMode = 'targeted';
  b.rollbackBackup = result.backupBefore;
}
box.batches = box.batches || {};
writeImports(bankDir, box);
try { await ensureIndexFresh(bankDir, { create: false }); } catch {}

result.affectedDays = [...affectedDays].sort();
result.warnings.push('位置卡 where.md 未自动改写：请检查是否需要按剩余原文人工校正。');
result.warnings.push('被移除条目若已影响后续正常对话，系统不会自动删除后续记忆；请在对话里复核。');
result.afterHashes = hashTracked(bankDir);
speak(`已按来源/批次定向撤回 ${result.removedEntries} 条，涉及 ${result.affectedDays.length} 天：${result.affectedDays.join('、') || '（无）'}`);
speak(`撤回前快照：${beforeSnap.dir}`);
speak(`注意：${result.warnings[0]}`);
if (json) console.log(JSON.stringify(result));
