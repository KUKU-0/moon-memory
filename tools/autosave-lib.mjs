// 新对话自动落盘：只抄会话日志里真正可见的原话与回复，替没来得及写的想法留空标记。
// 只追加到已绑定的库；不改原文里已有的字、不写 where.md，也不替她编想法。
// 每个会话分别记 lastSeq（看到哪条事件）和 handled（已核对过的原话次数），
// 这样既不会重复抄 memo say 写过的内容，也不会吞掉同一句话后来真的又说过一次。
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { listSessionLogs, readEvents } from './adapters/dsh.mjs';
import { sameSession, sourceLine, sourceSessionFromText } from './session-source.mjs';
import { ensureIndexFresh } from './embed-index.mjs';
import { currentSessionOf } from './current-session.mjs';

const NOISE = [
  '<system-reminder>', 'system-reminder', '<available_skills>',
  'The user changed the approval policy', 'The user changed the file policy',
  '【当前时间】', '［身份］', '［她的人设］', '# 鲸鱼工作区须知',
  '📦 [acp-stored', 'This session is being continued',
  '人设依据：', '【生物钟】你醒了', '【主动找主人', '【目的回合',
  '【内部备忘】', '**【内部备忘】**', '【状态】', '【会话令牌】',
];
const clean = (s) => String(s ?? '').replace(/\r\n/g, '\n').trim();
const normText = (s) => clean(s).replace(/\s+/g, '');
const hashText = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const isNoise = (t) => {
  const s = String(t || '').trimStart();
  return NOISE.some((n) => s.startsWith(n)) || s.includes('system-reminder');
};

function readJson(file, fallback) {
  try {
    const box = JSON.parse(readFileSync(file, 'utf8'));
    return box && typeof box === 'object' && !Array.isArray(box) ? box : fallback;
  } catch {
    return fallback;
  }
}

function readMark(bankDir) {
  return readJson(join(bankDir, 'meta', '.imported.json'), {});
}

function markerEntryFor(mark, sessionId) {
  const key = Object.keys(mark || {}).find((k) => sameSession(k, sessionId));
  return key ? mark[key] || {} : null;
}

// 只认 content 里 type === 'text' 的可见文字；reasoning、tool-call 一律不落盘。
function textOf(parts) {
  if (typeof parts === 'string') return clean(parts);
  if (!Array.isArray(parts)) return '';
  const out = [];
  for (const part of parts) {
    if (part && part.type === 'text' && typeof part.text === 'string') out.push(part.text);
  }
  return clean(out.join('\n'));
}

function visibleDialogue(ev) {
  if (!ev || !ev.type) return null;
  const d = ev.data || {};
  if (ev.type === 'user/message') {
    const kind = d.source && d.source.kind;
    if (kind && kind !== 'user') return null;
    const text = textOf(d.content ?? (d.message && d.message.content));
    if (!text || isNoise(text)) return null;
    return { who: '主人', text };
  }
  if (ev.type === 'assistant/message') {
    const text = textOf((d.message && d.message.content) ?? d.content);
    if (!text || isNoise(text)) return null;
    return { who: '我', text };
  }
  return null;
}

