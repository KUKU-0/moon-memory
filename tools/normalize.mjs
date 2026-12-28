#!/usr/bin/env node
// 把一个或全部记忆库整理成规范目录结构（只移动/补齐配套文件，不改核心内容）。
//
//   node tools/normalize.mjs [--bank 库名] [--json]
//
// 根目录只留：raw.md / memory.md / where.md
// 其余旧版散落文件收进：
//   meta/ .imported.json、imports.json
//   logs/ check.log、autosave.log
//   state/ autosave.json、where.prev.md
//   backups/legacy/ 旧的 *.bak-* 备份
//   legacy/ early.md
import fs from 'node:fs';
import path from 'node:path';
import { memoryRoot } from './importlib.mjs';
import { ensureBankLayout } from './bank-layout.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d);
const json = has('--json');
const only = String(val('--bank', '')).trim();
const root = memoryRoot();
const banksDir = path.join(root, 'banks');

if (!fs.existsSync(banksDir)) {
  console.error(`没有找到记忆库目录：${banksDir}`);
  process.exit(1);
}

const names = fs.readdirSync(banksDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .filter((n) => !only || n === only)
  .sort();

const MOVE_MAP = [
  ['.imported.json', 'meta/.imported.json', 'json-merge'],
  ['imports.json', 'meta/imports.json', 'json-imports-merge'],
  ['check.log', 'logs/check.log', 'append'],
  ['autosave.log', 'logs/autosave.log', 'append'],
  ['autosave.json', 'state/autosave.json', 'keep-target'],
  ['where.prev.md', 'state/where.prev.md', 'keep-target'],
  ['early.md', 'legacy/early.md', 'keep-target'],
];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function moveOne(bankDir, from, to, mode) {
  const src = path.join(bankDir, from);
  const dst = path.join(bankDir, to);
  if (!fs.existsSync(src)) return { moved: false };
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  if (!fs.existsSync(dst)) {
    fs.renameSync(src, dst);
    return { moved: true, from, to };
  }
  if (mode === 'append') {
    const a = fs.readFileSync(dst, 'utf8');
    const b = fs.readFileSync(src, 'utf8');
    fs.writeFileSync(dst, a.endsWith('\n') || !a ? a + b : `${a}\n${b}`, 'utf8');
    fs.rmSync(src, { force: true });
    return { moved: true, merged: true, from, to };
  }
  if (mode === 'json-merge' || mode === 'json-imports-merge') {
    const a = readJson(dst);
    const b = readJson(src);
    if (a && b) {
      if (mode === 'json-imports-merge') {
        a.batches = { ...(b.batches || {}), ...(a.batches || {}) };
        a.version = a.version || b.version || 1;
      } else {
        Object.assign(a, b, a);
      }
      fs.writeFileSync(dst, `${JSON.stringify(a, null, 2)}\n`, 'utf8');
      fs.rmSync(src, { force: true });
      return { moved: true, merged: true, from, to };
    }
  }
  // 冲突且无法合并：把旧文件放到 backups/legacy/，不丢任何内容。
  const safe = path.join(bankDir, 'backups', 'legacy', `conflict-${Date.now()}-${path.basename(src)}`);
  fs.mkdirSync(path.dirname(safe), { recursive: true });
  fs.renameSync(src, safe);
  return { moved: true, conflictTo: path.relative(bankDir, safe).replace(/\\/g, '/'), from };
}

const results = [];
for (const name of names) {
  const bankDir = path.join(banksDir, name);
  const changes = [];
  for (const [from, to, mode] of MOVE_MAP) {
    const r = moveOne(bankDir, from, to, mode);
    if (r.moved) changes.push(r);
  }
  for (const ent of fs.readdirSync(bankDir, { withFileTypes: true })) {
    if (!ent.isFile() || !ent.name.includes('.bak')) continue;
    const src = path.join(bankDir, ent.name);
    const dst = path.join(bankDir, 'backups', 'legacy', ent.name);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    let target = dst;
    if (fs.existsSync(target)) target = `${dst}-${Date.now()}`;
    fs.renameSync(src, target);
    changes.push({ moved: true, from: ent.name, to: path.relative(bankDir, target).replace(/\\/g, '/') });
  }
  ensureBankLayout(bankDir);
  results.push({ bank: name, changes });
}

if (json) {
  console.log(JSON.stringify({ ok: true, root, banks: results }));
} else {
  console.log(`规范化完成：${root}`);
  for (const r of results) {
    console.log(`  「${r.bank}」${r.changes.length ? `移动/合并 ${r.changes.length} 项` : '已经是规范结构'}`);
    for (const c of r.changes) {
      if (c.conflictTo) console.log(`    ! ${c.from} 冲突，已放到 ${c.conflictTo}`);
      else console.log(`    ${c.from} → ${c.to}`);
    }
  }
}
