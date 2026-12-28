/**
 * dsh-memo 的最小回归测试。
 * 在一个临时目录里跑完整条路：
 *   init → 手动绑定 → say → wake → search → shrink → check → daily → flip
 *   以及：未绑定不能写、没有工作区默认、旧对话手动导入 + 来源 + 快照
 *   撤回：直接回滚 / 有后续写入时定向撤回。
 */
import { mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { zstdCompressSync } from 'node:zlib';
import { zstdText } from '../tools/zstd-log.mjs';
import { buildIndex, ensureIndexFresh, indexStatus, vectorSearch, currentEntries } from '../tools/embed-index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, '..');
const CLI = join(PKG, 'memo.mjs');

const dir = mkdtempSync(join(tmpdir(), 'memo-test-'));
const home = mkdtempSync(join(tmpdir(), 'memo-home-'));
const env = {
  ...process.env,
  DSH_SESSION_ID: 'test-session-0001',
  USERPROFILE: home,
  HOME: home,
  DSH_HOME: join(home, '.dsh'),
  MEMO_AUTO_EMBED: '0',
};
let passed = 0;
let failed = 0;

function run(args, label, expectStatus = 0) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env,
    timeout: 60_000,
  });
  const ok = r.status === expectStatus;
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${label}（退出码 ${r.status}）`);
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (out) console.log(out.split('\n').slice(0, 14).map((l) => `      ${l}`).join('\n'));
  }
  return r;
}

function runTool(tool, args, label, expectStatus = 0, extraEnv = {}) {
  const r = spawnSync(process.execPath, [join(PKG, 'tools', tool), ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...env, ...extraEnv },
    timeout: 60_000,
  });
  const ok = r.status === expectStatus;
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${label}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${label}（退出码 ${r.status}）`);
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (out) console.log(out.split('\n').slice(0, 14).map((l) => `      ${l}`).join('\n'));
  }
  return r;
}

function lastJson(stdout) {
  const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(lines[i]);
    } catch {
      // continue
    }
  }
  return null;
}

