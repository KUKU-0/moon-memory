// 记忆库定位 + 写权。
//
// 记忆库根目录（MEMORY）按这个顺序找：
//   1. 环境变量 MEMO_HOME
//   2. 当前目录下的 .memo/        ← `memo init` 建的，拷到哪个项目都能用
//   3. 本文件所在的上一级           ← 自己用的时候的默认位置
//
// 2026-12-23 起：**不再有工作区默认绑定 / 自动绑定。**
// 会话只有被手动显式绑定过（banks.json.sessions[会话id] === 库名）才连到库；
// 未绑定就是未绑定，不会按目录或上一个对话猜。
// 写必须同时满足：
//   ① 这个会话被显式绑定到库（banks.json.sessions[会话id] === 库名）
//   ② 它是这个库手动指定的「最新对话」（banks.json.current[库名]）
//   ③ 这个会话最近 30 分钟动过（banks.json.active[库名][会话id]）
// 同一个库里的旧绑定会话只能读、不能写；换新对话要显式把它设为最新。
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { sameSession } from './session-source.mjs';
import { currentSessionId, listSessionLogs } from './adapters/dsh.mjs';
import {
  currentSessionOf,
  findSessionKey as findBoundKey,
  markCurrentSession,
  clearCurrentSession,
} from './current-session.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CWD_MEMO = join(process.cwd(), '.memo');

// 用户级设置：~/.memo/config.json → {"memoryRoot": "……"}
function userMemoryRoot() {
  const file = join(homedir(), '.memo', 'config.json');
  if (!existsSync(file)) return '';
  try {
    const cfg = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return typeof cfg.memoryRoot === 'string' ? cfg.memoryRoot : '';
  } catch {
    return '';
  }
}

export const MEMORY = process.env.MEMO_HOME
  ? process.env.MEMO_HOME
  : existsSync(CWD_MEMO)
    ? CWD_MEMO
    : userMemoryRoot() || join(homedir(), '.memo');

export const BANKS = join(MEMORY, 'banks');
export const REGISTRY = join(MEMORY, 'banks.json');
export const WRITE_LOG = join(MEMORY, 'write.log');

// 活跃窗：默认 30 分钟。太短会在两个窗口之间来回切时被打断，太长等于没挡。
export const ACTIVE_WINDOW_MS = Number(process.env.MEMO_WRITE_WINDOW_MS || 30 * 60 * 1000);

export function loadRegistry() {
  if (!existsSync(REGISTRY)) return { workspaces: {}, sessions: {}, active: {}, current: {} };
  try {
    const r = JSON.parse(readFileSync(REGISTRY, 'utf8'));
    return {
      ...r,
      workspaces: r.workspaces || {},
      sessions: r.sessions || {},
      active: r.active || {},
      current: r.current && typeof r.current === 'object' && !Array.isArray(r.current) ? r.current : {},
    };
  } catch {
    console.error(`记忆库登记表坏了：${REGISTRY}`);
    process.exit(1);
  }
}

export function saveRegistry(reg) {
  writeFileSync(REGISTRY, `${JSON.stringify(reg, null, 2)}\n`, 'utf8');
}

/** 连到哪个库 + 是怎么连上的（'session' 手动绑定 / 'env' 显式环境覆盖） */
export function resolveBank() {
  if (process.env.MEMO_BANK) return { name: process.env.MEMO_BANK, via: 'env' };
  const reg = loadRegistry();
  const sid = currentSessionId();
  const key = findBoundKey(reg.sessions, sid);
  if (sid && key) return { name: reg.sessions[key], via: 'session' };
  // 自检类命令（memo doctor）只想知道目录在哪，不需要某个会话绑没绑库。
  if (process.env.MEMO_NO_BANK_OK === '1') return { name: '', via: 'none' };
  console.error('');
  console.error('这个会话没有绑定记忆库。绑定只能手动建立：');
  console.error('  node memo.mjs list              看有哪些库');
  console.error('  node memo.mjs use <名字>        把这个会话手动绑到某个库');
  console.error('  node memo.mjs new <名字>        只新建一个空库（不会自动绑定）');
  console.error('  或者在记忆面板里选一个库');
  console.error('');
  process.exit(1);
}

export function resolveBankName() {
  return resolveBank().name;
}

export const BANK_NAME = resolveBankName();
export const BANK = join(BANKS, BANK_NAME);

if (BANK_NAME && !existsSync(BANK)) {
  console.error(`记忆库「${BANK_NAME}」不存在：${BANK}`);
  console.error('用 node memo.mjs list 看现有的，或者 node memo.mjs new <名字> 建一个。');
  process.exit(1);
}

// ── 写权 ────────────────────────────────────────────────

export const SESSION_ID = currentSessionId();

