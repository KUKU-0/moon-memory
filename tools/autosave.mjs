#!/usr/bin/env node
// 手动/后台兜底自动落盘：盯着当前绑定会话，把还没进原文的真实发言补进去。只增不改。
//
//   node autosave.mjs                 # 盯当前会话（DSH_SESSION_ID），每 15 秒一次
//   node autosave.mjs --interval 30000
//   node autosave.mjs --once          # 只跑一遍（给开机/收尾用）
//
// 插件里的新对话（绑定前没有旧发言）会自动调用同一套逻辑，不需要手动开这个进程。
// 本脚本保留给手动兜底，可盯任意已绑定会话；只写可见的原话/回复，想法留空标记，不替她编。
import { appendFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BANK, BANK_NAME, MEMORY } from './bank.mjs';
import { currentSessionId } from './adapters/dsh.mjs';
import { autoSaveSession } from './autosave-lib.mjs';
import { currentSessionOf } from './current-session.mjs';

const argv = process.argv.slice(2);
const once = argv.includes('--once');
const iIdx = argv.indexOf('--interval');
const interval = iIdx >= 0 ? Number(argv[iIdx + 1]) : 15000;
const prefix = currentSessionId();
const LOG = join(BANK, 'logs', 'autosave.log');

function sayLog(msg) {
  try {
    mkdirSync(dirname(LOG), { recursive: true });
    appendFileSync(LOG, `${new Date().toISOString()} ${msg}\n`, 'utf8');
  } catch { /* 日志失败不影响落盘 */ }
}

if (!prefix) {
  console.error('读不到会话 ID（MEMO_SESSION_ID / DSH_SESSION_ID），没法知道盯哪个会话。');
  process.exit(1);
}
function isLatest() {
  try {
    const registry = JSON.parse(readFileSync(join(MEMORY, 'banks.json'), 'utf8'));
    const latest = currentSessionOf(registry, BANK_NAME);
    return Boolean(latest && latest.sessionId === prefix);
  } catch {
    return false;
  }
}
function stopIfNotLatest() {
  if (isLatest()) return;
  console.error(`这个会话不是「${BANK_NAME}」的最新对话，不能自动落盘。要改用这条：在记忆面板点「设为最新」，或运行 node memo.mjs use ${BANK_NAME}。`);
  process.exit(1);
}

if (once) {
  stopIfNotLatest();
  const r = await autoSaveSession({ root: MEMORY, bank: BANK_NAME, sessionId: prefix, force: true });
  if (!r.ok) {
    console.error(r.error || '自动落盘失败');
    process.exit(1);
  }
  if (r.skipped) console.log(`找不到会话日志或不能落盘：${r.reason}`);
  else console.log(`落盘检查完成：新增 ${r.added} 条（${r.sessionId || prefix}）`);
  process.exit(0);
}

console.log(`开始盯会话 ${prefix}，每 ${interval}ms 一次；日志在 ${LOG}`);
sayLog(`启动手动兜底，interval=${interval}ms`);
for (;;) {
  try {
    if (!isLatest()) {
      sayLog('停止：这个会话已不是该库的最新对话');
      console.log('这个会话已不是该库的最新对话，停止自动落盘。');
      process.exit(0);
    }
    const r = await autoSaveSession({ root: MEMORY, bank: BANK_NAME, sessionId: prefix, force: true });
    if (r.added) sayLog(`补了 ${r.added} 条（${r.sessionId || prefix}）`);
  } catch (e) {
    sayLog(`出错：${e.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, interval));
}