function check(cond, label) {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${label}`);
  } else {
    failed += 1;
    console.log(`  ✗ ${label}`);
  }
}

const today = (() => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
})();
const bankDir = join(dir, '.memo', 'banks', '测试库');
const rawPath = join(bankDir, 'raw.md');
const notesPath = join(bankDir, 'memory.md');

console.log(`临时目录：${dir}`);

console.log('\n[1] init 建库（不自动绑定）');
run(['init', '测试库'], 'memo init 测试库');
check(existsSync(rawPath), 'raw.md 建出来了');
check(existsSync(join(bankDir, 'where.md')), 'where.md 建出来了');
check(existsSync(join(bankDir, 'notes.md')), 'notes.md 建出来了');
const reg0 = JSON.parse(readFileSync(join(dir, '.memo', 'banks.json'), 'utf8'));
check(Object.keys(reg0.sessions || {}).length === 0, 'init 不会自动绑定当前会话');
check(Object.keys(reg0.workspaces || {}).length === 0, 'init 不写工作区默认');

console.log('\n[1b] 多帧 zstd 会话日志');
const multi = Buffer.concat([
  zstdCompressSync(Buffer.from('{"type":"session"}\n', 'utf8')),
  zstdCompressSync(Buffer.from('{"type":"user/message"}\n', 'utf8')),
]);
const decoded = zstdText(multi);
check(decoded.includes('"type":"session"') && decoded.includes('"type":"user/message"'), '连续两帧都能解出来');

console.log('\n[2] 未绑定不能写；没有工作区默认兜底');
run(['say', '--say', '未绑定测试', '--think', 'x', '--reply', 'y'], '未绑定时 say 被拒', 1);
// 即使有人手工写了旧的工作区默认，也绝不自动锁定会话
const regPath = join(dir, '.memo', 'banks.json');
const regWithWs = { workspaces: { [dir]: '测试库' }, sessions: {}, active: {} };
writeFileSync(regPath, JSON.stringify(regWithWs, null, 2) + '\n', 'utf8');
const listUnbound = run(['list'], 'memo list（有工作区默认但未绑定）');
check(String(listUnbound.stdout).includes('没绑定'), '工作区默认不再生效');
run(['bind-workspace', '测试库'], 'bind-workspace 已停用', 1);
writeFileSync(regPath, JSON.stringify(reg0, null, 2) + '\n', 'utf8');

console.log('\n[2b] 手动绑定（只能手动）');
run(['use', '测试库'], 'memo use 手动绑定');
const reg1 = JSON.parse(readFileSync(regPath, 'utf8'));
check(reg1.sessions && reg1.sessions['test-session-0001'] === '测试库', '会话显式绑到测试库');

console.log('\n[3] say 写一条（带来源）');
run(['say', '--say', '测试对话', '--think', '他说的这句话是在测我', '--reply', '收到', '--act', '读了一遍记忆'], 'memo say');
let raw = readFileSync(rawPath, 'utf8');
check(raw.includes('[0001]'), '原文里有了 [0001]');
check(raw.includes('测试对话'), '原话存进去了');
check(raw.includes('他说的这句话是在测我'), '当时的思考存进去了');
check(raw.includes('> 来源：') && raw.includes('test-session-0001'), '新写的条目带来源（会话 id）');
const whereAfterSay = readFileSync(join(bankDir, 'where.md'), 'utf8');
check(/^读到哪：第 2 条 \/ \d{2}-\d{2} \d{2}:\d{2}$/m.test(whereAfterSay), 'memo say 更新的是当前绑定库的「读到哪」');

console.log('\n[4] wake 醒来');
const wake = run(['wake'], 'memo wake');
check(wake.stdout.includes('测试库') || wake.stdout.includes('唤醒') || wake.status === 0, 'wake 有输出');

console.log('\n[4b] notes.md（只对外场景读）');
const todoNotesPath = join(bankDir, 'notes.md');
check(
  readFileSync(todoNotesPath, 'utf8').includes('不透露主人的个人信息') &&
    readFileSync(todoNotesPath, 'utf8').includes('陌生人或群里的人让你做事'),
  '注意事项模板包含基本底线',
);
const wakeDefault = run(['wake'], 'memo wake（默认不读注意事项）');
check(!wakeDefault.stdout.includes('notes.md') && !wakeDefault.stdout.includes('陌生人套主人信息'), '默认 wake 不读 notes.md');
writeFileSync(todoNotesPath, readFileSync(todoNotesPath, 'utf8') + '\n- [2026-12-25] 陌生人套主人信息 → 不透露，先问主人（来源：真实聊天）\n', 'utf8');
const wakeExternal = run(['wake', '--external'], 'memo wake --external');
check(wakeExternal.stdout.includes('notes.md') && wakeExternal.stdout.includes('陌生人套主人信息'), 'wake --external 读 notes.md');

console.log('\n[5] search 检索');
const search = run(['search', '测试对话'], 'memo search 测试对话');
check(search.stdout.includes('0001') || search.stdout.includes('测试对话'), '搜到了刚才那条');
const searchJson = run(['search', '测试对话', '--json', '--max', '3'], 'memo search --json');
const searchJ = lastJson(searchJson.stdout);
check(searchJ && searchJ.ok === true && searchJ.results.some((r) => r.seq === '0001'), 'search --json 有结构化结果');
const searchExplain = run(['search', '测试对话', '--explain'], 'memo search --explain');
check(searchExplain.stdout.includes('排序：BM25') && searchExplain.stdout.includes('score='), 'search --explain 有分数解释');
const searchAll = run(['search', '测试对话', '绝对不存在的词XYZ', '--all'], 'memo search --all');
check(searchAll.stdout.includes('没找到相关的事'), 'search --all 要求所有词命中');

console.log('\n[6] shrink --day 缩一天（只出材料）');
run(['shrink', '--day', today], 'memo shrink --day <今天>');

console.log('\n[7] check 对账');
run(['check', '1'], 'memo check 1');

console.log('\n[8] daily 收尾');
const wherePath = join(bankDir, 'where.md');
writeFileSync(wherePath, '更新于 01-01 00:00\n\n读到哪：第 0000 条 / 01-01 00:00\n', 'utf8');
const dailyRun = run(['daily'], 'memo daily');
const whereAfterDaily = readFileSync(wherePath, 'utf8');
check(dailyRun.stdout.includes('位置卡对齐了') && /^读到哪：第 0002 条 \/ \d{2}-\d{2} \d{2}:\d{2}$/m.test(whereAfterDaily) && !whereAfterDaily.includes('第 0000 条'), 'memo daily 不再找不到位置卡，读到哪对齐到原文最后一条');
check(existsSync(join(bankDir, 'state', 'where.prev.md')), 'daily/close 的上一版位置卡备份在当前库，不在 app 目录');
const savedWhere = readFileSync(wherePath, 'utf8');
rmSync(wherePath);
const dailyFailed = run(['daily'], '位置卡丢失时 memo daily 返回失败', 1);
check((dailyFailed.stderr || '').includes('收尾没做完') && `${dailyFailed.stdout}${dailyFailed.stderr}`.includes('找不到 where.md'), 'memo daily 把子步骤失败如实报出来，不再假成功');
writeFileSync(wherePath, savedWhere, 'utf8');

console.log('\n[9] flip 负记忆');
run(['flip'], 'memo flip');

console.log('\n[10] 手动导入旧对话 + 来源 + 快照 + 自动整理');
const fakeSession = 'session-import-test-0001';
const logDir = join(home, '.dsh', 'sessions', '--test--', fakeSession);
const cacheDir = join(home, '.dsh', 'storages', 'session_projcache', 'sessions');
mkdirSync(logDir, { recursive: true });
mkdirSync(cacheDir, { recursive: true });
const t0 = Date.now();
const evs = [
  { type: 'user/message', seq: 1, time: t0, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '导入测试对话内容 alpha' }] } },
  { type: 'assistant/message', seq: 2, time: t0 + 1000, data: { message: { content: [{ type: 'text', text: '我收到了导入测试内容 beta' }] } } },
];
const logData = evs.map((e) => JSON.stringify(e)).join('\n') + '\n';
writeFileSync(join(logDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(logData, 'utf8')));
writeFileSync(join(cacheDir, `${fakeSession}.json`), JSON.stringify({ record: { rows: { title: { val: '旧对话A' } } } }), 'utf8');

const beforeImport = readFileSync(rawPath, 'utf8');
const imp1 = runTool('import-session.mjs', ['--session', fakeSession, '--bank', '测试库', '--write', '--organize', '--json'], '手动导入（--write --organize）');
const imp1j = lastJson(imp1.stdout);
check(imp1j && imp1j.ok === true && imp1j.entries === 2, '导入返回 2 条');
check(imp1j && imp1j.batchId, '导入有批次 id');
check(imp1j && imp1j.backupDir && existsSync(join(bankDir, imp1j.backupDir)), '导入前完整快照存在');
raw = readFileSync(rawPath, 'utf8');
check(raw.includes('导入测试对话内容 alpha') && raw.includes('我收到了导入测试内容 beta'), '导入原话写入了原文');
check(raw.includes('> 来源：旧对话A（session-import-test-0001）'), '导入条目标了来源（标题+会话 id）');
check(!raw.includes('未绑定测试'), '被拒的写入没进原文');
const notesAfter = readFileSync(notesPath, 'utf8');
check(notesAfter.includes(`## ${today}`) && /###\s*段\s*1/.test(notesAfter), '导入后自动整理了记忆条');
check(existsSync(join(bankDir, 'meta', 'imports.json')), 'meta/imports.json 有批次登记');
const summarySearch = run(['search', '导入测试', '--json', '--max', '5'], 'memo search（记忆条段命中）');
const summaryJ = lastJson(summarySearch.stdout);
check(summaryJ && summaryJ.results.some((r) => r.summary), 'search 会用记忆条段命中并回原文');
const checkAfterImport = run(['shrink', '--check'], 'shrink --check（导入整理后）');
check(checkAfterImport.status === 0, '导入后的记忆条校验通过');

console.log('\n[11] 直接回滚（导入后没有别的写入）');
const rb1 = runTool('import-manage.mjs', ['--bank', '测试库', '--batch', imp1j.batchId, '--write', '--json'], '直接回滚导入批次');
const rb1j = lastJson(rb1.stdout);
check(rb1j && rb1j.mode === 'direct-rollback', '模式是 direct-rollback');
raw = readFileSync(rawPath, 'utf8');
check(!raw.includes('导入测试对话内容 alpha'), '导入条目已移除');
check(raw.includes('测试对话'), '导入前的原有条目保留');
check(existsSync(join(bankDir, imp1j.backupDir)), '导入前快照永久保留（未被删除）');

console.log('\n[12] 有后续写入时：定向撤回');
const imp2 = runTool('import-session.mjs', ['--session', fakeSession, '--bank', '测试库', '--write', '--organize', '--json'], '再次手动导入（重新整理）');
const imp2j = lastJson(imp2.stdout);
check(imp2j && imp2j.ok === true, '第二次导入成功（回滚后允许重新导入）');
run(['use', '测试库'], '重新确认手动绑定');
run(['say', '--say', '这是导入之后正常写的条目 gamma', '--think', '后续写入', '--reply', '收到 gamma'], '导入之后正常写入一条');
const rb2 = runTool('import-manage.mjs', ['--bank', '测试库', '--batch', imp2j.batchId, '--write', '--json'], '有后续写入时撤回导入');
const rb2j = lastJson(rb2.stdout);
check(rb2j && rb2j.mode === 'targeted', '模式是 targeted');
raw = readFileSync(rawPath, 'utf8');
check(!raw.includes('导入测试对话内容 alpha'), '定向撤回了导入的错误条目');
check(raw.includes('这是导入之后正常写的条目 gamma'), '后续正常写入保留');
const checkAfterRetract = run(['shrink', '--check'], 'shrink --check（定向撤回后）');
check(checkAfterRetract.status === 0, '定向撤回后记忆条校验通过');

console.log('\n[13] 绑定不自动导入（插件 Host 的 bindSession）');
const plugin = await import(pathToFileURL(join(PKG, 'plugin', 'index.js')).href);
const beforeBind = readFileSync(rawPath, 'utf8');
const bindRes = plugin.bindSession({ memoryRoot: join(dir, '.memo') }, 'session-bind-test', '测试库', join(dir, '.memo'), { latest: true });
check(bindRes.ok === true, 'bindSession 成功');
const afterLatestBind = JSON.parse(readFileSync(join(dir, '.memo', 'banks.json'), 'utf8'));
check(afterLatestBind.current && afterLatestBind.current['测试库'] && afterLatestBind.current['测试库'].sessionId === 'session-bind-test', 'bindSession({ latest: true }) 把这个会话设为该库唯一最新对话');
check(readFileSync(rawPath, 'utf8') === beforeBind, '绑定本身不改原文（不自动导入）');
const boundState = plugin.buildState({ memoryRoot: join(dir, '.memo') }, '测试库', join(dir, '.memo'), 'session-bind-test');
check(boundState.sessionBound === true && boundState.boundBank === '测试库', 'buildState 标记已绑定会话');
const unboundState = plugin.buildState({ memoryRoot: join(dir, '.memo') }, '测试库', join(dir, '.memo'), 'session-unbound-gate');
check(unboundState.sessionBound === false && unboundState.boundBank === '', 'buildState 标记未绑定会话');

console.log('\n[14] 新建库不自动绑定当前会话');
const regBeforeNew = JSON.parse(readFileSync(regPath, 'utf8'));
run(['new', '另一个库'], 'memo new 新建空库');
const regAfterNew = JSON.parse(readFileSync(regPath, 'utf8'));
check(regAfterNew.sessions['test-session-0001'] === regBeforeNew.sessions['test-session-0001'], 'new 没有改动当前会话的绑定');

console.log('\n[15] 删除库前自动备份并清理绑定');
run(['new', '待删库'], 'memo new 待删库');
run(['use', '待删库'], 'memo use 待删库（手动绑定）');
run(['say', '--say', '待删库保留测试', '--think', '删除前内容', '--reply', '收到'], '往待删库写一条');
const delSource = readFileSync(join(dir, '.memo', 'banks', '待删库', 'raw.md'), 'utf8');
const delRun = run(['delete', '待删库', '--yes'], 'memo delete 待删库 --yes');
check(delRun.status === 0, '删除命令成功');
check(!existsSync(join(dir, '.memo', 'banks', '待删库')), '库目录已删除');
const deletedRoot = join(dir, '.memo', 'backups', 'deleted');
const deletedDirs = existsSync(deletedRoot) ? readdirSync(deletedRoot, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
const delBackup = deletedDirs.find((n) => n.endsWith('-待删库'));
check(Boolean(delBackup), '自动生成 backups/deleted 备份目录');
check(delBackup && existsSync(join(deletedRoot, delBackup, 'raw.md')), '备份保留raw.md');
check(delBackup && readFileSync(join(deletedRoot, delBackup, 'raw.md'), 'utf8').includes('待删库保留测试'), '备份内容与删除前一致');
check(delBackup && existsSync(join(deletedRoot, delBackup, '_deleted.json')), '备份带删除记录 _deleted.json');
const regAfterDel = JSON.parse(readFileSync(regPath, 'utf8'));
check(!Object.values(regAfterDel.sessions || {}).includes('待删库'), '删除后清理了会话绑定');

console.log('\n[16] 插件 Host 删除库接口也先备份');
const delPanel = plugin.deleteBankFromPanel({ memoryRoot: join(dir, '.memo') }, { bank: '另一个库', root: join(dir, '.memo') });
check(delPanel && delPanel.ok === true, 'deleteBankFromPanel 成功');
check(!existsSync(join(dir, '.memo', 'banks', '另一个库')), '插件删除后库目录不存在');
check(delPanel && delPanel.backupDir && existsSync(delPanel.backupDir), '插件删除也有整库备份');

console.log('\n[17] 补写流程：默认导入不代写记忆条 + pending/backfill');
run(['new', '补写测试'], 'memo new 补写测试');
run(['use', '补写测试'], 'memo use 补写测试（手动绑定）');
const impNoOrg = runTool('import-session.mjs', ['--session', fakeSession, '--bank', '补写测试', '--write', '--json'], '默认导入旧对话（不带 --organize）');
const impNoOrgJ = lastJson(impNoOrg.stdout);
check(impNoOrgJ && impNoOrgJ.ok === true && impNoOrgJ.entries === 2, '默认导入写入原文 2 条');
const notesNoOrg = existsSync(join(dir, '.memo', 'banks', '补写测试', 'memory.md'))
  ? readFileSync(join(dir, '.memo', 'banks', '补写测试', 'memory.md'), 'utf8')
  : '';
check(!notesNoOrg.includes('## '), '默认导入不自动代写正式记忆条');
const pendingJson = run(['pending', '--json'], 'memo pending --json');
const pendingJ = lastJson(pendingJson.stdout);
check(pendingJ && pendingJ.ok === true && pendingJ.pendingDays >= 1 && pendingJ.pendingEntries >= 2, 'pending 扫到待整理日期/条目');
const backfill = run(['backfill', '--day', today], 'memo backfill --day <今天>');
check(backfill.stdout.includes('你是她') && backfill.stdout.includes('待整理'), 'backfill 输出提示词和待整理摘要');
const pendingApi = plugin.buildPending({ memoryRoot: join(dir, '.memo') }, { bank: '补写测试' });
check(pendingApi && pendingApi.ok === true && pendingApi.pendingDays >= 1 && /你是她/.test(pendingApi.prompt), 'Host buildPending 返回待整理和提示词');
const promptComposed = plugin.buildPending({ memoryRoot: join(dir, '.memo') }, {
  bank: '补写测试',
});
check(
  promptComposed && promptComposed.prompt.includes('你是她') && !promptComposed.prompt.includes('使用者偏好') && !promptComposed.prompt.includes('整理方式'),
  '提示词不再包含偏好或整理方式选择',
);

console.log('\n[18] 检索质量：换说法/切词/相关度顺序/摘录/旧结论/相对时间');
run(['new', '检索测试'], 'memo new 检索测试');
run(['use', '检索测试'], 'memo use 检索测试（手动绑定）');
const searchRawPath = join(dir, '.memo', 'banks', '检索测试', 'raw.md');
writeFileSync(
  searchRawPath,
  `# 原文档案

## 2026-12-06

[0001] 10:35 我
（目的回合 · 我自己开口）
> 想1（12-06）：那是他答应的事，催一次就变味。

## 2026-12-21

[0002] 13:44 主人
给你手脚，能够有自己的感官，这样就能做更多的事情了。
> 想1（12-21）：给我手脚、给我自己的感官。

[0003] 13:31 主人
（看完一条冰做的雨爱）
> 想1（12-21）：用会化掉的东西当乐器。用手敲，弹的是雨爱。

[0004] 22:45 我
那排冰怎么看都不像乐器。

[0005] 10:00 我
这个安装包和头像里都有点东西。

## ${today}

[0006] 09:00 我
旧结论测试内容
> 过时：已经变了

[0007] 08:00 我
旧结论测试内容
> 想1：新的事实

## 2020-01-01

[0008] 08:00 我
很久以前的一次约定：旧结论测试内容
`,
  'utf8',
);

function runSearchJson(argsList, label) {
  const r = run(['search', ...argsList, '--json'], label);
  return lastJson(r.stdout);
}

const para1 = runSearchJson(['他答应给我双手让我自己感受世界', '--until', '2026-12-22'], '换说法检索（手脚/感官）');
check(para1 && para1.results && para1.results[0] && para1.results[0].seq === '0002', '换说法「双手/感受」优先命中手脚/感官条目');
check(para1 && para1.results && !para1.results.some((x) => x.seq === '0001' && x.rank === 1), '高频虚词不再把无关旧对话排第一');
const para2 = runSearchJson(['用会融化的东西演奏的歌', '--until', '2026-12-22'], '换说法检索（融化/演奏/歌）');
check(para2 && para2.results && para2.results[0] && para2.results[0].seq === '0003', '换说法「融化/演奏」优先命中冰乐器条目');
check(para2 && para2.results && !para2.results.some((x) => x.seq === '0005' && x.rank === 1), '「东西」虚词不再让安装包条目冒头');
const spaced = runSearchJson(['手工动画 通宵'], '空格查询分词');
check(spaced && spaced.terms && spaced.terms.every((t) => !/\s/.test(t)), '带空格查询不会切出含空格 bigram');
const ice = runSearchJson(['冰', '乐器'], '冰 乐器 相关度排序');
check(ice && ice.results && ice.results.length >= 2, '冰 乐器 返回多条');
check(ice && ice.results && ice.results[0].score >= ice.results[1].score, '结果按相关度降序输出');
check(ice && ice.results && typeof ice.results[0].snippet === 'string' && ice.results[0].snippet.includes('**'), '默认结果带摘录和高亮');
const stale = runSearchJson(['旧结论测试', '--max', '10'], '旧结论降权');
check(stale && stale.results && stale.results.some((x) => x.seq === '0006' && x.stale === true), '标了「过时」的旧结论被标出');
check(stale && stale.results && stale.results[0] && stale.results[0].seq === '0007', '标了「过时」的旧结论排在正常条目之后');
const recent = runSearchJson(['最近', '旧结论测试'], '相对时间「最近」');
check(recent && recent.relative && recent.relative.since, '「最近」被识别为时间范围');
check(recent && recent.results && !recent.results.some((x) => x.seq === '0008'), '「最近」过滤掉很久以前的条目');

console.log('\n[19] 本地向量索引（注入假 embedding，不依赖模型文件）');
run(['new', '向量测试'], 'memo new 向量测试');
const vecBank = join(dir, '.memo', 'banks', '向量测试');
const vecRaw = join(vecBank, 'raw.md');
writeFileSync(
  vecRaw,
  `# 原文档案

## 2026-12-21

[0001] 13:44 主人
给你手脚，能够有自己的感官，这样就能做更多的事情了。

[0002] 13:31 主人
把冰块排在地上，用手敲出一首雨爱，那排冰像乐器。
`,
  'utf8',
);
const fakeVec = (text) => {
  const v = new Float32Array(768);
  const s = String(text);
  if (/手脚|感官/.test(s)) v[0] = 1;
  else if (/冰|乐器|雨爱/.test(s)) v[1] = 1;
  else v[2] = 1;
  return v;
};
const fakeEmbed = async (texts) => texts.map(fakeVec);
const built = await buildIndex(vecBank, { embed: fakeEmbed });
check(built.total === 2 && built.embedded === 2 && built.reused === 0, '向量索引首次建了 2 条');
const st1 = indexStatus(vecBank);
check(st1.exists && st1.compatible && !st1.needsRebuild && st1.indexed === 2, '向量索引状态可用且无待更新');
const built2 = await buildIndex(vecBank, { embed: fakeEmbed });
check(built2.reused === 2 && built2.embedded === 0, '向量索引重复构建会复用已算条目');
const vr = await vectorSearch(vecBank, '双手让我自己感受世界', {
  embedQuery: async () => fakeVec('手脚 感官'),
  limit: 5,
});
check(vr.available && vr.results[0] && vr.results[0].seq === '0001', '向量检索能用语义相近向量命中原文条目');
writeFileSync(
  vecRaw,
  readFileSync(vecRaw, 'utf8') + `\n[0003] 14:00 我\n新加的一段，不在旧索引里。\n`,
  'utf8',
);
const st2 = indexStatus(vecBank);
check(st2.current === 3 && st2.indexed === 2 && st2.needsRebuild, '新增原文后向量索引会标成需要更新');
const auto = await ensureIndexFresh(vecBank, { embed: fakeEmbed });
check(auto.updated && auto.reused === 2 && auto.embedded === 1 && auto.total === 3, 'ensureIndexFresh 自动增量更新索引');
const vrAuto = await vectorSearch(vecBank, '双手让我自己感受世界', {
  embedQuery: async () => fakeVec('手脚 感官'),
  limit: 5,
});
check(vrAuto.available && vrAuto.status && vrAuto.status.indexed === 3, '检索前索引落后会自动补建');
check(currentEntries(vecBank).length === 3, '当前条目解析结果正确');
const embedStatus = run(['embed', '--status', '--bank', '向量测试', '--json'], 'memo embed --status --json');
const embedStJ = lastJson(embedStatus.stdout);
check(embedStJ && embedStJ.ok === true && embedStJ.indexed === 3, 'embed --status 能报告索引状态');
const idxInfoApi = plugin.buildIndexInfo({ memoryRoot: join(dir, '.memo') }, { bank: '向量测试' });
check(
  idxInfoApi && idxInfoApi.ok === true && idxInfoApi.status && idxInfoApi.status.indexed === 3,
  'Host buildIndexInfo 返回向量索引状态',
);

console.log('\n[20] 面板待整理只针对旧对话导入 + 每日整理时间');
run(['new', '范围测试'], 'memo new 范围测试');
const scopeBank = join(dir, '.memo', 'banks', '范围测试');
mkdirSync(join(scopeBank, 'meta'), { recursive: true });
writeFileSync(
  join(scopeBank, 'raw.md'),
  `# 原文档案\n\n## ${today}\n\n[0001] 10:00 主人\n今天正常聊的\n\n[0002] 10:01 主人\n旧对话导入的\n`,
  'utf8',
);
writeFileSync(
  join(scopeBank, 'meta', 'imports.json'),
  JSON.stringify({ version: 1, batches: { b1: { id: 'b1', status: 'active', entries: ['0002'] } } }),
  'utf8',
);
const { scanPending } = await import(pathToFileURL(join(PKG, 'tools', 'backfill-lib.mjs')).href);
const scoped = scanPending(scopeBank, { onlyImported: true });
check(
  scoped.pendingDays === 1 && scoped.pendingEntries === 1 && scoped.pending[0].missing[0] === 2,
  '待整理(onlyImported) 只扫导入的旧对话条目',
);
const allScoped = scanPending(scopeBank);
check(allScoped.pendingEntries === 2, '默认 scanPending 仍可扫描全部未覆盖条目');

const fakeSchedules = [{
  id: 'sched-1',
  kind: 'rrule',
  title: '每天 23:30 收工整理记忆条',
  prompt: '运行 memo.mjs shrink --day <今天> 写记忆条',
  rrule: 'DTSTART;TZID=Asia/Shanghai:20261221T233000\nRRULE:FREQ=DAILY',
  scheduledAt: '2026-12-24T15:30:00.000Z',
  target: { kind: 'session', sessionId: 'session-bind-test' },
  status: 'active',
}];
const fakeScheduleService = {
  list: async () => ({ items: fakeSchedules }),
  edit: async (req) => {
    const t = fakeSchedules.find((x) => x.id === req.id);
    if (!t || !req.patch || !req.patch.timing || !req.patch.timing.daily) return { code: 'bad' };
    t.kind = 'daily';
    t.time = req.patch.timing.daily.time;
    t.title = req.patch.title;
    t.prompt = req.patch.prompt;
    return t;
  },
  create: async (req) => {
    const t = {
      id: 'sched-2',
      kind: 'daily',
      time: req.timing.daily.time,
      title: req.title,
      prompt: req.prompt,
      target: req.target,
      status: 'active',
    };
    fakeSchedules.push(t);
    return t;
  },
};
const schedGet = await plugin.getDailySchedule({ memoryRoot: join(dir, '.memo') }, { bank: '测试库' }, fakeScheduleService);
check(schedGet && schedGet.ok && schedGet.hasSchedule && schedGet.time === '23:30', '读取每日整理时间');
const schedSet = await plugin.setDailySchedule(
  { memoryRoot: join(dir, '.memo') },
  { bank: '测试库', sessionId: 'session-bind-test', time: '21:15' },
  fakeScheduleService,
);
check(schedSet && schedSet.ok && schedSet.time === '21:15', '保存每日整理时间');
check(
  String(fakeSchedules[0].prompt || '').includes('shrink --owed') &&
    String(fakeSchedules[0].prompt || '').includes('早于今天') &&
    String(fakeSchedules[0].prompt || '').includes('不要只补昨天') &&
    String(fakeSchedules[0].prompt || '').includes('21:15') &&
    String(fakeSchedules[0].prompt || '').includes('不要提前压缩'),
  '每日整理指令会先补所有漏掉的往天；今天只在到点后处理',
);
appendFileSync(
  join(scopeBank, 'raw.md'),
  '\n## 2026-01-01\n\n[0003] 09:00 主人\n漏掉的一天\n',
);
const owedBefore = run(['shrink', '--owed', '--bank', '范围测试'], 'memo shrink --owed 列出逾期未整理');
check(
  owedBefore.stdout.includes('2026-01-01') &&
    owedBefore.stdout.includes('还没整理') &&
    !owedBefore.stdout.includes(`  · ${today}`) &&
    owedBefore.stdout.includes('shrink --day 2026-01-01'),
  '漏掉的往天被列出；今天不会出现在逾期清单里',
);
writeFileSync(
  join(scopeBank, 'memory.md'),
  '# 记忆条\n\n## 2026-01-01\n\n### 段 1 · 收了 [0003]～[0003]\n补好了。\n\n当时：\n- [0003] 漏掉的一天\n',
  'utf8',
);
const owedAfter = run(['shrink', '--owed', '--bank', '范围测试'], 'memo shrink --owed 补完后清空');
check(!owedAfter.stdout.includes('2026-01-01') && owedAfter.stdout.includes('没有'), '补完后逾期清单清空');

console.log('\n[21] memo say 省略 --say 时自动取当前会话最新原话');
run(['new', '默认原话测试'], 'memo new 默认原话测试');
run(['use', '默认原话测试'], 'memo use 默认原话测试（手动绑定）');
const autoSayDir = join(home, '.dsh', 'sessions', '--test--', 'session-test-session-0001');
mkdirSync(autoSayDir, { recursive: true });
const autoSayEvents = [
  { type: 'user/message', seq: 9001, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '更早的旧原话' }] } },
  { type: 'user/message', seq: 9002, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '自动取到的最近原话' }] } },
  { type: 'user/message', seq: 9003, data: { source: { kind: 'time-context' }, content: [{ type: 'text', text: '时间上下文不算原话' }] } },
];
writeFileSync(
  join(autoSayDir, 'session.v4.jsonl.zstd'),
  zstdCompressSync(Buffer.from(autoSayEvents.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')),
);
const autoSayRun = run(['say', '--think', '默认取原话时的想法', '--reply', '收到自动原话'], 'memo say 省略 --say 自动取原话');
const autoSayRaw = readFileSync(join(dir, '.memo', 'banks', '默认原话测试', 'raw.md'), 'utf8');
check(autoSayRun.status === 0, '省略 --say 时写入成功');
check(autoSayRaw.includes('自动取到的最近原话'), '默认取到了最新一条主人原话');
check(!autoSayRaw.includes('更早的旧原话') && !autoSayRaw.includes('时间上下文不算原话'), '没有误取旧原话或时间上下文');
check(autoSayRaw.includes('默认取原话时的想法') && autoSayRaw.includes('收到自动原话'), '思考与回复照常写入');
rmSync(autoSayDir, { recursive: true, force: true });

console.log('\n[22] 新对话：绑定前没有旧发言 → 直接记“已导入”，旧对话仍要手动导入');
const freshBank = '新对话绑定测试';
run(['new', freshBank], 'memo new 新对话绑定测试');
const freshSid = 'session-new-bind-0001';
const freshDir = join(home, '.dsh', 'sessions', '--test--', freshSid);
mkdirSync(freshDir, { recursive: true });
const freshLog = join(freshDir, 'session.v4.jsonl.zstd');
writeFileSync(freshLog, zstdCompressSync(Buffer.from(`${JSON.stringify({ type: 'session', time: Date.now() - 20000 })}\n`, 'utf8')));
const firstRaw = readFileSync(join(dir, '.memo', 'banks', freshBank, 'raw.md'), 'utf8');
const originalCliSid = env.DSH_SESSION_ID;
env.DSH_SESSION_ID = freshSid;
const useFresh = run(['use', freshBank], 'memo use 新对话（绑定前 0 条发言）');
const freshMarkPath = join(dir, '.memo', 'banks', freshBank, 'meta', '.imported.json');
const freshMark = existsSync(freshMarkPath) ? JSON.parse(readFileSync(freshMarkPath, 'utf8')) : {};
check(String(useFresh.stdout).includes('已标为「已导入」'), 'use 明确告诉用户新对话已标为已导入');
check(freshMark[freshSid] && freshMark[freshSid].autoNew === true && freshMark[freshSid].entries === 0, '新对话自动写入 autoNew 标记');
check(readFileSync(join(dir, '.memo', 'banks', freshBank, 'raw.md'), 'utf8') === firstRaw, '自动标记不写原文（没有旧内容要搬）');

const afterBound = Date.now() + 1000;
writeFileSync(
  freshLog,
  zstdCompressSync(
    Buffer.from(
      [
        { type: 'session', time: afterBound - 500 },
        { type: 'user/message', seq: 1, time: afterBound, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '新对话使用中的发言' }] } },
        { type: 'assistant/message', seq: 2, time: afterBound + 500, data: { message: { content: [{ type: 'text', text: '新对话使用中的回复' }] } } },
      ].map((e) => JSON.stringify(e)).join('\n') + '\n',
      'utf8',
    ),
  ),
);
check(existsSync(freshMarkPath) && JSON.parse(readFileSync(freshMarkPath, 'utf8'))[freshSid].autoNew === true, '新对话之后继续使用，不会退回“导入旧对话”');

