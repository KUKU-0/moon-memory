// 每个记忆库只有一条「最新对话」能往库里写。
//
// banks.json.current[库名] = { sessionId, since }：用户手动指定的最新对话。
// - `since` 是它成为最新对话的时间；自动落盘只抄这之后的可见发言，不倒灌旧历史。
// - 值为 null 表示用户把最新对话移出了库，旧会话不会自动顶上来；需要重新指定。
// - 没写过 current 的旧登记表只做一次向后兼容推导：取 active 时间最晚的已绑定会话。
//   这是兼容旧数据的临时视点，不是新的自动抢写权机制。
import { sameSession } from './session-source.mjs';

function own(obj, key) {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

export function findSessionKey(sessions, sessionId) {
  if (!sessionId) return '';
  if (sessions && sessions[sessionId]) return sessionId;
  for (const key of Object.keys(sessions || {})) {
    if (sameSession(key, sessionId)) return key;
  }
  return '';
}

function latestActiveSession(registry, bank) {
  let best = '';
  let bestMs = -Infinity;
  const activeForBank = (registry && registry.active && registry.active[bank]) || {};
  for (const [id, at] of Object.entries(activeForBank)) {
    const key = findSessionKey(registry && registry.sessions, id);
    if (!key || registry.sessions[key] !== bank) continue;
    const ms = Date.parse(at) || 0;
    if (ms > bestMs) {
      bestMs = ms;
      best = key;
    }
  }
  return best ? { sessionId: best, since: '', explicit: false, derived: true } : null;
}

/** 现在谁是该库最新对话。显式指针优先；没有 pointer 字段时才兼容旧 active 推导。 */
export function currentSessionOf(registry, bank) {
  const pointerBox = registry && registry.current;
  if (!own(pointerBox, bank)) return latestActiveSession(registry, bank);
  const raw = pointerBox[bank];
  if (!raw) return null;
  const requested = typeof raw === 'string' ? raw : raw.sessionId;
  const key = findSessionKey(registry && registry.sessions, requested);
  if (!key || registry.sessions[key] !== bank) return null;
  return {
    sessionId: key,
    since: typeof raw === 'object' && typeof raw.since === 'string' ? raw.since : '',
    explicit: true,
    derived: false,
  };
}

/**
 * 一次性把旧登记表的兼容推导固化成显式 current。
 * 已经有 current[bank]（包括显式 null）的库绝不改写；
 * 旧表没有这个 bank 时，只把当时活跃时间最晚的已绑定会话按“升级这一刻”选为最新，
 * 不把历史发言算进新的自动落盘。
 */
export function migrateLegacyCurrent(registry, banks, sinceFor = () => new Date().toISOString()) {
  const box = registry && registry.current;
  if (!box || typeof box !== 'object' || Array.isArray(box)) registry.current = {};
  let changed = false;
  for (const bank of banks || []) {
    if (own(registry.current, bank)) continue;
    const derived = latestActiveSession(registry, bank);
    if (!derived) {
      registry.current[bank] = null;
    } else {
      const picked = sinceFor(bank, derived.sessionId);
      const ms = Date.parse(picked);
      registry.current[bank] = {
        sessionId: derived.sessionId,
        since: new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString(),
      };
    }
    changed = true;
  }
  return changed;
}

/** 手动指定最新对话。调用前应已把它显式绑定到该库。 */
export function markCurrentSession(registry, bank, sessionId, since = new Date().toISOString()) {
  const key = findSessionKey(registry && registry.sessions, sessionId);
  if (!key || registry.sessions[key] !== bank) return false;
  if (!registry.current || typeof registry.current !== 'object' || Array.isArray(registry.current)) {
    registry.current = {};
  }
  registry.current[bank] = { sessionId: key, since: new Date(since).toISOString() };
  return true;
}

/** 一个会话被移出库时，清掉它占着的最新对话位置；不要自动选别的会话替补。 */
export function clearCurrentSession(registry, bank, sessionId) {
  const pointerBox = registry && registry.current;
  if (!own(pointerBox, bank)) return false;
  const raw = pointerBox[bank];
  const requested = typeof raw === 'string' ? raw : raw && raw.sessionId;
  if (!requested || !sameSession(requested, sessionId)) return false;
  registry.current[bank] = null;
  return true;
}

/** 换库/解绑前，把旧库指向该会话的显式指针也清掉。 */
export function clearCurrentForSession(registry, sessionId, exceptBank = '') {
  const box = registry && registry.current;
  if (!box || typeof box !== 'object') return;
  for (const bank of Object.keys(box)) {
    if (bank === exceptBank) continue;
    const raw = box[bank];
    const id = typeof raw === 'string' ? raw : raw && raw.sessionId;
    if (id && sameSession(id, sessionId)) box[bank] = null;
  }
}
