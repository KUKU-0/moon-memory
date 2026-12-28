// 记忆库的本地向量索引（派生数据，可随时重建）。
// 目录：banks/<库>/index/meta.json + vectors.bin
import {
  existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, statSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  EMBED_MODEL, EMBED_DTYPE, EMBED_DIM, INDEX_VERSION,
  embeddingText, embedTexts, embedOne, cosine,
} from './embed-lib.mjs';

export function indexDir(bankDir) {
  return join(bankDir, 'index');
}

function parseEntries(doc) {
  const entries = [];
  let day = null;
  let cur = null;
  for (const line of String(doc || '').split(/\r?\n/)) {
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

/** 当前库的条目（不含独立的「再想」条；再想文字并入目标条目） */
export function currentEntries(bankDir) {
  const file = join(bankDir, 'raw.md');
  if (!existsSync(file)) return [];
  const all = parseEntries(readFileSync(file, 'utf8'));
  const again = new Map();
  for (const e of all) {
    const m = e.text.match(/^再想 \[(\d+)\]/);
    if (m) {
      if (!again.has(m[1])) again.set(m[1], []);
      again.get(m[1]).push(e.text);
    }
  }
  return all
    .filter((e) => !/^再想 \[/.test(e.text))
    .map((e) => {
      const merged = [e.text, ...(again.get(e.seq) || [])].join('\n');
      const obj = { ...e, text: merged };
      return { ...obj, embedText: embeddingText(obj), hash: sha1(obj.seq + '\n' + embeddingText(obj)) };
    });
}

function sha1(s) {
  return createHash('sha1').update(String(s)).digest('hex');
}

export function readIndex(bankDir) {
  const dir = indexDir(bankDir);
  const metaPath = join(dir, 'meta.json');
  const binPath = join(dir, 'vectors.bin');
  if (!existsSync(metaPath) || !existsSync(binPath)) return null;
  try {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    const raw = readFileSync(binPath);
    if (meta.dim !== EMBED_DIM || meta.entries.length * meta.dim * 4 !== raw.length) return null;
    const f32 = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
    return { meta, raw, f32 };
  } catch {
    return null;
  }
}

function vectorsFor(meta, f32, idx) {
  const dim = meta.dim;
  return f32.subarray(idx * dim, (idx + 1) * dim);
}

export function indexStatus(bankDir) {
  const entries = currentEntries(bankDir);
  const idx = readIndex(bankDir);
  const dir = indexDir(bankDir);
  if (!idx) {
    return {
      exists: false,
      model: EMBED_MODEL,
      dtype: EMBED_DTYPE,
      dim: EMBED_DIM,
      current: entries.length,
      indexed: 0,
      missing: entries.length,
      changed: 0,
      stale: entries.length,
      builtAt: null,
      bytes: 0,
      dir,
      compatible: false,
    };
  }
  const meta = idx.meta;
  const map = new Map();
  for (const m of meta.entries || []) map.set(m.seq, m);
  let indexed = 0;
  let changed = 0;
  let missing = 0;
  for (const e of entries) {
    const m = map.get(e.seq);
    if (!m) { missing += 1; continue; }
    indexed += 1;
    if (m.hash !== e.hash) changed += 1;
  }
  const currentSeqs = new Set(entries.map((e) => e.seq));
  const stale = (meta.entries || []).filter((m) => !currentSeqs.has(m.seq)).length;
  const compatible = meta.version === INDEX_VERSION && meta.model === EMBED_MODEL && meta.dtype === EMBED_DTYPE && meta.dim === EMBED_DIM;
  return {
    exists: true,
    model: meta.model,
    dtype: meta.dtype,
    dim: meta.dim,
    current: entries.length,
    indexed,
    missing,
    changed,
    stale,
    builtAt: meta.builtAt || null,
    bytes: statSync(join(dir, 'vectors.bin')).size,
    dir,
    compatible,
    needsRebuild: !compatible || missing > 0 || changed > 0 || stale > 0,
  };
}

/**
 * 建立或增量更新索引。可注入 embed 函数（测试/tooling），默认用 embedTexts。
 */
export async function buildIndex(bankDir, opts = {}) {
  const entries = currentEntries(bankDir);
  const dir = indexDir(bankDir);
  mkdirSync(dir, { recursive: true });
  const old = opts.force ? null : readIndex(bankDir);
  const canReuse = old && old.meta.version === INDEX_VERSION && old.meta.model === EMBED_MODEL && old.meta.dtype === EMBED_DTYPE && old.meta.dim === EMBED_DIM;
  const oldMap = new Map();
  if (canReuse) {
    old.meta.entries.forEach((m, i) => oldMap.set(m.seq, { hash: m.hash, vec: vectorsFor(old.meta, old.f32, i) }));
  }
  const vectors = new Array(entries.length);
  const todoIndexes = [];
  const todoTexts = [];
  let reused = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const prev = oldMap.get(e.seq);
    if (prev && prev.hash === e.hash) {
      vectors[i] = prev.vec;
      reused += 1;
    } else {
      todoIndexes.push(i);
      todoTexts.push(e.embedText);
    }
  }
  const embed = opts.embed || embedTexts;
  let fresh = [];
  if (todoTexts.length) {
    fresh = await embed(todoTexts, { batchSize: opts.batchSize || 16, onProgress: opts.onProgress });
  }
  if (!Array.isArray(fresh) || (todoTexts.length && fresh.length !== todoTexts.length)) {
    throw new Error('embedding 返回数量不对');
  }
  todoIndexes.forEach((idx, k) => { vectors[idx] = fresh[k]; });
  for (let i = 0; i < vectors.length; i++) {
    if (!vectors[i]) throw new Error(`缺少第 ${i + 1} 条向量`);
    if (vectors[i].length !== EMBED_DIM) throw new Error(`向量维度不对：${vectors[i].length}`);
  }
  const meta = {
    version: INDEX_VERSION,
    model: EMBED_MODEL,
    dtype: EMBED_DTYPE,
    dim: EMBED_DIM,
    builtAt: new Date().toISOString(),
    count: entries.length,
    entries: entries.map((e) => ({ seq: e.seq, day: e.day, time: e.time, who: e.who, hash: e.hash })),
  };
  const total = entries.length * EMBED_DIM;
  const f32 = new Float32Array(total);
  for (let i = 0; i < entries.length; i++) f32.set(vectors[i], i * EMBED_DIM);
  const metaPath = join(dir, 'meta.json');
  const binPath = join(dir, 'vectors.bin');
  writeFileSync(`${metaPath}.tmp`, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  writeFileSync(`${binPath}.tmp`, Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength));
  renameSync(`${metaPath}.tmp`, metaPath);
  renameSync(`${binPath}.tmp`, binPath);
  return { total: entries.length, reused, embedded: todoTexts.length, dir, meta };
}

/**
 * 确保索引跟上原文：写入/导入后自动调用，也可在检索前兜底调用。
 * 默认只在已有索引时自动更新（create:true 时首建索引）；模型不可用时返回错误，不阻断记忆写入。
 */
export async function ensureIndexFresh(bankDir, opts = {}) {
  const status0 = indexStatus(bankDir);
  if (opts.skip || process.env.MEMO_AUTO_EMBED === '0') {
    return { updated: false, skipped: 'disabled', status: status0 };
  }
  if (!status0.exists && opts.create === false) {
    return { updated: false, skipped: 'no-index', status: status0 };
  }
  if (status0.exists && !status0.needsRebuild) {
    return { updated: false, fresh: true, status: status0 };
  }
  if (!status0.current) {
    return { updated: false, empty: true, status: status0 };
  }
  try {
    const res = await buildIndex(bankDir, {
      embed: opts.embed,
      batchSize: opts.batchSize,
      onProgress: opts.onProgress,
      force: opts.force || !status0.compatible,
    });
    return { updated: true, ...res, status: indexStatus(bankDir) };
  } catch (err) {
    return { updated: false, error: String(err?.message || err), status: status0 };
  }
}

/**
 * 语义检索：返回按相似度排的 {seq, day, time, who, score}。
 */
export async function vectorSearch(bankDir, query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { available: false, reason: 'empty-query', results: [] };
  let status = indexStatus(bankDir);
  if (!opts.noAutoUpdate && process.env.MEMO_AUTO_EMBED !== '0') {
    if (!status.exists || status.needsRebuild) {
      const auto = await ensureIndexFresh(bankDir, {
        embed: opts.embed,
        batchSize: opts.batchSize,
        onProgress: opts.onProgress,
      });
      status = auto.status || indexStatus(bankDir);
    }
  }
  if (!status.exists) return { available: false, reason: 'no-index', results: [], status };
  if (!status.compatible) return { available: false, reason: 'model-mismatch', results: [], status };
  if (status.needsRebuild) return { available: false, reason: 'stale-index', results: [], status };
  const idx = readIndex(bankDir);
  const entries = currentEntries(bankDir);
  const bySeq = new Map(entries.map((e) => [e.seq, e]));
  let qv;
  try {
    const embedQuery = opts.embedQuery || embedOne;
    qv = await embedQuery(q);
  } catch (err) {
    return { available: false, reason: 'embed-error', error: String(err?.message || err), results: [], status };
  }
  const results = [];
  for (let i = 0; i < idx.meta.entries.length; i++) {
    const m = idx.meta.entries[i];
    const e = bySeq.get(m.seq);
    if (!e) continue;
    if (opts.since && e.day && e.day < opts.since) continue;
    if (opts.until && e.day && e.day > opts.until) continue;
    let score = cosine(qv, vectorsFor(idx.meta, idx.f32, i));
    if (opts.decayFor) score *= opts.decayFor(e.day);
    results.push({ seq: m.seq, day: e.day, time: e.time, who: e.who, score });
  }
  results.sort((a, b) => b.score - a.score || (a.seq > b.seq ? 1 : -1));
  const limit = Math.max(1, Number(opts.limit) || 30);
  return {
    available: true,
    model: idx.meta.model,
    dtype: idx.meta.dtype,
    count: results.length,
    results: results.slice(0, limit),
    status,
  };
}
