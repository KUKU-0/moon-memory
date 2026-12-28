// 判断一条会话是不是「绑定前一句都没说过」的新对话。
// 新对话没有旧内容要搬：绑定时直接记成已导入，不把「导入旧对话」一直挂在面板上。
// 已有发言的会话仍交给用户手动导入；这里只写 meta/.imported.json，不碰原文/记忆条/位置卡。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listSessionLogs, readEvents } from './adapters/dsh.mjs';
import { sameSession } from './session-source.mjs';

function partsText(parts) {
  if (typeof parts === 'string') return parts.trim();
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
}

function dialogueAt(ev) {
  if (!ev || !ev.type) return null;
  const d = ev.data || {};
  if (ev.type === 'user/message') {
    const kind = d.source && d.source.kind;
    // 时间上下文/系统注入不是旧对话；与 import-session 保持同一条界限。
    if (kind && kind !== 'user') return null;
    if (!(partsText(d.content) || partsText(d.message && d.message.content))) return null;
  } else if (ev.type === 'assistant/message') {
    if (!(partsText(d.message && d.message.content) || partsText(d.content))) return null;
  } else {
    return null;
  }
  return Number(ev.time ?? d.time ?? 0) || 0;
}

export function firstDialogueAt(events) {
  let first = null;
  for (const ev of events || []) {
    const at = dialogueAt(ev);
    if (at === null) continue;
    if (first === null || at < first) first = at;
  }
  return first;
}

function findSessionLog(sessionId) {
  const logs = listSessionLogs();
  return logs.find((log) => sameSession(log.id, sessionId)) || null;
}

/**
 * 绑定之后调用：若日志里还没有任何早于绑定时间的真实发言，就写一条“新对话、无需导入”的标记。
 * 返回 {changed,newSession,imported,reason,firstDialogueAt}。找不到/读不了日志时不标记，保持旧行为。
 */
export function markNewConversation(config) {
  const root = String((config && config.root) || '');
  const bank = String((config && config.bank) || '');
  const sessionId = String((config && config.sessionId) || '').trim();
  if (!root || !bank || !sessionId) {
    return { changed: false, newSession: false, reason: 'missing-input' };
  }
  const log = findSessionLog(sessionId);
  if (!log) return { changed: false, newSession: false, reason: 'session-log-not-found' };
  const events = readEvents(log.path);
  if (!events.length) return { changed: false, newSession: false, reason: 'session-log-empty-or-unreadable' };
  const firstAt = firstDialogueAt(events);
  const boundAt = Number(config.boundAtMs) || Date.now();
  if (firstAt !== null && firstAt < boundAt) {
    return { changed: false, newSession: false, imported: false, reason: 'has-dialogue-before-bind', firstDialogueAt: firstAt };
  }

  const dir = join(root, 'banks', bank);
  const metaDir = join(dir, 'meta');
  const markFile = join(metaDir, '.imported.json');
  if (!existsSync(join(dir, 'raw.md'))) {
    return { changed: false, newSession: false, reason: 'bank-not-found' };
  }
  let mark = {};
  try {
    const box = JSON.parse(readFileSync(markFile, 'utf8'));
    if (box && typeof box === 'object' && !Array.isArray(box)) mark = box;
  } catch { mark = {}; }
  const oldKey = Object.keys(mark).find((key) => sameSession(key, sessionId));
  if (oldKey) {
    const old = mark[oldKey] || {};
    return {
      changed: false,
      newSession: Boolean(old.autoNew || old.kind === 'new-session'),
      imported: true,
      reason: 'already-marked',
      firstDialogueAt: firstAt,
    };
  }
  mark[sessionId] = {
    at: new Date().toISOString(),
    entries: 0,
    sessionId,
    autoNew: true,
    kind: 'new-session',
    autoSaveSince: new Date(boundAt).toISOString(),
    note: 'new conversation bound before its first dialogue: no pre-binding history to import',
  };
  mkdirSync(metaDir, { recursive: true });
  writeFileSync(markFile, `${JSON.stringify(mark, null, 2)}\n`, 'utf8');
  return { changed: true, newSession: true, imported: true, reason: 'bound-before-first-dialogue', firstDialogueAt: firstAt };
}
