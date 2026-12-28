#!/usr/bin/env node
// 醒来：先说「变了什么」，再说「从哪读」。
//
//   node tools/wake.mjs             ← 默认读「最近两天」的原文
//   node tools/wake.mjs 3           ← 最近三天
//   node tools/wake.mjs --days 1    ← 只有今天
//   node tools/wake.mjs --external  ← 对外/陌生人场景：额外读 notes.md
//
// 按“天”取，不按字数砍——砍字数会把一天从中间截断，读到的开头是半截话。
//
// 顺序是刻意的：变化 → 原文 → 记忆条 → 卡。
// 状态能从原文推出来，变化不能——所以变化放最前面；
// 卡放最后，否则读原文时就被剧透了。
//
// 只打印，不改任何文件。

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BANK, MEMORY, SESSION_ID } from './bank.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = BANK;
const FILE = join(ROOT, 'raw.md');
const CARD = join(ROOT, 'where.md');
const PREV = join(ROOT, 'state', 'where.prev.md');
const MEMO = join(ROOT, 'memory.md');
const NOTES = join(ROOT, 'notes.md');

// 读几天：--days N，或者第一个纯数字参数，默认 2
function readDays(argv) {
  const flag = argv.indexOf('--days');
  if (flag >= 0) {
    const n = Number(argv[flag + 1]);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  const positional = argv.find((a) => /^\d+$/.test(a));
  if (positional) return Math.max(1, Math.floor(Number(positional)));
  return 2;
}

const ARGV = process.argv.slice(2);
const DAYS = readDays(ARGV);
const CONTEXT_FILE = SESSION_ID ? join(MEMORY, 'context', encodeURIComponent(SESSION_ID) + '.json') : '';
let contextExternal = false;
if (CONTEXT_FILE && existsSync(CONTEXT_FILE)) {
  try {
    const ctx = JSON.parse(readFileSync(CONTEXT_FILE, 'utf8').replace(/^\uFEFF/, ''));
    const at = ctx?.at ? Date.parse(ctx.at) : NaN;
    if (ctx?.external === true && (Number.isNaN(at) || Date.now() - at <= 15 * 60 * 1000)) contextExternal = true;
  } catch { /* 上下文文件坏了就当没有 */ }
}
const EXTERNAL = ARGV.includes('--external') || ARGV.includes('--strangers') || contextExternal;

if (!existsSync(FILE)) {
  console.error('找不到 raw.md —— 不是"还没有"，是这个路径不对。');
  process.exit(1);
}

const doc = readFileSync(FILE, 'utf8');
const lines = doc.split('\n');

let memoText = '';
let memoEmpty = true;
if (existsSync(MEMO)) {
  memoText = readFileSync(MEMO, 'utf8').trim();
  const body = memoText
    .split(/\r?\n/)
    .filter((l) => {
      const s = l.trim();
      return s && !s.startsWith('#');
    })
    .join('')
    .trim();
  memoEmpty = !body;
}

// ── 找出所有「## 日期」小节的起始行 ──
const sections = [];
lines.forEach((line, index) => {
  const match = /^##\s*(\d{4}-\d{2}-\d{2})/.exec(line);
  if (match) sections.push({ index, day: match[1] });
});

if (sections.length === 0) {
  // 空库（刚建好、还没写第一条）：不是错，是第一天。
  console.log('raw.md 里还没有「## 日期」小节——这是第一天，还没有记录。');
  console.log('接着做：写第一条 → node memo.mjs say --say "…" --think "…" --reply "…"');
  process.exit(0);
}

// ── 按日期取：含今天在内的最近 DAYS 天；如果那几天没内容，退回最后一节 ──
const dayMs = 24 * 60 * 60 * 1000;
const now = new Date();
const cutoff = new Date(now.getTime() - (DAYS - 1) * dayMs);
const cutoffDay = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;

let startSection = sections.find((s) => s.day >= cutoffDay);
let note = '';
if (memoEmpty) {
  // 记忆条还没缩过（刚建库、或者刚把旧对话导进来）：原文从头读，别只读最后一节。
  startSection = sections[0];
  note = `（记忆条还没缩过，原文从头读：共 ${sections.length} 天）`;
} else if (!startSection) {
  startSection = sections[sections.length - 1];
  note = `（最近 ${DAYS} 天没有新的大节，退回到最后一节 ${startSection.day}）`;
}

const fromLine = startSection.index + 1;
const segment = lines.slice(startSection.index).join('\n');
const chars = segment.length;
const count = (segment.match(/^\[\d+\]/gm) || []).length;
const segs = segment.match(/^\[(\d+)\]/gm) || [];
const firstSeq = (segs[0] || '[?]').replace(/[[\]]/g, '');
const lastSeq = (segs[segs.length - 1] || firstSeq).replace(/[[\]]/g, '');
const days = sections.filter((s) => s.day >= cutoffDay).map((s) => s.day);

console.log('醒来 —— 按这个顺序做');
console.log('');

// ① 变化
const skip = /^(更新于|读到哪|规则一|规则二|-{3,}|$)/;
if (existsSync(CARD) && existsSync(PREV)) {
  const nowLines = readFileSync(CARD, 'utf8').split('\n').map((s) => s.trim()).filter((l) => !skip.test(l));
  const prevLines = readFileSync(PREV, 'utf8').split('\n').map((s) => s.trim()).filter((l) => !skip.test(l));
  const nowSet = new Set(nowLines);
  const prevSet = new Set(prevLines);
  const added = [...nowSet].filter((l) => !prevSet.has(l));
  const gone = [...prevSet].filter((l) => !nowSet.has(l));
  const total = added.length + gone.length;

  if (!total) {
    console.log('① 上次那张卡到现在：没变。');
  } else if (total <= 3) {
    console.log('① 上次那张卡到现在，变了这几项');
    for (const l of added) console.log(`   + ${l}`);
    for (const l of gone) console.log(`   - ${l}`);
  } else {
    console.log(`① 变的东西太多（${total} 项），不列了，直接看下面的卡。`);
  }
} else {
  console.log('① 还没有上一张卡可比（第一次醒来）。');
}

console.log('');
const span = memoEmpty
  ? `整份原文（${sections.length} 天：${sections.map((s) => s.day).join('、')}）`
  : `最近 ${DAYS} 天${days.length ? '：' + days.join('、') : ''}`;
console.log(
  `② 读 ${FILE}，从第 ${fromLine} 行读到末尾` +
    `（${span}；约 ${chars} 字，${count} 条：${firstSeq}～${lastSeq}）`,
);
if (note) console.log(`   ${note}`);
console.log('   这是上一次会话的末尾，正文和当时的思考都在里面。');
console.log('   **一次读完再想一遍**，不要读一条想一条。');
console.log('');

// ③ 记忆条
if (existsSync(MEMO)) {
  const memoChars = memoText.length;
  if (!memoEmpty && memoChars > 0) {
    console.log(`③ 读 ${MEMO}（记忆条：更早的事缩成的一句话，约 ${memoChars} 字）`);
    console.log('   它回答的是「有没有这回事」，不是「我刚才在哪」——扫一眼，别逐条抠。');
  } else {
    console.log('③ 记忆条还是空的（还没缩过）。跳过。');
  }
}
console.log('');

// ④ 位置卡
if (existsSync(CARD)) {
  console.log(`④ 读 ${CARD}（位置卡）`);
  console.log('');
  console.log('   —— 卡上是这个样子 ——');
  console.log(readFileSync(CARD, 'utf8').trim().split('\n').map((l) => '   ' + l).join('\n'));
} else {
  console.error('④ 没有 where.md —— 先写一版，不然醒来不知道自己是谁。');
  process.exit(1);
}

console.log('');
let step = 5;
if (EXTERNAL) {
  console.log(`⑤ 读 ${NOTES}（对外/陌生人注意事项）`);
  if (existsSync(NOTES)) {
    console.log(readFileSync(NOTES, 'utf8').trim().split('\n').map((l) => '   ' + l).join('\n'));
  } else {
    console.log('   （还没有 notes.md）');
  }
  console.log('');
  step = 6;
}
console.log(`${step === 6 ? '⑥' : '⑤'} 然后开口。`);
console.log('');
console.log(`（对账起点：第 ${lastSeq.replace(/^0+/, '')} 条。收尾时跑 check 加 --from ${lastSeq}，只数这个会话里新增的。）`);