// 数一数原文里已经有哪些来源属于这条会话的条目（按原话内容计数）。
// 旧条目由 import/memo say 写入；同样一句后来真的又说一次时，计数会允许它再次落盘。
function archiveCounts(doc, sessionId) {
  const counts = {};
  const starts = [...doc.matchAll(/^\[(\d+)\]\s+\d{2}:\d{2}\s+.+$/gm)];
  for (let i = 0; i < starts.length; i++) {
    const m = starts[i];
    const block = doc.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : doc.length);
    const src = sourceSessionFromText(block);
    if (!src || !sameSession(src, sessionId)) continue;
    const body = [];
    for (const line of block.split(/\r?\n/).slice(1)) {
      if (line.startsWith('>') || /^##\s/.test(line)) break;
      body.push(line);
    }
    const key = hashText(normText(body.join('\n')));
    if (key) counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

function localParts(ms) {
  const iso = new Date(Number(ms || Date.now()) + 8 * 3600 * 1000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
}

// 只往文件尾部追加：同日接在当天段后；新日子写新的 ## 日期 段。
function appendEntries(doc, rows, firstNo, sessionId) {
  let out = doc.endsWith('\n') ? doc : `${doc}\n`;
  let seq = firstNo;
  const headings = [...out.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})/gm)];
  let lastDay = headings.length ? headings[headings.length - 1][1] : '';
  const src = sourceLine(sessionId);
  const sorted = rows.slice().sort((a, b) => a.ms - b.ms || a.order - b.order);
  const byDay = new Map();
  for (const row of sorted) {
    if (!byDay.has(row.day)) byDay.set(row.day, []);
    byDay.get(row.day).push(row);
  }
  for (const [day, list] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (day !== lastDay) {
      out += `\n## ${day}\n`;
      lastDay = day;
    }
    for (const row of list) {
      out += `\n[${String(seq++).padStart(4, '0')}] ${row.time} ${row.who}\n${row.text}\n`;
      if (src) out += `${src}\n`;
      out += '> 想1（自动落盘）：这一轮没来得及写，想是空的。\n';
    }
  }
  return out;
}

/**
 * 把一条会话里还没落盘的真实发言补进绑定库。
 * force=true 供原来的手动 autosave CLI 使用；插件定时器只用 autoNew 会话。
 * seedBaselineIfNew=true 只用于升级前已经标了 autoNew、却没有自动落盘进度的新对话：
 * 从当前进度之后开始抄，不把功能启用前的历史整段倒进库里。
 */
