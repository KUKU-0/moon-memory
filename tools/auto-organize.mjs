// 自动整理记忆条：把一天里「原文有、记忆条还没覆盖」的条目
// 摘录式补成一段，保证不漏条、引用照抄、结构可校验。
//
// 说明：这是不依赖模型的保底整理（摘录），不是替模型写高质量总结；
// 面板按钮导入旧对话后会自动调用它，把导入的原文先落进记忆条索引。
// 可以导出 organizeDay(bankDir, day) 也可以直接命令行运行。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY_HEAD = /^##\s+(\d{4}-\d{2}-\d{2})/;
const ENTRY_HEAD = /^\[(\d+)\]\s+(\d{2}:\d{2})\s+(.+)$/;

export function parseOriginalEntries(doc) {
  const byDay = new Map();
  let day = null;
  let cur = null;
  for (const raw of doc.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    const dm = DAY_HEAD.exec(line);
    if (dm) {
      day = dm[1];
      if (!byDay.has(day)) byDay.set(day, []);
      cur = null;
      continue;
    }
    const em = ENTRY_HEAD.exec(line);
    if (em && day) {
      cur = { seq: em[1], time: em[2], who: em[3].trim(), lines: [] };
      byDay.get(day).push(cur);
      continue;
    }
    if (cur && line.trim()) cur.lines.push(line);
  }
  for (const list of byDay.values()) {
    for (const e of list) {
      const bodyLines = e.lines.filter((l) => !l.startsWith('>') && !/^## /.test(l));
      e.body = bodyLines.join('\n').trim();
      e.source = (e.lines.find((l) => /^>\s*来源[:：]/.test(l)) || '').replace(/^>\s*来源[:：]\s*/, '');
    }
  }
  return byDay;
}

function parseCovered(header) {
  const out = [];
  for (const m of header.matchAll(/\[(\d+)\](?:\s*[～~-]\s*\[(\d+)\])?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.push(String(i).padStart(4, '0'));
  }
  return out;
}

function parseNotesDays(text) {
  const headLines = [];
  const days = new Map();
  let curDay = null;
  let curLines = [];
  for (const line of text.split(/\r?\n/)) {
    const dm = DAY_HEAD.exec(line);
    if (dm) {
      if (curDay) days.set(curDay, curLines);
      curDay = dm[1];
      curLines = [line];
      continue;
    }
    if (curDay) curLines.push(line);
    else headLines.push(line);
  }
  if (curDay) days.set(curDay, curLines);
  return { headLines, days };
}

function compactLines(lines) {
  const out = lines.slice();
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  return out;
}

function cleanBody(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/所以|于是|这说明|因此|可见/g, '·')
    .trim();
}

function shortExcerpt(body, max = 90) {
  const t = cleanBody(body);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

// 引用原话：只收空白，不改字（校验会逐字对照原文）。
function quoteExcerpt(body, max = 220) {
  const t = String(body || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) : t;
}

function seqRange(list) {
  const nums = [...new Set(list.map((x) => Number(x)))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    const start = nums[i];
    let end = start;
    while (i + 1 < nums.length && nums[i + 1] === end + 1) {
      end = nums[++i];
    }
    out.push(start === end ? `[${String(start).padStart(4, '0')}]` : `[${String(start).padStart(4, '0')}]～[${String(end).padStart(4, '0')}]`);
  }
  return out.join('、');
}

/** 把一天里未被记忆条覆盖的条目摘录成一段，写进memory.md。 */
export function organizeDay(bankDir, day) {
  const origFile = join(bankDir, 'raw.md');
  const notesFile = join(bankDir, 'memory.md');
  if (!existsSync(origFile)) return { day, added: 0, reason: '没有raw.md' };
  const doc = readFileSync(origFile, 'utf8');
  const byDay = parseOriginalEntries(doc);
  const entries = byDay.get(day) || [];
  if (!entries.length) return { day, added: 0, reason: '这一天没有原文条目' };

  const notesText = existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : '# 记忆条\n\n';
  const parsed = parseNotesDays(notesText);
  const dayLines = parsed.days.get(day) || [`## ${day}`];
  const covered = new Set();
  let maxSeg = 0;
  let hasEmptyMarker = false;
  for (const line of dayLines) {
    const sm = /^###\s*段\s*(\d+)\s*·\s*收了\s*(.+?)\s*$/.exec(line);
    if (sm) {
      maxSeg = Math.max(maxSeg, Number(sm[1]));
      for (const s of parseCovered(sm[2])) covered.add(s);
      continue;
    }
    if (/^###\s*无\s*$/.test(line.trim())) hasEmptyMarker = true;
  }
  const missing = entries.filter((e) => !covered.has(e.seq));
  if (!missing.length) return { day, added: 0, reason: '已经整理齐了' };

  const segNo = maxSeg + 1;
  const list = missing.map((e) => e.seq);
  const body = missing
    .map((e) => `${e.who}：${shortExcerpt(e.body, 80) || '（无正文）'}`)
    .join('；');
  const quotes = missing
    .filter((e) => e.body)
    .slice(0, 6)
    .map((e) => ({ seq: e.seq, text: quoteExcerpt(e.body, 220) }));

  const segLines = [
    `### 段 ${segNo} · 收了 ${seqRange(list)}`,
    body,
    '当时：',
    ...(quotes.length ? quotes.map((q) => `- [${q.seq}] ${q.text}`) : ['- 原文这条没有正文']),
    '',
  ];

  // 去掉旧的「### 无」标记（有真实条目时）
  let kept = dayLines.filter((l) => !(hasEmptyMarker && /^###\s*无\s*$/.test(l.trim())));
  if (!parsed.days.has(day)) {
    kept = [`## ${day}`, '', ...segLines];
  } else {
    // 插在当天块尾部（保留原有段落）
    kept = compactLines(kept);
    kept.push('', ...segLines);
  }
  const newDays = new Map(parsed.days);
  newDays.set(day, kept);

  // 按日期排序重建（只改顺序，不动已有正文）
  const sortedDays = [...newDays.keys()].sort();
  const head = compactLines(parsed.headLines).join('\n').trimEnd() || '# 记忆条';
  const parts = sortedDays.map((d) => compactLines(newDays.get(d)).join('\n'));
  const next = `${head}\n\n${parts.join('\n\n')}\n`;
  if (next === notesText) return { day, added: 0, reason: '没有变化' };
  writeFileSync(notesFile, next, 'utf8');
  return { day, added: missing.length, seg: segNo, covered: list };
}

const invoked = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invoked) {
  const argv = process.argv.slice(2);
  const day = argv.includes('--day') ? argv[argv.indexOf('--day') + 1] : '';
  const bankDir = argv.includes('--bank') ? argv[argv.indexOf('--bank') + 1] : '';
  if (!day || !bankDir) {
    console.error('用法：node tools/auto-organize.mjs --day YYYY-MM-DD --bank <库目录>');
    process.exit(1);
  }
  console.log(JSON.stringify(organizeDay(bankDir, day), null, 2));
}
