#!/usr/bin/env node
// 记忆系统的唯一入口。
//
//   node memo.mjs list                 有哪些记忆库，这个会话现在绑的是哪个
//   node memo.mjs use <名字>           把这个会话手动绑到某个库
//   node memo.mjs new <名字>           只新建一个空库（不会自动绑定任何会话）
//   （bind-workspace 已停用：不会再有工作区默认绑定）
//
//   node memo.mjs wake                 新会话第一件事
//   node memo.mjs say --think "…" --reply "…" [--act "…"] [--no "…"] [--wrong "…"] [--stale "…"]
//   node memo.mjs search <关键词>      关键词 + 向量索引（未建索引时只用关键词）
//   node memo.mjs embed --build        建立/更新当前库的本地向量索引
//   node memo.mjs embed --status       看向量索引状态
//   node memo.mjs flip                 负记忆（用旧判断之前看一眼）
//   node memo.mjs shrink [--反考]
//   node memo.mjs daily                每天收尾
//   node memo.mjs check <他说了几次> [--from 0055] [--抽查]
//
// 记忆库在 <记忆库根>/banks/<名字>/（默认 .memo/banks/<名字>/），里面是 raw.md / memory.md / where.md / logs/check.log

import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { sameSession } from './tools/session-source.mjs';
import { markNewConversation } from './tools/session-binding.mjs';
import {
  currentSessionOf,
  markCurrentSession,
  clearCurrentForSession,
} from './tools/current-session.mjs';
import { ensureBankLayout } from './tools/bank-layout.mjs';
import { deleteBank } from './tools/bank-delete.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = join(HERE, 'tools');

// 记忆库根目录：MEMO_HOME → 当前目录的 .memo/ → 用户设置里的 memoryRoot → ~/.memo/
const CWD_MEMO = join(process.cwd(), '.memo');
const HOME_MEMO = join(homedir(), '.memo');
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
const ROOT = process.env.MEMO_HOME
  ? process.env.MEMO_HOME
  : existsSync(CWD_MEMO)
    ? CWD_MEMO
    : userMemoryRoot() || HOME_MEMO;

const BANKS = join(ROOT, 'banks');
const REGISTRY = join(ROOT, 'banks.json');

const readReg = () =>
  existsSync(REGISTRY)
    ? { workspaces: {}, sessions: {}, active: {}, current: {}, ...JSON.parse(readFileSync(REGISTRY, 'utf8').replace(/^\\uFEFF/, '')) }
    : { workspaces: {}, sessions: {}, active: {}, current: {} };

const writeReg = (r) => writeFileSync(REGISTRY, JSON.stringify(r, null, 2) + '\n', 'utf8');