export async function autoSaveSession(options = {}) {
  const root = String(options.root || '');
  const bank = String(options.bank || '');
  const requestedId = String(options.sessionId || '').trim();
  const force = options.force === true;
  if (!root || !bank || !requestedId) return { ok: false, added: 0, error: '缺 root/bank/sessionId' };
  const bankDir = join(root, 'banks', bank);
  const rawFile = join(bankDir, 'raw.md');
  if (!existsSync(rawFile)) return { ok: true, skipped: true, added: 0, reason: 'bank-not-found' };
  const mark = readMark(bankDir);
  const markEntry = markerEntryFor(mark, requestedId);
  if (!force && !(markEntry && markEntry.autoNew === true)) {
    return { ok: true, skipped: true, added: 0, reason: 'not-auto-new-session' };
  }
  const log = listSessionLogs().find((item) => sameSession(item.id, requestedId));
  if (!log) return { ok: true, skipped: true, added: 0, reason: 'session-log-not-found' };
  const logBefore = statSync(log.path);
  const stampBefore = `${logBefore.mtimeMs}:${logBefore.size}`;
  const sessionId = log.id;
  const stateFile = join(bankDir, 'state', 'autosave.json');
  const rawState = readJson(stateFile, {});
  if (!rawState.sessions || typeof rawState.sessions !== 'object') rawState.sessions = {};
  let state = rawState.sessions[sessionId] || rawState.sessions[requestedId];
  // 日志没变就直接走：不用每 2.5 秒把整份会话日志解压一遍。
  if (state && state.lastLogStamp === stampBefore) {
    return { ok: true, added: 0, unchanged: true, bank, sessionId, lastSeq: Number(state.lastSeq) || 0 };
  }
  const events = readEvents(log.path);
  if (!events.length) return { ok: true, skipped: true, added: 0, reason: 'session-log-empty-or-unreadable' };
  const logAfter = statSync(log.path);
  const logStamp = logBefore.mtimeMs === logAfter.mtimeMs && logBefore.size === logAfter.size
    ? `${logAfter.mtimeMs}:${logAfter.size}`
    : '';

  const doc = readFileSync(rawFile, 'utf8');
  const archived = archiveCounts(doc, sessionId);
  let stateIsNew = false;
  if (!state) {
    stateIsNew = true;
    state = { lastSeq: 0, handled: {}, added: 0 };
    // 兼容旧版单会话自动落盘状态：旧 state 里只有顶层 lastSeq。
    if (force && rawState.version !== 2 && Number(rawState.lastSeq) > 0) {
      state.lastSeq = Number(rawState.lastSeq);
      state.handled = { ...archived };
    }
    rawState.sessions[sessionId] = state;
  }
  if (!state.handled || typeof state.handled !== 'object') state.handled = {};

  const oldLastSeq = Number(state.lastSeq) || 0;
  let maxSeq = oldLastSeq;

  if (stateIsNew && options.seedBaselineIfNew === true) {
    let lastTurnStart = 0;
    let lastTurnEnd = 0;
    for (const ev of events) {
      const seq = Number(ev.seq) || 0;
      if (ev.type === 'turn/start' && seq > lastTurnStart) lastTurnStart = seq;
      if (ev.type === 'turn/end' && seq > lastTurnEnd) lastTurnEnd = seq;
      if (ev.type !== 'user/message' && ev.type !== 'assistant/message') continue;
      if (seq > maxSeq) maxSeq = seq;
    }
    // 升级/启用时如果正好有一轮还在进行（最后一次 turn/start 还没等到 turn/end），
    // 这一轮从主人刚说的话开始留；已结束的旧轮次全部不补。
    const openTurn = lastTurnStart > lastTurnEnd;
    state.lastSeq = openTurn ? lastTurnEnd : maxSeq;
    state.updatedAt = new Date().toISOString();
    state.baselinedAt = state.updatedAt;
    if (logStamp) state.lastLogStamp = logStamp;
    rawState.version = 2;
    mkdirSync(join(bankDir, 'state'), { recursive: true });
    writeFileSync(stateFile, `${JSON.stringify(rawState, null, 2)}\n`, 'utf8');
    return {
      ok: true,
      bank,
      sessionId,
      added: 0,
      skippedDuplicates: 0,
      baselined: true,
      openTurnKept: openTurn,
      lastSeq: state.lastSeq,
    };
  }

  let sinceMs = Number.isFinite(Date.parse(markEntry && markEntry.autoSaveSince))
    ? Date.parse(markEntry.autoSaveSince)
    : null;
  // 用户把一条已有历史的对话设为最新时，只看「设为最新」之后的新发言；
  // 不补录它当旧会话时的历史，也不补录它没当最新对话期间错过的消息。
  if (Number.isFinite(Number(options.sinceMs))) {
    sinceMs = sinceMs === null ? Number(options.sinceMs) : Math.max(sinceMs, Number(options.sinceMs));
  }
  const fresh = [];
  let duplicates = 0;
  let handledChanged = false;
  let order = 0;
  for (const ev of events) {
    if (ev.type !== 'user/message' && ev.type !== 'assistant/message') continue;
    const seq = Number(ev.seq) || 0;
    if (!seq || seq <= oldLastSeq) continue;
    if (seq > maxSeq) maxSeq = seq;
    const row = visibleDialogue(ev);
    if (!row) continue;
    const ms = Number(ev.time) || Date.now();
    // 开启自动落盘之前的事件（或绑定前）不补抄；旧版没有 autoSaveSince 的会话走 baseline。
    if (sinceMs !== null && ms < sinceMs) continue;
    const key = hashText(normText(row.text));
    const have = Number(state.handled[key]) || 0;
    const already = Number(archived[key]) || 0;
    if (already > have) {
      // 原文里多出来的同句，是 memo say 已经写过的这一条；记账后跳过。
      state.handled[key] = have + 1;
      handledChanged = true;
      duplicates++;
      continue;
    }
    state.handled[key] = have + 1;
    handledChanged = true;
    const { day, time } = localParts(ms);
    fresh.push({ ...row, ms, day, time, order: order++ });
  }

  let nextNo = 1;
  for (const m of doc.matchAll(/^\[(\d+)\]/gm)) nextNo = Math.max(nextNo, Number(m[1]) + 1);
  let nextDoc = doc;
  if (fresh.length) nextDoc = appendEntries(doc, fresh, nextNo, sessionId);

  const seqChanged = maxSeq !== oldLastSeq;
  const stampChanged = Boolean(logStamp) && state.lastLogStamp !== logStamp;
  if (fresh.length) {
    writeFileSync(rawFile, nextDoc, 'utf8');
    try {
      mkdirSync(join(bankDir, 'logs'), { recursive: true });
      appendFileSync(
        join(bankDir, 'logs', 'autosave.log'),
        `${new Date().toISOString()} 自动落盘 ${fresh.length} 条（${sessionId}）\n`,
        'utf8',
      );
    } catch { /* 日志失败不影响已写入的原文 */ }
  }
  if (fresh.length || seqChanged || handledChanged || stateIsNew || stampChanged) {
    state.lastSeq = maxSeq;
    state.added = (Number(state.added) || 0) + fresh.length;
    state.updatedAt = new Date().toISOString();
    if (logStamp) state.lastLogStamp = logStamp;
    rawState.version = 2;
    mkdirSync(join(bankDir, 'state'), { recursive: true });
    writeFileSync(stateFile, `${JSON.stringify(rawState, null, 2)}\n`, 'utf8');
  }
  if (fresh.length) {
    try { await ensureIndexFresh(bankDir, { create: false }); } catch { /* 自动索引失败不影响原文 */ }
  }
  return { ok: true, bank, sessionId, added: fresh.length, skippedDuplicates: duplicates, lastSeq: maxSeq };
}

