#!/usr/bin/env node
// 检索：从记忆库里捞出最相关的几件。
//
//   node tools/search.mjs 位置卡
//   node tools/search.mjs 位置卡 思考 --max 3
//   node tools/search.mjs 位置卡 --all
//   node tools/search.mjs --since 2026-11-24 --until 2026-11-25 --max 10
//   node tools/search.mjs 位置卡 --explain
//   node tools/search.mjs 位置卡 --json
//   node tools/search.mjs 位置卡 --full       ← 看原文整条（默认是摘录+高亮）
//   node tools/search.mjs 位置卡 --chrono     ← 按时间排（默认按相关度）
//   node tools/search.mjs 位置卡 --no-vector  ← 只用关键词
//   node tools/search.mjs 位置卡 --vector-only ← 只用向量（需先 memo embed --build）
//
// 不修改原文/记忆条/位置卡；向量索引作为派生数据可能在检索时做小幅增量更新。
//
// 排序：BM25 + 同义词扩展 + 短语/邻近加分 + 记忆条段与原文 RRF 融合 + 半衰期衰减。
// - 查询按空白/标点切块，只在同一块内切二元词，不会切出带空格的「画 」「 通」；
// - 「自己/给我/让我/东西」这类高频虚词不进主词；
// - 默认返回摘录和高亮；--full 才返回整条原文；
// - 标记了「错 / 过时 / 不」的旧结论会降权并标出来；
// - 支持「今天/昨天/前天/最近/上次」这类相对时间词（也保留 --since/--until）。

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { BANK } from './bank.mjs';

const FILE = join(BANK, 'raw.md');
const NOTES = join(BANK, 'memory.md');

const args = {
  terms: [],
  max: 6,
  chars: 800,
  since: null,
  until: null,
  halfLife: 180,
  all: false,
  json: false,
  explain: false,
  full: false,
  chrono: false,
  preferRecent: false,
  noVector: false,
  vectorOnly: false,
};

for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--max') { args.max = Number(process.argv[++i]) || 6; continue; }
  if (a === '--chars') { args.chars = Number(process.argv[++i]) || 800; continue; }
  if (a === '--since') { args.since = process.argv[++i]; continue; }
  if (a === '--until') { args.until = process.argv[++i]; continue; }
  if (a === '--half-life') { args.halfLife = Math.max(0, Number(process.argv[++i]) || 0); continue; }
  if (a === '--no-decay') { args.halfLife = 0; continue; }
  if (a === '--all') { args.all = true; continue; }
  if (a === '--json') { args.json = true; continue; }
  if (a === '--explain') { args.explain = true; continue; }
  if (a === '--full') { args.full = true; continue; }
  if (a === '--chrono') { args.chrono = true; continue; }
  if (a === '--no-vector') { args.noVector = true; continue; }
  if (a === '--vector-only') { args.vectorOnly = true; continue; }
  if (a.startsWith('--')) {
    console.error(`不认识的参数：${a}`);
    process.exit(2);
  }
  args.terms.push(a);
}

if (!existsSync(FILE)) {
  if (args.json) console.log(JSON.stringify({ ok: true, results: [], note: '还没有原文档案' }));
  else console.log('还没有原文档案。');
  process.exit(0);
}

