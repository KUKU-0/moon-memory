/**
 * Host half of dsh-memo.
 *
 * It owns exactly one thing: an exact Fetch route under `/api/dsh-memo/`
 * that reads a memo memory bank from disk and returns it as JSON.
 * The Client half renders that JSON; it never touches the file system.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import { readImports } from '../tools/importlib.mjs';
import { indexStatus } from '../tools/embed-index.mjs';
import { sameSession } from '../tools/session-source.mjs';
import { markNewConversation } from '../tools/session-binding.mjs';
import { autoSaveAutoNewSessions } from '../tools/autosave-lib.mjs';
import {
  currentSessionOf,
  findSessionKey as findBoundSessionKey,
  markCurrentSession,
  clearCurrentSession,
  clearCurrentForSession,
  migrateLegacyCurrent,
} from '../tools/current-session.mjs';
import { findDshHome, findProjectCacheDir, findSessionsDir } from '../tools/adapters/dsh.mjs';
import { deleteBank as deleteBankDir } from '../tools/bank-delete.mjs';
import { scanPending, readInitialPrompt, composeBackfillPrompt } from '../tools/backfill-lib.mjs';

const ROUTE = '/api/dsh-memo/state';
const PKG_DIR = dirname(fileURLToPath(import.meta.url));
const MEMO_CLI = join(PKG_DIR, '..', 'memo.mjs');

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function userConfigRoot() {
  // 用户级设置：~/.memo/config.json → {"memoryRoot": "D:/somewhere"}
  const file = join(homedir(), '.memo', 'config.json');
  if (!existsSync(file)) return '';
  try {
    const cfg = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return typeof cfg.memoryRoot === 'string' ? cfg.memoryRoot : '';
  } catch {
    return '';
  }
}

function resolveRoot(config, overrideRoot) {
  const candidates = [
    overrideRoot,
    config && config.memoryRoot,
    process.env.MEMO_HOME,
    userConfigRoot(),
    join(process.cwd(), '.memo'),
    join(process.cwd(), 'memory'),
    join(homedir(), '.memo'),
  ].filter((value) => typeof value === 'string' && value.length > 0);

  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'banks'))) return candidate;
  }
  return candidates[0] || process.cwd();
}

function listBanks(root) {
  try {
    return readdirSync(join(root, 'banks'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * raw.md is `## YYYY-MM-DD` day headings with `[0001] HH:mm 主人` entries,
 * a `> 想1（11-29）：…` thought under each, and a `> 做：…` action line.
 */
function parseEntries(text) {
  const entries = [];
  let day = '';

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;

    const heading = /^##\s+(\d{4}-\d{2}-\d{2})/.exec(line);
    if (heading) {
      day = heading[1];
      continue;
    }

    const head = /^\[(\d{4})\]\s*(\d{2}:\d{2})\s*(\S+)\s*(.*)$/.exec(line);
    if (head) {
      entries.push({
        id: head[1],
        time: head[2],
        who: head[3],
        day,
        text: head[4] || '',
        source: '',
        thoughts: [],
        act: '',
      });
      continue;
    }

    const last = entries[entries.length - 1];
    if (!last) continue;

    const thought = /^>\s*想\d*\s*[（(]([^)）]*)[)）]\s*[:：]?\s*(.*)$/.exec(line);
    if (thought) {
      last.thoughts.push({ at: thought[1], text: thought[2] });
      continue;
    }

    const act = /^>\s*做\s*[:：]\s*(.*)$/.exec(line);
    if (act) {
      last.act = act[1];
      continue;
    }

    const src = /^>\s*来源\s*[:：]\s*(.*)$/.exec(line);
    if (src) {
      last.source = src[1].trim();
      continue;
    }

    if (line.startsWith('#') || line.startsWith('>')) continue;
    last.text = last.text ? `${last.text}\n${line.trim()}` : line.trim();
  }

  return entries;
}

function countLines(text) {
  return text.split(/\r?\n/).filter((line) => line.trim().startsWith('-')).length;
}

// ── 会话清单：谁在用记忆、用的是哪个库 ───────────────────────────
//
// 数据从两处来，都不碰 DSH 的内部接口：
//   会话（标题 / 工作目录）→ ~/.dsh/storages/session_projcache/sessions/*.json
//   绑定关系            → 记忆库根目录下的 banks.json
function dshHome() {
  return findDshHome();
}

const sessionCache = new Map();

function readSession(file) {
  let stat;
  try {
    stat = statSync(file);
  } catch {
    return null;
  }
  const cached = sessionCache.get(file);
  if (cached && cached.mtime === stat.mtimeMs) return cached.value;

  let value = null;
  try {
    const record = JSON.parse(readText(file));
    const rows = record && record.record && record.record.rows;
    const identity = record && record.record && record.record.identity;
    value = {
      id: file.slice(file.lastIndexOf('\\') + 1).replace(/\.json$/, ''),
      title: (rows && rows.title && rows.title.val) || '',
      cwd: (identity && identity.cwd) || '',
      createdAt: (identity && identity.createdAt) || 0,
      mtime: stat.mtimeMs,
    };
  } catch {
    value = null;
  }
  sessionCache.set(file, { mtime: stat.mtimeMs, value });
  return value;
}

function readRegistry(root) {
  try {
    const raw = JSON.parse(readText(join(root, 'banks.json')));
    return {
      ...raw,
      workspaces: raw.workspaces || {},
      sessions: raw.sessions || {},
      active: raw.active || {},
      current: raw.current && typeof raw.current === 'object' && !Array.isArray(raw.current) ? raw.current : {},
    };
  } catch {
    return { workspaces: {}, sessions: {}, active: {}, current: {} };
  }
}

/**
 * 升级旧登记表：把“旧版最后一个活跃会话”固定成该库唯一最新对话。
 * 已有显式 current[库名]（包括 null）的库不动；已是 autoNew 的老新对话沿用它的
 * autosave 起点，其他旧对话从升级这一刻起只接新发言，补不回更早的历史。
 */
