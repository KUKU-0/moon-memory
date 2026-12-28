// memo doctor — 这台上能不能用、用到什么程度。
//
// 存在的理由：这套东西依赖两样 DSH 的内部存储（会话日志、会话标题缓存），
// 它们不是公开接口。DSH 一升级就可能变，变了之后不该「默默坏掉」，
// 而应该能一句话问出「哪儿断了」。
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 自检不需要「这个会话绑了哪个库」，先关掉那群检查再加载 bank.mjs。
process.env.MEMO_NO_BANK_OK = '1';
const { MEMORY, BANKS } = await import('./bank.mjs');
const { detect } = await import('./adapters/dsh.mjs');

const ok = (s) => `  ✓ ${s}`;
const bad = (s) => `  ✗ ${s}`;
const warn = (s) => `  ! ${s}`;

let broken = 0;

console.log('memo doctor —— 环境自检\n');

// ① Node
const major = Number(process.versions.node.split('.')[0]);
console.log(major >= 20 ? ok(`Node ${process.versions.node}`) : bad(`Node ${process.versions.node}（需要 20 以上）`));
if (major < 20) broken += 1;

// ② 记忆库
console.log(`\n记忆库根目录：${MEMORY}`);
if (!existsSync(BANKS)) {
  console.log(bad('没有 banks/ —— 先跑 memo init'));
  broken += 1;
} else {
  const names = readdirSync(BANKS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  if (!names.length) {
    console.log(bad('banks/ 是空的 —— 先跑 memo init'));
    broken += 1;
  } else {
    console.log(ok(`${names.length} 个库：${names.join('、')}`));
    for (const n of names) {
      const dir = join(BANKS, n);
      const need = ['raw.md', 'memory.md', 'where.md'];
      const miss = need.filter((f) => !existsSync(join(dir, f)));
      console.log(miss.length ? warn(`「${n}」缺 ${miss.join('、')}`) : ok(`「${n}」三份文件齐`));
    }
  }
}

// ③ DSH 会话存储
const d = detect();
console.log('\nDSH 会话存储：');
if (d.ok) {
  console.log(ok(d.message));
  console.log(`    目录：${d.dshHome}`);
  console.log(`    会话日志 ${d.sessions} 个，标题缓存 ${d.metas} 条，样例「${d.sample}」抽出 ${d.sampledTurns} 句`);
} else {
  console.log(warn(d.message));
  console.log('    → 影响：autosave（兜底补存）和面板的会话列表会不可用。');
  console.log('    → 不影响：写、缩、检索、位置卡，这些全是普通文件。');
}

// ④ 结论
console.log('');
if (broken === 0) {
  console.log(d.ok ? '结论：全都能用。' : '结论：记忆能用；会话列表和兜底补存不可用（见上）。');
  process.exit(0);
}
console.log(`结论：有 ${broken} 项必须先修（上面标 ✗ 的）。`);
process.exit(1);
