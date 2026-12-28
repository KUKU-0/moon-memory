// 本地 embedding（bge-base-zh-v1.5 的量化 ONNX 版）。
// 模型只在本机缓存一份，按需加载；不绑定任何会话时不会调用这里。
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EMBED_MODEL = process.env.MEMO_EMBED_MODEL || 'Xenova/bge-base-zh-v1.5';
export const EMBED_DTYPE = process.env.MEMO_EMBED_DTYPE || 'q8';
export const EMBED_DIM = 768;
export const EMBED_MAX_CHARS = Number(process.env.MEMO_EMBED_MAX_CHARS || 1000);
export const INDEX_VERSION = 1;

export function modelCacheDir() {
  return process.env.MEMO_MODEL_DIR || join(homedir(), '.memo', 'models');
}

export function modelEndpoint() {
  return process.env.MEMO_HF_ENDPOINT || process.env.HF_ENDPOINT || 'https://hf-mirror.com/';
}

// 插件包内可能自带模型（<包目录>/models/Xenova/bge-base-zh-v1.5）。
// 有的话优先用它离线加载，不用下载、不用翻墙。找不到再回退到 modelCacheDir() 的按需下载。
export function bundledModelDir() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'models');
  const target = join(dir, ...EMBED_MODEL.split('/'));
  return existsSync(target) ? dir : null;
}

let extractorPromise = null;

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const mod = await import('@huggingface/transformers');
      const env = mod.env;
      const bundled = bundledModelDir();
      if (bundled) {
        // 插件自带模型：完全离线加载，不联网。
        env.localModelPath = bundled;
        env.allowRemoteModels = false;
        env.allowLocalModels = true;
      } else {
        // 没有内置模型：回退到按需下载到本地缓存。
        env.cacheDir = modelCacheDir();
        env.remoteHost = modelEndpoint();
        env.allowRemoteModels = true;
        env.allowLocalModels = true;
      }
      env.useBrowserCache = false;
      return mod.pipeline('feature-extraction', EMBED_MODEL, { dtype: EMBED_DTYPE });
    })().catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

export function embeddingText(entry) {
  const who = entry.who || '';
  const body = String(entry.text || '').replace(/\s+\S+\s+@\d{4}-\d{2}-\d{2}/g, '');
  const s = `${who}\n${body}`.trim();
  return s.length > EMBED_MAX_CHARS ? s.slice(0, EMBED_MAX_CHARS) : s;
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (!na || !nb) return 0;
  return dot / Math.sqrt(na * nb);
}

function toRows(out, count) {
  const rows = [];
  if (Array.isArray(out)) {
    for (const row of out) rows.push(Float32Array.from(row));
    return rows;
  }
  const dims = out.dims || [];
  const data = out.data;
  if (!data) throw new Error('embedding 输出格式不认识');
  const dim = dims[dims.length - 1] || EMBED_DIM;
  for (let i = 0; i < count; i++) {
    const row = new Float32Array(dim);
    for (let j = 0; j < dim; j++) row[j] = data[i * dim + j];
    rows.push(row);
  }
  return rows;
}

/**
 * 批量把文本变成归一化向量。
 * @param {string[]} texts
 * @param {{batchSize?: number, onProgress?: (done: number, total: number) => void}} opts
 */
export async function embedTexts(texts, opts = {}) {
  const input = (texts || []).map((t) => String(t ?? ''));
  if (!input.length) return [];
  const extractor = await getExtractor();
  const batchSize = Math.max(1, Number(opts.batchSize) || 16);
  const rows = [];
  for (let i = 0; i < input.length; i += batchSize) {
    const batch = input.slice(i, i + batchSize);
    const out = await extractor(batch, { pooling: 'mean', normalize: true });
    rows.push(...toRows(out, batch.length));
    if (opts.onProgress) opts.onProgress(Math.min(input.length, i + batch.length), input.length);
  }
  return rows;
}

export async function embedOne(text) {
  const [v] = await embedTexts([text], { batchSize: 1 });
  return v;
}

export function modelFileHint() {
  const dir = join(modelCacheDir(), ...EMBED_MODEL.split('/'));
  return existsSync(dir) ? dir : null;
}