function readRegistry(root) {
  const box = readJson(join(root, 'banks.json'), {});
  return {
    sessions: box.sessions && typeof box.sessions === 'object' ? box.sessions : {},
    active: box.active && typeof box.active === 'object' ? box.active : {},
    current: box.current && typeof box.current === 'object' ? box.current : {},
  };
}

/** 插件定时器入口：每个库只处理用户指定的那一条「最新对话」。 */
export async function autoSaveAutoNewSessions(root) {
  const reg = readRegistry(root);
  const results = [];
  const banks = [...new Set([...Object.keys(reg.current || {}), ...Object.values(reg.sessions || {})])];
  for (const bank of banks) {
    if (!bank) continue;
    const current = currentSessionOf(reg, bank);
    if (!current || !current.sessionId) continue;
    const sessionId = current.sessionId;
    if (reg.sessions[sessionId] !== bank) continue;
    const bankDir = join(root, 'banks', bank);
    if (!existsSync(bankDir)) continue;
    const entry = markerEntryFor(readMark(bankDir), sessionId);
    const autoNew = Boolean(entry && entry.autoNew === true);
    const explicitSince = current.explicit && current.since ? Date.parse(current.since) : NaN;
    const canStartFromNow = Number.isFinite(explicitSince);
    const legacy = autoNew && (entry.autoSaveSince === undefined || !Number.isFinite(Date.parse(entry.autoSaveSince)));
    // 旧 autoNew 会话只续自动落盘；手动刚设为最新的已有对话则从 since 之后开始。
    if (!autoNew && !canStartFromNow) continue;
    try {
      const result = await autoSaveSession({
        root,
        bank,
        sessionId,
        force: !autoNew,
        seedBaselineIfNew: autoNew && legacy,
        // 旧版无 autoSaveSince 的 autoNew 用基线续写；显式 since 只用于
        // 普通已有对话设为最新后的起点，以及已升级的 autoNew 被再次设为最新的情况。
        sinceMs: autoNew && legacy ? undefined : (Number.isFinite(explicitSince) ? explicitSince : undefined),
      });
      results.push({ bank, sessionId, ...result });
    } catch (error) {
      results.push({ bank, sessionId, ok: false, added: 0, error: String((error && error.message) || error) });
    }
  }
  return {
    ok: true,
    processed: results.length,
    added: results.reduce((n, r) => n + (Number(r.added) || 0), 0),
    results,
  };
}
