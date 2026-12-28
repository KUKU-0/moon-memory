// 导入批次公共工具：备份快照、哈希、导入登记表。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export function userMemoryRoot() {
  const f = path.join(os.homedir(), '.memo', 'config.json');
  try {
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    return typeof cfg.memoryRoot === 'string' ? cfg.memoryRoot : '';
  } catch {
    return '';
  }
}

export function memoryRoot() {
  const cwdMemo = path.join(process.cwd(), '.memo');
  return process.env.MEMO_HOME
    ? process.env.MEMO_HOME
    : fs.existsSync(cwdMemo)
      ? cwdMemo
      : userMemoryRoot() || path.join(os.homedir(), '.memo');
}

/** 参与「当前库是否仍等于导入后状态」判定的受管文件。 */
export const TRACKED_FILES = ['raw.md', 'memory.md', 'where.md', 'meta/.imported.json'];

export function readImports(bankDir) {
  const file = path.join(bankDir, 'meta', 'imports.json');
  try {
    const box = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (box && typeof box === 'object' && box.batches && typeof box.batches === 'object') return box;
    if (box && typeof box === 'object') return { version: 1, batches: box };
  } catch {
    // 忽略
  }
  return { version: 1, batches: {} };
}

export function writeImports(bankDir, box) {
  fs.mkdirSync(path.join(bankDir, 'meta'), { recursive: true });
  fs.writeFileSync(path.join(bankDir, 'meta', 'imports.json'), `${JSON.stringify(box, null, 2)}\n`, 'utf8');
}

export function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function hashTracked(bankDir) {
  const out = {};
  for (const name of TRACKED_FILES) {
    const p = path.join(bankDir, name);
    out[name] = fs.existsSync(p) ? sha256(fs.readFileSync(p)) : null;
  }
  return out;
}

export function sameHashes(a, b) {
  if (!a || !b) return false;
  return TRACKED_FILES.every((name) => (a[name] || null) === (b[name] || null));
}

/** 导入/撤回前的完整库快照，永久留档，不自动清理。 */
function copyTree(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, ent.name);
    const to = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(from, to);
    else if (ent.isFile()) fs.copyFileSync(from, to);
  }
}

export function createSnapshot(bankDir, info = {}) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const tag = String(info.batchId || info.reason || 'snapshot').replace(/[^\w.-]/g, '_');
  const dir = path.join(bankDir, 'backups', String(info.kind || 'imports'), `${stamp}-${tag}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const ent of fs.readdirSync(bankDir, { withFileTypes: true })) {
    if (!ent.isFile()) continue;
    fs.copyFileSync(path.join(bankDir, ent.name), path.join(dir, ent.name));
  }
  for (const sub of ['meta', 'state', 'logs']) copyTree(path.join(bankDir, sub), path.join(dir, sub));
  const manifest = {
    at: new Date().toISOString(),
    ...info,
    files: TRACKED_FILES,
    hashes: hashTracked(bankDir),
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { dir, manifest };
}

/** 直接恢复：把快照里的受管文件覆盖回当前库（不碰 imports.json，由调用方登记状态）。 */
export function restoreSnapshotFiles(snapDir, bankDir) {
  if (!snapDir || !fs.existsSync(snapDir)) return false;
  for (const name of TRACKED_FILES) {
    const from = path.join(snapDir, name);
    const to = path.join(bankDir, name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.existsSync(from)) fs.copyFileSync(from, to);
    else if (fs.existsSync(to)) fs.rmSync(to, { force: true });
  }
  return true;
}

export function makeBatchId() {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 6);
  return `imp-${stamp}-${rand}`;
}