export function migrateLegacyCurrentPointers(config) {
  const root = resolveRoot(config);
  if (!existsSync(join(root, 'banks.json'))) return { ok: true, changed: false, current: {} };
  const registry = readRegistry(root);
  const names = listBanks(root);
  const cache = new Map();
  const changed = migrateLegacyCurrent(registry, names, (bank, sessionId) => {
    try {
      const mark = importStateFor(root, bank, cache).mark;
      const key = Object.keys(mark).find((id) => sameSession(id, sessionId));
      const entry = key ? mark[key] : null;
      if (entry && entry.autoNew === true && typeof entry.autoSaveSince === 'string' && Number.isFinite(Date.parse(entry.autoSaveSince))) {
        return entry.autoSaveSince;
      }
    } catch { /* 标记读不到就按升级时刻起算 */ }
    return new Date().toISOString();
  });
  if (!changed) return { ok: true, changed: false, current: registry.current || {} };
  try {
    writeFileSync(join(root, 'banks.json'), JSON.stringify(registry, null, 2) + '\n', 'utf8');
    return { ok: true, changed: true, current: registry.current || {} };
  } catch (error) {
    return { ok: false, changed: false, error: String((error && error.message) || error) };
  }
}

function findSessionKey(sessions, sessionId) {
  if (!sessionId) return null;
  if (sessions && sessions[sessionId]) return sessionId;
  for (const key of Object.keys(sessions || {})) {
    if (sameSession(key, sessionId)) return key;
  }
  return null;
}

function importStateFor(root, bank, cache) {
  if (cache.has(bank)) return cache.get(bank);
  const dir = join(root, 'banks', bank);
  let mark = {};
  try {
    const raw = readText(join(dir, 'meta', '.imported.json'));
    const box = raw ? JSON.parse(raw) : {};
    if (box && typeof box === 'object') mark = box;
  } catch {
    mark = {};
  }
  const batches = Object.values(readImports(dir).batches || {});
  const state = { mark, batches };
  cache.set(bank, state);
  return state;
}

export function buildSessions(config) {
  const root = resolveRoot(config);
  const names = listBanks(root);
  const registry = readRegistry(root);
  const dir = findProjectCacheDir();
  const sizes = sessionLogSizes();
  const importCache = new Map();

  let files = [];
  try {
    files = readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => join(dir, name));
  } catch {
    files = [];
  }

  const latestByBank = {};
  for (const name of names) {
    const latest = currentSessionOf(registry, name);
    latestByBank[name] = latest ? { sessionId: latest.sessionId, since: latest.since || '' } : null;
  }

  const all = files
    .map(readSession)
    .filter(Boolean)
    .map((session) => {
      const boundKey = findSessionKey(registry.sessions, session.id);
      const bound = boundKey ? registry.sessions[boundKey] : null;
      const bytes = sizes.get(session.id) || 0;
      let imported = false;
      let activeBatch = null;
      let loadedKind = '';
      if (bound) {
        const st = importStateFor(root, bound, importCache);
        const matches = (id) => sessionMatchesSession(session.id, boundKey, id);
        imported = Object.keys(st.mark).some((key) => matches(key));
        if (imported) {
          const markKey = Object.keys(st.mark).find((key) => matches(key));
          const mark = markKey ? st.mark[markKey] : null;
          loadedKind = mark && (mark.autoNew === true || mark.kind === 'new-session') ? 'auto' : 'manual';
        }
        const active = st.batches
          .filter((b) => (b.status || 'active') === 'active' && (matches(b.sessionId) || matches(b.sessionArg)))
          .sort((a, b) => String(b.importedAt || '').localeCompare(String(a.importedAt || '')));
        if (active.length) {
          imported = true;
          const b = active[0];
          activeBatch = { id: b.id, importedAt: b.importedAt || '', count: b.count ?? (b.entries || []).length };
          loadedKind = 'import';
        }
      }
      return {
        ...session,
        bytes,
        bank: bound,
        isLatest: Boolean(bound && latestByBank[bound] && sameSession(session.id, latestByBank[bound].sessionId)),
        imported,
        activeBatch,
        loadedKind,
        inherited: null,
      };
    });

  // 空壳会话（开过、没说过话）不列出来，否则一屏全是"未命名"
  const EMPTY_BYTES = 20 * 1024;
  const visible = all.filter((s) => s.bytes >= EMPTY_BYTES || s.bank);
  const hidden = all.length - visible.length;

  const sessions = visible.sort((a, b) => b.mtime - a.mtime);

  // 每个库里有多少条，给分组标题用
  const counts = {};
  for (const name of names) {
    const raw = readText(join(root, 'banks', name, 'raw.md'));
    // 与详细列表、页脚共用同一个原文解析器。原文里可能夹着旧讨论或
    // 引用片段，虽然行首也有 [0001] 之类，但不是真正的条目。
    counts[name] = parseEntries(raw).length;
  }

  return { ok: true, root, banks: names, sessions, hidden, counts, current: latestByBank, agents: agentsSnippet() };
}

function sessionMatchesSession(sessionId, boundKey, candidate) {
  if (!candidate) return false;
  return sameSession(candidate, sessionId) || (boundKey ? sameSession(candidate, boundKey) : false);
}

/** 在某个项目目录里建一份新库（一键建库）。返回新库的根目录。 */
export function initBank(config, body) {
  const cwd = String((body && body.cwd) || '');
  const name = String((body && body.bank) || '').trim() || '我的AI';
  const sessionId = String((body && body.sessionId) || '');
  if (!cwd || !existsSync(cwd)) {
    return { ok: false, error: '找不到这个会话的工作目录' };
  }
  const root = join(cwd, '.memo');
  if (existsSync(root)) {
    return { ok: false, error: '这个目录已经有 .memo/ 了' };
  }
  try {
    execFileSync(process.execPath, [MEMO_CLI, 'init', name], {
      cwd,
      env: { ...process.env, MEMO_SESSION_ID: sessionId, DSH_SESSION_ID: sessionId },
      encoding: 'utf8',
    });
  } catch (error) {
    const detail = String((error && (error.stderr || error.message)) || error);
    return { ok: false, error: detail.slice(0, 400) };
  }
  return { ok: true, root, bank: name, cwd };
}

