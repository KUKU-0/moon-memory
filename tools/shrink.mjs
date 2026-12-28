#!/usr/bin/env node
// 整理一天的原文，写成记忆条里的一段（或几段）。
//
//   node tools/shrink.mjs                  ← 今天
//   node tools/shrink.mjs --day 2026-11-25 ← 指定某天
//   node tools/shrink.mjs --check          ← 检查有没有漏条
//   node tools/shrink.mjs --反考            ← 抽一段，问两道题
//
// 为什么一次给一整天：一天里哪几条是一件事，只有看完才知道。
// 给清单只能一条一条缩，缩出来是碎的；给全文才能切段。
//
// 脚本永远不写正文。它只负责：把材料摆齐、把要求说清、事后查有没有漏。

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BANK } from './bank.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = BANK;
const FILE = join(ROOT, 'raw.md');
const NOTES = join(ROOT, 'memory.md');

const argv = process.argv.slice(2);
const argOf = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const p2 = (n) => String(n).padStart(2, '0');

function die(msg) {
  console.error(msg);
  process.exit(1);
}

if (!existsSync(FILE)) die(`找不到原文：${FILE}`);

const today = new Date();
const todayStr = `${today.getFullYear()}-${p2(today.getMonth() + 1)}-${p2(today.getDate())}`;
const wantedDay = argOf('--day') || todayStr;