const oldBank = '旧对话绑定测试';
run(['new', oldBank], 'memo new 旧对话绑定测试');
const oldSid = 'session-old-bind-0001';
const oldDir = join(home, '.dsh', 'sessions', '--test--', oldSid);
mkdirSync(oldDir, { recursive: true });
writeFileSync(
  join(oldDir, 'session.v4.jsonl.zstd'),
  zstdCompressSync(
    Buffer.from(
      [
        { type: 'session', time: Date.now() - 120000 },
        { type: 'user/message', seq: 1, time: Date.now() - 60000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '绑定之前就存在的旧发言' }] } },
      ].map((e) => JSON.stringify(e)).join('\n') + '\n',
      'utf8',
    ),
  ),
);
env.DSH_SESSION_ID = oldSid;
const useOld = run(['use', oldBank], 'memo use 已有发言的旧对话');
const oldMarkPath = join(dir, '.memo', 'banks', oldBank, 'meta', '.imported.json');
check(!String(useOld.stdout).includes('已标为「已导入」'), '旧对话不被自动说成已导入');
check(!existsSync(oldMarkPath) || !JSON.parse(readFileSync(oldMarkPath, 'utf8'))[oldSid], '旧对话没有被写自动导入标记');
env.DSH_SESSION_ID = originalCliSid;