// 写权活跃窗（和 tools/bank.mjs 保持一致）
const WINDOW_MS = Number(process.env.MEMO_WRITE_WINDOW_MS || 30 * 60 * 1000);
const fmtAge = (ms) => {
  if (!Number.isFinite(ms)) return '从没动过';
  const m = Math.round(ms / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
};

function markActive(reg, bank, id) {
  reg.active = reg.active || {};
  reg.active[bank] = reg.active[bank] || {};
  reg.active[bank][id] = new Date().toISOString();
}

const cwd = process.cwd();
const sid = process.env.MEMO_SESSION_ID || process.env.DSH_SESSION_ID || '';

function currentBank() {
  const reg = readReg();
  if (sid && reg.sessions?.[sid]) return { name: reg.sessions[sid], how: '会话手动绑定' };
  if (sid) {
    for (const key of Object.keys(reg.sessions || {})) {
      if (sameSession(key, sid)) return { name: reg.sessions[key], how: '会话手动绑定' };
    }
  }
  return { name: null, how: '没绑定' };
}

const [cmd, ...rest] = process.argv.slice(2);

// 允许 `memo shrink --day ... --bank 库名` 这类显式指定库的命令；
// 这只是命令行参数，不是自动绑定。
{
  const bi = rest.indexOf('--bank');
  if (bi >= 0 && rest[bi + 1]) {
    process.env.MEMO_BANK = rest[bi + 1];
    rest.splice(bi, 2);
  }
}

const tools = {
  wake: 'wake.mjs',
  say: 'append.mjs',
  search: 'search.mjs',
  embed: 'embed.mjs',
  flip: 'flip.mjs',
  shrink: 'shrink.mjs',
  backfill: 'backfill.mjs',
  daily: 'daily.mjs',
  check: 'check.mjs',
  close: 'close.mjs',
  think: 'think.mjs',
  import: 'import.mjs',
  normalize: 'normalize.mjs',
  doctor: 'doctor.mjs',
};

function forward(name) {
  const tool = join(TOOLS, tools[name]);
  if (!existsSync(tool)) {
    console.error(`找不到 ${tool}`);
    process.exit(1);
  }
  const r = spawnSync(process.execPath, [tool, ...rest], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}

switch (cmd) {
  case 'init': {
    const name = rest[0] || '自己';
    const dir = join(cwd, '.memo');
    if (existsSync(dir)) {
      console.error(`这里已经有 .memo/ 了：${dir}`);
      process.exit(1);
    }
    mkdirSync(join(dir, 'banks', name), { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    writeFileSync(join(dir, 'banks', name, 'raw.md'), `# 原文档案\n\n## ${day}\n\n`, 'utf8');
    writeFileSync(join(dir, 'banks', name, 'memory.md'), '# 记忆条\n\n', 'utf8');
    writeFileSync(
      join(dir, 'banks', name, 'where.md'),
      [
        '更新于 ' + day,
        '',
        '规则一：日期比今天早两天以上 → 别信，先回原文核对再补。',
        '规则二：要动一条没做完的，先回原文把它读清楚。',
        '',
        '## 我',
        '（还没写）',
        '',
        '## 他',
        '（还没写）',
        '',
        '## 正在做 / 下一步 / 卡在 / 上次停',
        '（还没写）',
        '',
        '## 没做完的',
        '（还没有）',
        '',
        '读到哪：第 0 条',
        '',
      ].join('\n'),
      'utf8',
    );
    ensureBankLayout(join(dir, 'banks', name));
    writeFileSync(
      join(dir, 'banks.json'),
      JSON.stringify(
        {
          workspaces: {},
          sessions: {},
          active: {},
          current: {},
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    console.log(`建好了：${dir}`);
    console.log(`记忆库「${name}」就在 ${join(dir, 'banks', name)}`);
    console.log('');
    console.log('注意：新对话不会自动绑定任何库；需要手动绑定这个会话：');
    console.log(`  node "${join(HERE, 'memo.mjs')}" use ${name}`);
    console.log('');
    console.log('接下来：');
    console.log(`  node "${join(HERE, 'memo.mjs')}" list     ← 确认绑定状态`);
    console.log('把这段贴进项目的 AGENTS.md，让它每次照做：');
    console.log('');
    console.log('  记忆系统：先跑 memo wake；每一轮先用 memo say 存再开口；每天 memo daily 收尾。');
    console.log(`  命令入口：node "${join(HERE, 'memo.mjs')}"`);
    break;
  }

  case 'list': {
    const reg = readReg();
    const names = existsSync(BANKS) ? readdirSync(BANKS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
    const cur = currentBank();
    console.log('记忆库：');
    if (names.length === 0) console.log('  （还没有）');
    for (const n of names) {
      const p = join(BANKS, n, 'raw.md');
      const n条 = existsSync(p) ? (readFileSync(p, 'utf8').match(/^\[\d+\] \d{2}:\d{2} /gm) || []).length : 0;
      console.log(`  ${n === cur.name ? '●' : '○'} ${n}   ${n条} 条`);
    }
    console.log('');
    console.log(`这个会话：${cur.name ? `「${cur.name}」（${cur.how}）` : '没绑定'}`);
    console.log(`  会话 id : ${sid || '(读不到 DSH_SESSION_ID)'}`);
    console.log(`  工作目录: ${cwd}`);
    console.log('  （不会按工作区默认或上一个对话自动绑定；只能手动选库）');
    console.log('');
    console.log('手动绑定：node memo.mjs use <名字>      新建：node memo.mjs new <名字>');
    break;
  }

  case 'use': {
    const name = rest[0];
    if (!name) { console.error('用法：node memo.mjs use <名字>'); process.exit(1); }
    if (!existsSync(join(BANKS, name))) {
      console.error(`没有叫「${name}」的记忆库。先 node memo.mjs new ${name}`);
      process.exit(1);
    }
    if (!sid) { console.error('读不到 DSH_SESSION_ID，绑不了。'); process.exit(1); }
    const boundAtMs = Date.now();
    const reg = readReg();
    reg.sessions = reg.sessions || {};
    reg.sessions[sid] = name;
    clearCurrentForSession(reg, sid, name);
    markActive(reg, name, sid);
    markCurrentSession(reg, name, sid, new Date(boundAtMs).toISOString());
    writeReg(reg);
    console.log(`这个会话现在接着用「${name}」的记忆，并已设为这个库的最新对话（拿到写权）。`);
    let newBinding = null;
    try {
      newBinding = markNewConversation({ root: ROOT, bank: name, sessionId: sid, boundAtMs });
    } catch { /* 探测失败不挡绑定；旧对话仍可手动导入 */ }
    if (newBinding && newBinding.changed) {
      console.log('绑定前没有旧发言：这是新对话，已标为「已导入」，没有旧对话需要搬。');
    }
    break;
  }

  case 'claim': {
    const cur = currentBank();
    if (!cur.name) { console.error('这个会话没绑定任何记忆库。先用 node memo.mjs use <名字> 手动绑定。'); process.exit(1); }
    if (!sid) { console.error('读不到 DSH_SESSION_ID，认领不了。'); process.exit(1); }
    const reg = readReg();
    const latest = currentSessionOf(reg, cur.name);
    if (!latest || !latest.sessionId) {
      console.error(`「${cur.name}」还没有指定最新对话。先在记忆面板里给要用的会话点「设为最新」，或运行 node memo.mjs use ${cur.name}。`);
      process.exit(1);
    }
    if (!sameSession(latest.sessionId, sid)) {
      console.error(`这个会话不是「${cur.name}」的最新对话，不能抢写权。要改用这条：在记忆面板点「设为最新」，或运行 node memo.mjs use ${cur.name}。`);
      process.exit(1);
    }
    reg.sessions = reg.sessions || {};
    reg.sessions[sid] = cur.name;
    markActive(reg, cur.name, sid);
    writeReg(reg);
    console.log(`这个会话拿到「${cur.name}」的写权（${new Date().toLocaleTimeString('zh-CN')}）。`);
    break;
  }

  case 'who': {
    const cur = currentBank();
    if (!cur.name) { console.error('这个会话没连上任何记忆库。'); process.exit(1); }
    const reg = readReg();
    const now = Date.now();
    const rows = Object.entries(reg.sessions || {})
      .filter(([, b]) => b === cur.name)
      .map(([id]) => {
        const at = reg.active?.[cur.name]?.[id];
        const ms = at ? now - Date.parse(at) : Infinity;
        return { id, at, ms, alive: ms <= WINDOW_MS };
      })
      .sort((a, b) => a.ms - b.ms);
    const latest = currentSessionOf(reg, cur.name);
    console.log(`「${cur.name}」的写权（只限最新对话；活跃窗 ${Math.round(WINDOW_MS / 60000)} 分钟）：`);
    if (!rows.length) {
      console.log('  （还没有绑定任何会话——先在记忆面板里绑定并设为最新）');
    }
    for (const r of rows) {
      const isLatest = Boolean(latest && latest.sessionId === r.id);
      console.log(`  ${isLatest && r.alive ? '●' : '○'} ${r.id}${isLatest ? '  ← 最新对话' : ''}${r.id === sid ? '  ← 就是这个会话' : ''}   ${fmtAge(r.ms)}`);
    }
    console.log('');
    console.log('● = 最新对话且还在活跃窗，能写   ○ = 不是最新或超了活跃窗，写会被拒');
    break;
  }

  case 'revoke': {
    const reg = readReg();
    const cur = currentBank();
    if (!cur.name) { console.error('这个会话没连上任何记忆库。'); process.exit(1); }
    const target = rest[0];
    const victims = Object.entries(reg.sessions || {})
      .filter(([, b]) => b === cur.name)
      .filter(([id]) => (target ? id.endsWith(target) : id !== sid))
      .map(([id]) => id);
    if (!victims.length) {
      console.log(target ? `没有以「${target}」结尾的授权会话。` : '除了这个会话，没有别的授权会话。');
      break;
    }
    for (const id of victims) {
      delete reg.sessions[id];
      if (reg.active?.[cur.name]) delete reg.active[cur.name][id];
    }
    writeReg(reg);
    console.log(`已撤销 ${victims.length} 个会话对「${cur.name}」的写权：`);
    for (const id of victims) console.log(`  ${id}`);
    break;
  }

  case 'new': {
    const name = rest[0];
    if (!name) { console.error('用法：node memo.mjs new <名字>'); process.exit(1); }
    const dir = join(BANKS, name);
    if (existsSync(dir)) { console.error(`「${name}」已经存在。要用它请 memo use ${name}`); process.exit(1); }
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'raw.md'), '# 原文档案\n\n', 'utf8');
    writeFileSync(join(dir, 'memory.md'), '# 记忆条\n\n', 'utf8');
    ensureBankLayout(dir);
    writeFileSync(
      join(dir, 'where.md'),
      [
        '更新于 ' + new Date().toISOString().slice(0, 10),
        '',
        '规则一：日期比今天早两天以上 → 别信，先回原文核对再补。',
        '规则二：要动一条没做完的，先回原文把它读清楚。',
        '',
        '## 我',
        '（还没写）',
        '',
        '## 他',
        '（还没写）',
        '',
        '## 正在做 / 下一步 / 卡在 / 上次停',
        '（还没写）',
        '',
        '## 没做完的',
        '（还没有）',
        '',
        '读到哪：第 0 条',
        '',
      ].join('\n'),
      'utf8',
    );
    console.log(`新建了「${name}」。不会自动绑定任何对话；需要时用 node memo.mjs use ${name} 手动绑定。`);
    console.log(`位置：${dir}`);
    break;
  }

  case 'delete': {
    const name = rest[0];
    if (!name) { console.error('用法：node memo.mjs delete <名字> --yes'); process.exit(1); }
    if (!rest.includes('--yes')) {
      console.error('删除前会先把整个库备份到 backups/deleted/，再删除目录和会话绑定。');
      console.error('确认删除请在命令后面加 --yes：node memo.mjs delete <名字> --yes');
      process.exit(1);
    }
    const result = deleteBank(ROOT, name);
    if (!result.ok) {
      console.error(result.error);
      process.exit(1);
    }
    console.log(`已删除记忆库「${name}」。`);
    console.log(`自动备份：${result.backupDir}`);
    if (result.removedSessions && result.removedSessions.length) {
      console.log(`已清理 ${result.removedSessions.length} 个会话绑定：${result.removedSessions.join('、')}`);
    }
    break;
  }

  case 'pending': {
    const r = spawnSync(process.execPath, [join(TOOLS, 'backfill.mjs'), '--pending-only', ...rest], {
      stdio: 'inherit',
      env: process.env,
    });
    process.exit(r.status ?? 1);
  }

  case 'bind-workspace': {
    console.error('bind-workspace 已停用：对话不会按工作区自动锁定到库，只能在面板或 memo use 里手动绑定。');
    process.exit(1);
  }

  case 'wake': {
    // 醒来即认领：新会话一开口就把写权拿过来，旧会话从此进不了活跃窗。
    const cur = currentBank();
    if (cur.name && sid) {
      const reg = readReg();
      reg.sessions = reg.sessions || {};
      reg.sessions[sid] = cur.name;
      markActive(reg, cur.name, sid);
      writeReg(reg);
    }
    forward('wake');
    break;
  }

  default:
    if (tools[cmd]) forward(cmd);
    else {
      console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 19).join('\n').replace(/^\/\/ ?/gm, ''));
      process.exit(cmd ? 1 : 0);
    }
}
