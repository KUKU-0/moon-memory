// DSH 会话存储的适配层。
//
// 为什么要有这一层：插件要用两样 DSH 内部的东西——
//   ① ~/.dsh/sessions/**/session.v4.jsonl.zstd   会话原话（autosave 靠它兜底）
//   ② ~/.dsh/storages/session_projcache/sessions/*.json   会话标题 / 工作目录（面板列表）
// 这两样都不是公开接口，DSH 一升级就可能变。所以：
//   - 全部集中在这一个文件里，别处不许直接拼路径、直接猜字段
//   - 全部带探测：找不到 / 认不出 → 返回 ok:false，上层降级，不报错崩溃
//   - `memo doctor` 把探测结果原样打给用户看
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { zstdText } from '../zstd-log.mjs';

const ZSTD_MAGIC = 0xfd2fb528;

function configuredDshHome() {
  try {
    const file = join(homedir(), '.memo', 'config.json');
    const cfg = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return typeof cfg?.dshHome === 'string' ? cfg.dshHome.trim() : '';
  } catch {
    return '';
  }
}

export function findDshHome() {
  const candidates = [
    process.env.MEMO_DSH_HOME,
    process.env.DSH_HOME,
    configuredDshHome(),
    join(homedir(), '.dsh'),
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  return '';
}

/** 会话日志目录（可能有多层）。返回第一个存在的。 */
export function findSessionsDir(dshHome = findDshHome()) {
  if (process.env.MEMO_SESSIONS_DIR && existsSync(process.env.MEMO_SESSIONS_DIR)) return process.env.MEMO_SESSIONS_DIR;
  if (!dshHome) return '';
  const candidates = [join(dshHome, 'sessions'), join(dshHome, 'storages', 'sessions')];
  for (const c of candidates) if (existsSync(c)) return c;
  return '';
}

/** 会话标题/工作目录的缓存目录。 */
export function findProjectCacheDir(dshHome = findDshHome()) {
  if (process.env.MEMO_PROJECT_CACHE_DIR && existsSync(process.env.MEMO_PROJECT_CACHE_DIR)) return process.env.MEMO_PROJECT_CACHE_DIR;
  if (!dshHome) return '';
  const candidates = [
    join(dshHome, 'storages', 'session_projcache', 'sessions'),
    join(dshHome, 'storages', 'session_projcache'),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return '';
}

/** 当前会话身份：非 DSH 环境可用 MEMO_SESSION_ID，DSH 环境兼容 DSH_SESSION_ID。 */
export function currentSessionId() {
  return process.env.MEMO_SESSION_ID || process.env.DSH_SESSION_ID || '';
}

/** 日志是不是 zstd 压缩的（看前 4 字节魔数）。 */
export function isZstd(file) {
  try {
    const fd = readFileSync(file, { encoding: null, flag: 'r' }).subarray(0, 4);
    if (fd.length < 4) return false;
    return fd.readUInt32LE(0) === ZSTD_MAGIC;
  } catch {
    return false;
  }
}

/** 读日志：自动识别 zstd / 纯文本，逐行 JSON。解析不了的行跳过。 */
export function readEvents(file) {
  let text;
  try {
    const raw = readFileSync(file);
    text = isZstd(file) ? zstdText(raw) : raw.toString('utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* 半行、坏行：跳过，不中断 */
    }
  }
  return out;
}

function textsOf(parts) {
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && (p.type === 'text' || typeof p.text === 'string') && typeof p.text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
}

/**
 * 从事件里抽「他说的话 / 它说的话」。
 * 字段路径按常见几种依次试，全都不中就返回空——不猜、不抛错。
 */
export function extractTurns(events) {
  const turns = [];
  for (const e of events) {
    const type = String(e?.type ?? '');
    const data = e?.data ?? {};
    if (type === 'user/message') {
      const text = textsOf(data.content) || textsOf(data.message?.content);
      if (text) turns.push({ who: 'user', at: e.time ?? data.time ?? null, text });
    } else if (type === 'assistant/message') {
      const text = textsOf(data.message?.content) || textsOf(data.content);
      if (text) turns.push({ who: 'assistant', at: e.time ?? data.time ?? null, text });
    }
  }
  return turns;
}

/** 会话标题 / 工作目录（读 projcache；读不到就返回空）。 */
export function readSessionMeta(dshHome = findDshHome()) {
  const dir = findProjectCacheDir(dshHome);
  if (!dir) return [];
  const out = [];
  let names = [];
  try {
    names = readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  for (const name of names) {
    try {
      const rec = JSON.parse(readFileSync(join(dir, name), 'utf8').replace(/^\uFEFF/, ''));
      out.push({
        id: name.replace(/\.json$/, ''),
        title: rec?.rows?.title?.val ?? rec?.title ?? '',
        cwd: rec?.identity?.cwd ?? rec?.cwd ?? '',
        mtime: rec?.updatedAt ?? rec?.mtime ?? 0,
      });
    } catch {
      /* 坏一条不影响别的 */
    }
  }
  return out;
}

/** 会话日志文件（递归找，按修改时间倒序）。 */
export function listSessionLogs(dshHome = findDshHome()) {
  const dir = findSessionsDir(dshHome);
  if (!dir) return [];
  const out = [];
  const walk = (d, depth) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const en of entries) {
      const p = join(d, en.name);
      if (en.isDirectory()) walk(p, depth + 1);
      else if (en.name === 'session.v4.jsonl.zstd' || en.name === 'session.jsonl' || en.name === 'session.jsonl.zstd') {
        try {
          const st = statSync(p);
          out.push({ id: basename(dirname(p)), path: p, bytes: st.size, mtime: st.mtimeMs });
        } catch {
          /* 跳过 */
        }
      }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => b.mtime - a.mtime);
}

/** 一句话结论：这台上能不能用、用到什么程度。 */
export function detect() {
  const dshHome = findDshHome();
  if (!dshHome) {
    return {
      ok: false,
      level: 'no-dsh',
      dshHome,
      message: '没找到 DSH 数据目录（可用 MEMO_DSH_HOME / DSH_HOME 指定，或使用 ~/.dsh）。记忆本身不受影响：原文/记忆条/位置卡都是普通文件，命令行照常能用。',
    };
  }
  const logs = listSessionLogs(dshHome);
  const meta = readSessionMeta(dshHome);
  if (!logs.length) {
    return {
      ok: false,
      level: 'no-logs',
      dshHome,
      message: `找到了 ${dshHome}，但里面没有认识的会话日志。DSH 可能换了存储位置或格式（可用 MEMO_SESSIONS_DIR 指定）。`,
      sessions: 0,
      metas: meta.length,
    };
  }
  const sample = logs[0];
  const events = readEvents(sample.path);
  const turns = extractTurns(events);
  if (!turns.length) {
    return {
      ok: false,
      level: 'unknown-format',
      dshHome,
      message: `会话日志读到了（${events.length} 条事件），但里面没有认识的消息结构。DSH 可能改了字段名。`,
      sessions: logs.length,
      metas: meta.length,
      sample: sample.id,
    };
  }
  return {
    ok: true,
    level: 'ok',
    dshHome,
    message: '会话存储认得出。',
    sessions: logs.length,
    metas: meta.length,
    sample: sample.id,
    sampledTurns: turns.length,
    zstd: isZstd(sample.path),
  };
}