// ── 相对时间词 ────────────────────────────────────────
const p2 = (n) => String(n).padStart(2, '0');
function localDay(d) {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
function dayOffset(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDay(d);
}

let relativeInfo = null;
const cleanQueryTerms = (() => {
  const today = new Date();
  const rules = [
    { re: '大前天', label: '大前天', fn: () => ({ since: dayOffset(-3), until: dayOffset(-3) }) },
    { re: '前天', label: '前天', fn: () => ({ since: dayOffset(-2), until: dayOffset(-2) }) },
    { re: '昨天', label: '昨天', fn: () => ({ since: dayOffset(-1), until: dayOffset(-1) }) },
    { re: '今天', label: '今天', fn: () => ({ since: localDay(today), until: localDay(today) }) },
    { re: '最近三天|这三天', label: '最近三天', fn: () => ({ since: dayOffset(-2) }) },
    { re: '最近七天|这七天|最近一周|这一周|这周|本周', label: '最近一周', fn: () => ({ since: dayOffset(-6) }) },
    { re: '上周', label: '上周', fn: () => ({ since: dayOffset(-13), until: dayOffset(-7) }) },
    { re: '最近一个月|这一个月', label: '最近一个月', fn: () => ({ since: dayOffset(-29) }) },
    { re: '最近几天|这两天|这几天', label: '最近几天', fn: () => ({ since: dayOffset(-6) }) },
    { re: '最近|近来', label: '最近', fn: () => ({ since: dayOffset(-29) }) },
    { re: '上次|上一次', label: '上次', fn: () => ({ preferRecent: true }) },
    { re: '刚才|刚刚', label: '刚刚', fn: () => ({ since: localDay(today) }) },
  ];
  let terms = args.terms.map((t) => String(t));
  const labels = [];
  let since = null;
  let until = null;
  let preferRecent = false;
  for (const rule of rules) {
    let hit = false;
    terms = terms.map((t) => {
      const re = new RegExp(rule.re, 'g');
      if (re.test(t)) {
        hit = true;
        return t.replace(new RegExp(rule.re, 'g'), ' ');
      }
      return t;
    });
    if (hit) {
      const r = rule.fn();
      labels.push(rule.label);
      if (r.since) since = since || r.since;
      if (r.until) until = until || r.until;
      if (r.preferRecent) preferRecent = true;
    }
  }
  if (labels.length) relativeInfo = { labels, since, until, preferRecent };
  if (!args.since && since) args.since = since;
  if (!args.until && until) args.until = until;
  if (preferRecent) args.preferRecent = true;
  return terms;
})();

const now = Date.now();

// ── 解析原文 ──────────────────────────────────────────
function parseEntries(doc) {
  const entries = [];
  let day = null;
  let cur = null;
  for (const line of doc.split(/\r?\n/)) {
    const d = line.match(/^## (\d{4}-\d{2}-\d{2})/);
    if (d) { day = d[1]; cur = null; continue; }
    const m = line.match(/^\[(\d+)\] (\d{2}:\d{2}) (.+)$/);
    if (m) {
      cur = { seq: m[1], time: m[2], who: m[3].trim(), day, lines: [] };
      entries.push(cur);
      continue;
    }
    if (cur && line.trim()) cur.lines.push(line);
  }
  for (const e of entries) e.text = e.lines.join('\n');
  return entries;
}

function fieldize(lines) {
  const body = [];
  const thought = [];
  const action = [];
  const source = [];
  const other = [];
  for (const line of lines) {
    const trimmed = String(line).trimStart();
    if (!trimmed.startsWith('>')) { body.push(line); continue; }
    const labelMatch = trimmed.match(/^>\s*([^：:]+)[：:]/);
    const label = labelMatch ? labelMatch[1].trim() : '';
    if (/^来源/.test(label)) source.push(line);
    else if (/^(想|再想|不|错|过时|备注)/.test(label)) thought.push(line);
    else if (/^做/.test(label)) action.push(line);
    else other.push(line);
  }
  return {
    body: body.join('\n').toLowerCase(),
    thought: thought.join('\n').toLowerCase(),
    action: action.join('\n').toLowerCase(),
    source: source.join('\n').toLowerCase(),
    other: other.join('\n').toLowerCase(),
  };
}

function combineFields(a, b) {
  const out = {};
  for (const k of ['body', 'thought', 'action', 'source', 'other']) {
    out[k] = `${a?.[k] || ''}\n${b?.[k] || ''}`.trim();
  }
  return out;
}

function compactText(fields) {
  const joined = ['body', 'thought', 'action', 'source', 'other']
    .map((k) => fields?.[k] || '')
    .join('\n')
    .toLowerCase();
  return joined.replace(/[\s\p{P}\p{S}]+/gu, '');
}

function detectFlags(lines) {
  const flags = [];
  for (const raw of lines) {
    const m = String(raw).trimStart().match(/^>\s*(错|过时|不)[：:]\s*(.*)$/);
    if (m) flags.push({ type: m[1], note: String(m[2] || '').trim() });
  }
  return flags;
}

const entries = parseEntries(readFileSync(FILE, 'utf8'));

// 「再想 [seq]」的条目归到被想的那条名下；它们也不进候选池
const againOf = new Map();
for (const e of entries) {
  const m = e.text.match(/^再想 \[(\d+)\]/);
  if (m) {
    if (!againOf.has(m[1])) againOf.set(m[1], []);
    againOf.get(m[1]).push(e);
  }
}
const bySeq = new Map();
for (const e of entries) if (!/^再想 \[/.test(e.text)) bySeq.set(e.seq, e);

for (const e of entries) {
  const f = fieldize(e.lines);
  const again = againOf.get(e.seq) || [];
  const againFields = combineFields({}, fieldize(again.flatMap((a) => a.lines)));
  e._fields = combineFields(f, againFields);
  e._allLower = `${e.who}\n${e.text}\n${again.map((a) => a.text).join('\n')}`.toLowerCase();
  e._compact = compactText(e._fields);
  e._flags = detectFlags([...e.lines, ...again.flatMap((a) => a.lines)]);
}

// ── 解析记忆条里的段 ──────────────────────────────────
function parseCovered(header) {
  const out = new Set();
  for (const m of header.matchAll(/\[(\d+)\](?:\s*[～~\-–—]\s*\[(\d+)\])?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(String(i).padStart(4, '0'));
  }
  return out;
}

function parseSegments(text) {
  const out = [];
  let day = null;
  let seg = null;
  let inQuote = false;
  for (const line of text.split(/\r?\n/)) {
    const dm = line.match(/^## (\d{4}-\d{2}-\d{2})/);
    if (dm) { day = dm[1]; seg = null; inQuote = false; continue; }
    const sm = line.match(/^###\s*段\s*(\d+)\s*·\s*收了\s*(.+?)\s*$/);
    if (sm) {
      seg = { day, no: Number(sm[1]), covered: parseCovered(sm[2]), body: [], quotes: [], quoteSeqs: new Set() };
      out.push(seg);
      inQuote = false;
      continue;
    }
    if (/^###\s*无\s*$/.test(line.trim())) { seg = null; inQuote = false; continue; }
    if (!seg) continue;
    if (/^\s*当时[:：]\s*$/.test(line)) { inQuote = true; continue; }
    if (inQuote) {
      seg.quotes.push(line);
      const qm = line.match(/^\s*-\s*\[(\d+)\]/);
      if (qm) seg.quoteSeqs.add(qm[1].padStart(4, '0'));
    } else {
      seg.body.push(line);
    }
  }
  for (const s of out) {
    const body = s.body.join('\n').toLowerCase();
    const quotes = s.quotes.join('\n').toLowerCase();
    s._fields = {
      body,
      thought: quotes,
      action: '',
      source: '',
      other: '',
    };
    s._allLower = `${body}\n${quotes}`;
    s._compact = compactText(s._fields);
  }
  return out;
}

const segments = existsSync(NOTES) ? parseSegments(readFileSync(NOTES, 'utf8')) : [];

// ── 查询分词 ──────────────────────────────────────────
const STOP_CHARS = new Set(
  '的了是我你他她它们这那和就也不都吗呢吧啊在有个们要会能让给被把到与及或而之其于很又还从向对为以所但并且却只再才已曾将可没无么着得过地自一己东西'.split(''),
);
const STOP_BIGRAMS = new Set([
  '自己', '给我', '让我', '东西', '什么', '这个', '那个', '一个', '我们', '你们', '他们', '她们',
  '可以', '能够', '没有', '就是', '还是', '因为', '所以', '但是', '然后', '如果', '时候', '这样',
  '那样', '这些', '那些', '现在', '已经', '知道', '觉得', '真的', '有点', '只是', '不是', '事情',
  '我的', '你的', '他的', '她的', '这么', '那么', '怎么', '为什么', '是不是', '有没有', '一下',
  '一直', '一起', '一样', '一些', '一点', '第一', '第二', '的话', '可能', '应该', '需要', '其实',
  '而且', '还有', '以及', '或者', '不过', '虽然', '因此', '于是', '这里', '那里', '多么', '好多',
  '不少', '很多', '正在', '已经', '刚刚', '刚才', '最近', '上次', '下来', '起来', '出来', '过来',
]);

const SYNONYMS = {
  '双手': ['手脚', '手'],
  '手脚': ['双手', '手'],
  '感受': ['感官', '感觉', '体验'],
  '感官': ['感受', '感觉'],
  '答应': ['承诺', '保证', '说好'],
  '承诺': ['答应', '保证'],
  '融化': ['化掉', '化开', '融'],
  '化掉': ['融化', '化开'],
  '演奏': ['敲', '弹', '乐器'],
  '乐器': ['演奏', '敲', '弹'],
  '歌': ['歌曲', '曲', '音乐'],
  '歌曲': ['歌', '音乐'],
  '通宵': ['熬夜', '一夜'],
  '熬夜': ['通宵'],
  '安装包': ['安装器', '包'],
  '世界': ['外界', '外面'],
};

function normalizeText(s) {
  return String(s || '').normalize('NFKC').toLowerCase();
}

function splitQuery(cleanTerms) {
  const segments = [];
  const phrases = [];
  for (const raw of cleanTerms) {
    let s = normalizeText(raw).replace(/^[\s"'“”‘’「」『』]+|[\s"'“”‘’「」『』]+$/g, '').trim();
    const parts = s.split(/\s+/).filter(Boolean);
    for (const part of parts) {
      const clean = part.replace(/^[，。！？、：；,.!?;:（）()\[\]【】]+|[，。！？、：；,.!?;:（）()\[\]【】]+$/g, '');
      if (!clean) continue;
      segments.push(clean);
      const ph = clean.replace(/[\s\p{P}\p{S}]+/gu, '');
      if (ph.length >= 2) phrases.push(ph);
    }
  }
  return { segments, phrases };
}

function buildTokens(segments) {
  const tokenMap = new Map();
  let order = 0;
  const addTerm = (term, weight, kind) => {
    const key = normalizeText(term);
    if (!key) return;
    const cur = tokenMap.get(key);
    if (!cur) tokenMap.set(key, { term: key, weight, kind, order: order++ });
    else if (weight > cur.weight) tokenMap.set(key, { ...cur, weight, kind });
    else if (!cur.order) cur.order = order++;
  };
  for (const seg of segments) {
    const runs = seg.match(/[a-z0-9_]+|[\u4e00-\u9fff]+/g) || [];
    for (const run of runs) {
      if (/^[\u4e00-\u9fff]/.test(run)) {
        if (run.length === 1) {
          if (!STOP_CHARS.has(run)) addTerm(run, 1, 'single');
        } else {
          for (let i = 0; i + 2 <= run.length; i++) {
            const bi = run.slice(i, i + 2);
            if (STOP_BIGRAMS.has(bi)) continue;
            if (STOP_CHARS.has(bi[0]) || STOP_CHARS.has(bi[1])) continue;
            addTerm(bi, 1, 'bigram');
          }
          for (const ch of run) {
            if (!STOP_CHARS.has(ch)) addTerm(ch, 0.22, 'unigram');
          }
        }
      } else {
        const w = run.toLowerCase();
        if (w.length >= 2) addTerm(w, 1, 'latin');
        else if (w.length === 1 && segments.length === 1) addTerm(w, 1, 'latin');
      }
    }
  }
  // 如果全是虚词（比如只搜「自己」），退回原文词，不让搜索变空。
  if (![...tokenMap.values()].some((t) => t.kind !== 'unigram')) {
    for (const seg of segments) addTerm(seg.replace(/\s+/g, ''), 1, 'raw');
  }
  const primaryList = [...tokenMap.values()]
    .filter((t) => t.kind === 'bigram' || t.kind === 'latin' || t.kind === 'single' || t.kind === 'raw')
    .sort((a, b) => a.order - b.order);
  const seeds = [...tokenMap.values()];
  for (const t of seeds) {
    if (t.kind === 'unigram') continue;
    for (const alias of SYNONYMS[t.term] || []) addTerm(alias, 0.62, 'expansion');
  }
  const expansions = [...tokenMap.values()].filter((t) => t.kind === 'expansion');
  return { tokenMap, primaryList, expansions };
}

const split = splitQuery(cleanQueryTerms);
const { tokenMap, primaryList, expansions } = buildTokens(split.segments);
const tokens = [...tokenMap.values()];
const rawTerms = split.segments;

function countOcc(text, term) {
  if (!text || !term) return 0;
  let n = 0;
  let pos = 0;
  while (true) {
    const i = text.indexOf(term, pos);
    if (i === -1) return n;
    n += 1;
    pos = i + Math.max(1, term.length);
  }
}

function termFreq(fields, term) {
  return (
    countOcc(fields.body, term) * 1.0 +
    countOcc(fields.thought, term) * 0.8 +
    countOcc(fields.action, term) * 0.55 +
    countOcc(fields.source, term) * 0.35 +
    countOcc(fields.other, term) * 0.6
  );
}

function hasTerm(fields, term) {
  return termFreq(fields, term) > 0;
}

function variantsFor(term) {
  return [term, ...(SYNONYMS[term] || [])];
}

function conceptMatched(fields, term) {
  return variantsFor(term).some((v) => hasTerm(fields, v));
}

function coverageFor(doc, list) {
  if (!list.length) return 1;
  let hit = 0;
  for (const t of list) {
    if (t.kind === 'unigram') {
      if (hasTerm(doc._fields, t.term)) hit += 0.35;
    } else if (conceptMatched(doc._fields, t.term)) {
      hit += 1;
    }
  }
  return Math.max(0, Math.min(1, hit / list.filter((t) => t.kind !== 'unigram').length || 1));
}

function allMatched(doc, list) {
  if (!list.length) return true;
  return list.every((t) => conceptMatched(doc._fields, t.term));
}

function docFieldLength(fields) {
  return fields.body.length + fields.thought.length + fields.action.length + fields.source.length + fields.other.length;
}

function decayFor(day) {
  if (!args.halfLife || !day) return 1;
  const d = Math.max(0, (now - new Date(`${day}T12:00:00`).getTime()) / 86400000);
  return Math.pow(0.5, d / args.halfLife);
}

function recencyBoost(day) {
  if (!args.preferRecent || !day) return 1;
  const d = Math.max(0, (now - new Date(`${day}T12:00:00`).getTime()) / 86400000);
  return 1 + 0.8 * Math.pow(0.5, d / 30);
}

function proximityBonus(doc, list, phrases) {
  if (!doc._compact) return 0;
  let bonus = 0;
  for (const p of phrases) {
    const pp = p.replace(/[\s\p{P}\p{S}]+/gu, '');
    if (pp.length >= 2 && doc._compact.includes(pp)) bonus += 0.12;
  }
  const positions = [];
  for (const t of list) {
    if (t.kind === 'unigram') continue;
    let found = -1;
    for (const v of variantsFor(t.term)) {
      const i = doc._compact.indexOf(v);
      if (i !== -1 && (found === -1 || i < found)) found = i;
    }
    if (found >= 0) positions.push({ i: found, len: t.term.length });
  }
  for (let k = 0; k + 1 < positions.length; k++) {
    const gap = Math.abs(positions[k + 1].i - positions[k].i);
    if (gap <= 16) bonus += 0.04;
  }
  return Math.min(0.35, bonus);
}

function scoreDocs(docs, tokenList, primary) {
  const out = new Map();
  if (!docs.length || !tokenList.length) return out;
  const N = docs.length;
  const lengths = docs.map((d) => Math.max(1, docFieldLength(d._fields)));
  const avgdl = lengths.reduce((a, b) => a + b, 0) / N;
  const df = new Map();
  for (const t of tokenList) {
    let n = 0;
    for (const d of docs) if (termFreq(d._fields, t.term) > 0) n += 1;
    df.set(t.term, n);
  }
  const k1 = 1.2;
  const b = 0.75;
  for (let idx = 0; idx < docs.length; idx++) {
    const d = docs[idx];
    let sum = 0;
    for (const t of tokenList) {
      const tf = termFreq(d._fields, t.term);
      if (tf <= 0) continue;
      const idf = Math.log(1 + (N - df.get(t.term) + 0.5) / (df.get(t.term) + 0.5));
      const dl = lengths[idx];
      const tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgdl));
      sum += t.weight * idf * tfNorm;
    }
    if (sum <= 0) continue;
    const cov = coverageFor(d, primary);
    let score = sum * (0.35 + 0.65 * cov);
    if (primary.length > 1 && cov === 1) score *= 1.08;
    score *= 1 + proximityBonus(d, primary, split.phrases);
    score *= decayFor(d.day);
    out.set(d, score);
  }
  return out;
}

function inRange(day) {
  if (!day) return true;
  if (args.since && day < args.since) return false;
  if (args.until && day > args.until) return false;
  return true;
}

function compactShingles(text) {
  const s = compactText(fieldize(String(text || '').split(/\n/)));
  const set = new Set();
  for (let i = 0; i + 3 <= s.length; i++) set.add(s.slice(i, i + 3));
  if (!set.size && s) set.add(s);
  return set;
}

function similarity(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchedTermsFor(doc) {
  const hit = [];
  for (const t of tokens) {
    if (t.kind === 'unigram') continue;
    if (hasTerm(doc._fields, t.term)) hit.push(t.term);
  }
  return [...new Set(hit)].sort((a, b) => b.length - a.length);
}

function makeSnippet(entry, matchedTerms) {
  const text = String(entry.text || '');
  const maxLen = 140;
  const lower = text.toLowerCase();
  const terms = [...new Set(matchedTerms.filter((t) => t && t.length >= 1))].sort((a, b) => b.length - a.length);
  const hits = [];
  for (const t of terms) {
    let pos = 0;
    while (pos < lower.length) {
      const i = lower.indexOf(t, pos);
      if (i === -1) break;
      hits.push({ pos: i, len: t.length });
      pos = i + Math.max(1, t.length);
      if (hits.length > 200) break;
    }
  }
  let start = 0;
  let end = text.length;
  if (text.length > maxLen) {
    let best = 0;
    let bestScore = -1;
    for (const h of hits.slice(0, 120)) {
      const st = Math.max(0, Math.min(text.length - maxLen, h.pos - 50));
      let sc = 0;
      for (const hh of hits) if (hh.pos >= st && hh.pos < st + maxLen) sc += hh.len;
      if (sc > bestScore) { bestScore = sc; best = st; }
    }
    start = best;
    end = Math.min(text.length, start + maxLen);
  }
  let snip = text.slice(start, end).trim();
  const hlTerms = terms.filter((t) => snip.toLowerCase().includes(t)).sort((a, b) => b.length - a.length);
  if (hlTerms.length) {
    const re = new RegExp(hlTerms.map(escapeRe).join('|'), 'gi');
    snip = snip.replace(re, (m) => `**${m}**`);
  }
  return `${start > 0 ? '…' : ''}${snip}${end < text.length ? '…' : ''}`;
}

const candidates = new Map();
const pool = [...bySeq.values()].filter((e) => inRange(e.day));

if (!rawTerms.length && (args.since || args.until || args.preferRecent)) {
  for (const e of pool) candidates.set(e, { e, score: 1, direct: 1, directRrf: 0, summaryRrf: 0, summary: null, snippet: makeSnippet(e, []) });
} else if (tokens.length) {
  const directRaw = scoreDocs(pool, tokens, primaryList);
  let directList = [...directRaw.entries()]
    .filter(([e]) => !args.all || allMatched(e, primaryList))
    .map(([e, score]) => ({ e, score }));
  directList.sort((a, b) => b.score - a.score || (a.e.seq > b.e.seq ? 1 : -1));
  const directRrf = new Map();
  directList.forEach((x, idx) => directRrf.set(x.e, 1 / (60 + idx + 1)));

  const segPool = segments.filter((s) => inRange(s.day));
  const segRaw = scoreDocs(segPool, tokens, primaryList);
  const segList = [...segRaw.entries()]
    .filter(([seg]) => !args.all || allMatched(seg, primaryList))
    .map(([seg, score]) => ({ seg, score }));
  segList.sort((a, b) => b.score - a.score || a.seg.day.localeCompare(b.seg.day));
  const summaryRrf = new Map();
  const summaryInfo = new Map();
  segList.forEach((x, idx) => {
    const add = 1 / (60 + idx + 1);
    const covered = [...x.seg.covered].map((seq) => bySeq.get(seq)).filter((e) => e && inRange(e.day));
    for (const e of covered) {
      if (args.all && !allMatched(e, primaryList)) continue;
      summaryRrf.set(e, (summaryRrf.get(e) || 0) + add);
      if (!summaryInfo.has(e)) summaryInfo.set(e, { day: x.seg.day, no: x.seg.no, score: x.score });
    }
  });

  const fusion = new Map();
  for (const [e, rawScore] of directRaw) {
    if (args.all && !allMatched(e, primaryList)) continue;
    const dRrf = directRrf.get(e) || 0;
    const sRrf = summaryRrf.get(e) || 0;
    if (!dRrf && !sRrf) continue;
    let score = (dRrf + 0.55 * sRrf) * 60;
    if (e._flags.length) score *= 0.35;
    if (args.preferRecent) score *= recencyBoost(e.day);
    fusion.set(e, { e, score, direct: rawScore, directRrf: dRrf, summaryRrf: sRrf, summary: summaryInfo.get(e) || null });
  }
  for (const [e, sRrf] of summaryRrf) {
    if (fusion.has(e)) continue;
    if (args.all && !allMatched(e, primaryList)) continue;
    let score = 0.55 * sRrf * 60;
    if (e._flags.length) score *= 0.35;
    if (args.preferRecent) score *= recencyBoost(e.day);
    fusion.set(e, { e, score, direct: 0, directRrf: 0, summaryRrf: sRrf, summary: summaryInfo.get(e) || null });
  }
  for (const [e, info] of fusion) candidates.set(e, info);
}

let ranked = [...candidates.values()].filter((x) => x.score > 0);
const top = ranked.length ? Math.max(...ranked.map((x) => x.score)) : 0;
if (candidates.size) {
  ranked = ranked
    .filter((x) => x.score >= top / 5)
    .sort((a, b) => {
      const recentMode = args.preferRecent || (!rawTerms.length && (args.since || args.until));
      if (recentMode && a.e.day !== b.e.day) return b.e.day.localeCompare(a.e.day) || b.score - a.score;
      if (recentMode && a.e.day === b.e.day) return Number(b.e.seq) - Number(a.e.seq);
      if (b.score !== a.score) return b.score - a.score;
      return a.e.seq > b.e.seq ? 1 : -1;
    });
}
const lexicalRanked = ranked.slice();

// ── 向量检索（本地 embedding；只在本会话已绑定且本库有索引时启用）──
let vectorInfo = { requested: !args.noVector, available: false, reason: args.noVector ? 'disabled' : 'no-query' };
let vecList = [];
if (!args.noVector) {
  const vq = cleanQueryTerms.filter(Boolean).join(' ').trim() || args.terms.join(' ').trim();
  if (vq) {
    try {
      const { vectorSearch } = await import('./embed-index.mjs');
      const vr = await vectorSearch(BANK, vq, {
        limit: Math.max(args.max * 4, 20),
        since: args.since,
        until: args.until,
        decayFor,
      });
      vectorInfo = {
        requested: true,
        available: vr.available,
        reason: vr.reason || null,
        model: vr.model || null,
        results: vr.results ? vr.results.length : 0,
        status: vr.status ? { current: vr.status.current, indexed: vr.status.indexed, needsRebuild: vr.status.needsRebuild } : null,
      };
      if (vr.available) {
        vecList = vr.results
          .map((r) => ({ e: bySeq.get(r.seq), score: r.score }))
          .filter((x) => x.e && inRange(x.e.day) && x.score > 0);
      }
    } catch (err) {
      vectorInfo = { requested: true, available: false, reason: 'error', error: String(err?.message || err) };
    }
  }
}

if (args.vectorOnly) {
  ranked = vecList.map((x, idx) => {
    const e = x.e;
    let score = x.score;
    if (e._flags.length) score *= 0.35;
    if (args.preferRecent) score *= recencyBoost(e.day);
    return {
      e, score, direct: 0, directRrf: 0, summaryRrf: 0, summary: null,
      lexicalRank: null, vectorRank: idx + 1, vectorScore: x.score,
    };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || (a.e.seq > b.e.seq ? 1 : -1));
} else if (vecList.length) {
  // 关键词 + 向量：候选并集保留两路排名，按 RRF 融合后交给 AI 重排/判断。
  const lexRank = new Map(lexicalRanked.map((x, i) => [x.e, { rank: i + 1, item: x }]));
  const vecRank = new Map(vecList.map((x, i) => [x.e, { rank: i + 1, score: x.score }]));
  const seen = new Set();
  const candidateSeqs = [];
  for (const x of lexicalRanked.slice(0, args.max * 2)) {
    if (!seen.has(x.e)) { seen.add(x.e); candidateSeqs.push(x.e); }
  }
  for (const x of vecList.slice(0, args.max * 2)) {
    if (!seen.has(x.e)) { seen.add(x.e); candidateSeqs.push(x.e); }
  }
  const merged = candidateSeqs.map((e) => {
    const li = lexRank.get(e);
    const vi = vecRank.get(e);
    const item = li ? { ...li.item } : {
      e, score: 0, direct: 0, directRrf: 0, summaryRrf: 0, summary: null,
    };
    let vScore = vi ? vi.score : 0;
    if (e._flags.length) vScore *= 0.35;
    if (args.preferRecent) vScore *= recencyBoost(e.day);
    const lR = li ? 1 / (60 + li.rank) : 0;
    const vR = vi ? 1 / (60 + vi.rank) : 0;
    item.lexicalRank = li ? li.rank : null;
    item.vectorRank = vi ? vi.rank : null;
    item.vectorScore = vScore;
    item.score = (lR + vR) * 60;
    return item;
  });
  ranked = merged.sort((a, b) => {
    const recentMode = args.preferRecent || (!rawTerms.length && (args.since || args.until));
    if (recentMode && a.e.day !== b.e.day) return b.e.day.localeCompare(a.e.day) || b.score - a.score;
    if (recentMode && a.e.day === b.e.day) return Number(b.e.seq) - Number(a.e.seq);
    if (b.score !== a.score) return b.score - a.score;
    return a.e.seq > b.e.seq ? 1 : -1;
  });
}

const picked = [];
const seenShingles = [];
let used = 0;
for (const item of ranked) {
  if (picked.length >= args.max) break;
  const matched = matchedTermsFor(item.e);
  const snippet = makeSnippet(item.e, matched);
  const sh = compactShingles(item.e.text);
  let dup = false;
  for (const prev of seenShingles) {
    if (similarity(sh, prev) >= 0.9) { dup = true; break; }
  }
  if (dup) continue;
  const display = args.full ? item.e.text : snippet;
  if (used + display.length > args.chars && picked.length > 0) continue;
  picked.push({ ...item, snippet, matched });
  seenShingles.push(sh);
  used += display.length;
}

if (args.chrono) picked.sort((a, b) => (a.e.seq > b.e.seq ? 1 : -1));

// ── 旧流水账（legacy/early.md）与可选旧日记 ────────────
const EARLY_NEW = join(BANK, 'legacy', 'early.md');
const EARLY_OLD = join(BANK, 'early.md');
const EARLY = existsSync(EARLY_NEW) ? EARLY_NEW : EARLY_OLD;
const legacyTerms = [...new Set([
  ...primaryList.map((t) => t.term),
  ...rawTerms.filter((s) => s.length >= 2),
])].filter((s) => s && !/\s/.test(s));

function searchEarly(kw) {
  if (!existsSync(EARLY) || !kw || !kw.length) return [];
  const out = [];
  for (const line of readFileSync(EARLY, 'utf8').split('\n')) {
    if (!/^\s*[-*]\s*20\d\d-/.test(line)) continue;
    const low = line.toLowerCase();
    const hit = kw.filter((k) => low.includes(k)).length;
    if (hit) out.push({ hit, line: line.replace(/^\s*[-*]\s*/, '').trim() });
  }
  return out.sort((a, b) => b.hit - a.hit).slice(0, 5);
}

const DIARIES = (process.env.MEMO_LEGACY_DIARIES || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => {
    const i = s.indexOf('=');
    return i > 0 ? { name: s.slice(0, i).trim(), file: s.slice(i + 1).trim() } : null;
  })
  .filter(Boolean);

function searchDiary(kw, max = 3) {
  if (!kw || !kw.length) return [];
  const out = [];
  for (const d of DIARIES) {
    if (!existsSync(d.file)) continue;
    let day = null;
    let title = '';
    let buf = [];
    const flush = () => {
      if (!day || !buf.length) return;
      const body = buf.join('\n');
      const low = body.toLowerCase();
      const hits = kw.filter((k) => low.includes(k)).length;
      if (!hits) return;
      let para = '';
      for (const p of body.split(/\n{2,}/)) {
        if (kw.some((k) => p.toLowerCase().includes(k))) { para = p.trim(); break; }
      }
      if (!para) para = body.trim();
      out.push({ hits, day, title, name: d.name, para: para.slice(0, 220) });
    };
    for (const line of readFileSync(d.file, 'utf8').split('\n')) {
      const m = line.match(/^## (\d{4}-\d{2}-\d{2})\s*[·:：]?\s*(.*)$/);
      if (m) { flush(); day = m[1]; title = (m[2] || '').trim(); buf = []; continue; }
      if (day) buf.push(line);
    }
    flush();
  }
  return out.sort((a, b) => b.hits - a.hits).slice(0, max);
}

const early = searchEarly(legacyTerms);
const diary = searchDiary(legacyTerms, 2);

if (args.json) {
  const results = picked.map((item, idx) => {
    const e = item.e;
    return {
      rank: idx + 1,
      seq: e.seq,
      day: e.day,
      time: e.time,
      who: e.who,
      text: e.text,
      snippet: item.snippet,
      matches: item.matched,
      score: Math.round(item.score * 1000) / 1000,
      direct: Math.round(item.direct * 1000) / 1000,
      directRrf: Math.round(item.directRrf * 10000) / 10000,
      summaryRrf: Math.round(item.summaryRrf * 10000) / 10000,
      lexicalRank: item.lexicalRank ?? null,
      vectorRank: item.vectorRank ?? null,
      vectorScore: item.vectorScore != null ? Math.round(item.vectorScore * 10000) / 10000 : null,
      summary: item.summary ? { day: item.summary.day, segment: item.summary.no, score: Math.round(item.summary.score * 1000) / 1000 } : null,
      flags: e._flags,
      stale: e._flags.length > 0,
      again: (againOf.get(e.seq) || []).map((a) => ({ seq: a.seq, day: a.day, time: a.time, text: a.text })),
    };
  });
  console.log(JSON.stringify({
    ok: true,
    query: args.terms,
    terms: primaryList.map((t) => t.term),
    expanded: expansions.map((t) => t.term),
    phrases: split.phrases,
    relative: relativeInfo,
    options: {
      max: args.max,
      chars: args.chars,
      since: args.since,
      until: args.until,
      halfLife: args.halfLife,
      all: args.all,
      full: args.full,
      chrono: args.chrono,
      preferRecent: args.preferRecent,
      noVector: args.noVector,
      vectorOnly: args.vectorOnly,
    },
    vector: vectorInfo,
    results,
    early,
    diary,
  }));
  process.exit(0);
}

if (!picked.length) {
  if (early.length) {
    console.log('原文里没找到，但 11-24 以前的流水账里有：');
    for (const e of early) console.log(`  - ${e.line}`);
    console.log('');
    console.log('（这些只有「那天干了什么」，没有原话和当时的想法。）');
    console.log('');
  }
  if (diary.length) printDiary(diary);
  if (early.length || diary.length) process.exit(0);
  console.log('没找到相关的事。');
  process.exit(0);
}

console.log(`找到 ${picked.length} 条，共约 ${used} 字（${args.full ? '原文整条' : '摘录+高亮，--full 看整条'}）`);
if (args.explain) {
  console.log(`查询词：${primaryList.map((t) => t.term).join(' | ') || '（只按时间）'}`);
  if (expansions.length) console.log(`同义扩展：${expansions.map((t) => t.term).join(' | ')}`);
  if (split.phrases.length) console.log(`短语：${split.phrases.join(' | ')}`);
  if (relativeInfo) console.log(`相对时间：${relativeInfo.labels.join('、')}${relativeInfo.since ? ` since=${relativeInfo.since}` : ''}${relativeInfo.until ? ` until=${relativeInfo.until}` : ''}${relativeInfo.preferRecent ? ' 偏向最近的' : ''}`);
  console.log(`排序：BM25 + 同义扩展 + 短语/邻近 + RRF + 覆盖度 + 半衰期 ${args.halfLife || '关闭'} 天`);
  if (!args.noVector) {
    if (vectorInfo.available) console.log(`向量：${vectorInfo.model || '本地索引'}（${vectorInfo.results} 条候选${args.vectorOnly ? '，仅向量' : '，与关键词两路融合'}）`);
    else console.log(`向量：未启用（${vectorInfo.reason || '不可用'}；运行 node memo.mjs embed --build 建立索引）`);
  }
  console.log('');
} else {
  console.log('');
}

picked.forEach((item, idx) => {
  const e = item.e;
  const bits = [`score=${item.score.toFixed(3)}`];
  if (args.explain) {
    bits.push(`direct=${item.direct.toFixed(3)}`);
    bits.push(`rrf=${item.directRrf.toFixed(4)}+${item.summaryRrf.toFixed(4)}`);
    if (item.lexicalRank != null) bits.push(`lex=${item.lexicalRank}`);
    if (item.vectorRank != null) bits.push(`vec=${item.vectorRank}`);
    if (item.vectorScore != null) bits.push(`vecScore=${item.vectorScore.toFixed(3)}`);
    if (item.summary) bits.push(`summary=${item.summary.day}#${item.summary.no}`);
  }
  console.log(`#${idx + 1} [${e.seq}] ${e.day} ${e.time} ${e.who}  （${bits.join(' ')}）`);
  if (e._flags.length) console.log(`  ⚠ 标记：${e._flags.map((f) => `${f.type}：${f.note || '（无说明）'}`).join('；')}`);
  console.log(args.full ? e.text : item.snippet);
  if (item.summary) console.log(`（记忆条命中：${item.summary.day} · 段 ${item.summary.no}）`);
  console.log('');
  for (const a of againOf.get(e.seq) || []) {
    console.log(`   ↳ [${a.seq}] ${a.day} 再想`);
    console.log(a.text.split('\n').map((l) => '   ' + l).join('\n'));
    console.log('');
  }
});

if (early.length) {
  console.log('──── 11-24 以前（流水账，只有干了什么）────');
  for (const e of early.slice(0, 3)) console.log(`  - ${e.line}`);
  console.log('');
}
if (diary.length) printDiary(diary);

function printDiary(list) {
  if (!list.length) return;
  console.log('──── 那时候的日记（当晚写的，不是原话）────');
  for (const d of list) {
    console.log(`  ${d.day}${d.title ? ' · ' + d.title : ''}（${d.name}）`);
    console.log('    ' + d.para.split('\n').join('\n    '));
    console.log('');
  }
}
