// 补全记忆条 / 迁移扫描的公共逻辑（不依赖 bank.mjs，Host 和 CLI 都能用）。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROMPT_FILE = join(HERE, '..', 'prompts', 'initial-memory.md');

const DAY_HEAD = /^##\s+(\d{4}-\d{2}-\d{2})/;
const ENTRY_HEAD = /^\[(\d+)\]\s+(\d{2}:\d{2})\s+(.+)$/;
const SEG_HEAD = /^###\s*段\s*(\d+)\s*·\s*收了\s*(.+?)\s*$/;

export function parseOriginal(doc) {
  const byDay = new Map();
  let day = null;
  for (const raw of String(doc || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    const dm = DAY_HEAD.exec(line);
    if (dm) {
      day = dm[1];
      if (!byDay.has(day)) byDay.set(day, []);
      continue;
    }
    const em = ENTRY_HEAD.exec(line);
    if (em && day) {
      byDay.get(day).push({ seq: Number(em[1]), time: em[2], who: em[3].trim() });
    }
  }
  return byDay;
}

function parseRange(s) {
  const out = [];
  for (const m of String(s || '').matchAll(/\[(\d+)\](?:\s*[～~-]\s*\[(\d+)\])?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(i);
  }
  return out;
}

export function parseNotes(text) {
  const notes = new Map();
  let day = null;
  let seg = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    const dm = DAY_HEAD.exec(line);
    if (dm) {
      day = dm[1];
      notes.set(day, { empty: false, segs: [] });
      seg = null;
      continue;
    }
    if (!day) continue;
    const rec = notes.get(day);
    if (/^###\s*无\s*$/.test(line.trim())) {
      rec.empty = true;
      seg = null;
      continue;
    }
    const sm = SEG_HEAD.exec(line);
    if (sm) {
      seg = { no: Number(sm[1]), covered: parseRange(sm[2]) };
      rec.segs.push(seg);
      continue;
    }
    if (seg) continue;
  }
  return notes;
}

function padSeq(n) {
  return String(n).padStart(4, '0');
}

function importedSeqs(bankDir) {
  try {
    const file = join(bankDir, 'meta', 'imports.json');
    if (!existsSync(file)) return new Set();
    const box = JSON.parse(readFileSync(file, 'utf8'));
    const set = new Set();
    for (const batch of Object.values((box && box.batches) || {})) {
      if (!batch || (batch.status && batch.status !== 'active')) continue;
      for (const s of batch.entries || []) {
        const n = Number(String(s).replace(/\D/g, ''));
        if (Number.isFinite(n) && n > 0) set.add(n);
      }
    }
    return set;
  } catch {
    return new Set();
  }
}

/** 扫描一个库：原文里哪些日期还没被记忆条覆盖。 */
export function scanPending(bankDir, options = {}) {
  const origFile = join(bankDir, 'raw.md');
  const notesFile = join(bankDir, 'memory.md');
  const origText = existsSync(origFile) ? readFileSync(origFile, 'utf8') : '';
  const notesText = existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : '';
  const byDay = parseOriginal(origText);
  const notes = parseNotes(notesText);
  const imported = options && options.onlyImported ? importedSeqs(bankDir) : null;

  const days = [...byDay.keys()].sort().map((day) => {
    let entries = byDay.get(day) || [];
    if (imported) entries = entries.filter((e) => imported.has(e.seq));
    if (imported && !entries.length) return null;
    const seqs = entries.map((e) => e.seq);
    const rec = notes.get(day);
    if (!rec || (!rec.empty && rec.segs.length === 0)) {
      return {
        day,
        entries: entries.length,
        covered: 0,
        missing: seqs,
        status: 'missing',
      };
    }
    if (rec.empty) {
      return {
        day,
        entries: entries.length,
        covered: entries.length,
        missing: [],
        status: 'empty',
      };
    }
    const coveredSet = new Set(rec.segs.flatMap((s) => s.covered));
    const missing = seqs.filter((s) => !coveredSet.has(s));
    const covered = seqs.length - missing.length;
    const ghost = [...coveredSet].filter((s) => !seqs.includes(s));
    return {
      day,
      entries: entries.length,
      covered,
      missing,
      ...(ghost.length ? { ghost } : {}),
      status: missing.length ? 'partial' : 'done',
    };
  }).filter(Boolean);

  const pending = days.filter((d) => d.status === 'missing' || d.status === 'partial');
  return {
    ok: true,
    bankDir,
    hasNotes: notes.size > 0,
    totalDays: days.length,
    pendingDays: pending.length,
    pendingEntries: pending.reduce((n, d) => n + d.missing.length, 0),
    pending,
    days,
  };
}

export function readInitialPrompt() {
  try {
    return readFileSync(PROMPT_FILE, 'utf8');
  } catch {
    return '';
  }
}

export function composeBackfillPrompt(base) {
  return String(base || '').replace(/\s*$/, '\n');
}

export function formatMissing(list) {
  return list.map((n) => `[${padSeq(n)}]`).join(' ');
}