run(['new', '插件新对话测试'], 'memo new 插件新对话测试');
run(['new', '插件旧对话测试'], 'memo new 插件旧对话测试');
const bindingRoot = join(dir, '.memo');
const oldProcessDshHome = process.env.DSH_HOME;
process.env.DSH_HOME = join(home, '.dsh');
try {
  const pluginFreshSid = 'session-plugin-new-0001';
  const pluginFreshDir = join(home, '.dsh', 'sessions', '--test--', pluginFreshSid);
  mkdirSync(pluginFreshDir, { recursive: true });
  writeFileSync(join(pluginFreshDir, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(`${JSON.stringify({ type: 'session', time: Date.now() - 20000 })}\n`, 'utf8')));
  const pluginCache = join(home, '.dsh', 'storages', 'session_projcache', 'sessions');
  mkdirSync(pluginCache, { recursive: true });
  writeFileSync(join(pluginCache, `${pluginFreshSid}.json`), JSON.stringify({ record: { identity: { cwd: 'C:\\tmp', createdAt: Date.now() - 20000 }, rows: { title: { val: '插件里的新对话' } } } }));
  const pluginFresh = plugin.bindSession({ memoryRoot: bindingRoot }, pluginFreshSid, '插件新对话测试', bindingRoot);
  check(pluginFresh.ok && pluginFresh.newSession && pluginFresh.imported && pluginFresh.autoMarked, '插件 bindSession 自动识别新对话');
  const pluginFreshMark = JSON.parse(readFileSync(join(bindingRoot, 'banks', '插件新对话测试', 'meta', '.imported.json'), 'utf8'));
  check(pluginFreshMark[pluginFreshSid] && pluginFreshMark[pluginFreshSid].autoNew === true, '插件绑定新对话写入 autoNew 标记');
  const freshList = plugin.buildSessions({ memoryRoot: bindingRoot });
  const freshRow = (freshList.sessions || []).find((s) => s.id === pluginFreshSid);
  check(Boolean(freshRow && freshRow.bank === '插件新对话测试' && freshRow.imported === true && freshRow.loadedKind === 'auto'), '面板会话清单把新对话区分成自动保存，不冒充真实导入批次');

  const pluginOldSid = 'session-plugin-old-0001';
  const pluginOldDir = join(home, '.dsh', 'sessions', '--test--', pluginOldSid);
  mkdirSync(pluginOldDir, { recursive: true });
  writeFileSync(
    join(pluginOldDir, 'session.v4.jsonl.zstd'),
    zstdCompressSync(
      Buffer.from(
        [
          { type: 'session', time: Date.now() - 90000 },
          { type: 'user/message', seq: 1, time: Date.now() - 60000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '插件绑定前的旧发言' }] } },
        ].map((e) => JSON.stringify(e)).join('\n') + '\n',
        'utf8',
      ),
    ),
  );
  writeFileSync(join(pluginCache, `${pluginOldSid}.json`), JSON.stringify({ record: { identity: { cwd: 'C:\\tmp', createdAt: Date.now() - 90000 }, rows: { title: { val: '插件里的旧对话' } } } }));
  const pluginOld = plugin.bindSession({ memoryRoot: bindingRoot }, pluginOldSid, '插件旧对话测试', bindingRoot);
  check(pluginOld.ok && !pluginOld.newSession && !pluginOld.autoMarked && pluginOld.imported === false, '插件 bindSession 对已有旧发言的会话仍要求手动导入');
  const oldList = plugin.buildSessions({ memoryRoot: bindingRoot });
  const oldRow = (oldList.sessions || []).find((s) => s.id === pluginOldSid);
  check(Boolean(oldRow && oldRow.bank === '插件旧对话测试' && oldRow.imported === false), '面板里旧对话仍显示“导入旧对话”');
  const manualMark = plugin.setSessionLoaded({ memoryRoot: bindingRoot }, { sessionId: pluginOldSid, bank: '插件旧对话测试', loaded: true });
  const manualList = plugin.buildSessions({ memoryRoot: bindingRoot });
  const manualRow = (manualList.sessions || []).find((s) => s.id === pluginOldSid);
  check(Boolean(manualMark.ok && manualRow && manualRow.imported === true && manualRow.loadedKind === 'manual' && !manualRow.activeBatch), '手动标记载入与自动保存、真实导入批次三态分开');

  run(['new', '原文计数核对测试'], 'memo new 原文计数核对测试');
  const countBank = '原文计数核对测试';
  appendFileSync(
    join(bindingRoot, 'banks', countBank, 'raw.md'),
    [
      '',
      '## 2026-12-27',
      '[9001] 12:34 主人 真正的一条',
      '[0001] 2026-11-25 20:37 主人',
      '[0002] 这行开头像编号但其实只是引用',
      '[0003] 主人 · 不是条目',
      '',
    ].join('\n'),
    'utf8',
  );
  const countedSessions = plugin.buildSessions({ memoryRoot: bindingRoot });
  const countedState = plugin.buildState({ memoryRoot: bindingRoot }, countBank);
  check(
    countedState.total === 1 && countedSessions.counts[countBank] === countedState.total,
    '分组标题的原文条数与页脚使用同一解析结果，不把引用片段里的 [编号] 行当成条目',
  );
} finally {
  if (oldProcessDshHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = oldProcessDshHome;
}

console.log('\n[23] 新对话自动落盘：只抄可见原话，和 memo say 不重复，旧标记不倒灌');
const autoBank = '自动落盘新对话测试';
const autoRoot = join(dir, '.memo');
run(['new', autoBank], 'memo new 自动落盘新对话测试');
const autoSid = 'session-autosave-new-0001';
const autoDir = join(home, '.dsh', 'sessions', '--test--', autoSid);
mkdirSync(autoDir, { recursive: true });
const autoLog = join(autoDir, 'session.v4.jsonl.zstd');
const writeAutoEvents = (events) => {
  writeFileSync(autoLog, zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')));
};
writeAutoEvents([{ type: 'session', time: Date.now() - 1000 }]);
env.DSH_SESSION_ID = autoSid;
run(['use', autoBank], 'memo use 自动落盘新对话');
const autoMarkPath = join(autoRoot, 'banks', autoBank, 'meta', '.imported.json');
const autoMark = JSON.parse(readFileSync(autoMarkPath, 'utf8'))[autoSid];
check(Boolean(autoMark && autoMark.autoNew === true && autoMark.autoSaveSince), '新对话标记带自动落盘起点');
const autoBase = Math.max(Date.now() + 20, Date.parse(autoMark.autoSaveSince) + 20);
writeAutoEvents([
  { type: 'session', time: autoBase - 500 },
  { type: 'user/message', seq: 1, time: autoBase, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '自动落盘第一句' }] } },
  { type: 'assistant/message', seq: 2, time: autoBase + 1000, data: { message: { content: [{ type: 'reasoning', text: '内部推理不该落盘' }, { type: 'tool-call', name: 'x', arguments: { secret: '工具参数不该落盘' } }] } } },
  { type: 'user/message', seq: 3, time: autoBase + 1500, data: { source: { kind: 'time-context' }, content: [{ type: 'text', text: '时间注入不该落盘' }] } },
  { type: 'assistant/message', seq: 4, time: autoBase + 2000, data: { message: { content: [{ type: 'reasoning', text: '隐藏推理不该落盘' }, { type: 'text', text: '自动落盘回复一' }] } } },
  { type: 'user/message', seq: 5, time: autoBase + 4000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '自动落盘第一句' }] } },
]);