/** 在现有记忆库里新建一个空库（面板上用）。 */
export function newBank(config, body) {
  const root = resolveRoot(config, body && body.root);
  const name = String((body && body.bank) || '').trim();
  if (!name) return { ok: false, error: '缺名字' };
  if (/[\\/:*?"<>|]/.test(name) || name === '.' || name === '..') {
    return { ok: false, error: '名字里不能有这些字符：\\ / : * ? " < > |' };
  }
  if (existsSync(join(root, 'banks', name))) {
    return { ok: false, error: '「' + name + '」已经存在' };
  }
  try {
    execFileSync(process.execPath, [MEMO_CLI, 'new', name], {
      cwd: root,
      env: { ...process.env, MEMO_HOME: root, MEMO_SESSION_ID: String((body && body.sessionId) || ''), DSH_SESSION_ID: String((body && body.sessionId) || '') },
      encoding: 'utf8',
    });
  } catch (error) {
    const detail = String((error && (error.stderr || error.message)) || error);
    return { ok: false, error: detail.slice(0, 400) };
  }
  return { ok: true, root, bank: name };
}

/** 给 AGENTS.md 的接线说明（面板里一键复制）。 */
export function agentsSnippet() {
  const cli = MEMO_CLI.replace(/\\/g, '/');
  return [
    '## 记忆',
    '',
    '- 新会话第一件事：`node "' + cli + '" wake`，照它说的读，再开口。',
    '- 每一轮：先存再开口 —— `node "' + cli + '" say --say "他说的话" --think "你当时想的" --reply "你回的话"`',
    '- 想不起旧事：`node "' + cli + '" search 关键词`',
    '- 对外/陌生人场景（群聊、陌生人私聊、平台评论）：先跑 `node "' + cli + '" wake --external`，额外读 `notes.md`；私人对话不用读。',
    '- 每天收尾：`node "' + cli + '" shrink --day <今天>`，缩完跑 `node "' + cli + '" shrink --check`',
  ].join('\n');
}

/** 每个库的文件清单：各有多大、多久没动。给面板的「文件」页用。 */
export function buildFiles(config, wantedBank, overrideRoot, sessionId) {
  const root = resolveRoot(config, overrideRoot);
  const names = listBanks(root);
  if (!names.length) {
    return { ok: false, root, error: `没找到记忆库：${root}`, banks: [] };
  }
  const bank = resolveDefaultBank(root, names, wantedBank, sessionId);
  const dir = join(root, 'banks', bank);

  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    entries = [];
  }

  const files = entries
    .filter((e) => e.isFile() && !e.name.includes('.bak'))
    .map((e) => {
      const st = statSync(join(dir, e.name));
      return { name: e.name, bytes: st.size, mtime: st.mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);

  let backups = entries.filter((e) => e.isFile() && e.name.includes('.bak')).length;
  const legacyBackupsDir = join(dir, 'backups', 'legacy');
  if (existsSync(legacyBackupsDir)) {
    try {
      backups += readdirSync(legacyBackupsDir, { withFileTypes: true }).filter((e) => e.isFile()).length;
    } catch { /* 忽略 */ }
  }
  let snapshotCount = 0;
  const snapRoot = join(dir, 'backups');
  if (existsSync(snapRoot)) {
    try {
      const walk = (d) => {
        for (const ent of readdirSync(d, { withFileTypes: true })) {
          if (ent.isDirectory()) {
            const p = join(d, ent.name);
            snapshotCount += 1;
          }
        }
      };
      for (const ent of readdirSync(snapRoot, { withFileTypes: true })) {
        if (ent.isDirectory()) walk(join(snapRoot, ent.name));
      }
    } catch {
      // 忽略
    }
  }

  // 谁在用这个库：只有显式会话绑定（不再有工作区默认）
  const registry = readRegistry(root);
  const boundSessions = Object.entries(registry.sessions || {}).filter(([, v]) => v === bank).length;

  return {
    ok: true,
    root,
    bank,
    banks: names,
    dir,
    files,
    backups: backups + snapshotCount,
    workspaces: [],
    boundSessions,
  };
}

/** 读某个库根目录下的一个文件，给面板「文件」页的右侧查看区用。 */
export function readBankFile(config, body) {
  const root = resolveRoot(config, body && body.root);
  const names = listBanks(root);
  if (!names.length) {
    return { ok: false, error: `没找到记忆库：${root}` };
  }
  const bank = resolveDefaultBank(root, names, body && body.bank, body && body.sessionId);
  const dir = join(root, 'banks', bank);
  const name = String((body && body.name) || '').trim();
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
    return { ok: false, error: '文件名不合法' };
  }
  const file = join(dir, name);
  let stat;
  try {
    stat = statSync(file);
  } catch {
    return { ok: false, error: `没有这个文件：${name}` };
  }
  if (!stat.isFile()) return { ok: false, error: `不是文件：${name}` };
  try {
    const text = readFileSync(file, 'utf8');
    if (name === 'raw.md') {
      const entries = parseEntries(text);
      return { ok: true, root, bank, name, bytes: stat.size, mtime: stat.mtimeMs, kind: 'entries', total: entries.length, entries };
    }
    return { ok: true, root, bank, name, bytes: stat.size, mtime: stat.mtimeMs, kind: 'text', content: text };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

/** 会话 id → 会话日志字节数。用来识别"开过但没说话"的空壳。 */
const logSizeCache = { at: 0, map: new Map() };

function sessionLogSizes() {
  const now = Date.now();
  if (now - logSizeCache.at < 5000) return logSizeCache.map;

  const map = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name === 'session.v4.jsonl.zstd') {
        try {
          map.set(entry.isFile() ? basename(dir) : '', statSync(full).size);
        } catch {
          // 读不到就算 0，不影响列出来
        }
      }
    }
  };
  const sessionsRoot = findSessionsDir();
  if (sessionsRoot) walk(sessionsRoot);

  logSizeCache.at = now;
  logSizeCache.map = map;
  return map;
}

