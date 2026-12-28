// 删除一个记忆库：先完整备份到 <记忆库根>/backups/deleted/，再删目录并从 banks.json 解绑。
// 备份成功前绝不删除；备份是完整的库目录（原文/记忆条/where/meta/logs/state/backups 等原样保留）。
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, statSync, lstatSync, readdirSync, copyFileSync, utimesSync, readlinkSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';

// 逐项递归复制：保留符号链接和文件时间戳，且避开 cpSync 在 Windows 中文路径上的原生段错误。
function copyTree(src, dst) {
  const st = lstatSync(src);
  if (st.isSymbolicLink()) {
    mkdirSync(dirname(dst), { recursive: true });
    symlinkSync(readlinkSync(src), dst);
    return;
  }
  if (st.isDirectory()) {
    mkdirSync(dst, { recursive: true });
    for (const name of readdirSync(src)) copyTree(join(src, name), join(dst, name));
    return;
  }
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  // 保留原文件的访问/修改时间戳，让备份可审计。
  try { utimesSync(dst, st.atime, st.mtime); } catch {}
}

function safeBankName(raw) {
  const name = String(raw || '').trim();
  if (!name || name === '.' || name === '..' || /[\\/:*?"<>|]/.test(name)) return '';
  return name;
}

export function deleteBank(root, rawName) {
  const name = safeBankName(rawName);
  if (!name) return { ok: false, error: '库名不合法' };

  const banksDir = join(root, 'banks');
  const bankDir = join(banksDir, name);
  if (!existsSync(bankDir) || !statSync(bankDir).isDirectory()) {
    return { ok: false, error: `没有这个记忆库：${name}` };
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const backupRoot = join(root, 'backups', 'deleted');
  mkdirSync(backupRoot, { recursive: true });
  let backupDir = join(backupRoot, `${stamp}-${name}`);
  let i = 1;
  while (existsSync(backupDir)) backupDir = join(backupRoot, `${stamp}-${name}-${i++}`);

  // 1. 完整备份，备份失败就不动原库。
  // 不用 cpSync：Windows + Node/libuv 在中文源路径上可能原生段错误；
  // 改为逐项递归复制，避开该问题。
  try {
    copyTree(bankDir, backupDir);
  } catch (error) {
    try { rmSync(backupDir, { recursive: true, force: true }); } catch {}
    return { ok: false, error: `备份失败，未删除：${String((error && error.message) || error)}` };
  }

  const regPath = join(root, 'banks.json');
  let regBefore = null;
  if (existsSync(regPath)) {
    try {
      regBefore = JSON.parse(readFileSync(regPath, 'utf8'));
    } catch (error) {
      return { ok: false, error: `记忆库登记表坏了，未删除：${String((error && error.message) || error)}` };
    }
  }

  const removedSessions = [];
  const removedWorkspaces = [];
  if (regBefore) {
    try {
      const reg = JSON.parse(JSON.stringify(regBefore));
      reg.sessions = reg.sessions || {};
      for (const [sid, b] of Object.entries(reg.sessions)) {
        if (b === name) {
          removedSessions.push(sid);
          delete reg.sessions[sid];
        }
      }
      if (reg.workspaces) {
        for (const [ws, b] of Object.entries(reg.workspaces)) {
          if (b === name) {
            removedWorkspaces.push(ws);
            delete reg.workspaces[ws];
          }
        }
      }
      if (reg.active && reg.active[name]) delete reg.active[name];
      if (reg.current && Object.prototype.hasOwnProperty.call(reg.current, name)) delete reg.current[name];
      writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n', 'utf8');
    } catch (error) {
      return { ok: false, error: `清理绑定失败，未删除：${String((error && error.message) || error)}` };
    }
  }

  // 2. 备份已经落盘、登记已清理，再删库目录。
  try {
    rmSync(bankDir, { recursive: true, force: true });
  } catch (error) {
    return { ok: false, error: `库目录删除失败（备份仍在 ${backupDir}）：${String((error && error.message) || error)}` };
  }

  // 记录删除信息到备份里，方便以后恢复/审计。
  try {
    writeFileSync(
      join(backupDir, '_deleted.json'),
      JSON.stringify(
        {
          bank: name,
          deletedAt: now.toISOString(),
          originalPath: bankDir,
          backupDir,
          removedSessions,
          removedWorkspaces,
          registryBefore: regBefore,
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  } catch {
    // 备份信息写不进去不影响删除结果
  }

  return { ok: true, bank: name, backupDir, removedSessions, removedWorkspaces };
}