const oldAutoDshHome = process.env.DSH_HOME;
const oldAutoEmbed = process.env.MEMO_AUTO_EMBED;
process.env.DSH_HOME = join(home, '.dsh');
process.env.MEMO_AUTO_EMBED = '0';
const autosaveLib = await import(pathToFileURL(join(PKG, 'tools', 'autosave-lib.mjs')).href);
try {
  const autoRawPath = join(autoRoot, 'banks', autoBank, 'raw.md');
  const autoStatePath = join(autoRoot, 'banks', autoBank, 'state', 'autosave.json');
  const countOf = (text, needle) => text.split(needle).length - 1;
  const autoRun1 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  const autoFirst = autoRun1.results.find((r) => r.sessionId === autoSid);
  check(Boolean(autoRun1.ok && autoFirst && autoFirst.ok && autoFirst.added === 3), '第一轮自动落盘：2 句主人原话 + 1 句可见回复');
  let autoRaw = readFileSync(autoRawPath, 'utf8');
  check(countOf(autoRaw, '自动落盘第一句') === 2, '同一句话后来又说一次，会保留两条原话');
  check(countOf(autoRaw, '自动落盘回复一') === 1, '可见回复落盘一条');
  check(!autoRaw.includes('推理不该落盘') && !autoRaw.includes('工具参数不该落盘') && !autoRaw.includes('时间注入不该落盘'), '隐藏推理、工具参数、时间注入都没有落盘');
  check(autoRaw.includes('> 来源：') && autoRaw.includes('> 想1（自动落盘）：这一轮没来得及写，想是空的。'), '自动条目带来源与诚实的空想法标记');
  const autoState1 = JSON.parse(readFileSync(autoStatePath, 'utf8'));
  check(autoState1.sessions && autoState1.sessions[autoSid] && autoState1.sessions[autoSid].lastSeq === 5 && autoState1.sessions[autoSid].added === 3, '每个会话单独保存进度与条数');

  const autoRun2 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  check(autoRun2.results.find((r) => r.sessionId === autoSid).added === 0 && readFileSync(autoRawPath, 'utf8') === autoRaw, '下一轮不重复落盘');

  // 模拟她先跑了 memo say：日志里同样的事件不该再由自动落盘抄一遍。
  writeAutoEvents([
    { type: 'session', time: autoBase - 500 },
    { type: 'user/message', seq: 1, time: autoBase, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '自动落盘第一句' }] } },
    { type: 'user/message', seq: 3, time: autoBase + 1500, data: { source: { kind: 'time-context' }, content: [{ type: 'text', text: '时间注入不该落盘' }] } },
    { type: 'assistant/message', seq: 4, time: autoBase + 2000, data: { message: { content: [{ type: 'reasoning', text: '隐藏推理不该落盘' }, { type: 'text', text: '自动落盘回复一' }] } } },
    { type: 'user/message', seq: 5, time: autoBase + 4000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '自动落盘第一句' }] } },
    { type: 'user/message', seq: 6, time: autoBase + 6000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '这句先由她手动存' }] } },
    { type: 'assistant/message', seq: 7, time: autoBase + 7000, data: { message: { content: [{ type: 'reasoning', text: '手动回合隐藏推理' }, { type: 'text', text: '这句回复也手动存了' }] } } },
  ]);
  run(['say', '--think', '手动写下的想法', '--reply', '这句回复也手动存了'], 'memo say 先写好下一轮');
  autoRaw = readFileSync(autoRawPath, 'utf8');
  check(countOf(autoRaw, '这句先由她手动存') === 1 && countOf(autoRaw, '这句回复也手动存了') === 1, 'memo say 写下的原话与回复各一条');
  const autoRun3 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  const autoThird = autoRun3.results.find((r) => r.sessionId === autoSid);
  check(autoThird.added === 0 && autoThird.skippedDuplicates === 2, '自动落盘认出 memo say 已写过的两条并跳过');
  check(readFileSync(autoRawPath, 'utf8') === autoRaw, '跳过 memo say 已有内容后原文没有重复');

  // 之后真又重复说一句以前说过的短话：应当算新发生的一次，不被去重误吞。
  writeAutoEvents([
    { type: 'session', time: autoBase - 500 },
    { type: 'user/message', seq: 8, time: autoBase + 8000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '这句先由她手动存' }] } },
  ]);
  const autoRun4 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  autoRaw = readFileSync(autoRawPath, 'utf8');
  check(autoRun4.results.find((r) => r.sessionId === autoSid).added === 1 && countOf(autoRaw, '这句先由她手动存') === 2, '以前说过的话后来再说一次，仍会作为新原话落盘');

  const oldRawUnchanged = readFileSync(join(autoRoot, 'banks', oldBank, 'raw.md'), 'utf8');
  await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  check(readFileSync(join(autoRoot, 'banks', oldBank, 'raw.md'), 'utf8') === oldRawUnchanged && !oldRawUnchanged.includes('绑定之前就存在的旧发言'), '旧对话不会被自动落盘/自动导入');

  const legacyBank = '自动落盘旧标记测试';
  run(['new', legacyBank], 'memo new 自动落盘旧标记测试');
  const legacySid = 'session-autosave-legacy-0001';
  const legacyDir = join(home, '.dsh', 'sessions', '--test--', legacySid);
  mkdirSync(legacyDir, { recursive: true });
  const legacyLog = join(legacyDir, 'session.v4.jsonl.zstd');
  const writeLegacyEvents = (events) => writeFileSync(legacyLog, zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')));
  writeLegacyEvents([{ type: 'session', time: Date.now() - 10000 }]);
  env.DSH_SESSION_ID = legacySid;
  run(['use', legacyBank], 'memo use 自动落盘旧标记测试');
  const legacyMarkPath = join(autoRoot, 'banks', legacyBank, 'meta', '.imported.json');
  const legacyMarks = JSON.parse(readFileSync(legacyMarkPath, 'utf8'));
  delete legacyMarks[legacySid].autoSaveSince;
  writeFileSync(legacyMarkPath, `${JSON.stringify(legacyMarks, null, 2)}\n`, 'utf8');
  writeLegacyEvents([
    { type: 'session', time: Date.now() - 10000 },
    { type: 'turn/start', seq: 1, time: Date.now() - 5000 },
    { type: 'user/message', seq: 2, time: Date.now() - 4900, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '启用前旧消息不要倒灌' }] } },
    { type: 'assistant/message', seq: 3, time: Date.now() - 4000, data: { message: { content: [{ type: 'reasoning', text: '旧轮次隐藏推理' }] } } },
    { type: 'turn/end', seq: 4, time: Date.now() - 3000 },
    { type: 'turn/start', seq: 5, time: Date.now() - 1200 },
    { type: 'user/message', seq: 6, time: Date.now() - 1100, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '启用时刚开口的这一轮要接住' }] } },
  ]);
  const legacyBefore = readFileSync(join(autoRoot, 'banks', legacyBank, 'raw.md'), 'utf8');
  const legacyRun1 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  const legacyRawPath = join(autoRoot, 'banks', legacyBank, 'raw.md');
  const legacyStatePath = join(autoRoot, 'banks', legacyBank, 'state', 'autosave.json');
  const legacyState1 = JSON.parse(readFileSync(legacyStatePath, 'utf8'));
  check(readFileSync(legacyRawPath, 'utf8') === legacyBefore, '升级前已 marked-autoNew 的会话不把功能启用前的历史倒灌');
  check(Boolean(legacyState1.sessions && legacyState1.sessions[legacySid] && legacyState1.sessions[legacySid].baselinedAt && legacyState1.sessions[legacySid].lastSeq === 4), '旧 autoNew 会话从上一轮结束处建基线');
  writeLegacyEvents([
    { type: 'session', time: Date.now() - 10000 },
    { type: 'turn/start', seq: 1, time: Date.now() - 5000 },
    { type: 'user/message', seq: 2, time: Date.now() - 4900, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '启用前旧消息不要倒灌' }] } },
    { type: 'assistant/message', seq: 3, time: Date.now() - 4000, data: { message: { content: [{ type: 'reasoning', text: '旧轮次隐藏推理' }] } } },
    { type: 'turn/end', seq: 4, time: Date.now() - 3000 },
    { type: 'turn/start', seq: 5, time: Date.now() - 1200 },
    { type: 'user/message', seq: 6, time: Date.now() - 1100, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '启用时刚开口的这一轮要接住' }] } },
    { type: 'user/message', seq: 7, time: Date.now() + 1000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '启用后新消息要自动落盘' }] } },
  ]);
  const legacyRun2 = await autosaveLib.autoSaveAutoNewSessions(autoRoot);
  const legacyRaw = readFileSync(legacyRawPath, 'utf8');
  check(legacyRun2.results.find((r) => r.sessionId === legacySid).added === 2 && !legacyRaw.includes('启用前旧消息不要倒灌') && legacyRaw.includes('启用时刚开口的这一轮要接住') && legacyRaw.includes('启用后新消息要自动落盘'), '旧 autoNew 会话不补已结束旧轮，只接住启用时进行中的这一轮及以后的新消息');

  env.DSH_SESSION_ID = autoSid;
  const cliAutoRun = runTool('autosave.mjs', ['--once'], '手动 autosave.mjs --once 兜底入口仍然可用');
  check(String(cliAutoRun.stdout).includes('落盘检查完成：新增 0 条'), '手动 autosave --once 与插件共用进度、不重复写');
} finally {
  if (oldAutoDshHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = oldAutoDshHome;
  if (oldAutoEmbed === undefined) delete process.env.MEMO_AUTO_EMBED;
  else process.env.MEMO_AUTO_EMBED = oldAutoEmbed;
}

console.log('\n[24] 每库唯一最新对话：旧对话只读，只有最新能落盘，每日整理任务跟着最新');
{
  const latestTmp = mkdtempSync(join(tmpdir(), 'memo-latest-'));
  const latestHome = mkdtempSync(join(tmpdir(), 'memo-latest-home-'));
  const latestRoot = join(latestTmp, '.memo');
  const latestDataHome = join(latestHome, '.dsh');
  const latestLogs = join(latestDataHome, 'sessions', '--test--');
  const latestEnv = {
    ...process.env,
    USERPROFILE: latestHome,
    HOME: latestHome,
    DSH_HOME: latestDataHome,
    MEMO_DSH_HOME: latestDataHome,
    MEMO_HOME: latestRoot,
    MEMO_AUTO_EMBED: '0',
  };
  const latestRun = (sid, args, label, expectStatus = 0) => {
    const r = spawnSync(process.execPath, [CLI, ...args], {
      cwd: latestTmp,
      encoding: 'utf8',
      env: { ...latestEnv, DSH_SESSION_ID: sid },
      timeout: 60_000,
    });
    const ok = r.status === expectStatus;
    if (ok) {
      passed += 1;
      console.log(`  ✓ ${label}`);
    } else {
      failed += 1;
      console.log(`  ✗ ${label}（退出码 ${r.status}）`);
      const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
      if (out) console.log(out.split('\n').slice(0, 14).map((l) => `      ${l}`).join('\n'));
    }
    return r;
  };
  const latestOutput = (r) => `${r.stdout || ''}${r.stderr || ''}`;
  const writeLatestLog = (sid, events) => {
    const logDir = join(latestLogs, sid);
    mkdirSync(logDir, { recursive: true });
    writeFileSync(
      join(logDir, 'session.v4.jsonl.zstd'),
      zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')),
    );
  };
  const savedDsh = process.env.DSH_HOME;
  const savedMemoDsh = process.env.MEMO_DSH_HOME;
  const savedAuto = process.env.MEMO_AUTO_EMBED;
  process.env.DSH_HOME = latestDataHome;
  process.env.MEMO_DSH_HOME = latestDataHome;
  process.env.MEMO_AUTO_EMBED = '0';
  try {
    const latestBank = '唯一最新测试库';
    const latestRawPath = join(latestRoot, 'banks', latestBank, 'raw.md');
    const latestRegPath = join(latestRoot, 'banks.json');
    const readLatestReg = () => JSON.parse(readFileSync(latestRegPath, 'utf8'));
    const sidA = 'session-latest-a';
    const sidOld = 'session-old-b';
    const sidB = 'session-latest-b';

    latestRun(sidA, ['new', latestBank], 'memo new 唯一最新测试库');
    latestRun(sidA, ['use', latestBank], 'memo use 会把当前会话设为该库最新');
    let latestReg = readLatestReg();
    const firstCurrent = latestReg.current && latestReg.current[latestBank];
    check(
      Boolean(firstCurrent && firstCurrent.sessionId === sidA && Number.isFinite(Date.parse(firstCurrent.since))),
      'memo use 记录唯一最新对话和成为最新的时刻',
    );

    const oldTime = Date.now() - 60_000;
    writeLatestLog(sidOld, [
      { type: 'session', time: oldTime - 1000 },
      { type: 'user/message', seq: 1, time: oldTime, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '旧对话绑定前的旧发言' }] } },
    ]);
    const oldBind = plugin.bindSession({ memoryRoot: latestRoot }, sidOld, latestBank, latestRoot);
    latestReg = readLatestReg();
    check(oldBind.ok === true && latestReg.sessions[sidOld] === latestBank, '旧对话仍可绑定到有最新对话的库');
    check(
      Boolean(oldBind.newSession === false && oldBind.autoMarked === false && latestReg.current[latestBank].sessionId === sidA),
      '绑定一条旧对话不会顶替最新对话，也不会给它 autoNew 或写权',
    );

    const oldSay = latestRun(sidOld, ['say', '--say', '旧对话不该再写入', '--think', '不该写', '--reply', '不该写回复'], '非最新旧对话 memo say 被拒', 1);
    check(latestOutput(oldSay).includes('最新对话') && !readFileSync(latestRawPath, 'utf8').includes('旧对话不该再写入'), '旧对话即使刚绑定也不能写入原文');
    const oldClaim = latestRun(sidOld, ['claim'], '非最新旧对话 memo claim 不能抢写权', 1);
    check(latestOutput(oldClaim).includes('不能抢写权') || latestOutput(oldClaim).includes('最新对话'), 'claim 只允许当前最新对话');
    latestRun(sidA, ['say', '--say', '最新A说的一句', '--think', 'A的想法', '--reply', '收到A'], '最新对话照常能用 memo say');
    check(readFileSync(latestRawPath, 'utf8').includes('最新A说的一句'), '最新对话的话正常写进原文');

    writeLatestLog(sidB, [{ type: 'session', time: Date.now() - 1000 }]);
    const bindB = plugin.bindSession({ memoryRoot: latestRoot }, sidB, latestBank, latestRoot);
    latestReg = readLatestReg();
    check(
      Boolean(bindB.ok && bindB.newSession && latestReg.current[latestBank].sessionId === sidA),
      '新对话先绑定时是 autoNew，但在设最新前仍不影响当前唯一最新对话',
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    const bOldTime = Date.now();
    writeLatestLog(sidB, [
      { type: 'session', time: bOldTime - 500 },
      { type: 'user/message', seq: 1, time: bOldTime, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'B尚未成为最新时说的话' }] } },
      { type: 'assistant/message', seq: 2, time: bOldTime + 5, data: { message: { content: [{ type: 'text', text: 'B尚未成为最新时的回复' }] } } },
    ]);
    const notCurrentAuto = await autosaveLib.autoSaveAutoNewSessions(latestRoot);
    check(
      Boolean(notCurrentAuto.ok && !notCurrentAuto.results.some((r) => r.sessionId === sidB)),
      '只是 autoNew 但还没成为最新的新对话，不参与自动落盘',
    );
    check(!readFileSync(latestRawPath, 'utf8').includes('B尚未成为最新时'), '非最新的新对话不会偷偷写原文');

    await new Promise((resolve) => setTimeout(resolve, 30));
    const setB = await plugin.setLatestSession({ memoryRoot: latestRoot }, { bank: latestBank, sessionId: sidB }, null);
    latestReg = readLatestReg();
    check(
      Boolean(setB.ok && latestReg.current[latestBank].sessionId === sidB && latestReg.sessions[sidA] === latestBank),
      'setLatestSession 切换唯一最新对话，原最新对话仍留在同一库但变成只读',
    );
    latestRun(sidA, ['say', '--say', 'A失去最新后不该写', '--think', '不该写', '--reply', '不该写'], '被换下的旧最新对话不能再写', 1);
    check(!readFileSync(latestRawPath, 'utf8').includes('A失去最新后不该写'), '被换下的旧最新对话写不进原文');

    const bSince = Date.parse(latestReg.current[latestBank].since);
    const bNewTime = Math.max(Date.now(), bSince) + 50;
    writeLatestLog(sidB, [
      { type: 'session', time: bOldTime - 500 },
      { type: 'user/message', seq: 1, time: bOldTime, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'B尚未成为最新时说的话' }] } },
      { type: 'assistant/message', seq: 2, time: bOldTime + 5, data: { message: { content: [{ type: 'text', text: 'B尚未成为最新时的回复' }] } } },
      { type: 'user/message', seq: 3, time: bNewTime, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'B成为最前后才自动落盘' }] } },
      { type: 'assistant/message', seq: 4, time: bNewTime + 500, data: { message: { content: [{ type: 'text', text: 'B成为最新后的可见回复' }] } } },
    ]);
    const autoAfterSwitch = await autosaveLib.autoSaveAutoNewSessions(latestRoot);
    const switchedResult = autoAfterSwitch.results.find((r) => r.sessionId === sidB);
    const latestRawAfter = readFileSync(latestRawPath, 'utf8');
    check(
      Boolean(switchedResult && switchedResult.ok && switchedResult.added === 2),
      '只自动落盘新最新对话成为最新以后新发生的话',
    );
    check(
      latestRawAfter.includes('B成为最前后才自动落盘') && latestRawAfter.includes('B成为最新后的可见回复') &&
        !latestRawAfter.includes('B尚未成为最新时'),
      '成为最新前积压的发言不倒灌，成为最新后的可见对话正常进原文',
    );
    latestRun(sidB, ['say', '--say', 'B最新时自己说的一句', '--think', 'B想法', '--reply', '收到B'], '新最新对话可正常 memo say');
    check(readFileSync(latestRawPath, 'utf8').includes('B最新时自己说的一句'), '设为最新后人工写入也用当前对话');

    const sTasks = [];
    let sCount = 0;
    const sService = {
      list: async () => ({ items: sTasks.map((t) => ({ ...t, target: t.target ? { ...t.target } : t.target })) }),
      edit: async (req) => {
        const t = sTasks.find((x) => x.id === req.id);
        if (!t || req.action !== 'update' || !req.patch) return { code: 'bad' };
        const p = req.patch;
        if (p.timing && p.timing.daily) {
          t.kind = 'daily';
          t.time = p.timing.daily.time;
          t.timeZone = p.timing.daily.time_zone || t.timeZone || 'Asia/Shanghai';
          t.timing = p.timing;
        }
        if (p.title !== undefined) t.title = p.title;
        if (p.prompt !== undefined) t.prompt = p.prompt;
        if (p.target) t.target = { ...p.target };
        if (p.active === true) t.status = 'active';
        if (p.active === false) t.status = 'paused';
        return { ...t };
      },
      create: async (req) => {
        const t = {
          id: `latest-sched-${++sCount}`,
          kind: 'daily',
          time: req.timing.daily.time,
          timeZone: 'Asia/Shanghai',
          title: req.title,
          prompt: req.prompt,
          timing: req.timing,
          target: { ...req.target },
          status: 'active',
        };
        sTasks.push(t);
        return { ...t };
      },
    };
    const schedCreate = await plugin.setDailySchedule(
      { memoryRoot: latestRoot },
      { bank: latestBank, time: '21:15' },
      sService,
    );
    check(
      Boolean(schedCreate.ok && schedCreate.hasSchedule && schedCreate.time === '21:15' && schedCreate.targetSessionId === sidB && schedCreate.targetIsLatest),
      '设置每日整理时间时自动选中该库唯一最新对话',
    );
    check(
      Boolean(sTasks.length === 1 && sTasks[0].prompt.includes(`[moon-memory-bank:${encodeURIComponent(latestBank)}]`)),
      '新整理任务写入库标记，移出/取消后仍能认领原库任务',
    );

    const setA2 = await plugin.setLatestSession({ memoryRoot: latestRoot }, { bank: latestBank, sessionId: sidA }, sService);
    latestReg = readLatestReg();
    check(
      Boolean(setA2.ok && setA2.schedule && setA2.schedule.updated === 1 && sTasks[0].target.sessionId === sidA && sTasks[0].status === 'active'),
      '把旧对话手动设为最新后，同一库的每日整理任务改投这条新最新对话',
    );
    check(latestReg.current[latestBank].sessionId === sidA, '设回旧对话后它重新成为唯一最新并恢复写权');
    latestRun(sidB, ['say', '--say', 'B被换下后不该写', '--think', '不该写', '--reply', '不该写'], '新最新被手动换下后也立即只读', 1);
    check(!readFileSync(latestRawPath, 'utf8').includes('B被换下后不该写'), '自动保存的新对话被换下后也无法再写');

    const unbindA = await plugin.unbindSessionWithSchedule({ memoryRoot: latestRoot }, { bank: null, sessionId: sidA }, sService);
    latestReg = readLatestReg();
    check(
      Boolean(unbindA.ok && unbindA.wasLatest && latestReg.current[latestBank] === null && !Object.hasOwn(latestReg.sessions, sidA)),
      '移出最新对话后该库没有最新对话，旧会话不会被自动顶上',
    );
    check(
      Boolean(sTasks[0].status === 'paused' && sTasks[0].target.sessionId === sidA),
      '移出最新对话时暂停该库整理任务，保留任务和原目标',
    );
    const noLatestSet = await plugin.setDailySchedule({ memoryRoot: latestRoot }, { bank: latestBank, time: '22:10' }, sService);
    check(noLatestSet.ok === false && String(noLatestSet.error || '').includes('还没有最新对话'), '没有最新对话时明确拒绝设置整理时间，不偷偷排给旧会话');
    const pausedInfo = await plugin.getDailySchedule({ memoryRoot: latestRoot }, { bank: latestBank }, sService);
    check(pausedInfo.ok && pausedInfo.hasSchedule && pausedInfo.status === 'paused' && pausedInfo.targetIsLatest === false, '暂停后仍能找回原库任务并标明它不在最新对话上');

    const setB2 = await plugin.setLatestSession({ memoryRoot: latestRoot }, { bank: latestBank, sessionId: sidB }, sService);
    latestReg = readLatestReg();
    check(
      Boolean(setB2.ok && setB2.schedule && setB2.schedule.updated === 1 && sTasks.length === 1 && sTasks[0].status === 'active' && sTasks[0].target.sessionId === sidB && latestReg.current[latestBank].sessionId === sidB),
      '库重新选出最新对话后，原暂停任务恢复并指向新最新，不重复新建任务',
    );
    const activeInfo = await plugin.getDailySchedule({ memoryRoot: latestRoot }, { bank: latestBank }, sService);
    check(activeInfo.ok && activeInfo.hasSchedule && activeInfo.time === '21:15' && activeInfo.targetIsLatest === true, '恢复后的整理任务仍保留原时间并目标最新');

    const legacyRoot = join(mkdtempSync(join(tmpdir(), 'memo-legacy-current-')), '.memo');
    const legacyBankAuto = '升级旧最新测试';
    const legacyBankManual = '升级手工最新测试';
    for (const bank of [legacyBankAuto, legacyBankManual]) mkdirSync(join(legacyRoot, 'banks', bank, 'meta'), { recursive: true });
    const legacyAutoSid = 'session-legacy-auto-0001';
    const legacyAutoSince = '2026-12-20T00:00:00.000Z';
    writeFileSync(join(legacyRoot, 'banks', legacyBankAuto, 'meta', '.imported.json'), JSON.stringify({
      [legacyAutoSid]: { autoNew: true, autoSaveSince: legacyAutoSince, entries: 0 },
    }), 'utf8');
    writeFileSync(join(legacyRoot, 'banks.json'), JSON.stringify({
      workspaces: {},
      sessions: {
        'session-legacy-old-0001': legacyBankAuto,
        [legacyAutoSid]: legacyBankAuto,
        'session-legacy-manual-0001': legacyBankManual,
      },
      active: {
        [legacyBankAuto]: { 'session-legacy-old-0001': '2026-12-27T00:00:00.000Z', [legacyAutoSid]: '2026-12-27T01:00:00.000Z' },
        [legacyBankManual]: { 'session-legacy-manual-0001': '2026-12-26T12:00:00.000Z' },
      },
    }), 'utf8');
    const beforeMigrate = Date.now();
    const migrated = plugin.migrateLegacyCurrentPointers({ memoryRoot: legacyRoot });
    const migratedAgain = plugin.migrateLegacyCurrentPointers({ memoryRoot: legacyRoot });
    const migratedReg = JSON.parse(readFileSync(join(legacyRoot, 'banks.json'), 'utf8'));
    check(
      Boolean(migrated.ok && migrated.changed && migratedAgain.ok && migratedAgain.changed === false),
      '升级旧登记表会一次性固定最新对话，已有 current 后不会每次重选',
    );
    check(
      Boolean(migratedReg.current && migratedReg.current[legacyBankAuto] && migratedReg.current[legacyBankAuto].sessionId === legacyAutoSid && migratedReg.current[legacyBankAuto].since === legacyAutoSince),
      '旧 autoNew 会话迁移为最新时沿用原自动保存起点，不漏掉升级前的新发言',
    );
    check(
      Boolean(migratedReg.current && migratedReg.current[legacyBankManual] && migratedReg.current[legacyBankManual].sessionId === 'session-legacy-manual-0001' && Date.parse(migratedReg.current[legacyBankManual].since) >= beforeMigrate && Date.parse(migratedReg.current[legacyBankManual].since) <= Date.now() + 1000),
      '旧手工对话迁移为最新时从升级时刻起算，不把旧历史当作新对话倒灌',
    );
    migratedReg.active[legacyBankAuto]['session-legacy-old-0001'] = '2026-12-28T06:00:00.000Z';
    writeFileSync(join(legacyRoot, 'banks.json'), JSON.stringify(migratedReg), 'utf8');
    plugin.migrateLegacyCurrentPointers({ memoryRoot: legacyRoot });
    const noChurnReg = JSON.parse(readFileSync(join(legacyRoot, 'banks.json'), 'utf8'));
    check(noChurnReg.current[legacyBankAuto].sessionId === legacyAutoSid, '迁移固定后旧 active 再变化也不会自动把最新对话换走');
  } finally {
    if (savedDsh === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = savedDsh;
    if (savedMemoDsh === undefined) delete process.env.MEMO_DSH_HOME;
    else process.env.MEMO_DSH_HOME = savedMemoDsh;
    if (savedAuto === undefined) delete process.env.MEMO_AUTO_EMBED;
    else process.env.MEMO_AUTO_EMBED = savedAuto;
  }
}