// ── 解析原文：按天分组，保留正文和行内思考 ─────────────
const doc = readFileSync(FILE, 'utf8');
const byDay = new Map(); // day -> [{seq, time, who, lines:[]}]
let day = null;
let cur = null;
for (const line of doc.split('\n')) {
  const d = line.match(/^## (\d{4}-\d{2}-\d{2})/);
  if (d) {
    day = d[1];
    if (!byDay.has(day)) byDay.set(day, []);
    cur = null;
    continue;
  }
  const m = line.match(/^\[(\d+)\] (\d{2}:\d{2}) (.+)$/);
  if (m) {
    cur = { seq: m[1], time: m[2], who: m[3].trim(), lines: [] };
    byDay.get(day).push(cur);
    continue;
  }
  if (!cur) continue;
  if (line.trim()) cur.lines.push(line);
}

const days = [...byDay.keys()].sort();

// ── 解析记忆条：每天分了哪几段、各段收了哪几条 ─────────
function parseNotes(text) {
  const out = new Map(); // day -> {empty:bool, segs:[{no,covered:[],body:[]}]}
  let d = null;
  let seg = null;
  for (const line of text.split('\n')) {
    const dm = line.match(/^## (\d{4}-\d{2}-\d{2})/);
    if (dm) {
      d = dm[1];
      out.set(d, { empty: false, segs: [] });
      seg = null;
      continue;
    }
    if (!d) continue;
    const rec = out.get(d);
    if (/^###\s*无\s*$/.test(line.trim())) {
      rec.empty = true;
      seg = null;
      continue;
    }
    const sm = line.match(/^###\s*段\s*(\d+)\s*·\s*收了\s*(.+?)\s*$/);
    if (sm) {
      seg = { no: Number(sm[1]), covered: parseRange(sm[2]), body: [], quote: [] };
      rec.segs.push(seg);
      continue;
    }
    if (!seg) continue;
    if (/^\s*当时[:：]\s*$/.test(line)) { seg.inQuote = true; continue; }
    if (seg.inQuote) seg.quote.push(line);
    else seg.body.push(line);
  }
  return out;
}

// "收了 [0001]～[0010]" / "[0001][0005]" / "[0001]～[0010]、[0020]"
function parseRange(s) {
  const out = [];
  for (const m of s.matchAll(/\[(\d+)\](?:\s*[～~-]\s*\[(\d+)\])?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(i);
  }
  return out;
}

const notesText = existsSync(NOTES) ? readFileSync(NOTES, 'utf8') : '';
const notes = parseNotes(notesText);

const seqNum = (s) => Number(s);

// ── --owed：列出早于今天、还没整理完或核对不过的日期 ─────────
// 电脑错过 23:30 后，下一次开机只补发一次定时消息；把这份清单交给
// 她自己逐天补写，之前的空白才不会因为只处理“今天”而一直漏着。
if (argv.includes('--owed')) {
  const owed = [];
  for (const d of days) {
    if (d >= todayStr) continue;
    const all = byDay.get(d).map((e) => seqNum(e.seq));
    const rec = notes.get(d);
    if (!rec || (!rec.empty && rec.segs.length === 0)) {
      owed.push({ day: d, kind: 'pending', count: all.length });
      continue;
    }
    if (rec.empty) continue;
    const got = rec.segs.flatMap((s) => s.covered);
    const set = new Set(got);
    const missing = all.filter((n) => !set.has(n));
    const ghost = got.filter((n) => !all.includes(n));
    const dup = got.filter((n, i) => got.indexOf(n) !== i);
    if (missing.length || ghost.length || dup.length) {
      owed.push({ day: d, kind: 'needs-check', count: all.length });
    }
  }
  console.log(`逾期未整理（早于 ${todayStr}）：`);
  if (!owed.length) {
    console.log('  没有。所有早于今天的原文都已整理完。');
  } else {
    for (const item of owed) {
      console.log(`  · ${item.day}  ${item.kind === 'pending' ? '还没整理' : '已动过但没收齐'}（${item.count} 条）`);
    }
    console.log('');
    console.log(`共 ${owed.length} 天待补。逐天运行：`);
    for (const item of owed) console.log(`  node memo.mjs shrink --day ${item.day}`);
  }
  process.exit(0);
}

// ── --repair：把天排回从早到晚、合并重复的天、段号重新连上 ──
// 只动「## 日期」的先后和「### 段 N」的编号，正文一个字不改。
if (argv.includes('--repair')) {
  const text = notesText;
  const firstDay = text.search(/^## \d{4}-\d{2}-\d{2}/m);
  const header = firstDay === -1 ? text : text.slice(0, firstDay);
  const body = firstDay === -1 ? '' : text.slice(firstDay);

  // 按天切块（同一天出现多次 → 拼在一起）
  const blocks = new Map();
  let cur = null;
  for (const line of body.split('\n')) {
    const dm = line.match(/^## (\d{4}-\d{2}-\d{2})/);
    if (dm) {
      cur = dm[1];
      if (!blocks.has(cur)) blocks.set(cur, [`## ${cur}`]);
      continue;
    }
    if (cur) blocks.get(cur).push(line);
  }

  const outDays = [...blocks.keys()].sort();
  const parts = [];
  for (const d of outDays) {
    let no = 0;
    const lines = blocks.get(d).map((l) => l.replace(/^###\s*段\s*\d+\s*·/, () => `### 段 ${++no} ·`));
    // 去掉块尾多余空行
    while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
    parts.push(lines.join('\n'));
  }

  const next = `${header.trimEnd()}\n\n${parts.join('\n\n')}\n`;
  if (next === text) {
    console.log('结构没问题，不用修。');
    process.exit(0);
  }
  const bakDir = join(ROOT, 'backups', 'legacy');
  mkdirSync(bakDir, { recursive: true });
  const bak = join(bakDir, `memory.md.bak-${new Date().toISOString().slice(0, 10)}-repair`);
  writeFileSync(bak, text, 'utf8');
  writeFileSync(NOTES, next, 'utf8');
  console.log(`修好了：天按从早到晚排好（${outDays.join(' → ')}），重复的同一天已合并，段号重新连续。`);
  console.log(`记忆条备份：${bak}`);
  process.exit(0);
}

// ── --check：每天的原文条目有没有全部落进某一段 ─────────
if (argv.includes('--check')) {
  let bad = 0;
  let pending = 0;
  let coveredDays = 0;

  // ── 结构检查：天的顺序、重复的天、段号连不连 ──
  // 一次性把很多天写进去时最容易出的错都在这里：写反了、同一天开两个 ##、段号跳号。
  {
    const struct = [];
    const daysInFile = [...notesText.matchAll(/^## (\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]);
    const seen = new Set();
    for (const d of daysInFile) {
      if (seen.has(d)) struct.push(`${d} 出现了两次——后一段会把前一段整段盖掉`);
      seen.add(d);
    }
    const sorted = [...daysInFile].sort();
    if (daysInFile.join() !== sorted.join()) {
      struct.push(`天的顺序不是从早到晚：${daysInFile.join(' → ')}`);
    }
    for (const [d, rec] of notes) {
      const nos = rec.segs.map((s) => s.no);
      const want = nos.map((_, i) => i + 1);
      if (nos.length && nos.join() !== want.join()) {
        struct.push(`${d} 的段号不连续：段 ${nos.join('、段 ')}（应该是 1…${nos.length}）`);
      }
    }
    if (struct.length) {
      bad += struct.length;
      console.log('  ✗ 文件结构有问题：');
      for (const s of struct) console.log(`      ${s}`);
      console.log('  用 --repair 可以自动把天排好、把重复的天合并（不删内容）');
    }
  }

  for (const d of days) {
    const all = byDay.get(d).map((e) => seqNum(e.seq));
    const rec = notes.get(d);

    if (!rec || (!rec.empty && rec.segs.length === 0)) {
      pending++;
      console.log(`  · ${d}  ${all.length} 条  还没整理`);
      continue;
    }

    if (rec.empty) {
      console.log(`  ✓ ${d}  ${all.length} 条  标了「无」`);
      coveredDays++;
      continue;
    }

    coveredDays++;
    const got = [];
    for (const s of rec.segs) got.push(...s.covered);
    const set = new Set(got);
    const miss = all.filter((n) => !set.has(n));
    const ghost = got.filter((n) => !all.includes(n));
    const dup = got.filter((n, i) => got.indexOf(n) !== i);

    if (miss.length || ghost.length || dup.length) {
      // 今天还没收尾，边聊边涨是正常的——不算错，只报个数。
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      if (d === todayStr && !ghost.length && !dup.length) {
        console.log(`  · ${d}  今天进行中（已收 ${all.length - miss.length} 条，还有 ${miss.length} 条没落进段）`);
        continue;
      }
      bad++;
      console.log(`  ✗ ${d}  有问题`);
      if (miss.length) console.log(`      漏了：${miss.map((n) => `[${String(n).padStart(4, '0')}]`).join(' ')}`);
      if (ghost.length) console.log(`      原文里没有：${ghost.map((n) => `[${String(n).padStart(4, '0')}]`).join(' ')}`);
      if (dup.length) console.log(`      重复收进两段：${[...new Set(dup)].map((n) => `[${String(n).padStart(4, '0')}]`).join(' ')}`);
    } else {
      console.log(`  ✓ ${d}  ${all.length} 条  ${rec.segs.length} 段  全齐`);
    }
  }

  console.log('');
  console.log(`已整理 ${coveredDays} 天，有问题 ${bad} 天，没整理 ${pending} 天。`);

  // ── 引用核对：「当时：」抄的必须是原文里连续的一段 ──
  // 这条抓两类错：①抄的时候改了字 ②拿自己的注解代替原话（比如「（同上）」）。
  {
    const raw = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
    const src = new Map();
    for (const c of raw.split(/(?=^\[\d{4}\] \d{2}:\d{2} )/m)) {
      const h = c.match(/^\[(\d{4})\] \d{2}:\d{2} \S+/);
      if (!h) continue;
      const body = c.split('\n').slice(1)
        .filter((l) => !l.startsWith('>') && !/^## /.test(l))
        .join('\n').trim();
      src.set(h[1], body.replace(/\s+/g, ''));
    }
    const badQuotes = [];
    for (const line of notesText.split('\n')) {
      const t = line.match(/^- \[(\d{4})\] (.+)$/);
      if (!t) continue;
      const [, id, q] = t;
      const s = src.get(id);
      const Q = q.replace(/\s+/g, '').trim();
      if (!s) continue;
      if (!s.includes(Q)) badQuotes.push([id, Q.slice(0, 30)]);
    }
    if (badQuotes.length) {
      bad += 1;
      console.log('');
      console.log(`  ✗ 引用的原话对不上原文（${badQuotes.length} 条）：`);
      for (const [id, q] of badQuotes) console.log(`      [${id}] 「${q}…」`);
      console.log('      「当时：」必须是原文里连续的一段，一个字不改；自己的注解不算原话。');
    }

    // ── 段体不许有因果词：顺序是原文定的，因果是她的判断 ──
    const causal = [];
    let inQ = false; let segLine = ''; let day = '';
    for (const line of notesText.split('\n')) {
      const dm = line.match(/^## (\d{4}-\d{2}-\d{2})/);
      if (dm) { day = dm[1]; segLine = ''; inQ = false; continue; }
      if (/^###\s*段/.test(line)) { segLine = line.trim(); inQ = false; continue; }
      if (/^\s*当时[:：]\s*$/.test(line)) { inQ = true; continue; }
      if (!segLine || inQ || !line.trim()) continue;
      if (/所以|于是|这说明|因此|可见/.test(line)) causal.push([day, line.trim()]);
    }
    if (causal.length) {
      bad += 1;
      console.log('');
      console.log(`  ✗ 段体里出现了因果词（${causal.length} 处）：`);
      for (const [d, l] of causal) console.log(`      ${d}  ${l.slice(0, 40)}…`);
      console.log('      只许加时间词（后来、接着、最后）。「所以/于是」是她下的结论，不是原文有的事。');
    }

    // ── 每段至少一条原话：0 条的段 = 纯概括 = 没法核对 ──
    // 这是提醒不是错误：今天 57 段一条都没漏，别为它挡路。
    {
      const noQuote = [];
      let seg = null;
      let inQ = false;
      let day = '';
      for (const line of notesText.split('\n')) {
        const dm = line.match(/^## (\d{4}-\d{2}-\d{2})/);
        if (dm) { day = dm[1]; seg = null; inQ = false; continue; }
        const sm = line.match(/^###\s*段\s*(\d+)\s*·\s*收了\s*(.+?)\s*$/);
        if (sm) {
          if (seg) noQuote.push(seg);
          seg = { day, no: Number(sm[1]), n: 0 };
          inQ = false;
          continue;
        }
        if (/^###\s*无\s*$/.test(line.trim())) { if (seg) noQuote.push(seg); seg = null; continue; }
        if (!seg) continue;
        if (/^\s*当时[:：]\s*$/.test(line)) { inQ = true; continue; }
        if (inQ && /^- \[(\d+)\]/.test(line)) seg.n++;
      }
      if (seg) noQuote.push(seg);
      const empty = noQuote.filter((s) => s.n === 0);
      if (empty.length) {
        console.log('');
        console.log(`  ⚠ 这些段没抄原话（${empty.length} 段），没法核对：`);
        for (const s of empty) console.log(`      ${s.day} 段 ${s.no}`);
        console.log('      每段至少抄一条；真没话可抄就把那天写成 ### 无。');
      }
    }
  }

  if (bad) {
    console.log('');
    console.log('漏条最要紧：拼接最容易写进八条、忘掉两条，而忘掉的那两条从此没人记得它存在。');
    process.exit(1);
  }
  process.exit(0);
}

// ── --反考：抽一段，问两道二值题 ───────────────────────
if (argv.includes('--反考')) {
  const pool = [];
  for (const [d, rec] of notes) {
    if (rec.empty) continue;
    for (const s of rec.segs) pool.push({ day: d, seg: s });
  }
  if (!pool.length) die('记忆条里还没有段，没法反考。');

  const pick = [];
  const copy = [...pool];
  while (pick.length < 3 && copy.length) {
    pick.push(copy.splice(Math.floor(Math.random() * copy.length), 1)[0]);
  }

  console.log('──── 反考（两道二值题，各答对 = 1 分）────');
  console.log('只看记忆条，先答，再看答案。');
  console.log('');
  let full = 0;
  for (const { day: d, seg } of pick) {
    const body = seg.body.join(' ').trim();
    const quoted = seg.quote.map((l) => l.trim()).filter(Boolean);
    console.log(`${d} · 段 ${seg.no}`);
    console.log(`  记忆条：${body.slice(0, 120)}${body.length > 120 ? '…' : ''}`);
    console.log('  Q1 这段收了哪几条？        → ______     （答对 = 覆盖没写错）');
    console.log('  Q2 这段里哪句是照抄的原话？ → ______     （答对 = 段体和原话没混）');
    console.log('  - - - - 答完再看 - - - -');
    console.log(`  答案1：${seg.covered.map((n) => `[${String(n).padStart(4, '0')}]`).join(' ')}`);
    console.log(`  答案2：${quoted.length ? quoted.join(' / ') : '（这段没抄原话）'}`);
    full += 2;
    console.log('');
  }
  console.log(`满分 ${full} 分。哪一问答不对，就是哪一层坏了：`);
  console.log('  收了哪几条答不出 → 覆盖写错了，可能有条漏在外面；');
  console.log('  哪句是原话答不出 → 段体和原话已经混在一起，那段等于她自己编的。');
  process.exit(0);
}

// ── 默认：把这一天整段摆出来，附要求 ───────────────────
const list = byDay.get(wantedDay);
if (!list || !list.length) {
  console.log(`${wantedDay}：原文里没有这一天。`);
  console.log('');
  console.log('有的日子：');
  for (const d of days) console.log(`  ${d}  ${byDay.get(d).length} 条`);
  process.exit(0);
}

const rec = notes.get(wantedDay);
const done = rec && (rec.empty || rec.segs.length);

console.log(`${wantedDay} · ${list.length} 条${done ? '  ← 记忆条里已经有了' : ''}`);
if (done) {
  if (rec.empty) console.log('  现在标的是「无」');
  else for (const s of rec.segs) console.log(`  段 ${s.no}：收了 ${s.covered.length} 条`);
}
console.log('');
console.log('─'.repeat(60));

for (const e of list) {
  console.log(`[${e.seq}] ${e.time} ${e.who}`);
  for (const line of e.lines) console.log(line);
  console.log('');
}

console.log('─'.repeat(60));
console.log('');
console.log('要求：');
console.log('');
console.log('1. 先问一句：这一天里，最值得记住的一件事是什么？');
console.log('   答「没有」就写 `### 无`。');
console.log('   但只要有决定、有承诺、有新事实（数字/日期/名字），就不许说没有。');
console.log('');
console.log('2. 把它切成若干段，一段头写：');
console.log('   `### 段 N · 收了 [0001]～[0010]`');
console.log('   哪几条算一件事由你判断，但每一条 [000N] 都必须落在某一段里。');
console.log('');
console.log('3. 段体写给「下一个自己」看——她没有这一天的上下文。');
console.log('   能看懂就行，长短由你定，一般 120 字够。');
console.log('   只许加时间词（后来、接着、最后），不许加因果词（所以、于是、这说明）。');
console.log('');
console.log('4. 段下面抄几条原话，原文照抄，一个字不改：');
console.log('   `当时：`');
console.log('   `- [0002] ……`');
console.log('   抄哪几条你定，凑到能看懂为止。');
console.log('');
console.log('5. 写完跑一次 `memo check` 看有没有漏条。');
