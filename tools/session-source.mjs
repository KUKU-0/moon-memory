// 会话来源标识：每条写进原文的记录都带来源（会话 id + 标题），
// 以及给导入/绑定用的会话 id 归一化比较。
//
// 只读 DSH 的 session_projcache（可缺省：读不到标题就只写 id）。
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { findProjectCacheDir } from './adapters/dsh.mjs';

function cacheDir() {
  return findProjectCacheDir();
}

/** 'session-abc' 和 'abc' 视为同一条会话。 */
export function normSessionId(id) {
  return String(id || '').trim().replace(/^session-/i, '').toLowerCase();
}

export function sameSession(a, b) {
  const x = normSessionId(a);
  return x !== '' && x === normSessionId(b);
}

function readTitleFromCache(file) {
  try {
    const box = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const record = box && box.record ? box.record : box;
    const rows = record && record.rows ? record.rows : record;
    const title = rows && rows.title;
    const value = title && typeof title === 'object' && 'val' in title ? title.val : title;
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

/** 读会话标题；读不到返回空串，不抛错。 */
export function sessionTitle(sessionId) {
  const id = String(sessionId || '').trim();
  if (!id) return '';
  const variants = new Set([id]);
  const bare = normSessionId(id);
  if (bare) {
    variants.add(bare);
    variants.add(`session-${bare}`);
  }
  const dir = cacheDir();
  try {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const stem = name.slice(0, -5);
      if (!variants.has(stem) && !sameSession(stem, id)) continue;
      return readTitleFromCache(join(dir, name));
    }
  } catch {
    // 忽略
  }
  return '';
}

/** 原文里那行可见的来源元数据。 */
export function sourceLine(sessionId) {
  const id = String(sessionId || '').trim();
  if (!id) return '';
  const title = sessionTitle(id);
  return `> 来源：${title ? `${title}（${id}）` : id}`;
}

/** 从一条原文条目的来源行里抽会话 id。 */
export function sourceSessionFromText(text) {
  const s = String(text || '');
  const line = s.match(/^>\s*来源[:：]\s*(.+)$/m);
  if (!line) return '';
  const raw = line[1].trim();
  const paren = raw.match(/[（(]\s*([^()（）]+)\s*[)）]\s*$/);
  if (paren) return paren[1].trim();
  return raw.split(/\s*·\s*|\s+/)[0] || raw;
}