export function deleteBankFromPanel(config, body) {
  const root = resolveRoot(config, body && body.root);
  const name = String((body && body.bank) || '').trim();
  return deleteBankDir(root, name);
}

export function bindSession(config, sessionId, bank, overrideRoot, options = {}) {
  if (!sessionId) return { ok: false, error: '缺 sessionId' };
  const root = resolveRoot(config, overrideRoot);
  const registry = readRegistry(root);
  const existingKey = findBoundSessionKey(registry.sessions, sessionId);
  const previousBank = existingKey ? registry.sessions[existingKey] : null;
  const beforeLatest = previousBank ? currentSessionOf(registry, previousBank) : null;
  const wasLatest = Boolean(beforeLatest && beforeLatest.sessionId && sameSession(beforeLatest.sessionId, sessionId));
  const makeLatest = Boolean(options && options.latest === true);
  let boundAt = '';

  if (bank) {
    if (!listBanks(root).includes(bank)) {
      return { ok: false, error: `没有这个记忆库：${bank}` };
    }
    // 换库/重绑时，旧库不能再由这条会话占着“最新”位置；旧 active 也清掉。
    clearCurrentForSession(registry, sessionId, bank);
    if (previousBank && previousBank !== bank) {
      if (registry.active && registry.active[previousBank]) {
        for (const key of Object.keys(registry.active[previousBank])) {
          if (sameSession(key, sessionId)) delete registry.active[previousBank][key];
        }
      }
    }
    // 同一会话可能有带/不带 session- 前缀两种 key，先清掉旧写法再写新的
    for (const key of Object.keys(registry.sessions || {})) {
      if (sameSession(key, sessionId) && key !== sessionId) delete registry.sessions[key];
    }
    boundAt = new Date().toISOString();
    registry.sessions[sessionId] = bank;
    registry.active = registry.active || {};
    registry.active[bank] = registry.active[bank] || {};
    registry.active[bank][sessionId] = boundAt;
    if (makeLatest) {
      markCurrentSession(registry, bank, sessionId, boundAt);
    } else if (wasLatest && previousBank === bank) {
      // 只是把同一会话的 key 规范化时，保留原来的最新对话位置。
      markCurrentSession(registry, bank, sessionId, beforeLatest.since || boundAt);
    }
  } else {
    clearCurrentForSession(registry, sessionId);
    for (const key of Object.keys(registry.sessions || {})) {
      if (sameSession(key, sessionId)) delete registry.sessions[key];
    }
    for (const name of Object.keys(registry.active || {})) {
      if (!registry.active[name]) continue;
      for (const key of Object.keys(registry.active[name])) {
        if (sameSession(key, sessionId)) delete registry.active[name][key];
      }
    }
  }

  try {
    writeFileSync(
      join(root, 'banks.json'),
      JSON.stringify(registry, null, 2) + '\n',
      'utf8',
    );
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }

  // 绑定只建立关联，不读取、不导入、不写任何原文。
  // 但绑定前一句都没说过的新对话没有旧内容要搬：自动记一条“无需导入”的标记。
  // 已有发言的旧对话仍必须由用户手动点击「导入旧对话」。
  let newBinding = { changed: false, newSession: false, reason: 'unbound' };
  if (bank) {
    try {
      newBinding = markNewConversation({
        root,
        bank,
        sessionId,
        boundAtMs: Date.parse(boundAt),
      });
    } catch { /* 探测失败不挡绑定；旧对话仍可手动导入 */ }
  }
  return {
    ok: true,
    sessionId,
    bank: bank || null,
    imported: newBinding.imported ?? null,
    newSession: Boolean(newBinding.newSession),
    autoMarked: Boolean(newBinding.changed),
    importStateReason: newBinding.reason,
    wasLatest,
    previousBank: previousBank || null,
    latest: Boolean(bank && makeLatest),
  };
}

