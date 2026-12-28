#!/usr/bin/env node
// 补全记忆条：
//   node tools/backfill.mjs           ← 看提示词 + 待整理清单（不写盘）
//   node tools/backfill.mjs --day YYYY-MM-DD   ← 看提示词 + 这一天的材料
//   node tools/backfill.mjs --pending-only     ← 只看待整理清单（memo pending）
//   node tools/backfill.mjs --json             ← 结构化输出
//
// 只会读，不会自动写 memory.md。真正写记忆条的是这条鱼自己（读提示词和 shrink 材料后）。
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANK, BANK_NAME } from './bank.mjs';
import {
  scanPending,
  readInitialPrompt,
  composeBackfillPrompt,
  formatMissing,
} from './backfill-lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d = '') => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const json = has('--json');
const pendingOnly = has('--pending-only');
const day = val('--day');
const from = val('--from');
const to = val('--to');
const preferences = val('--preferences');
const mode = val('--mode', 'keep');

const scan = scanPending(BANK);
let pending = scan.pending;
if (from) pending = pending.filter((d) => d.day >= from);
if (to) pending = pending.filter((d) => d.day <= to);
const pendingEntries = pending.reduce((n, d) => n + d.missing.length, 0);
const pendingDays = pending.length;
const prompt = pendingOnly ? '' : composeBackfillPrompt(readInitialPrompt(), preferences, mode);

if (json) {
  console.log(
    JSON.stringify({
      ok: true,
      bank: BANK_NAME,
      hasNotes: scan.hasNotes,
      totalDays: scan.totalDays,
      pendingDays,
      pendingEntries,
      pending,
      ...(pendingOnly ? {} : { prompt }),
    }),
  );
  process.exit(0);
}

if (pendingOnly) {
  console.log(`记忆库：${BANK_NAME}`);
  if (!scan.totalDays) {
    console.log('原文里还没有条目。');
  } else if (!pending.length) {
    console.log(`没有待整理的天（共 ${scan.totalDays} 天，全部已覆盖）。`);
  } else {
    console.log(`待整理：${pendingDays} 天，${pendingEntries} 条`);
    for (const d of pending) {
      if (d.status === 'partial') {
        console.log(`  · ${d.day}  ${d.entries} 条（缺 ${d.missing.length} 条：${formatMissing(d.missing)}）`);
      } else {
        console.log(`  · ${d.day}  ${d.entries} 条（还没整理）`);
      }
    }
    console.log(`已整理：${scan.totalDays - pendingDays} 天 / 共 ${scan.totalDays} 天`);
  }
  process.exit(0);
}

if (!pending.length) {
  console.log(`记忆库：${BANK_NAME}`);
  console.log(`记忆条已经覆盖全部原文（${scan.totalDays} 天），没有待整理的条目。`);
  process.exit(0);
}

if (!has('--no-prompt')) {
  console.log(prompt);
  console.log('─'.repeat(60));
}

console.log(`记忆库：${BANK_NAME}`);
console.log(`待整理：${pendingDays} 天，${pendingEntries} 条`);
for (const d of pending) {
  if (d.status === 'partial') {
    console.log(`  · ${d.day}  ${d.entries} 条（缺 ${d.missing.length} 条：${formatMissing(d.missing)}）`);
  } else {
    console.log(`  · ${d.day}  ${d.entries} 条（还没整理）`);
  }
}
console.log('');

if (day) {
  if (!pending.some((d) => d.day === day)) {
    console.log(`注意：${day} 不在当前待整理清单里，仍然把这一天的材料给你看。`);
    console.log('');
  }
  const r = spawnSync(process.execPath, [join(HERE, 'shrink.mjs'), '--day', day], {
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(r.status ?? 1);
}

console.log(`下一步：node memo.mjs backfill --day ${pending[0].day}`);
console.log('（也可以按天调用：node memo.mjs shrink --day YYYY-MM-DD，写完跑 node memo.mjs shrink --check）');