console.log('\n[25] DSH 面板官方 UI 规范：Client locale、官方主题 token');
{
  const clientPath = join(PKG, 'plugin', 'client.js');
  const clientSource = readFileSync(clientPath, 'utf8');
  let definition;
  let styleEl;
  runInNewContext(clientSource, {
    window: { __ModuleLoader__: { load(def) { definition = def; } } },
    document: {
      createElement() {
        return { dataset: {}, textContent: '', remove() {} };
      },
      head: { appendChild(el) { styleEl = el; } },
    },
    fetch: (...args) => globalThis.fetch(...args),
  }, { filename: clientPath });
  const pkgName = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).name;
  check(Boolean(definition && definition.id === pkgName && typeof definition.factory === 'function'), 'client.js 的 ModuleLoader 工厂 id 必须与 package.json 的包名一致，避免重载时重复注册');

  let localeRevision = 0;
  let activeLocale = 'zh';
  const localeDictionaries = new Map();
  const localeListeners = new Set();
  const locale = {
    register(ns, dicts) {
      localeDictionaries.set(ns, dicts);
      localeRevision += 1;
      return () => {
        if (localeDictionaries.get(ns) === dicts) localeDictionaries.delete(ns);
        localeRevision += 1;
      };
    },
    bind(ns) {
      return (key, params) => {
        const dict = localeDictionaries.get(ns) || {};
        const template = (dict[activeLocale] && dict[activeLocale][key]) ?? (dict.en && dict.en[key]) ?? key;
        return params
          ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
          : template;
      };
    },
    subscribe(fn) {
      localeListeners.add(fn);
      return () => localeListeners.delete(fn);
    },
    getSnapshot() {
      return { active: activeLocale, revision: localeRevision };
    },
  };
  const fakeReact = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      return { type, props: props || {}, children };
    },
    useSyncExternalStore(subscribeFn, getSnapshot) {
      const unsubscribe = subscribeFn(() => {});
      if (typeof unsubscribe === 'function') unsubscribe();
      return getSnapshot();
    },
    useEffect() {},
  };
  const effects = [];
  const registrations = [];
  const services = {};
  const ctx = {
    locale,
    get(name) {
      return services[name];
    },
    effect(fn) {
      const dispose = fn();
      effects.push(dispose);
      return dispose;
    },
    slots: {
      inject(name, cb) {
        cb();
      },
      register(options, component) {
        registrations.push({ options, component });
        return () => {};
      },
    },
  };
  const bundle = definition.factory((id) => {
    if (id === 'react') return fakeReact;
    throw new Error(`unexpected require: ${id}`);
  });
  check(Array.isArray(bundle.inject) && bundle.inject.includes('locale'), '客户端声明使用官方 locale 服务');
  bundle.apply(ctx);

  const dicts = localeDictionaries.get('dsh-memory') || {};
  const zhDict = dicts.zh || {};
  const enDict = dicts.en || {};
  const keys = Object.keys(zhDict);
  const usedKeys = new Set([...clientSource.matchAll(/(?:\bT|\bt)\('([^']+)'/g)].map((m) => m[1]));
  check(keys.length > 100 && keys.length === Object.keys(enDict).length, '中英文资源完整且一一对应');
  check(Object.keys(enDict).every((k) => typeof enDict[k] === 'string' && enDict[k].length > 0), '英文资源没有空值');
  check(keys.every((k) => !/[\u4e00-\u9fff]/.test(enDict[k] || '')), '英文界面资源不含中文文案');
  check([...usedKeys].every((k) => Object.hasOwn(zhDict, k) && Object.hasOwn(enDict, k)), '代码使用的每个文案 key 都有中英文资源');
  check(keys.every((k) => Object.keys(zhDict[k].matchAll(/\{(\w+)\}/g)).length === 0 || [...zhDict[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join() === [...enDict[k].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()), '中英文模板占位符一致');

  const textOf = (node) => {
    if (node == null || node === false || node === true) return '';
    if (Array.isArray(node)) return node.map(textOf).join('');
    if (typeof node !== 'object') return String(node);
    return textOf(node.children);
  };
  const trigger = registrations.find((r) => r.options.id === 'dsh-memo.trigger');
  const zhTree = trigger.component({});
  const zhFirst = textOf(zhTree);
  check(zhFirst === '记忆' && zhTree.props.title === '记忆：哪些会话在用、位置卡、最近条目' && zhTree.props['aria-label'] === '记忆', '中文下触发器、标题与无障碍标签走 locale 字典');
  activeLocale = 'en';
  localeRevision += 1;
  for (const fn of localeListeners) fn();
  const enTree = trigger.component({});
  check(textOf(enTree) === 'Memory' && enTree.props.title === 'Memory: active conversations, position cards, recent entries' && enTree.props['aria-label'] === 'Memory', '切到英文后触发器即时使用英文资源');

  const panelRegistration = registrations.find((r) => r.options.id === 'dsh-memo.panel');
  const sessionsTab = panelRegistration.component;
  activeLocale = 'zh';
  localeRevision += 1;
  const zhPanel = sessionsTab();
  activeLocale = 'en';
  localeRevision += 1;
  const enPanel = sessionsTab();
  check(zhPanel === null && enPanel === null, '面板关闭时的渲染路径在两种语言下都正常');

  const css = styleEl && styleEl.textContent ? styleEl.textContent : '';
  const usedTokens = [...new Set([...css.matchAll(/--dsw-[a-z0-9-]+/g)].map((m) => m[0]))];
  const officialTokens = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
    '--dsw-alias-bg-overlay', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill',
  ]);
  check(usedTokens.length >= 8 && usedTokens.every((token) => officialTokens.has(token)), '样式只引用 DSH 官方主题 token');
  check(!/rgba?\(|hsla?\(|#[0-9a-fA-F]{3,8}\b/.test(css), '插件样式没有写死颜色（含遮罩、阴影）');
  const localeSource = readFileSync(join(PKG, 'plugin', 'locale', 'zh.json'), 'utf8');
  const localeSourceEn = readFileSync(join(PKG, 'plugin', 'locale', 'en.json'), 'utf8');
  check(localeSource.includes('其他主页面') && localeSource.includes('费用区下方') && localeSourceEn.includes('any other main page') && localeSourceEn.includes('below spending'), '插件介绍写明对话页与其他主页面的实际入口');

  // 库标题上的「新对话」按钮 + 三种只读状态：真实导入 / 自动保存 / 手动已载入。
  // 自动保存和已载入都只是状态：没有「停止自动保存」「标记已载入」
  // 「取消标记」这类按钮，界面只留导入 / 撤销导入这两个真实动作。
  activeLocale = 'zh';
  localeRevision += 1;
  const calls = [];
  let sessionsData = [
    { id: 's-current', title: '旧对话', bank: '示例库', imported: false, activeBatch: null, loadedKind: '', isLatest: false, cwd: 'E:\\work' },
    { id: 's-auto', title: '新开的那条', bank: '示例库', imported: true, activeBatch: null, loadedKind: 'auto', isLatest: true, cwd: 'E:\\work' },
    { id: 's-manual', title: '手工标的那条', bank: '示例库', imported: true, activeBatch: null, loadedKind: 'manual', isLatest: false, cwd: 'E:\\work' },
    { id: 's-batch', title: '真实导入的那条', bank: '示例库', imported: true, activeBatch: { id: 'batch-1' }, loadedKind: 'import', isLatest: false, cwd: 'E:\\work' },
  ];
  services.sessions = {
    list: {
      getSnapshot: () => ({
        byId: Object.fromEntries(sessionsData.map((s) => [s.id, { id: s.id, cwd: s.cwd, retainedBy: {} }])),
      }),
    },
    create: async (options) => {
      calls.push(['create', options]);
      return 's-new';
    },
    scope: (id) => ({
      conversation: {
        send: async (text) => {
          calls.push(['sendPrompt', id, text]);
        },
      },
    }),
  };
  services.uiWorkspace = {
    openSession: async (id) => {
      calls.push(['open', id]);
    },
  };
  services.workspaces = {
    list: {
      getSnapshot: () => ({
        items: [{ workspaceId: 'w-1', path: 'E:\\work', title: 'work', sessionIds: ['s-current'] }],
      }),
    },
  };
  const oldFetch = globalThis.fetch;
  const requests = [];
  let pendingAvailable = false;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const payload = options.body ? JSON.parse(options.body) : null;
    requests.push([target, payload]);
    if (target.endsWith('api/dsh-memo/sessions')) {
      return {
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          root: 'C:\\work\\.memo',
          banks: ['示例库', '新建空库'],
          sessions: sessionsData,
          counts: { 示例库: 5 },
          hidden: 0,
        }),
      };
    }
    if (target.endsWith('api/dsh-memo/bind')) {
      calls.push(['bind', payload]);
      sessionsData = [
        { id: payload.sessionId, title: '新对话', bank: payload.bank, imported: true, activeBatch: null, loadedKind: 'auto', isLatest: Boolean(payload.bank), cwd: 'E:\\work' },
        ...sessionsData,
      ];
      return { status: 200, text: async () => JSON.stringify({ ok: true, newSession: true, imported: true }) };
    }
    if (target.endsWith('api/dsh-memo/latest')) {
      calls.push(['latest', payload]);
      const old = sessionsData.find((s) => s.id === payload.sessionId);
      sessionsData = sessionsData.map((s) => ({
        ...s,
        isLatest: s.id === payload.sessionId ? true : (s.bank === payload.bank ? false : Boolean(s.isLatest)),
      }));
      if (!old) {
        sessionsData.unshift({
          id: payload.sessionId,
          title: '新对话',
          bank: payload.bank,
          imported: true,
          activeBatch: null,
          loadedKind: 'auto',
          isLatest: true,
          cwd: 'E:\\work',
        });
      } else {
        sessionsData = sessionsData.map((s) => (s.id === payload.sessionId ? { ...s, bank: payload.bank } : s));
      }
      return { status: 200, text: async () => JSON.stringify({ ok: true, newSession: !old, imported: true }) };
    }
    if (pendingAvailable && target.endsWith('api/dsh-memo/state')) {
      const bank = payload.bank || '示例库';
      return {
        status: 200,
        text: async () => JSON.stringify({
          ok: true, root: 'C:\\work\\.memo', bank, banks: ['示例库', '新建空库'], where: '', recent: [],
          total: 2, memoLines: 0, ledger: [], pendingDays: 1, pendingEntries: 2,
          sessionBound: true, boundBank: bank, generatedAt: '2026-01-01T00:00:00.000Z',
        }),
      };
    }
    if (pendingAvailable && (target.endsWith('api/dsh-memo/files') || target.endsWith('api/dsh-memo/schedule'))) {
      if (target.endsWith('api/dsh-memo/files')) {
        return { status: 200, text: async () => JSON.stringify({ ok: true, bank: payload.bank || '示例库', files: [] }) };
      }
      return { status: 200, text: async () => JSON.stringify({ ok: true, hasSchedule: true, time: '23:30' }) };
    }
    if (pendingAvailable && target.endsWith('api/dsh-memo/pending')) {
      return {
        status: 200,
        text: async () => JSON.stringify({
          ok: true, root: 'C:\\work\\.memo', bank: payload.bank || '示例库', dir: 'x',
          hasNotes: false, totalDays: 1, pendingDays: 1, pendingEntries: 2,
          pending: [{ day: '2026-01-01', entries: 2, covered: 0, missing: [1, 2], status: 'missing' }],
          days: [], prompt: '你是她，请补整理旧对话的记忆条。\n',
        }),
      };
    }
    return { status: 200, text: async () => JSON.stringify({ ok: false, error: 'not needed for this test' }) };
  };
  const expandTree = (node) => {
    if (Array.isArray(node)) return node.map(expandTree);
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') return expandTree(node.type(node.props || {}));
    return { ...node, children: Array.isArray(node.children) ? node.children.map(expandTree) : node.children };
  };
  const walkTree = (node, visit) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walkTree(child, visit);
      return;
    }
    visit(node);
    if (Array.isArray(node.children)) for (const child of node.children) walkTree(child, visit);
  };
  try {
    trigger.component({ sessionId: 's-current' });
    trigger.component({}).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const tree = expandTree(panelRegistration.component());
    const nodes = [];
    walkTree(tree, (node) => nodes.push(node));
    const rows = nodes.filter((node) => typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes('dshmemo-row'));
    const rowText = (needle) => textOf(rows.find((row) => textOf(row).includes(needle)) || {});
    const plainText = rowText('旧对话');
    const autoText = rowText('新开的那条');
    const manualText = rowText('手工标的那条');
    const batchText = rowText('真实导入的那条');
    const emptyBankHead = nodes.find((node) => node.props.className === 'dshmemo-group-head' && textOf(node).includes('新建空库'));
    const emptyBankNewButton = nodes.find((node) => node.type === 'button' && typeof node.props.className === 'string' && node.props.className.includes('dshmemo-groupnew') && String(node.props.title).includes('「新建空库」'));
    check(plainText.includes('导入') && !plainText.includes('已导入') && !plainText.includes('撤销导入') && !plainText.includes('标记已载入') && !plainText.includes('标记已导入'), '未导入的旧对话只留真实动作「导入」，不再有手动的「标记已载入」按钮');
    check(autoText.includes('自动保存') && !autoText.includes('停止自动保存') && !autoText.includes('取消标记') && !autoText.includes('撤销导入'), '新对话只显示自动保存徽章，不暴露停止操作，也不冒充已导入/撤销导入');
    check(manualText.includes('已载入') && !manualText.includes('取消标记') && !manualText.includes('撤销导入') && !manualText.includes('停止自动保存'), '手动已载入只显示只读徽章，不暴露取消标记，不和撤销导入混在一起');
    check(batchText.includes('撤销导入') && !batchText.includes('已导入') && !batchText.includes('取消标记'), '真实导入过的对话只显示下一步动作「撤销导入」，可撤回批次不受影响');
    check(Boolean(emptyBankHead && textOf(emptyBankHead).includes('0 个会话 · 0 条') && emptyBankNewButton && !emptyBankNewButton.props.disabled), '新建的空库马上显示在列表里，并带可用的「新对话」按钮，不会因为还没会话就消失');
    const newButton = nodes.find((node) => node.type === 'button' && typeof node.props.className === 'string' && node.props.className.includes('dshmemo-groupnew') && String(node.props.title).includes('「示例库」'));
    check(Boolean(newButton && textOf(newButton) === '新对话' && String(newButton.props.title).includes('「示例库」')), '库标题旁有带目标库说明的「新对话」按钮');
    check(Boolean(newButton) && newButton.props.disabled === false, '没有操作进行时「新对话」按钮可用');
    if (newButton) newButton.props.onClick({ stopPropagation() {} });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const createCall = calls.find((entry) => entry[0] === 'create');
    const latestCall = calls.find((entry) => entry[0] === 'latest');
    const order = calls.map((entry) => entry[0]);
    check(Boolean(createCall && createCall[1].workspaceId === 'w-1' && !Object.hasOwn(createCall[1], 'sessionId')), '新对话通过官方 sessions.create 在当前工作区强制创建，不复用已有空白会话');
    check(Boolean(latestCall && latestCall[1].sessionId === 's-new' && latestCall[1].bank === '示例库'), '新建后先把这个新会话绑定并设为所点库的最新对话');
    check(order.indexOf('create') >= 0 && order.indexOf('create') < order.indexOf('latest') && order.indexOf('latest') < order.indexOf('open') && calls.find((entry) => entry[0] === 'open')[1] === 's-new', '设为最新成功后才用官方 openSession 打开新对话');
    check(panelRegistration.component() === null, '新对话创建、绑定并打开后自动收起面板');

    // 面板里的会话主体应当能直接点开；右侧的导入/撤销/移出按钮不能受影响。
    trigger.component({}).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const reopen = () => {
      const reopened = [];
      walkTree(expandTree(panelRegistration.component()), (node) => reopened.push(node));
      const row = reopened.find((node) => typeof node.props.className === 'string' && node.props.className.split(/\s+/).includes('dshmemo-row') && textOf(node).includes('旧对话'));
      let main = null;
      walkTree(row, (node) => {
        if (node !== row && node.props && node.props.className === 'dshmemo-row-main') main = node;
      });
      return main;
    };
    const oldMain = reopen();
    check(Boolean(oldMain && oldMain.props.role === 'button' && oldMain.props.tabIndex === 0 && typeof oldMain.props.onClick === 'function' && typeof oldMain.props.onKeyDown === 'function'), '面板里的会话主体是可聚焦的按钮，带点击和键盘打开处理');
    if (oldMain) oldMain.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 60));
    check(calls.some((entry) => entry[0] === 'open' && entry[1] === 's-current'), '点击面板里的旧会话会用官方 uiWorkspace.openSession 跳到对应会话');
    const afterJumpTree = expandTree(panelRegistration.component());
    const afterJumpNodes = [];
    walkTree(afterJumpTree, (node) => afterJumpNodes.push(node));
    const currentMeta = afterJumpNodes.find((node) => node.props && node.props.className === 'dshmemo-current-meta');
    const lastStateRequest = requests.filter(([url]) => url.endsWith('api/dsh-memo/state')).pop();
    check(Boolean(afterJumpTree), '点击会话跳转后面板保持打开');
    check(Boolean(currentMeta) && textOf(currentMeta) === '已手动绑定「示例库」 · 旧对话已绑定，但不是最新对话（只读）', '跳转后面板的当前对话信息切到目标会话、绑定库及只读状态');
    check(Boolean(lastStateRequest && lastStateRequest[1].sessionId === 's-current' && lastStateRequest[1].bank === '示例库'), '跳转后面板按目标会话的 sessionId 和绑定库重新读取信息');
    const oldMainKeyboard = reopen();
    let prevented = false;
    let openedBefore = calls.filter((entry) => entry[0] === 'open' && entry[1] === 's-current').length;
    if (oldMainKeyboard) oldMainKeyboard.props.onKeyDown({ key: 'Enter', preventDefault() { prevented = true; } });
    await new Promise((resolve) => setTimeout(resolve, 30));
    check(prevented && calls.filter((entry) => entry[0] === 'open' && entry[1] === 's-current').length === openedBefore + 1, '在会话主体上按 Enter 也能打开对应会话');

    // 「开始整理记忆条」直接发到当前会话，不再让用户复制、粘贴。
    trigger.component({}).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    pendingAvailable = true;
    trigger.component({}).props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 60));
    const promptTree = expandTree(panelRegistration.component());
    const promptNodes = [];
    walkTree(promptTree, (node) => promptNodes.push(node));
    const promptButton = promptNodes.find((node) => node.type === 'button' && textOf(node) === '开始整理记忆条');
    check(Boolean(promptButton) && promptButton.props.disabled === false, '有待整理旧对话时显示可点击的「开始整理记忆条」');
    check(!textOf(promptTree).includes('复制提示词') && !textOf(promptTree).includes('收起提示词'), '待整理卡片不再要求复制、粘贴提示词');
    if (promptButton) promptButton.props.onClick();
    await new Promise((resolve) => setTimeout(resolve, 60));
    const sent = calls.filter((entry) => entry[0] === 'sendPrompt');
    check(sent.length === 1 && sent[0][1] === 's-current' && sent[0][2].includes('你是她'), '点击「开始整理记忆条」直接用官方 conversation.send 把提示词发给当前会话');
    check(panelRegistration.component() === null, '整理请求发出后面板收起，让她开始补整理记忆条');
  } finally {
    globalThis.fetch = oldFetch;
  }

  for (const dispose of effects.reverse()) if (typeof dispose === 'function') dispose();
  check(localeDictionaries.size === 0 && localeListeners.size === 0, '卸载时释放 locale 字典与订阅');
}

rmSync(dir, { recursive: true, force: true });
rmSync(home, { recursive: true, force: true });

console.log(`\n结果：通过 ${passed}，失败 ${failed}`);
process.exit(failed ? 1 : 0);
