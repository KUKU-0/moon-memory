#!/usr/bin/env node
// 记忆库向量索引：状态 / 建立 / 重建。
//   node memo.mjs embed --status
//   node memo.mjs embed --build
//   node memo.mjs embed --build --force
import { BANK, BANK_NAME } from './bank.mjs';
import { EMBED_MODEL, EMBED_DTYPE, EMBED_DIM } from './embed-lib.mjs';
import { indexStatus, buildIndex, indexDir } from './embed-index.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const force = args.includes('--force');
const build = args.includes('--build');

async function main() {
  if (!build) {
    const s = indexStatus(BANK);
    if (json) {
      console.log(JSON.stringify({ ok: true, bank: BANK_NAME, ...s }, null, 0));
      return;
    }
    console.log(`库：${BANK_NAME}`);
    console.log(`模型：${EMBED_MODEL}（${EMBED_DTYPE}，${EMBED_DIM} 维）`);
    console.log(`索引：${s.exists ? s.dir : '还没有（运行：node memo.mjs embed --build）'}`);
    if (s.exists) {
      console.log(`状态：${s.needsRebuild ? '需要更新' : '可用'}；原文 ${s.current} 条，索引 ${s.indexed} 条，缺 ${s.missing}，变 ${s.changed}，旧残留 ${s.stale}`);
      console.log(`体积：${(s.bytes / 1024 / 1024).toFixed(2)} MB；建立于 ${s.builtAt || '未知'}`);
      if (!s.compatible) console.log('⚠ 模型/参数和索引不一致，需要 --force 重建');
    }
    return;
  }
  if (!json) console.log(`开始建立「${BANK_NAME}」的向量索引（${EMBED_MODEL}，首次会自动下载模型）...`);
  const res = await buildIndex(BANK, {
    force,
    onProgress: (done, total) => {
      if (!json && (done === total || done % 32 === 0)) {
        process.stderr.write(`  ${done}/${total}\r`);
      }
    },
  });
  if (json) {
    console.log(JSON.stringify({ ok: true, bank: BANK_NAME, total: res.total, reused: res.reused, embedded: res.embedded, dir: res.dir }));
  } else {
    process.stderr.write('\n');
    console.log(`完成：${res.total} 条（复用 ${res.reused}，新算 ${res.embedded}）`);
    console.log(`索引目录：${indexDir(BANK)}`);
  }
}

main().catch((err) => {
  console.error(`向量索引失败：${err?.message || err}`);
  process.exit(1);
});