/** 手动标记「这个对话的内容已经在库里了」：只写 .imported.json，不碰原文/记忆条/位置卡。 */
export function setSessionLoaded(config, body) {
  const root = resolveRoot(config, body && body.root);
  const sessionId = String((body && body.sessionId) || '').trim();
  const bank = String((body && body.bank) || '').trim();
  const loaded = body && body.loaded !== false;
  if (!sessionId) return { ok: false, error: '缺 sessionId' };
  if (!bank) return { ok: false, error: '缺 bank' };
  if (!listBanks(root).includes(bank)) return { ok: false, error: `没有这个记忆库：${bank}` };

  const registry = readRegistry(root);
  const key = findSessionKey(registry.sessions, sessionId);
  if (!key || registry.sessions[key] !== bank) {
    return { ok: false, error: `这个对话没有绑定「${bank}」，请先手动绑定再标记` };
  }

  const dir = join(root, 'banks', bank);
  const markFile = join(dir, 'meta', '.imported.json');
  let mark = {};
  try {
    mark = JSON.parse(readText(markFile)) || {};
  } catch { mark = {}; }

  if (loaded) {
    const exists = Object.keys(mark).some((k) => sameSession(k, sessionId));
    if (!exists) {
      mark[sessionId] = {
        at: new Date().toISOString(),
        entries: 0,
        sessionId,
        note: 'manual loaded mark: content already in this bank; do not duplicate-import',
      };
    }
  } else {
    // 有进行中的真实导入批次时，不能靠取消标记把批次弄乱。
    const batches = Object.values(readImports(dir).batches || {});
    const active = batches.some((b) => (b.status || 'active') === 'active' &&
      (sameSession(b.sessionId, sessionId) || sameSession(b.sessionArg, sessionId)));
    if (active) return { ok: false, error: '这个对话有进行中的导入批次，不能直接取消已载入标记' };
    for (const k of Object.keys(mark)) {
      if (sameSession(k, sessionId)) delete mark[k];
    }
  }
  try {
    mkdirSync(dirname(markFile), { recursive: true });
    writeFileSync(markFile, `${JSON.stringify(mark, null, 2)}\n`, 'utf8');
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
  return { ok: true, sessionId, bank, loaded };
}

/** 手动触发：把旧对话全量导入已绑定的库原文；默认不代写记忆条，返回待整理状态。 */
export function importConversation(config, body) {
  const root = resolveRoot(config, body && body.root);
  const bank = String((body && body.bank) || '').trim();
  const sessionId = String((body && body.sessionId) || '').trim();
  if (!sessionId) return { ok: false, error: '缺 sessionId' };
  if (!bank) return { ok: false, error: '缺要导入到哪个库（bank）' };
  if (!listBanks(root).includes(bank)) return { ok: false, error: `没有这个记忆库：${bank}` };

  const registry = readRegistry(root);
  const key = findSessionKey(registry.sessions, sessionId);
  if (!key) return { ok: false, error: '这个对话还没有绑定记忆库，请先手动绑定再导入' };
  if (registry.sessions[key] !== bank) {
    return { ok: false, error: `这个对话绑定的是「${registry.sessions[key]}」，不是「${bank}」` };
  }

  try {
    const out = execFileSync(
      process.execPath,
      [join(PKG_DIR, '..', 'tools', 'import-session.mjs'), '--session', sessionId, '--bank', bank, '--write', '--json'],
      {
        env: { ...process.env, MEMO_HOME: root },
        encoding: 'utf8',
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const text = String(out || '').trim();
    const last = text.split(/\r?\n/).filter(Boolean).pop() || '{}';
    try {
      const parsed = JSON.parse(last);
      const result = parsed.ok === false ? parsed : { ...parsed, ok: true };
      if (result.ok && !result.skipped) {
        try {
          const scan = scanPending(join(root, 'banks', bank));
          result.pendingDays = scan.pendingDays;
          result.pendingEntries = scan.pendingEntries;
          result.pending = scan.pending;
        } catch { /* 待整理扫描失败不影响导入结果 */ }
      }
      return result;
    } catch {
      return { ok: true, raw: text.slice(-500) };
    }
  } catch (error) {
    const detail = String((error && (error.stdout || error.stderr || error.message)) || error).slice(0, 600);
    return { ok: false, error: detail };
  }
}

/** 撤回/回滚一次旧对话导入批次。 */
export function rollbackImport(config, body) {
  const root = resolveRoot(config, body && body.root);
  const bank = String((body && body.bank) || '').trim();
  const batchId = String((body && body.batchId) || '').trim();
  if (!bank || !batchId) return { ok: false, error: '缺 bank 或 batchId' };
  if (!listBanks(root).includes(bank)) return { ok: false, error: `没有这个记忆库：${bank}` };
  try {
    const out = execFileSync(
      process.execPath,
      [join(PKG_DIR, '..', 'tools', 'import-manage.mjs'), '--bank', bank, '--batch', batchId, '--write', '--json'],
      {
        env: { ...process.env, MEMO_HOME: root },
        encoding: 'utf8',
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const text = String(out || '').trim();
    const last = text.split(/\r?\n/).filter(Boolean).pop() || '{}';
    try {
      const parsed = JSON.parse(last);
      return parsed.ok === false ? parsed : { ...parsed, ok: true };
    } catch {
      return { ok: true, raw: text.slice(-500) };
    }
  } catch (error) {
    const detail = String((error && (error.stdout || error.stderr || error.message)) || error).slice(0, 600);
    return { ok: false, error: detail };
  }
}

function resolveDefaultBank(root, names, wantedBank, sessionId) {
  if (names.includes(wantedBank)) return wantedBank;
  // 没指定库时先看这个会话手动绑定的库；
  // 未绑定时选最近改过的库（不是字母序第一个，避免静默落到错误的库）。
  if (sessionId) {
    const registry = readRegistry(root);
    const key = findSessionKey(registry.sessions, sessionId);
    if (key && names.includes(registry.sessions[key])) return registry.sessions[key];
  }
  let best = names[0];
  let bestMs = -1;
  for (const name of names) {
    try {
      const ms = statSync(join(root, 'banks', name, 'raw.md')).mtimeMs;
      if (ms > bestMs) { bestMs = ms; best = name; }
    } catch { /* 忽略 */ }
  }
  return best;
}

export function buildState(config, wantedBank, overrideRoot, sessionId) {
  const root = resolveRoot(config, overrideRoot);
  const names = listBanks(root);

  if (names.length === 0) {
    return {
      ok: false,
      root,
      error:
        `没找到记忆库：${root}\n` +
        '两种修法：① 在这个工作目录跑 memo init；' +
        '② 把 {"memoryRoot": "记忆库路径"} 写进 ~/.memo/config.json',
      banks: [],
    };
  }

  const registry = readRegistry(root);
  const boundKey = sessionId ? findSessionKey(registry.sessions, sessionId) : null;
  const boundBank = boundKey && names.includes(registry.sessions[boundKey]) ? registry.sessions[boundKey] : '';
  const bank = resolveDefaultBank(root, names, wantedBank, sessionId);
  const dir = join(root, 'banks', bank);

  const raw = readText(join(dir, 'raw.md'));
  const entries = parseEntries(raw);
  const where = readText(join(dir, 'where.md'));
  const memo = readText(join(dir, 'memory.md'));
  const ledger = readText(join(dir, 'logs', 'check.log'));
  let pending = null;
  try {
    pending = scanPending(dir, { onlyImported: true });
  } catch {
    pending = null;
  }
  let embedded = null;
  try {
    embedded = indexStatus(dir);
  } catch {
    embedded = null;
  }

  return {
    ok: true,
    root,
    bank,
    banks: names,
    where,
    recent: entries.slice(-24),
    total: entries.length,
    memoLines: countLines(memo),
    ledger: ledger.split(/\r?\n/).filter(Boolean).slice(-7),
    pendingDays: pending ? pending.pendingDays : 0,
    pendingEntries: pending ? pending.pendingEntries : 0,
    sessionBound: Boolean(boundBank),
    boundBank,
    index: embedded,
    indexRunning: indexJobs.has(indexKey(root, bank)) && indexJobs.get(indexKey(root, bank)).running,
    generatedAt: new Date().toISOString(),
  };
}

/** 给面板用：当前库还有哪些日期/条目没进记忆条，以及首次整理的提示词。 */
export function buildPending(config, body) {
  const root = resolveRoot(config, body && body.root);
  const names = listBanks(root);
  if (!names.length) {
    return { ok: false, root, error: `没找到记忆库：${root}`, banks: [] };
  }
  const bank = resolveDefaultBank(root, names, body && body.bank, body && body.sessionId);
  const dir = join(root, 'banks', bank);
  let scan;
  try {
    // 面板顶部的「旧对话待整理」只针对手动导入的旧对话条目；
    // 每天正常聊天的条目由每日定时整理处理，不在这里提示。
    scan = scanPending(dir, { onlyImported: true });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
  const prompt = composeBackfillPrompt(readInitialPrompt());
  return { ok: true, root, bank, dir, ...scan, prompt };
}

// ── 向量索引：面板查看状态 / 后台建立 ───────────────────────────
const indexJobs = new Map();
function indexKey(root, bank) {
  return `${root}||${bank}`;
}
function indexBankFor(config, body) {
  const root = resolveRoot(config, body && body.root);
  const names = listBanks(root);
  if (!names.length) return { ok: false, root, error: `没找到记忆库：${root}` };
  const bank = resolveDefaultBank(root, names, body && body.bank, body && body.sessionId);
  return { ok: true, root, bank, dir: join(root, 'banks', bank) };
}
function embeddedStatus(dir) {
  try {
    return indexStatus(dir);
  } catch (error) {
    return { exists: false, error: String((error && error.message) || error) };
  }
}
export function buildIndexInfo(config, body) {
  const target = indexBankFor(config, body);
  if (!target.ok) return target;
  const key = indexKey(target.root, target.bank);
  const job = indexJobs.get(key);
  return {
    ok: true,
    root: target.root,
    bank: target.bank,
    status: embeddedStatus(target.dir),
    running: Boolean(job && job.running),
    exitCode: job && typeof job.exitCode === 'number' ? job.exitCode : null,
  };
}
export function startIndexBuild(config, body) {
  const target = indexBankFor(config, body);
  if (!target.ok) return target;
  const key = indexKey(target.root, target.bank);
  const prev = indexJobs.get(key);
  if (prev && prev.running) {
    return {
      ok: true,
      root: target.root,
      bank: target.bank,
      started: false,
      running: true,
      status: embeddedStatus(target.dir),
    };
  }
  const args = [MEMO_CLI, 'embed', '--build'];
  if (body && (body.force || body.action === 'rebuild')) args.push('--force');
  args.push('--bank', target.bank);
  let child;
  try {
    child = spawn(process.execPath, args, {
      env: { ...process.env, MEMO_HOME: target.root },
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
  const job = {
    running: true,
    startedAt: Date.now(),
    exitCode: null,
    error: null,
    child,
    pid: child.pid || null,
  };
  indexJobs.set(key, job);
  child.on('error', (error) => {
    job.running = false;
    job.endedAt = Date.now();
    job.error = String((error && error.message) || error);
  });
  child.on('exit', (code) => {
    job.running = false;
    job.exitCode = code;
    job.endedAt = Date.now();
  });
  return {
    ok: true,
    root: target.root,
    bank: target.bank,
    started: true,
    running: true,
    pid: job.pid,
    status: embeddedStatus(target.dir),
  };
}

// ── 每日整理记忆条的时间（DSH Host schedule 服务） ─────────────────
function isMemoryScheduleTask(task) {
  if (!task) return false;
  const text = `${task.title || ''}\n${task.prompt || ''}`;
  return /记忆条|shrink|memo\.mjs|整理记忆/.test(text);
}
function scheduleBankMarker(bank) {
  return `\n\n[moon-memory-bank:${encodeURIComponent(bank)}]`;
}
function promptWithBank(prompt, bank) {
  const text = String(prompt || '');
  return /\[moon-memory-bank:[^\]]+\]\s*$/.test(text) ? text : `${text}${scheduleBankMarker(bank)}`;
}
function scheduleTitle(time, bank) {
  return `每天 ${time} 整理记忆条 · ${bank}`;
}
function memoryTaskBank(task, registry) {
  if (!isMemoryScheduleTask(task)) return '';
  const marked = String((task && task.prompt) || '').match(/\[moon-memory-bank:([^\]]+)\]\s*$/);
  if (marked) {
    try { return decodeURIComponent(marked[1]); } catch { /* 回退到目标会话绑定 */ }
  }
  const targetId = task && task.target && task.target.sessionId;
  const key = findSessionKey(registry && registry.sessions, targetId);
  return key ? registry.sessions[key] : '';
}
function findMemorySchedule(items, registry, bank) {
  const matching = (items || []).filter((t) => t && memoryTaskBank(t, registry) === bank);
  const active = matching.filter((t) => !t.status || t.status === 'active');
  return active[0] || matching[0] || null;
}
function scheduleClock(task) {
  if (!task) return '';
  if (task.kind === 'daily' && typeof task.time === 'string') return task.time.slice(0, 5);
  const rr = typeof task.rrule === 'string' ? task.rrule : '';
  const m = rr.match(/TZID=[^\n:]+:\d{8}T(\d{2})(\d{2})/);
  if (m) return `${m[1]}:${m[2]}`;
  const ms = task.scheduledAtLocal || task.scheduledAt || '';
  if (ms) {
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      try {
        const parts = new Intl.DateTimeFormat('en-GB', {
          timeZone: task.timeZone || 'Asia/Shanghai',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).formatToParts(d);
        const get = (k) => (parts.find((p) => p.type === k) || {}).value || '';
        return `${get('hour')}:${get('minute')}`;
      } catch { /* 忽略 */ }
    }
  }
  return '';
}
export async function getDailySchedule(config, body, schedule) {
  const root = resolveRoot(config, body && body.root);
  const names = listBanks(root);
  if (!names.length) return { ok: false, root, error: `没找到记忆库：${root}` };
  const bank = resolveDefaultBank(root, names, body && body.bank, body && body.sessionId);
  if (!schedule) return { ok: false, root, bank, error: '当前 DSH 没有提供定时任务服务' };
  const listed = await schedule.list({ limit: 100 });
  const items = Array.isArray(listed) ? listed : (listed && listed.items) || [];
  const registry = readRegistry(root);
  const task = findMemorySchedule(items, registry, bank);
  const latest = currentSessionOf(registry, bank);
  return {
    ok: true,
    root,
    bank,
    hasSchedule: Boolean(task),
    id: task ? task.id : '',
    time: scheduleClock(task),
    timeZone: task && task.timeZone ? task.timeZone : 'Asia/Shanghai',
    title: task ? task.title || '' : '',
    targetSessionId: task && task.target ? task.target.sessionId || '' : '',
    targetIsLatest: Boolean(task && latest && task.target && sameSession(task.target.sessionId, latest.sessionId)),
    currentSessionId: latest ? latest.sessionId : '',
    status: task ? task.status || 'active' : '',
    nextAt: task ? task.scheduledAtLocal || task.scheduledAt || '' : '',
  };
}

/** 每日收工整理指令：不只处理今天；电脑没开而漏掉的往天也要逐天补。 */
export function dailySchedulePrompt(cli, time) {
  const at = String(time || '23:30');
  return (
    `到点收工整理（每天固定时段，漏过也要补）：\n` +
    `1) 先运行 node "${cli}" shrink --owed，逐个看所有早于今天、还没整理完的日期。不要只补昨天或只处理今天；之前漏掉的日期全都要补。\n` +
    `2) 对每个逾期日期分别运行 node "${cli}" shrink --day YYYY-MM-DD，把当天原文摊开，按规矩写成记忆条分段（段头 ### 段 N · 收了 [a]～[b]，段体只加时间词不加因果词，段下「当时：」逐字抄原话）。已有段保留，只补缺的；不改原文。\n` +
    `3) 再看北京时间：如果现在已经到 ${at} 或更晚，也运行 shrink --day <今天> 整理今天；如果只是开机补发而今天还没到 ${at}，今天先留给当晚，不要提前压缩。\n` +
    `4) 把该补的日期全部补齐后，再运行 node "${cli}" shrink --check，直到所有早于今天的日期都没有漏条或结构问题；再运行 node "${cli}" daily 对齐位置卡日期、更新 where.md，并用 node "${cli}" check 对账当天。\n` +
    `做完简短报告补了哪些天、做到哪天、是否全绿。`
  );
}

export async function setDailySchedule(config, body, schedule) {
  const time = String((body && body.time) || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: '时间格式要 HH:MM（例如 23:30）' };
  if (!schedule) return { ok: false, error: '当前 DSH 没有提供定时任务服务' };
  const info = await getDailySchedule(config, body, schedule);
  if (!info.ok) return info;
  const root = info.root;
  const bank = info.bank;
  const registry = readRegistry(root);
  const latest = currentSessionOf(registry, bank);
  if (!latest || !latest.sessionId) {
    return { ok: false, error: `「${bank}」还没有最新对话；请先在面板里把一条对话设为最新，再设置整理时间` };
  }
  const timing = { kind: 'daily', daily: { time, time_zone: 'Asia/Shanghai' } };
  const cli = MEMO_CLI.replace(/\\/g, '/');
  const prompt = dailySchedulePrompt(cli, time) + scheduleBankMarker(bank);
  if (info.hasSchedule) {
    const patch = {
      title: scheduleTitle(time, bank),
      prompt,
      timing,
      target: { kind: 'session', sessionId: latest.sessionId },
    };
    if (info.status === 'paused') patch.active = true;
    const res = await schedule.edit({
      id: info.id,
      action: 'update',
      patch,
    });
    if (res && res.code) return { ok: false, error: String(res.code) };
    return await getDailySchedule(config, body, schedule);
  }
  const res = await schedule.create({
    title: scheduleTitle(time, bank),
    prompt,
    timing,
    target: { kind: 'session', sessionId: latest.sessionId },
  });
  if (res && res.code) return { ok: false, error: String(res.code) };
  return await getDailySchedule(config, body, schedule);
}

async function bankScheduleTasks(schedule, root) {
  if (!schedule) return [];
  try {
    const listed = await schedule.list({ limit: 100 });
    const items = Array.isArray(listed) ? listed : (listed && listed.items) || [];
    const registry = readRegistry(root);
    return items
      .filter(isMemoryScheduleTask)
      .map((task) => ({ task, bank: memoryTaskBank(task, registry) }))
      .filter((entry) => entry.bank);
  } catch {
    return [];
  }
}

/**
 * 把一条已绑定对话设为这个库唯一的最新对话；绑定、写权和自动落盘都跟着它。
 * 如果 DSH 有定时任务，同一库的整理任务也改投到这条最新对话；从别的库
 * 挪走最新对话时，旧库的整理任务先暂停，避免再发给挪走的旧对话。
 */
export async function setLatestSession(config, body, schedule) {
  const root = resolveRoot(config, body && body.root);
  const bank = String((body && body.bank) || '').trim();
  const sessionId = String((body && body.sessionId) || '').trim();
  if (!sessionId) return { ok: false, error: '缺 sessionId' };
  if (!bank) return { ok: false, error: '缺 bank' };
  if (!listBanks(root).includes(bank)) return { ok: false, error: `没有这个记忆库：${bank}` };
  const tasksBefore = await bankScheduleTasks(schedule, root);
  const result = bindSession(config, sessionId, bank, body && body.root, { latest: true });
  if (!result.ok) return result;
  if (!schedule) return { ...result, schedule: { available: false, updated: 0, paused: 0, errors: [] } };
  let updated = 0;
  let paused = 0;
  const errors = [];
  for (const { task, bank: taskBank } of tasksBefore) {
    const hasMarker = /\[moon-memory-bank:[^\]]+\]\s*$/.test(String((task && task.prompt) || ''));
    if (taskBank === bank) {
      if (task.status === 'ended') continue;
      const needsTarget = !(task.target && sameSession(task.target.sessionId, sessionId));
      const needsMarker = !hasMarker;
      const needsResume = task.status === 'paused';
      if (!needsTarget && !needsMarker && !needsResume) continue;
      const patch = {};
      if (needsTarget) patch.target = { kind: 'session', sessionId };
      if (needsMarker) patch.prompt = promptWithBank(task.prompt || '', taskBank);
      if (needsResume) patch.active = true;
      try {
        const res = await schedule.edit({
          id: task.id,
          action: 'update',
          patch,
        });
        if (res && res.code) errors.push(String(res.code));
        else updated += 1;
      } catch (error) {
        errors.push(String((error && error.message) || error));
      }
    } else if (result.previousBank && taskBank === result.previousBank && result.previousBank !== bank) {
      if (task.status === 'ended' || task.status === 'paused') continue;
      try {
        const patch = { active: false };
        if (!hasMarker) patch.prompt = promptWithBank(task.prompt || '', taskBank);
        const res = await schedule.edit({
          id: task.id,
          action: 'update',
          patch,
        });
        if (res && res.code) errors.push(String(res.code));
        else paused += 1;
      } catch (error) {
        errors.push(String((error && error.message) || error));
      }
    }
  }
  return { ...result, schedule: { available: true, updated, paused, errors } };
}

/** 面板里把会话移出库：若是该库最新对话，旧库的整理任务也先暂停。 */
export async function unbindSessionWithSchedule(config, body, schedule) {
  const root = resolveRoot(config, body && body.root);
  const sessionId = String((body && body.sessionId) || '').trim();
  if (!sessionId) return { ok: false, error: '缺 sessionId' };
  const tasksBefore = await bankScheduleTasks(schedule, root);
  const result = bindSession(config, sessionId, null, body && body.root);
  if (!result.ok) return result;
  if (!schedule || !result.wasLatest || !result.previousBank) {
    return { ...result, schedule: { available: Boolean(schedule), updated: 0, paused: 0, errors: [] } };
  }
  const errors = [];
  let paused = 0;
  for (const { task, bank: taskBank } of tasksBefore) {
    if (taskBank !== result.previousBank || task.status === 'ended' || task.status === 'paused') continue;
    try {
      const hasMarker = /\[moon-memory-bank:[^\]]+\]\s*$/.test(String((task && task.prompt) || ''));
      const patch = { active: false };
      if (!hasMarker) patch.prompt = promptWithBank(task.prompt || '', taskBank);
      const res = await schedule.edit({ id: task.id, action: 'update', patch });
      if (res && res.code) errors.push(String(res.code));
      else paused += 1;
    } catch (error) {
      errors.push(String((error && error.message) || error));
    }
  }
  return { ...result, schedule: { available: true, updated: 0, paused, errors } };
}

/** 立即跑一遍新对话自动落盘（定时器、测试都用这一入口）。 */
export async function autoSaveNow(config) {
  return await autoSaveAutoNewSessions(resolveRoot(config));
}

export function apply(ctx, config) {
  // 旧版 banks.json 没有 current：把当时最后一个活跃的已绑定会话固定成唯一最新对话。
  // 之后只有显式切换才改它；旧式“谁活跃谁可写”不再继续生效。
  try { migrateLegacyCurrentPointers(config); } catch { /* 迁移失败不挡面板启动 */ }
  // 新对话自动落盘：插件活着时每 2.5 秒看一次已绑定的 autoNew 会话。
  // 只处理每个库的 current 最新对话；旧对话即使曾经活跃也不会自动写。
  ctx.effect(() => {
    let stopped = false;
    let running = false;
    const tick = async () => {
      if (stopped || running) return;
      running = true;
      try { await autoSaveNow(config); } catch { /* 下一轮重试；单条异常不拖垮插件 */ }
      finally { running = false; }
    };
    const timer = setInterval(() => { void tick(); }, 2500);
    if (timer && typeof timer.unref === 'function') timer.unref();
    void tick();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  });

  ctx.inject(['connection'], (scope) => {
    const connection = scope.get('connection');
    const register = connection && connection.fetch && connection.fetch.register;
    if (typeof register !== 'function') return;

    const route = (path, handler) =>
      scope.effect(() =>
        register({
          path,
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request) => {
            let body = {};
            try {
              body = await request.json();
            } catch {
              body = {};
            }
            try {
              return reply(await handler(body || {}));
            } catch (error) {
              return reply(
                { ok: false, error: String((error && error.message) || error) },
                500,
              );
            }
          },
        }),
      );

    route(ROUTE, (body) => buildState(config, body.bank, body.root, body.sessionId));
    route('/api/dsh-memo/sessions', () => buildSessions(config));
    route('/api/dsh-memo/bind', async (body) => {
      const schedule = getScheduleService();
      if (!body || !body.bank) return await unbindSessionWithSchedule(config, body || {}, schedule);
      return bindSession(config, body.sessionId, body.bank, body.root);
    });
    route('/api/dsh-memo/latest', async (body) => await setLatestSession(config, body, getScheduleService()));
    route('/api/dsh-memo/loaded', (body) => setSessionLoaded(config, body));
    route('/api/dsh-memo/import', (body) => importConversation(config, body));
    route('/api/dsh-memo/rollback', (body) => rollbackImport(config, body));
    route('/api/dsh-memo/files', (body) => buildFiles(config, body.bank, body.root, body.sessionId));
    route('/api/dsh-memo/file', (body) => readBankFile(config, body));
    route('/api/dsh-memo/pending', (body) => buildPending(config, body));
    route('/api/dsh-memo/init', (body) => initBank(config, body));
    route('/api/dsh-memo/new', (body) => newBank(config, body));
    route('/api/dsh-memo/delete', (body) => deleteBankFromPanel(config, body));
    route('/api/dsh-memo/index', (body) => {
      const action = body && body.action;
      return action === 'build' || action === 'rebuild' ? startIndexBuild(config, body) : buildIndexInfo(config, body);
    });
    const getScheduleService = () => {
      try {
        return (ctx.get && ctx.get('schedule')) || null;
      } catch {
        return null;
      }
    };
    route('/api/dsh-memo/schedule', async (body) => {
      const schedule = getScheduleService();
      if (body && body.action === 'set') return await setDailySchedule(config, body, schedule);
      return await getDailySchedule(config, body, schedule);
    });
  });
}