export function stamp(d = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

export function logWrite(text) {
  try {
    const line = `${stamp()}  ${SESSION_ID ? SESSION_ID.slice(-8) : '(无会话)'}  ${text}\n`;
    writeFileSync(WRITE_LOG, line, { encoding: 'utf8', flag: 'a' });
  } catch { /* 记账失败不该挡住正事 */ }
}

export function grant(sid, bank, { claim = true, latest = false } = {}) {
  const reg = loadRegistry();
  reg.sessions[sid] = bank;
  if (claim) {
    reg.active[bank] = reg.active[bank] || {};
    reg.active[bank][sid] = new Date().toISOString();
  }
  if (latest) markCurrentSession(reg, bank, sid);
  saveRegistry(reg);
}

export function touch(sid = SESSION_ID, bank = BANK_NAME) {
  if (!sid) return;
  const reg = loadRegistry();
  reg.active[bank] = reg.active[bank] || {};
  reg.active[bank][sid] = new Date().toISOString();
  saveRegistry(reg);
}

export function revoke(sid, bank = BANK_NAME) {
  const reg = loadRegistry();
  if (reg.sessions[sid] === bank) delete reg.sessions[sid];
  if (reg.active[bank] && reg.active[bank][sid]) delete reg.active[bank][sid];
  clearCurrentSession(reg, bank, sid);
  saveRegistry(reg);
}

/** 谁现在有写权（授权且活跃） */
export function writers(bank = BANK_NAME) {
  const reg = loadRegistry();
  const now = Date.now();
  const out = [];
  for (const [sid, b] of Object.entries(reg.sessions)) {
    if (b !== bank) continue;
    const at = reg.active[bank]?.[sid];
    const msMemo = at ? now - Date.parse(at) : Infinity;
    const logged = sessionLogMtime(sid);
    const msLog = logged ? now - logged : Infinity;
    const ms = Math.min(msMemo, msLog);
    out.push({ sid, at, ms, alive: ms <= ACTIVE_WINDOW_MS });
  }
  return out.sort((a, b) => a.ms - b.ms);
}

/** 这个会话的日志最后被写过是什么时候（= 他最近一次跟它说话） */
export function sessionLogMtime(sid = SESSION_ID) {
  if (!sid) return 0;
  const wanted = new Set([
    String(sid),
    String(sid).replace(/^session-/i, ''),
    `session-${String(sid).replace(/^session-/i, '')}`,
  ].map((x) => x.toLowerCase()));
  let newest = 0;
  for (const log of listSessionLogs()) {
    const id = String(log.id || '');
    const variants = [id, id.replace(/^session-/i, ''), `session-${id.replace(/^session-/i, '')}`].map((x) => x.toLowerCase());
    if (variants.some((v) => wanted.has(v))) newest = Math.max(newest, Number(log.mtime) || 0);
  }
  return newest;
}

function fmtAge(ms) {
  if (!Number.isFinite(ms)) return '从没动过';
  const m = Math.round(ms / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

/**
 * 写之前必须过这一关。不满足就打印原因并退出（非零）。
 * 读的操作不要调它。
 */
export function assertCanWrite(action) {
  if (process.env.MEMO_WRITE_FORCE === '1') return;
  const reg = loadRegistry();
  const sid = SESSION_ID;
  const winMin = Math.max(1, Math.round(ACTIVE_WINDOW_MS / 60000));

  const deny = (reason, extra = []) => {
    console.error('');
    console.error(`⛔ 这个会话不能写「${BANK_NAME}」的原文（${action}）`);
    console.error(`   原因：${reason}`);
    for (const l of extra) console.error(`   ${l}`);
    console.error('');
    console.error('   要接着写：node memo.mjs claim       （把这个会话登记成能写的）');
    console.error('   看谁在写：node memo.mjs who');
    console.error('');
    logWrite(`被拒（${action}）：${reason}`);
    process.exit(1);
  };

  if (!sid) {
    deny('没有会话 ID（MEMO_SESSION_ID 或 DSH_SESSION_ID）——分不清是哪个会话', ['（手动跑命令时请设置 MEMO_SESSION_ID，DSH 环境中也兼容 DSH_SESSION_ID）']);
  }
  const boundKey = findBoundKey(reg.sessions, sid);
  if (!boundKey || reg.sessions[boundKey] !== BANK_NAME) {
    deny(`这个会话没有写权（只有「${BANK_NAME}」的授权会话能写）`,
      [`它的身份：${sid}`]);
  }
  // 每个库只有一条「最新对话」。同一库的旧绑定只是存档，必须先由用户
  // 在面板里把它设为最新（或 memo use），不能靠旧绑定或活跃时间抢写权。
  const latest = currentSessionOf(reg, BANK_NAME);
  if (!latest || !latest.sessionId) {
    deny(`「${BANK_NAME}」还没有指定最新对话，旧会话不会自动顶替`,
      ['去记忆面板里给要接着用的那条对话点「设为最新」']);
  }
  if (latest.sessionId !== boundKey) {
    deny(`这个会话不是「${BANK_NAME}」的最新对话（只有最新对话能写）`,
      [`库里现在的最新对话：${lastShort(latest.sessionId)}`,
        '要改用这个会话：在记忆面板里点「设为最新」，或运行 node memo.mjs use ' + BANK_NAME]);
  }
  // 活跃 = 「这个会话最近有动静」，两种算法取最近的一次：
  //   ① memo 记录的最后写入时间
  //   ② 会话日志的 mtime（= 他最近一次跟这个会话说话）
  // ② 是关键：他刚发来一句话，这个会话就算活着；烂着没动静的旧会话，写不进来。
  const at = reg.active[BANK_NAME]?.[boundKey] || reg.active[BANK_NAME]?.[sid];
  const msMemo = at ? Date.now() - Date.parse(at) : Infinity;
  const msLog = (() => {
    const m = sessionLogMtime(sid);
    return m ? Date.now() - m : Infinity;
  })();
  const age = Math.min(msMemo, msLog);
  if (age > ACTIVE_WINDOW_MS) {
    deny(`这个会话上次动它是 ${fmtAge(age)}，超过活跃窗 ${winMin} 分钟`,
      ['回到这个最新对话里发一句话或运行 node memo.mjs claim，就能恢复写权']);
  }
}

function lastShort(value) {
  return String(value || '').slice(-12);
}
