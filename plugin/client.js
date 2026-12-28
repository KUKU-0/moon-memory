window.__ModuleLoader__.load({
  id: 'moon-memory',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const LOCALE_NS = 'dsh-memory';
    const LOCALE_DICTS = {
      zh: {
        'trigger.label': '记忆',
        'trigger.title': '记忆：哪些会话在用、位置卡、最近条目',
        'trigger.glyph': '记',
        'error.nonJson': '接口 {path} 返回了非 JSON（HTTP {status}）：{text}',
        'error.readSessions': '读不到会话清单',
        'error.read': '读取失败',
        'error.newNameRequired': '先给新库起个名字',
        'error.createBank': '建库失败',
        'error.noCwd': '找不到当前会话的工作目录，先在会话里说句话再试',
        'error.bind': '绑定失败',
        'error.newChatUnavailable': '当前 DSH 没有提供创建会话的官方接口',
        'error.newChatNoWorkspace': '找不到这个对话所在的工作区，请先打开一个工作区再试',
        'error.newChatBind': '新对话已经建好，但绑定到「{bank}」失败：{error}',
        'error.newChatOpen': '新对话已建立并绑定，但打开失败：{error}',
        'error.newChat': '新建对话失败',
        'error.import': '导入失败',
        'error.rollback': '撤销导入失败',
        'error.deleteNameMismatch': '库名不匹配，已取消删除',
        'error.delete': '删除失败',
        'error.readFile': '读取文件失败',
        'error.action': '操作失败',
        'error.readFiles': '读不到文件清单',
        'error.indexUnavailable': '索引状态不可用',
        'error.indexStart': '无法启动向量索引',
        'error.scheduleMissing': '先选择每天整理记忆条的时间',
        'error.scheduleSave': '保存整理时间失败',
        'error.openSession': '打开这个对话失败：{error}',
        'error.sendBackfill': '发送整理请求失败：{error}',
        'notice.unbound': '已解除绑定（没有写入或改动库内容）。',
        'notice.boundNew': '已绑定到「{bank}」，自动保存已开启：这是新对话，绑定前没有旧发言需要搬。',
        'notice.boundImported': '已绑定到「{bank}」。这条对话之前已经导入了，不会重复导入。',
        'notice.boundManual': '已手动绑定到「{bank}」。还没有导入任何内容；要导入旧对话请点那条对话上的「导入旧对话」。',
        'notice.latestSet': '已把这条设为「{bank}」的最新对话；旧对话停止写入，整理任务已跟过来。',
        'notice.importSkipped': '这条对话之前已经导入过，跳过。',
        'notice.imported': '已导入 {entries} 条（{session}），涉及 {days} 天；',
        'notice.importPending': '记忆条还差 {days} 天待整理（原文已可用），点上方「开始整理」。',
        'notice.importOriginalDone': '原文已进库。',
        'notice.importBatch': '批次：{batch}',
        'notice.rolledBackDirect': '已撤销这次导入，恢复到导入前快照（批次 {batch}）。',
        'notice.rolledBackPartial': '已撤销这次导入写入的 {removed} 条，涉及 {days} 天；位置卡请复核。',
        'notice.deleted': '已删除记忆库「{bank}」，整库已自动备份到：{dir}',
        'notice.vectorUpdated': '向量索引已更新（{indexed}/{current} 条）',
        'notice.vectorDone': '向量索引状态：{indexed}/{current} 条',
        'notice.vectorRebuilding': '正在重建向量索引…',
        'notice.vectorUpdating': '正在更新向量索引…',
        'notice.scheduleSaved': '已设置每天 {time} 整理记忆条',
        'notice.backfillSent': '整理请求已发到当前对话，她会接着补整理记忆条。',
        'error.vectorBuild': '向量索引建立失败（退出码 {code}）',
        'error.scheduleRead': '读取不到整理时间',
        'confirm.import': '导入旧对话到「{bank}」：\n对话：{label}\n\n会先在库里做一份永久快照备份，再把这条对话的旧内容全部写入原文。记忆条不会自动代写，导入后可点「开始整理记忆条」，由她自己整理。确定现在导入吗？',
        'confirm.rollback': '撤销导入：\n批次：{batch}\n目标库：{bank}\n\n如果导入后库里没有别的写入，会恢复到导入前的快照；如果已有正常写入，会只按来源/批次移除这次导入的条目并重建受影响日期的记忆条。撤销前也会先留快照。确定撤销吗？',
        'entry.source': '来源：{source}',
        'entry.thought': '想 {at}',
        'entry.act': '做：{act}',
        'session.untitled': '（未命名）',
        'session.openTitle': '打开这个对话',
        'session.current': '当前',
        'session.latest': '最新',
        'session.setLatest': '设为最新',
        'session.settingLatest': '切换中…',
        'session.setLatestTitle': '把这条设为「{bank}」的最新对话：只有它的新数据会入库，整理任务也跟它走',
        'session.assign': '放到…',
        'session.autoSaved': '自动保存',
        'session.manualLoaded': '已载入',
        'session.importTitle': '手动导入这条对话的旧内容到原文（会先备份；记忆条稍后由她自己整理）',
        'session.importing': '导入中…',
        'session.import': '导入',
        'session.rollbackTitle': '撤销这次导入（批次 {batch}，撤销前会先留快照）',
        'session.rollingBack': '撤销中…',
        'session.rollback': '撤销导入',
        'session.removeTitle': '解除这个对话和库的连接（不写库、不撤销已导入内容）',
        'session.remove': '移出',
        'current.title': '当前这个对话',
        'current.bound': '已手动绑定「{bank}」',
        'current.unbound': '还没绑定任何记忆库（只能手动选）',
        'current.unboundOption': '未绑定（不记记忆）',
        'current.latest': '最新对话：只有它的新数据会入库',
        'current.notLatest': '已绑定，但不是最新对话（只读）',
        'current.loading': '正在读会话清单…',
        'group.uncategorized': '未分类',
        'group.count': '{sessions} 个会话 · {entries} 条',
        'group.looseCount': '{sessions} 个会话 · 不写记忆',
        'group.viewFilesTitle': '查看「{bank}」库里的文件',
        'group.files': '文件',
        'group.deleteTitle': '删除「{bank}」库（删除前会自动整库备份到 backups/deleted/）',
        'group.deleting': '删除中…',
        'group.delete': '删除',
        'group.newChatTitle': '在当前工作区新建一个对话，并绑定到「{bank}」',
        'group.newChat': '新对话',
        'group.newChatCreating': '新建中…',
        'sessions.listTip': '列出的 {shown} 个都是真聊过的；另外 {hidden} 个空会话（开过、没说话）没列出。',
        'sessions.bankLocation': ' 库在 ',
        'schedule.set': '已设置：每天 {time} 整理记忆条',
        'schedule.unset': '还没有设置每日整理计划',
        'schedule.loading': '读取中…',
        'schedule.label': '每天整理记忆条时间',
        'schedule.saving': '保存中…',
        'schedule.save': '保存时间',
        'schedule.defaultTime': '—',
        'new.placeholder': '新记忆库的名字（比如：项目A）',
        'new.creating': '新建中…',
        'new.create': '建',
        'common.cancel': '取消',
        'common.loading': '读取中…',
        'common.deleting': '删除中…',
        'common.confirmDelete': '确认删除',
        'new.button': '＋ 新建一个记忆库',
        'path.noCwd': '（无工作目录）',
        'time.justNow': '刚刚',
        'time.minutes': '{n} 分钟前',
        'time.hours': '{n} 小时前',
        'time.days': '{n} 天前',
        'files.listUnavailable': '读不到文件清单',
        'files.pick': '点左边的文件看内容。',
        'files.notLoaded': '还没读出来。',
        'files.entriesHead': '{name} · 共 {total} 条（新的排在前面）',
        'files.noEntries': '（还没有条目）',
        'files.empty': '（空文件）',
        'files.bankWhere': '库「{bank}」在哪',
        'files.boundSessions': '会话绑定：{n} 个',
        'files.backups': '另有 {n} 个备份文件（不列）',
        'files.title': '文件',
        'files.contentsTitle': '文件内容',
        'files.switchHint': '点左边切换',
        'files.copyAgents': '复制 AGENTS 段',
        'files.coreTip': '根目录只有三份核心文件：原文只增不改；记忆条会变短；位置卡每天覆盖重写。导入标记、日志、状态和备份已收进 meta / logs / state / backups / legacy 子目录。',
        'init.noBank': '这个项目还没有记忆库',
        'init.unknownCwd': '（不知道当前会话的工作目录）',
        'init.intro': '建好之后，AI 就在这个项目里接着自己记。',
        'init.placeholder': '库的名字（默认 我的AI）',
        'init.creating': '建库中…',
        'init.create': '在这里建库',
        'content.whereTitle': '位置卡 · where.md',
        'content.noWhere': '（还没有位置卡）',
        'content.recentTitle': '最近 {n} 条 · 原文',
        'content.ledgerTitle': '对账 · check.log',
        'panel.banks': '库',
        'panel.back': '← 返回',
        'panel.refresh': '刷新',
        'panel.close': '关闭',
        'delete.title': '删除记忆库「{bank}」？',
        'delete.warning': '会先把整个库完整备份到 backups/deleted/，再删除库目录和会话绑定。请输入库名确认：',
        'pending.title': '旧对话待整理进记忆条：{days} 天，{entries} 条',
        'pending.hasNotes': '已有记忆条：保留已有段，只补还没整理的日期和条目。',
        'pending.firstNotes': '还没有记忆条：由她自己读原文，给下一个自己写第一版。',
        'pending.dayMissing': '{day}（缺 {n} 条）',
        'pending.dayEntries': '{day}（{n} 条）',
        'pending.moreDays': '… 还有 {n} 天',
        'pending.start': '开始整理记忆条',
        'pending.sending': '正在发送整理请求…',
        'footer.original': '原文 {n} 条',
        'footer.notes': '记忆条 {n} 行',
        'footer.bank': '库：{bank}',
      },
      en: {
        'trigger.label': 'Memory',
        'trigger.title': 'Memory: active conversations, position cards, recent entries',
        'trigger.glyph': 'M',
        'error.nonJson': 'Endpoint {path} returned non-JSON (HTTP {status}): {text}',
        'error.readSessions': 'Could not load the conversation list',
        'error.read': 'Load failed',
        'error.newNameRequired': 'Give the new bank a name first',
        'error.createBank': 'Could not create the bank',
        'error.noCwd': 'Could not find the working directory for this conversation. Send a message in it and try again.',
        'error.bind': 'Could not bind this conversation',
        'error.newChatUnavailable': 'This DSH version does not provide the official new-conversation interface',
        'error.newChatNoWorkspace': 'Could not tell which workspace this conversation belongs to. Open a workspace first and try again.',
        'error.newChatBind': 'The new conversation was created, but binding it to “{bank}” failed: {error}',
        'error.newChatOpen': 'The new conversation was created and bound, but opening it failed: {error}',
        'error.newChat': 'Could not create a new conversation',
        'error.import': 'Import failed',
        'error.rollback': 'Undo failed',
        'error.deleteNameMismatch': 'The bank name does not match; deletion cancelled',
        'error.delete': 'Delete failed',
        'error.readFile': 'Could not load the file',
        'error.action': 'Action failed',
        'error.readFiles': 'Could not load the file list',
        'error.indexUnavailable': 'Index status is unavailable',
        'error.indexStart': 'Could not start the vector index',
        'error.scheduleMissing': 'Choose a daily memory-note time first',
        'error.scheduleSave': 'Could not save the schedule',
        'error.openSession': 'Could not open this conversation: {error}',
        'error.sendBackfill': 'Could not send the organization request: {error}',
        'notice.unbound': 'Unbound. Nothing was written to or changed in the bank.',
        'notice.boundNew': 'Bound to “{bank}” with auto-save on. This is a new conversation with no earlier messages to bring over.',
        'notice.boundImported': 'Bound to “{bank}”. This conversation was already imported and will not be imported again.',
        'notice.boundManual': 'Manually bound to “{bank}”. Nothing has been imported yet. To import old messages, click “Import old conversation” on that row.',
        'notice.latestSet': 'Made this the latest conversation for “{bank}”. Older conversations stop writing and the organizing task now targets it.',
        'notice.importSkipped': 'This conversation was already imported; skipped.',
        'notice.imported': 'Imported {entries} entries ({session}) across {days} days; ',
        'notice.importPending': 'Memory notes still need {days} days of organizing (the original text is available). Click “Start organizing” above.',
        'notice.importOriginalDone': 'The original text is in the bank.',
        'notice.importBatch': 'Batch: {batch}',
        'notice.rolledBackDirect': 'Undid the import and restored the pre-import snapshot (batch {batch}).',
        'notice.rolledBackPartial': 'Undid the import: removed {removed} entries across {days} days; please review the position card.',
        'notice.deleted': 'Deleted the “{bank}” memory bank. Full backup saved to: {dir}',
        'notice.vectorUpdated': 'Vector index updated ({indexed}/{current} entries)',
        'notice.vectorDone': 'Vector index status: {indexed}/{current} entries',
        'notice.vectorRebuilding': 'Rebuilding the vector index…',
        'notice.vectorUpdating': 'Updating the vector index…',
        'notice.scheduleSaved': 'Daily memory-note time set to {time}',
        'notice.backfillSent': 'The organization request was sent to this conversation. She will continue filling in the memory notes.',
        'error.vectorBuild': 'Vector index build failed (exit code {code})',
        'error.scheduleRead': 'Could not load the schedule',
        'confirm.import': 'Import an old conversation into “{bank}”?\nConversation: {label}\n\nA permanent snapshot backup is saved in the bank first, then all old messages are written to the original text. Memory notes are not written automatically; after importing, click “Start organizing memory notes” and she will organize them. Import now?',
        'confirm.rollback': 'Undo this import?\nBatch: {batch}\nTarget bank: {bank}\n\nIf nothing else was written after the import, the bank is restored to its pre-import snapshot. If newer entries exist, only entries from this import are removed by source/batch and affected memory notes are rebuilt. A snapshot is saved before undoing. Undo now?',
        'entry.source': 'Source: {source}',
        'entry.thought': 'Thought {at}',
        'entry.act': 'Did: {act}',
        'session.untitled': '(Untitled)',
        'session.openTitle': 'Open this conversation',
        'session.current': 'Current',
        'session.latest': 'Latest',
        'session.setLatest': 'Make latest',
        'session.settingLatest': 'Switching…',
        'session.setLatestTitle': 'Make this the latest conversation for “{bank}”. Only its new data is saved, and the organizing task follows it.',
        'session.assign': 'Move to…',
        'session.autoSaved': 'Auto-save',
        'session.manualLoaded': 'Loaded',
        'session.importTitle': 'Manually import this conversation’s older messages into the original text (backed up first; she writes memory notes later)',
        'session.importing': 'Importing…',
        'session.import': 'Import',
        'session.rollbackTitle': 'Undo this import (batch {batch}; a snapshot is saved first)',
        'session.rollingBack': 'Undoing…',
        'session.rollback': 'Undo import',
        'session.removeTitle': 'Unbind this conversation from the bank (does not write to the bank or undo an import)',
        'session.remove': 'Unbind',
        'current.title': 'Current conversation',
        'current.bound': 'Manually bound to “{bank}”',
        'current.unbound': 'No memory bank is bound yet (choose one manually)',
        'current.unboundOption': 'Unbound (not recorded)',
        'current.latest': 'Latest conversation: only its new data is saved',
        'current.notLatest': 'Bound, but not the latest conversation (read-only)',
        'current.loading': 'Loading conversations…',
        'group.uncategorized': 'Uncategorized',
        'group.count': '{sessions} conversations · {entries} entries',
        'group.looseCount': '{sessions} conversations · not recorded',
        'group.viewFilesTitle': 'View files in the “{bank}” bank',
        'group.files': 'Files',
        'group.deleteTitle': 'Delete the “{bank}” bank (a full backup is saved to backups/deleted/ first)',
        'group.deleting': 'Deleting…',
        'group.delete': 'Delete',
        'group.newChatTitle': 'Create a new conversation in the current workspace and bind it to “{bank}”',
        'group.newChat': 'New chat',
        'group.newChatCreating': 'Creating…',
        'sessions.listTip': 'All {shown} listed conversations have real messages; {hidden} empty conversations (opened but never used) are not listed.',
        'sessions.bankLocation': ' Banks in ',
        'schedule.set': 'Scheduled: organize memory notes daily at {time}',
        'schedule.unset': 'No daily schedule yet',
        'schedule.loading': 'Loading…',
        'schedule.label': 'Daily memory-note time',
        'schedule.saving': 'Saving…',
        'schedule.save': 'Save time',
        'schedule.defaultTime': '—',
        'new.placeholder': 'Name for the new memory bank (for example, Project A)',
        'new.creating': 'Creating…',
        'new.create': 'Create',
        'common.cancel': 'Cancel',
        'common.loading': 'Loading…',
        'common.deleting': 'Deleting…',
        'common.confirmDelete': 'Delete bank',
        'new.button': '+ New memory bank',
        'path.noCwd': '(No working directory)',
        'time.justNow': 'just now',
        'time.minutes': '{n} min ago',
        'time.hours': '{n}h ago',
        'time.days': '{n}d ago',
        'files.listUnavailable': 'Could not load the file list',
        'files.pick': 'Select a file on the left to view its contents.',
        'files.notLoaded': 'Not loaded yet.',
        'files.entriesHead': '{name} · {total} entries (newest first)',
        'files.noEntries': '(No entries yet)',
        'files.empty': '(Empty file)',
        'files.bankWhere': 'Where is the “{bank}” bank?',
        'files.boundSessions': 'Bound conversations: {n}',
        'files.backups': 'Plus {n} backup files (not listed)',
        'files.title': 'Files',
        'files.contentsTitle': 'File contents',
        'files.switchHint': 'Select a file on the left to switch',
        'files.copyAgents': 'Copy AGENTS section',
        'files.coreTip': 'The bank root holds just three core files: the original text is append-only, memory notes shrink over time, and the position card is rewritten daily. Import marks, logs, state, and backups live in meta / logs / state / backups / legacy.',
        'init.noBank': 'This project has no memory bank yet',
        'init.unknownCwd': '(Working directory of the current conversation is unknown)',
        'init.intro': 'Once created, the AI keeps its memory here for this project.',
        'init.placeholder': 'Bank name (leave empty for the default)',
        'init.creating': 'Creating…',
        'init.create': 'Create bank here',
        'content.whereTitle': 'Position card · where.md',
        'content.noWhere': '(No position card yet)',
        'content.recentTitle': 'Latest {n} entries · original',
        'content.ledgerTitle': 'Ledger',
        'panel.banks': 'Banks',
        'panel.back': '← Back',
        'panel.refresh': 'Refresh',
        'panel.close': 'Close',
        'delete.title': 'Delete the “{bank}” memory bank?',
        'delete.warning': 'A full backup is saved to backups/deleted/ first, then the bank directory and conversation bindings are deleted. Type the bank name to confirm:',
        'pending.title': 'Old conversations waiting to be organized into memory notes: {days} days, {entries} entries',
        'pending.hasNotes': 'Memory notes exist: existing sections are kept; only missing dates and entries are added.',
        'pending.firstNotes': 'No memory notes yet. She will read the original text and write the first version for her next self.',
        'pending.dayMissing': '{day} ({n} missing)',
        'pending.dayEntries': '{day} ({n} entries)',
        'pending.moreDays': '… {n} more days',
        'pending.start': 'Start organizing memory notes',
        'pending.sending': 'Sending organization request…',
        'footer.original': 'Original {n} entries',
        'footer.notes': 'Memory notes {n} lines',
        'footer.bank': 'Bank: {bank}',
      },
    };
    function fallbackTranslate(key, params) {
      const template = LOCALE_DICTS.zh[key] ?? key;
      return params
        ? template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
        : template;
    }
    let translate = fallbackTranslate;
    let localeFace = null;
    let runtimeCtx = null;
    function T(key, params) {
      return translate(key, params);
    }
    function useT() {
      if (localeFace) {
        React.useSyncExternalStore(localeFace.subscribe, localeFace.getSnapshot, localeFace.getSnapshot);
      }
      return translate;
    }

    function runtimeService(name) {
      if (!runtimeCtx || typeof runtimeCtx.get !== 'function') return null;
      try {
        return runtimeCtx.get(name) || null;
      } catch {
        return null;
      }
    }

    function samePath(a, b) {
      const clean = (value) => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      return Boolean(a && b) && clean(a) === clean(b);
    }

    // ── 共享状态 ───────────────────────────────────────────────────
    // useSyncExternalStore 按对象身份比较快照：所以每次变更都要换新对象。
    const listeners = new Set();
    let state = {
      open: false,
      tab: 'sessions',
      loading: false,
      error: '',
      notice: '',
      data: null,
      sessions: null,
      files: null,
      selectedFile: '',
      fileData: null,
      fileLoading: false,
      fileError: '',
      pending: null,
      pendingLoading: false,
      indexInfo: null,
      indexBuilding: false,
      scheduleInfo: null,
      scheduleTime: '',
      scheduleSaving: false,
      deleteConfirm: '',
      deleteInput: '',
      backfillSending: false,
      openingSessionId: '',
      promptText: '',
      sessionId: '',
      busy: '',
      root: '',
      initName: '',
      creating: false,
      newBankName: '',
    };

    function emit() {
      for (const fn of listeners) fn();
    }
    function patch(next) {
      state = { ...state, ...next };
      emit();
    }
    function subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
    function snapshot() {
      return state;
    }
    function useStore() {
      return React.useSyncExternalStore(subscribe, snapshot, snapshot);
    }

    async function post(path, body) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      const text = await response.text();
      try {
        return text ? JSON.parse(text) : {};
      } catch {
        return {
          ok: false,
          error: T('error.nonJson', {
            path,
            status: response.status,
            text: text.slice(0, 100),
          }),
        };
      }
    }

    async function loadSessions() {
      try {
        const body = await post('api/dsh-memo/sessions');
        if (!body.ok) {
          patch({ error: body.error || T('error.readSessions') });
          return;
        }
        patch({ sessions: body });
      } catch (error) {
        patch({ error: String((error && error.message) || error) });
      }
    }

    async function loadBank(bank) {
      patch({ loading: true, error: '' });
      try {
        const body = await post('api/dsh-memo/state', {
          ...(bank ? { bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({
            loading: false,
            error: body.error || T('error.read'),
            pending: null,
            data: body.banks ? { ...body, recent: [], where: '' } : state.data,
          });
        } else {
          patch({ loading: false, data: body, root: state.root || body.root || '' });
          await loadFiles(body.bank);
          if (body.sessionBound && (!body.boundBank || body.boundBank === body.bank)) {
            await loadPending(body.bank);
          } else {
            patch({ pending: null, promptText: '' });
          }
          await loadSchedule();
        }
      } catch (error) {
        patch({ loading: false, error: String((error && error.message) || error) });
      }
    }

    function currentCwd(snap) {
      const list = (snap.sessions && snap.sessions.sessions) || [];
      const hit = list.find((s) => s.id === snap.sessionId);
      return hit && hit.cwd ? hit.cwd : '';
    }

    // 直接在某个库上开一条全新的会话：用官方 Client 服务建会话、先绑定、
    // 再切过去。不使用连接空白草稿的接口，免得误复用已绑到别的库的草稿。
    async function createChatForBank(bank) {
      if (!bank || state.busy) return;
      const sessions = runtimeService('sessions');
      const uiWorkspace = runtimeService('uiWorkspace');
      const workspaces = runtimeService('workspaces');
      if (
        !sessions ||
        typeof sessions.create !== 'function' ||
        !uiWorkspace ||
        typeof uiWorkspace.openSession !== 'function'
      ) {
        patch({ error: T('error.newChatUnavailable') });
        return;
      }

      const busyKey = `newchat:${bank}`;
      patch({ busy: busyKey, error: '', notice: '' });
      let sessionId = '';
      let bound = false;
      try {
        const sessionList =
          sessions.list && typeof sessions.list.getSnapshot === 'function'
            ? sessions.list.getSnapshot()
            : null;
        const byId = (sessionList && sessionList.byId) || {};
        let currentId = state.sessionId;
        let currentRow = currentId ? byId[currentId] : null;
        if (!currentRow) {
          const retainedId = Object.keys(byId).find(
            (id) => byId[id] && byId[id].retainedBy && (byId[id].retainedBy.mainView || 0) > 0,
          );
          if (retainedId) {
            currentId = retainedId;
            currentRow = byId[retainedId];
          }
        }
        const cwd = (currentRow && currentRow.cwd) || currentCwd(state) || '';
        const workspaceSnapshot =
          workspaces && workspaces.list && typeof workspaces.list.getSnapshot === 'function'
            ? workspaces.list.getSnapshot()
            : null;
        const workspaceItems =
          workspaceSnapshot && Array.isArray(workspaceSnapshot.items) ? workspaceSnapshot.items : [];
        let workspaceId = '';
        const owner = workspaceItems.find(
          (item) => item && Array.isArray(item.sessionIds) && currentId && item.sessionIds.includes(currentId),
        );
        if (owner) workspaceId = owner.workspaceId || '';
        if (!workspaceId && cwd) {
          const match = workspaceItems.find((item) => item && samePath(item.path, cwd));
          if (match) workspaceId = match.workspaceId || '';
        }
        if (!workspaceId) {
          patch({ busy: '', error: T('error.newChatNoWorkspace') });
          return;
        }

        sessionId = await sessions.create({ workspaceId });
        if (!sessionId) throw new Error('empty session id');
        const body = await post('api/dsh-memo/latest', {
          sessionId,
          bank,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body.ok) {
          patch({
            busy: '',
            error: T('error.newChatBind', { bank, error: body.error || T('error.bind') }),
          });
          return;
        }
        bound = true;
        await loadSessions();
        patch({ sessionId });
        try {
          await uiWorkspace.openSession(sessionId);
        } catch (error) {
          patch({
            busy: '',
            sessionId,
            error: T('error.newChatOpen', { error: String((error && error.message) || error) }),
          });
          return;
        }
        patch({ busy: '', sessionId, open: false, notice: '' });
      } catch (error) {
        const detail = String((error && error.message) || error);
        patch({
          busy: '',
          error: sessionId
            ? bound
              ? detail
              : T('error.newChatBind', { bank, error: detail })
            : T('error.newChat') + ': ' + detail,
        });
      }
    }

    async function createBank() {
      const name = String(state.newBankName || '').trim();
      if (!name) {
        patch({ error: T('error.newNameRequired') });
        return;
      }
      patch({ busy: 'new', error: '' });
      try {
        const body = await post('api/dsh-memo/new', {
          bank: name,
          sessionId: state.sessionId,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.createBank') });
          return;
        }
        patch({ busy: '', creating: false, newBankName: '' });
        await loadSessions();
        await loadBank(body.bank);
        await loadFiles(body.bank);
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function doInit() {
      const cwd = currentCwd(state);
      if (!cwd) {
        patch({ error: T('error.noCwd') });
        return;
      }
      patch({ busy: 'init', error: '' });
      try {
        const body = await post('api/dsh-memo/init', {
          cwd,
          bank: state.initName || '',
          sessionId: state.sessionId,
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.createBank') });
          return;
        }
        patch({ busy: '', root: body.root });
        await loadSessions();
        await loadBank(body.bank);
        await loadFiles(body.bank);
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function bind(sessionId, bank) {
      if (!sessionId) return;
      patch({ busy: sessionId, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/bind', {
          sessionId,
          bank,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.bind') });
          return;
        }
        await loadSessions();
        const notice = !bank
          ? T('notice.unbound')
          : body.newSession && body.imported
            ? T('notice.boundNew', { bank })
            : body.imported
              ? T('notice.boundImported', { bank })
              : T('notice.boundManual', { bank });
        patch({ busy: '', notice });
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function makeLatest(sessionId, bank) {
      if (!sessionId || !bank) return;
      patch({ busy: `latest:${sessionId}`, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/latest', {
          sessionId,
          bank,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body || !body.ok) {
          patch({ busy: '', error: (body && body.error) || T('error.bind') });
          return;
        }
        await loadSessions();
        await loadBank(bank);
        patch({ busy: '', notice: T('notice.latestSet', { bank }) });
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function importSession(sessionId, bank) {
      if (!sessionId || !bank) return;
      const snap = state;
      const list = (snap.sessions && snap.sessions.sessions) || [];
      const hit = list.find((s) => s.id === sessionId);
      const label = (hit && hit.title) || sessionId;
      const okConfirm =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(T('confirm.import', { bank, label }))
          : true;
      if (!okConfirm) return;
      patch({ busy: `import:${sessionId}`, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/import', {
          sessionId,
          bank,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.import') });
          return;
        }
        let msg;
        if (body.skipped) msg = body.reason || T('notice.importSkipped');
        else {
          const days = Array.isArray(body.days) ? body.days.length : 0;
          const pendDays = typeof body.pendingDays === 'number' ? body.pendingDays : null;
          msg =
            T('notice.imported', {
              entries: body.entries || 0,
              session: body.sessionId || sessionId,
              days,
            }) +
            (pendDays !== null
              ? T('notice.importPending', { days: pendDays })
              : T('notice.importOriginalDone')) +
            T('notice.importBatch', { batch: body.batchId || '' });
        }
        await loadSessions();
        const currentBank = state.data && state.data.bank;
        if (currentBank === bank) {
          await loadBank(bank);
          await loadFiles(bank);
        }
        patch({ busy: '', notice: msg });
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function rollbackBatch(sessionId, bank, batchId) {
      if (!batchId || !bank) return;
      const okConfirm =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(T('confirm.rollback', { batch: batchId, bank }))
          : true;
      if (!okConfirm) return;
      patch({ busy: `rollback:${sessionId}`, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/rollback', {
          bank,
          batchId,
          ...(state.root ? { root: state.root } : {}),
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.rollback') });
          return;
        }
        const msg =
          body.mode === 'direct-rollback'
            ? T('notice.rolledBackDirect', { batch: batchId })
            : T('notice.rolledBackPartial', {
                removed: body.removedEntries || 0,
                days: (body.affectedDays || []).length,
              });
        await loadSessions();
        const currentBank = state.data && state.data.bank;
        if (currentBank === bank) {
          await loadBank(bank);
          await loadFiles(bank);
        }
        patch({ busy: '', notice: msg });
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function confirmDelete() {
      const bank = state.deleteConfirm;
      if (!bank) return;
      if (String(state.deleteInput || '').trim() !== bank) {
        patch({ error: T('error.deleteNameMismatch') });
        return;
      }
      patch({ deleteConfirm: '', deleteInput: '' });
      await deleteBank(bank);
    }

    async function deleteBank(bank) {
      if (!bank) return;
      patch({ busy: `delete:${bank}`, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/delete', {
          bank,
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({ busy: '', error: body.error || T('error.delete') });
          return;
        }
        const wasCurrent = state.data && state.data.bank === bank;
        await loadSessions();
        if (wasCurrent) {
          patch({ selectedFile: '', fileData: null, fileError: '' });
          await loadBank();
        } else {
          await loadFiles(state.data && state.data.bank);
        }
        patch({
          busy: '',
          notice: T('notice.deleted', { bank, dir: body.backupDir }),
        });
      } catch (error) {
        patch({ busy: '', error: String((error && error.message) || error) });
      }
    }

    async function loadFile(bank, name) {
      if (!name) {
        patch({ selectedFile: '', fileData: null, fileLoading: false, fileError: '' });
        return;
      }
      patch({ selectedFile: name, fileLoading: true, fileError: '' });
      try {
        const body = await post('api/dsh-memo/file', {
          name,
          ...(bank ? { bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({ fileLoading: false, fileError: body.error || T('error.readFile'), fileData: null });
          return;
        }
        patch({ fileLoading: false, fileData: body });
      } catch (error) {
        patch({ fileLoading: false, fileError: String((error && error.message) || error), fileData: null });
      }
    }

    async function loadPending(bank) {
      patch({ pendingLoading: true });
      try {
        const body = await post('api/dsh-memo/pending', {
          ...(bank ? { bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({ pendingLoading: false, pending: null });
          return;
        }
        patch({ pendingLoading: false, pending: body, promptText: body.prompt || '' });
      } catch (error) {
        patch({ pendingLoading: false });
      }
    }

    let indexPollTimer = null;
    function stopIndexPoll() {
      if (indexPollTimer) {
        clearTimeout(indexPollTimer);
        indexPollTimer = null;
      }
    }
    function scheduleIndexPoll(bank) {
      stopIndexPoll();
      indexPollTimer = setTimeout(async () => {
        indexPollTimer = null;
        try {
          const body = await post('api/dsh-memo/index', {
            action: 'status',
            ...(bank ? { bank } : {}),
            ...(state.root ? { root: state.root } : {}),
            ...(state.sessionId ? { sessionId: state.sessionId } : {}),
          });
          patch({ indexInfo: body, indexBuilding: Boolean(body && body.running) });
          if (body && body.running) {
            scheduleIndexPoll(bank);
          } else {
            const st = (body && body.status) || {};
            if (body && body.exitCode === 0) {
              patch({
                notice: T('notice.vectorUpdated', {
                  indexed: st.indexed ?? 0,
                  current: st.current ?? 0,
                }),
              });
            } else if (body && body.exitCode != null) {
              patch({ error: T('error.vectorBuild', { code: body.exitCode }) });
            }
          }
        } catch (error) {
          patch({
            indexBuilding: false,
            indexInfo: { ok: false, error: String((error && error.message) || error) },
          });
        }
      }, 2000);
    }

    async function loadIndex(bank) {
      try {
        const body = await post('api/dsh-memo/index', {
          action: 'status',
          ...(bank ? { bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (body && body.ok) {
          patch({ indexInfo: body, indexBuilding: Boolean(body.running) });
          if (body.running) scheduleIndexPoll(bank);
        } else {
          patch({ indexInfo: body || { ok: false, error: T('error.indexUnavailable') } });
        }
      } catch (error) {
        patch({ indexInfo: { ok: false, error: String((error && error.message) || error) } });
      }
    }

    async function startIndexBuild(bank, force) {
      const target = bank || (state.data && state.data.bank);
      if (!target) return;
      patch({
        indexBuilding: true,
        error: '',
        notice: force ? T('notice.vectorRebuilding') : T('notice.vectorUpdating'),
      });
      try {
        const body = await post('api/dsh-memo/index', {
          action: force ? 'rebuild' : 'build',
          bank: target,
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({ indexBuilding: false, error: body.error || T('error.indexStart') });
          return;
        }
        patch({ indexInfo: body, indexBuilding: Boolean(body.running) });
        if (body.running) {
          scheduleIndexPoll(target);
        } else {
          const st = body.status || {};
          patch({
            notice: T('notice.vectorDone', {
              indexed: st.indexed ?? 0,
              current: st.current ?? 0,
            }),
          });
        }
      } catch (error) {
        patch({ indexBuilding: false, error: String((error && error.message) || error) });
      }
    }

    async function loadSchedule() {
      try {
        const body = await post('api/dsh-memo/schedule', {
          action: 'get',
          ...(state.data && state.data.bank ? { bank: state.data.bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (body && body.ok) {
          patch({ scheduleInfo: body, scheduleTime: body.time || state.scheduleTime || '' });
        } else {
          patch({ scheduleInfo: body || { ok: false, error: T('error.scheduleRead') } });
        }
      } catch (error) {
        patch({ scheduleInfo: { ok: false, error: String((error && error.message) || error) } });
      }
    }

    async function saveSchedule() {
      const time = String(state.scheduleTime || '').trim();
      if (!time) {
        patch({ error: T('error.scheduleMissing') });
        return;
      }
      patch({ scheduleSaving: true, error: '', notice: '' });
      try {
        const body = await post('api/dsh-memo/schedule', {
          action: 'set',
          time,
          ...(state.data && state.data.bank ? { bank: state.data.bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body || !body.ok) {
          patch({ scheduleSaving: false, error: (body && body.error) || T('error.scheduleSave') });
          return;
        }
        patch({
          scheduleSaving: false,
          scheduleInfo: body,
          scheduleTime: body.time || time,
          notice: T('notice.scheduleSaved', { time: body.time || time }),
        });
      } catch (error) {
        patch({ scheduleSaving: false, error: String((error && error.message) || error) });
      }
    }

    async function loadFiles(bank) {
      try {
        const body = await post('api/dsh-memo/files', {
          ...(bank ? { bank } : {}),
          ...(state.root ? { root: state.root } : {}),
          ...(state.sessionId ? { sessionId: state.sessionId } : {}),
        });
        if (!body.ok) {
          patch({ error: body.error || T('error.readFiles') });
          return;
        }
        const names = (body.files || []).map((f) => f.name);
        const still = state.selectedFile && names.includes(state.selectedFile);
        patch({ files: body, ...(still ? {} : { selectedFile: '', fileData: null, fileError: '' }) });
        if (still) await loadFile(body.bank, state.selectedFile);
      } catch (error) {
        patch({ error: String((error && error.message) || error) });
      }
    }

    async function sendBackfillPrompt() {
      if (state.backfillSending) return;
      const sessionId = state.sessionId;
      const text = state.promptText || (state.pending && state.pending.prompt) || '';
      if (!sessionId) {
        patch({ error: T('error.sendBackfill', { error: 'no active conversation' }), notice: '' });
        return;
      }
      if (!text) {
        patch({ error: T('error.sendBackfill', { error: 'empty organization prompt' }), notice: '' });
        return;
      }
      const sessions = runtimeService('sessions');
      let conversation = null;
      try {
        const scoped = sessions && typeof sessions.scope === 'function' ? sessions.scope(sessionId) : null;
        conversation = scoped && scoped.conversation;
      } catch (error) {
        patch({
          error: T('error.sendBackfill', { error: String((error && error.message) || error) }),
          notice: '',
        });
        return;
      }
      if (!conversation || typeof conversation.send !== 'function') {
        patch({ error: T('error.sendBackfill', { error: 'conversation.send unavailable' }), notice: '' });
        return;
      }
      patch({ backfillSending: true, error: '', notice: '' });
      try {
        // 用官方 session-scoped conversation.send 排队发出；不经过输入框，不会覆盖用户草稿。
        await conversation.send(text);
        patch({ backfillSending: false, notice: T('notice.backfillSent') });
        if (state.open && state.sessionId === sessionId) setOpen(false);
      } catch (error) {
        patch({
          backfillSending: false,
          error: T('error.sendBackfill', { error: String((error && error.message) || error) }),
        });
      }
    }

    function setOpen(open) {
      patch({ open });
      if (!open) {
        stopIndexPoll();
        return;
      }
      loadSessions();
      loadBank(state.data && state.data.bank);
      loadFiles(state.data && state.data.bank);
    }

    async function openSessionFromPanel(sessionId, bank) {
      if (!sessionId || state.openingSessionId) return;
      const uiWorkspace = runtimeService('uiWorkspace');
      if (!uiWorkspace || typeof uiWorkspace.openSession !== 'function') {
        patch({ error: T('error.openSession', { error: 'uiWorkspace.openSession unavailable' }), notice: '' });
        return;
      }
      patch({ openingSessionId: sessionId, error: '', notice: '' });
      try {
        await uiWorkspace.openSession(sessionId);
        const keepOpen = state.open;
        patch({
          openingSessionId: '',
          sessionId,
          promptText: '',
          pending: null,
        });
        if (!keepOpen) return;
        // 跳转后不收起面板：换成目标会话及其绑定库的状态，方便接着查看或操作。
        await loadSessions();
        await loadBank(bank || (state.data && state.data.bank) || undefined);
      } catch (error) {
        patch({
          openingSessionId: '',
          error: T('error.openSession', { error: String((error && error.message) || error) }),
        });
      }
    }

    // ── 触发按钮 ───────────────────────────────────────────────────
    function Trigger(props) {
      const snap = useStore();
      const t = useT();
      const compact = Boolean(props && props.compact);
      if (props && props.sessionId && props.sessionId !== snap.sessionId) {
        // 记下"当前在看哪个会话"，面板里好标出来
        state.sessionId = props.sessionId;
      }
      return h(
        'button',
        {
          type: 'button',
          className: 'dshmemo-trigger' + (compact ? ' dshmemo-trigger-compact' : ''),
          title: t('trigger.title'),
          'aria-label': t('trigger.label'),
          'aria-haspopup': 'dialog',
          'aria-expanded': Boolean(snap.open),
          onClick: () => setOpen(!snap.open),
        },
        h(
          'span',
          {
            className: compact ? 'dshmemo-trigger-glyph' : 'dshmemo-trigger-dot',
            'aria-hidden': 'true',
          },
          compact ? t('trigger.glyph') : null,
        ),
        compact ? null : h('span', null, t('trigger.label')),
      );
    }

    // 从官方 useSessions 列表里找主视图还留着的会话。处在插件页（主面板不是
    // 对话）时，页头触发器没有挂载，state.sessionId 可能是空的；这里靠官方
    // retainedBy.mainView 标记补回它，面板里的“当前这个对话”和待整理提示才不会丢。
    function selectViewedSessionId(list) {
      const byId = list && list.byId;
      if (!byId) return '';
      for (const id of Object.keys(byId)) {
        const row = byId[id];
        if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return id;
      }
      return '';
    }

    // 侧边栏页脚是 root 作用域官方插槽的跨页面备用入口：只在主面板不是对话时
    // 显示。普通对话里页头已经有「记忆」按钮，这里再放一个会和左下角费用挤在
    // 一起，也重复。`wide: false` 表示窄栏，这时只显示一个字，避免溢出。
    function SidebarTrigger(props) {
      const onOtherPage =
        props && typeof props.usePanelInfo === 'function'
          ? props.usePanelInfo(info => Boolean(info && info.activePanelId !== null))
          : true;
      const viewedSessionId =
        props && typeof props.useSessions === 'function'
          ? props.useSessions(selectViewedSessionId)
          : '';
      if (!onOtherPage) return null;
      return h(Trigger, {
        compact: !(props && props.wide),
        sessionId: viewedSessionId || undefined,
      });
    }

    // ── 通用小组件 ─────────────────────────────────────────────────
    function Section(props) {
      return h(
        'div',
        { className: 'dshmemo-section' },
        h('div', { className: 'dshmemo-section-title' }, props.title),
        props.children,
      );
    }

    function Entry(props) {
      const entry = props.entry;
      const t = useT();
      return h(
        'div',
        { className: 'dshmemo-entry' },
        h(
          'div',
          { className: 'dshmemo-entry-head' },
          h('span', { className: 'dshmemo-id' }, entry.id),
          h('span', { className: 'dshmemo-time' }, `${entry.day || ''} ${entry.time}`.trim()),
          h(
            'span',
            {
              className:
                'dshmemo-who ' +
                (entry.who && entry.who.indexOf('主') >= 0 ? 'is-owner' : 'is-agent'),
            },
            entry.who,
          ),
        ),
        entry.source
          ? h('div', { className: 'dshmemo-source' }, t('entry.source', { source: entry.source }))
          : null,
        h('div', { className: 'dshmemo-entry-text' }, entry.text),
        entry.thoughts && entry.thoughts.length > 0
          ? h(
              'div',
              { className: 'dshmemo-thoughts' },
              entry.thoughts.map((thought, index) =>
                h(
                  'div',
                  { key: index, className: 'dshmemo-thought' },
                  h('span', { className: 'dshmemo-thought-tag' }, t('entry.thought', { at: thought.at })),
                  thought.text,
                ),
              ),
            )
          : null,
        entry.act ? h('div', { className: 'dshmemo-act' }, t('entry.act', { act: entry.act })) : null,
      );
    }

    // ── 「哪些会话在用」：按记忆库分组 ────────────────────────────
    // 三种状态不能混叫「已导入」：真正带批次的导入可以撤回；手动标记只是
    // 说“内容已经在库里”；autoNew 是绑定前没说过话的对话，正在自动保存。
    function loadedKindOf(session) {
      if (!session || !session.imported) return '';
      if (session.loadedKind) return session.loadedKind;
      return session.activeBatch ? 'import' : 'manual';
    }

    function SessionRow(props) {
      const session = props.session;
      const snap = props.snap;
      const banks = props.banks;
      const t = useT();
      const mine = session.id === snap.sessionId;
      const loose = props.group === '';
      const loadedKind = loadedKindOf(session);
      const latest = Boolean(session.isLatest);

      return h(
        'div',
        { className: 'dshmemo-row' + (mine ? ' is-current' : '') },
        h(
          'div',
          {
            className: 'dshmemo-row-main',
            role: 'button',
            tabIndex: 0,
            title: t('session.openTitle'),
            onClick: () => openSessionFromPanel(session.id, session.bank || undefined),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              openSessionFromPanel(session.id, session.bank || undefined);
            },
          },
          h(
            'div',
            { className: 'dshmemo-row-title' },
            session.title || t('session.untitled'),
            mine ? h('span', { className: 'dshmemo-badge' }, t('session.current')) : null,
            latest ? h('span', { className: 'dshmemo-badge dshmemo-badge-latest' }, t('session.latest')) : null,
          ),
          h(
            'div',
            { className: 'dshmemo-row-meta' },
            h('span', null, shortPath(session.cwd)),
            h('span', { className: 'dshmemo-dot' }, '·'),
            h('span', null, size(session.bytes)),
            h('span', { className: 'dshmemo-dot' }, '·'),
            h('span', null, when(session.mtime)),
          ),
        ),
        loose
          ? h(
              'select',
              {
                className: 'dshmemo-select' + (snap.busy === session.id ? ' is-busy' : ''),
                value: '',
                disabled: snap.busy === session.id,
                onChange: (event) => {
                  const bank = event.target.value || '';
                  if (bank) makeLatest(session.id, bank);
                },
              },
              h('option', { value: '' }, t('session.assign')),
              banks.map((name) => h('option', { key: name, value: name }, name)),
            )
          : h(
              'div',
              { className: 'dshmemo-row-actions' },
              !latest
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost dshmemo-latestbtn',
                      title: t('session.setLatestTitle', { bank: session.bank }),
                      disabled: Boolean(snap.busy),
                      onClick: () => makeLatest(session.id, session.bank),
                    },
                    snap.busy === `latest:${session.id}` ? t('session.settingLatest') : t('session.setLatest'),
                  )
                : null,
              !session.imported
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost dshmemo-importbtn',
                      title: t('session.importTitle'),
                      disabled: snap.busy === `import:${session.id}`,
                      onClick: () => importSession(session.id, session.bank),
                    },
                    snap.busy === `import:${session.id}` ? t('session.importing') : t('session.import'),
                  )
                : loadedKind !== 'import'
                  ? h(
                      'span',
                      { className: 'dshmemo-badge' },
                      loadedKind === 'auto'
                        ? t('session.autoSaved')
                        : t('session.manualLoaded'),
                    )
                  : null,
              session.activeBatch
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost',
                      title: t('session.rollbackTitle', { batch: session.activeBatch.id }),
                      disabled: snap.busy === `rollback:${session.id}`,
                      onClick: () => rollbackBatch(session.id, session.bank, session.activeBatch.id),
                    },
                    snap.busy === `rollback:${session.id}` ? t('session.rollingBack') : t('session.rollback'),
                  )
                : null,
              h(
                'button',
                {
                  type: 'button',
                  className: 'dshmemo-remove',
                  title: t('session.removeTitle'),
                  disabled: snap.busy === session.id,
                  onClick: () => bind(session.id, null),
                },
                t('session.remove'),
              ),
            ),
      );
    }

    // ── 当前这个对话：在面板里直接接上哪个库 ──────────────────────
    function CurrentSessionBar(props) {
      const snap = props.snap;
      const bundle = snap.sessions;
      const t = useT();
      const sid = snap.sessionId;
      if (!sid) return null;
      const list = (bundle && bundle.sessions) || [];
      const banks = (bundle && bundle.banks) || [];
      const hit = list.find((s) => s.id === sid);
      const cur = hit ? hit.bank || '' : '';
      const label = hit && hit.title ? hit.title : sid.slice(-8);
      return h(
        'div',
        { className: 'dshmemo-current' },
        h(
          'div',
          { className: 'dshmemo-current-main' },
          h('div', { className: 'dshmemo-current-title' }, t('current.title')),
          h(
            'div',
            { className: 'dshmemo-current-meta' },
            hit && hit.bank
              ? t('current.bound', { bank: hit.bank })
              : t('current.unbound'),
            ' · ',
            label,
            hit && hit.bank
              ? h(
                  'span',
                  {
                    className: 'dshmemo-current-flag' + (hit.isLatest ? ' is-latest' : ''),
                  },
                  hit.isLatest ? t('current.latest') : t('current.notLatest'),
                )
              : null,
          ),
        ),
        h(
          'select',
          {
            className: 'dshmemo-select' + (snap.busy === sid ? ' is-busy' : ''),
            value: cur,
            disabled: snap.busy === sid,
            onChange: (event) => {
              const bank = event.target.value || '';
              if (bank) makeLatest(sid, bank);
              else bind(sid, null);
            },
          },
          h('option', { value: '' }, t('current.unboundOption')),
          banks.map((name) => h('option', { key: name, value: name }, name)),
        ),
      );
    }

    function SessionsTab(props) {
      const snap = props.snap;
      const bundle = snap.sessions;
      const t = useT();
      if (!bundle) {
        return h('div', { className: 'dshmemo-empty' }, t('current.loading'));
      }

      const banks = bundle.banks || [];
      const counts = bundle.counts || {};
      const list = bundle.sessions || [];

      const groups = new Map();
      for (const session of list) {
        const key = session.bank || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(session);
      }
      // 以库清单为准，而不是只列“已经有会话的库”。新建的空库还没有
      // 绑定会话，但必须马上出现在列表里，才有地方点它的「新对话」。
      const names = [...new Set([...banks, ...groups.keys()])].sort((a, b) => {
        if (a === b) return 0;
        if (a === '') return 1;
        if (b === '') return -1;
        return a.localeCompare(b);
      });

      const collapsed = snap.collapsed || { __loose__: true };
      const toggle = (key) =>
        patch({ collapsed: { ...collapsed, [key]: !collapsed[key] } });
      const sched = snap.scheduleInfo;
      const schedText =
        sched && sched.ok
          ? sched.hasSchedule
            ? t('schedule.set', { time: sched.time || t('schedule.defaultTime') })
            : t('schedule.unset')
          : (sched && sched.error) || t('schedule.loading');

      return h(
        React.Fragment,
        null,
        h(CurrentSessionBar, { snap }),
        h(
          'div',
          { className: 'dshmemo-schedule' },
          h('span', { className: 'dshmemo-schedule-label' }, t('schedule.label')),
          h('input', {
            type: 'time',
            className: 'dshmemo-input dshmemo-time',
            value: snap.scheduleTime || '',
            onChange: (e) => patch({ scheduleTime: e.target.value }),
          }),
          h(
            'button',
            {
              type: 'button',
              className: 'dshmemo-ghost',
              disabled: snap.scheduleSaving,
              onClick: () => saveSchedule(),
            },
            snap.scheduleSaving ? t('schedule.saving') : t('schedule.save'),
          ),
          h('span', { className: 'dshmemo-schedule-state' }, schedText),
        ),
        h(
          'div',
          { className: 'dshmemo-newrow' },
          snap.creating
            ? h(
                React.Fragment,
                null,
                h('input', {
                  className: 'dshmemo-input',
                  placeholder: t('new.placeholder'),
                  value: snap.newBankName || '',
                  onInput: (e) => patch({ newBankName: e.target.value }),
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dshmemo-ghost',
                    disabled: snap.busy === 'new',
                    onClick: () => createBank(),
                  },
                  snap.busy === 'new' ? t('new.creating') : t('new.create'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dshmemo-ghost',
                    onClick: () => patch({ creating: false, newBankName: '' }),
                  },
                  t('common.cancel'),
                ),
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'dshmemo-newbtn',
                  onClick: () => patch({ creating: true }),
                },
                t('new.button'),
              ),
        ),
        names.map((key) => {
          const items = groups.get(key) || [];
          const groupKey = key || '__loose__';
          const label = key || t('group.uncategorized');
          const open = !collapsed[groupKey];
          return h(
            'div',
            { key: label, className: 'dshmemo-group' + (key ? '' : ' is-loose') },
            h(
              'div',
              {
                className: 'dshmemo-group-head',
                role: 'button',
                tabIndex: 0,
                onClick: () => toggle(groupKey),
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    toggle(groupKey);
                  }
                },
              },
              h('span', { className: 'dshmemo-caret' }, open ? '▾' : '▸'),
              h('span', { className: 'dshmemo-group-name' }, label),
              h(
                'span',
                { className: 'dshmemo-group-count' },
                key
                  ? t('group.count', { sessions: items.length, entries: counts[key] || 0 })
                  : t('group.looseCount', { sessions: items.length }),
              ),
              key
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost dshmemo-groupnew',
                      title: t('group.newChatTitle', { bank: key }),
                      disabled: Boolean(snap.busy),
                      onClick: (event) => {
                        event.stopPropagation();
                        createChatForBank(key);
                      },
                      onKeyDown: (event) => event.stopPropagation(),
                    },
                    snap.busy === `newchat:${key}`
                      ? t('group.newChatCreating')
                      : t('group.newChat'),
                  )
                : null,
              key
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost dshmemo-groupfile',
                      title: t('group.viewFilesTitle', { bank: key }),
                      onClick: (event) => {
                        event.stopPropagation();
                        loadBank(key);
                        patch({ tab: 'files' });
                      },
                    },
                    t('group.files'),
                  )
                : null,
              key
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost dshmemo-groupdel',
                      title: t('group.deleteTitle', { bank: key }),
                      disabled: snap.busy === `delete:${key}`,
                      onClick: (event) => {
                        event.stopPropagation();
                        patch({ deleteConfirm: key, deleteInput: '', error: '', notice: '' });
                      },
                    },
                    snap.busy === `delete:${key}` ? t('group.deleting') : t('group.delete'),
                  )
                : null,
            ),
            open
              ? h(
                  'div',
                  { className: 'dshmemo-group-body' },
                  items.map((session) =>
                    h(SessionRow, {
                      key: session.id,
                      session,
                      snap,
                      banks,
                      group: key,
                    }),
                  ),
                )
              : null,
          );
        }),
        h(
          'div',
          { className: 'dshmemo-tip dshmemo-tip-quiet' },
          t('sessions.listTip', { shown: list.length, hidden: bundle.hidden || 0 }),
          t('sessions.bankLocation'),
          h('code', null, `${(bundle.root || '').replace(/[\\/]+$/, '')}/banks`),
        ),
      );
    }

    function shortPath(path) {
      if (!path) return T('path.noCwd');
      const parts = String(path).split(/[\\/]/).filter(Boolean);
      return parts.length <= 2 ? path : '…\\' + parts.slice(-2).join('\\');
    }

    function size(bytes) {
      if (!bytes) return '0';
      if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}K`;
      return `${(bytes / 1024 / 1024).toFixed(1)}M`;
    }

    function when(ms) {
      if (!ms) return '';
      const diff = Date.now() - ms;
      const min = Math.floor(diff / 60000);
      if (min < 1) return T('time.justNow');
      if (min < 60) return T('time.minutes', { n: min });
      const hour = Math.floor(min / 60);
      if (hour < 24) return T('time.hours', { n: hour });
      return T('time.days', { n: Math.floor(hour / 24) });
    }

    // ── 「文件」页：左边文件清单，右边看内容 ──────────────────────
    function FilesTab(props) {
      const snap = props.snap;
      const info = snap.files;
      const files = (info && info.files) || [];
      const t = useT();

      React.useEffect(() => {
        if (!info || !info.ok || !files.length) return;
        const exists = files.some((f) => f.name === state.selectedFile);
        if (!exists) {
          const preferred = files.find((f) => f.name === 'where.md') || files[0];
          loadFile(info.bank, preferred.name);
        }
      }, [info && info.bank, files.length, snap.selectedFile]);

      if (!info) {
        return h('div', { className: 'dshmemo-tip dshmemo-tip-quiet' }, t('common.loading'));
      }
      if (!info.ok) {
        return h('div', { className: 'dshmemo-error' }, info.error || t('files.listUnavailable'));
      }

      const rows = files.map((f) =>
        h(
          'button',
          {
            type: 'button',
            className: 'dshmemo-filerow' + (snap.selectedFile === f.name ? ' is-active' : ''),
            key: f.name,
            onClick: () => loadFile(info.bank, f.name),
          },
          h('code', { className: 'dshmemo-filename' }, f.name),
          h(
            'span',
            { className: 'dshmemo-filemeta' },
            h('span', null, size(f.bytes)),
            h('span', { className: 'dshmemo-dot' }, '·'),
            h('span', null, when(f.mtime)),
          ),
        ),
      );

      const data = snap.fileData;
      let view;
      if (snap.fileLoading) view = h('div', { className: 'dshmemo-tip dshmemo-tip-quiet' }, t('common.loading'));
      else if (snap.fileError) view = h('div', { className: 'dshmemo-error' }, snap.fileError);
      else if (!snap.selectedFile) view = h('div', { className: 'dshmemo-tip dshmemo-tip-quiet' }, t('files.pick'));
      else if (!data) view = h('div', { className: 'dshmemo-tip dshmemo-tip-quiet' }, t('files.notLoaded'));
      else if (data.kind === 'entries')
        view = h(
          React.Fragment,
          null,
          h(
            'div',
            { className: 'dshmemo-fileview-head' },
            t('files.entriesHead', { name: data.name, total: data.total || 0 }),
          ),
          h(
            'div',
            { className: 'dshmemo-list' },
            (data.entries || []).length === 0
              ? h('div', { className: 'dshmemo-empty' }, t('files.noEntries'))
              : data.entries.slice().reverse().map((entry) => h(Entry, { key: entry.id, entry })),
          ),
        );
      else
        view = h('pre', { className: 'dshmemo-filecontent' }, data.content || t('files.empty'));

      return h(
        'div',
        { className: 'dshmemo-files' },
        h(
          'div',
          { className: 'dshmemo-glass' },
          h('div', { className: 'dshmemo-glass-title' }, t('files.bankWhere', { bank: info.bank })),
          h('code', { className: 'dshmemo-path' }, info.dir),
          h(
            'div',
            { className: 'dshmemo-glass-line' },
            t('files.boundSessions', { n: info.boundSessions || 0 }),
          ),
          info.backups
            ? h('div', { className: 'dshmemo-glass-line' }, t('files.backups', { n: info.backups }))
            : null,
        ),
        h(
          'div',
          { className: 'dshmemo-filebrowser' },
          h(
            'div',
            { className: 'dshmemo-filelist' },
            h('div', { className: 'dshmemo-filelist-title' }, t('files.title')),
            rows,
          ),
          h(
            'div',
            { className: 'dshmemo-fileview' },
            h(
              'div',
              { className: 'dshmemo-fileview-head' },
              snap.selectedFile || t('files.contentsTitle'),
              snap.selectedFile ? h('span', { className: 'dshmemo-fileview-meta' }, t('files.switchHint')) : null,
            ),
            view,
          ),
        ),
        h(
          'div',
          { className: 'dshmemo-initerow' },
          h('button', { type: 'button', className: 'dshmemo-ghost', onClick: () => copyAgents() }, t('files.copyAgents')),
        ),
        h(
          'div',
          { className: 'dshmemo-tip dshmemo-tip-quiet' },
          t('files.coreTip'),
        ),
      );
    }

    // ── 空库：一键建库 ───────────────────────────────────────────
    function InitPanel(props) {
      const snap = props.snap;
      const cwd = currentCwd(snap);
      const t = useT();
      return h(
        'div',
        { className: 'dshmemo-files' },
        h(
          'div',
          { className: 'dshmemo-glass' },
          h('div', { className: 'dshmemo-glass-title' }, t('init.noBank')),
          h('code', { className: 'dshmemo-path' }, cwd || t('init.unknownCwd')),
          h('div', { className: 'dshmemo-glass-line' }, t('init.intro')),
        ),
        h(
          'div',
          { className: 'dshmemo-initerow' },
          h('input', {
            className: 'dshmemo-input',
            placeholder: t('init.placeholder'),
            value: snap.initName || '',
            onInput: (e) => patch({ initName: e.target.value }),
          }),
          h(
            'button',
            { type: 'button', className: 'dshmemo-ghost', onClick: () => doInit() },
            snap.busy === 'init' ? t('init.creating') : t('init.create'),
          ),
        ),
      );
    }

    function copyAgents() {
      const text = (state.data && state.data.agents) || '';
      if (!text) return;
      try {
        navigator.clipboard.writeText(text);
      } catch {
        /* 剪贴板不可用就算了 */
      }
    }

    // ── 「内容」页：位置卡 / 最近条目 / 对账 ──────────────────────
    function ContentTab(props) {
      const snap = props.snap;
      const data = snap.data || {};
      const banks = data.banks || [];
      const t = useT();

      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'dshmemo-path' },
          data.root ? `${data.root}\\banks\\${data.bank || ''}` : '',
        ),
        h(
          Section,
          { title: t('content.whereTitle') },
          h('pre', { className: 'dshmemo-where' }, data.where || t('content.noWhere')),
        ),
        h(
          Section,
          { title: t('content.recentTitle', { n: (data.recent || []).length }) },
          h(
            'div',
            { className: 'dshmemo-list' },
            (data.recent || []).length === 0
              ? h('div', { className: 'dshmemo-empty' }, t('files.noEntries'))
              : data.recent
                  .slice()
                  .reverse()
                  .map((entry) => h(Entry, { key: entry.id, entry })),
          ),
        ),
        data.ledger && data.ledger.length > 0
          ? h(
              Section,
              { title: t('content.ledgerTitle') },
              h('pre', { className: 'dshmemo-ledger' }, data.ledger.join('\n')),
            )
          : null,
      );
    }

    // ── 面板 ───────────────────────────────────────────────────────
    function Panel() {
      const snap = useStore();
      const t = useT();

      React.useEffect(() => {
        if (!snap.open) return undefined;
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [snap.open]);

      if (!snap.open) return null;

      const data = snap.data || {};
      const quiet = snap.loading;

      return h(
        'div',
        { className: 'dshmemo-layer' },
        h('div', { className: 'dshmemo-backdrop', onClick: () => setOpen(false) }),
        h(
          'aside',
          { className: 'dshmemo-panel', role: 'dialog', 'aria-label': t('trigger.label') },
          h(
            'header',
            { className: 'dshmemo-head' },
            h(
              'div',
              { className: 'dshmemo-tabs' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dshmemo-tab' + (snap.tab === 'sessions' ? ' is-active' : ''),
                  onClick: () => patch({ tab: 'sessions' }),
                },
                t('panel.banks'),
              ),
              snap.tab === 'files'
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-tab dshmemo-backtab',
                      onClick: () => patch({ tab: 'sessions' }),
                    },
                    t('panel.back'),
                  )
                : null,
            ),
            h(
              'div',
              { className: 'dshmemo-head-right' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'dshmemo-ghost',
                  onClick: () => {
                    loadSessions();
                    loadBank(data.bank);
                  },
                  disabled: quiet,
                },
                quiet ? t('common.loading') : t('panel.refresh'),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dshmemo-ghost',
                  onClick: () => setOpen(false),
                  'aria-label': t('panel.close'),
                },
                t('panel.close'),
              ),
            ),
          ),

          snap.error ? h('div', { className: 'dshmemo-error' }, snap.error) : null,
          snap.notice ? h('div', { className: 'dshmemo-notice' }, snap.notice) : null,

          snap.deleteConfirm
            ? h(
                'div',
                { className: 'dshmemo-confirm' },
                h(
                  'div',
                  { className: 'dshmemo-pending-title' },
                  t('delete.title', { bank: snap.deleteConfirm }),
                ),
                h(
                  'div',
                  { className: 'dshmemo-pending-meta' },
                  t('delete.warning'),
                ),
                h('input', {
                  className: 'dshmemo-input dshmemo-time',
                  value: snap.deleteInput || '',
                  placeholder: snap.deleteConfirm,
                  onInput: (e) => patch({ deleteInput: e.target.value }),
                }),
                h(
                  'div',
                  { className: 'dshmemo-initerow' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost',
                      onClick: () => patch({ deleteConfirm: '', deleteInput: '' }),
                    },
                    t('common.cancel'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dshmemo-ghost',
                      disabled: Boolean(snap.busy),
                      onClick: () => confirmDelete(),
                    },
                    snap.busy ? t('common.deleting') : t('common.confirmDelete'),
                  ),
                ),
              )
            : null,

          (() => {
            const pending = snap.pending;
            const stateData = snap.data || {};
            const currentBound = Boolean(stateData.sessionBound && (!stateData.boundBank || stateData.boundBank === stateData.bank));
            if (!currentBound || !pending || !pending.ok || !pending.pendingDays) return null;
            return h(
              'div',
              { className: 'dshmemo-pending-card' },
              h(
                'div',
                { className: 'dshmemo-pending-title' },
                t('pending.title', {
                  days: pending.pendingDays,
                  entries: pending.pendingEntries,
                }),
              ),
              h(
                'div',
                { className: 'dshmemo-pending-meta' },
                pending.hasNotes ? t('pending.hasNotes') : t('pending.firstNotes'),
              ),
              h(
                'div',
                { className: 'dshmemo-pending-list' },
                (pending.pending || [])
                  .slice(0, 6)
                  .map((d) =>
                    h(
                      'span',
                      { key: d.day },
                      d.status === 'partial'
                        ? t('pending.dayMissing', { day: d.day, n: d.missing.length })
                        : t('pending.dayEntries', { day: d.day, n: d.entries }),
                    ),
                  ),
                (pending.pending || []).length > 6
                  ? h('span', null, t('pending.moreDays', { n: pending.pending.length - 6 }))
                  : null,
              ),
              h(
                'div',
                { className: 'dshmemo-initerow' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dshmemo-ghost',
                    disabled: snap.pendingLoading || snap.backfillSending,
                    onClick: () => sendBackfillPrompt(),
                  },
                  snap.pendingLoading
                    ? t('common.loading')
                    : snap.backfillSending
                      ? t('pending.sending')
                      : t('pending.start'),
                ),
              ),
            );
          })(),

          h(
            'div',
            { className: 'dshmemo-body' },
            snap.data && snap.data.ok === false && Array.isArray(snap.data.banks) && snap.data.banks.length === 0
              ? h(InitPanel, { snap })
              : snap.tab === 'sessions'
                ? h(SessionsTab, { snap })
                : h(FilesTab, { snap }),
          ),

          h(
            'footer',
            { className: 'dshmemo-foot' },
            h('span', null, t('footer.original', { n: data.total || 0 })),
            h('span', null, t('footer.notes', { n: data.memoLines || 0 })),
            h('span', null, data.bank ? t('footer.bank', { bank: data.bank }) : ''),
          ),
        ),
      );
    }

    // ── 样式 ───────────────────────────────────────────────────────
    const CSS = `
.dshmemo-trigger{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;
  border-radius:999px;border:1px solid var(--dsw-alias-border-l1);cursor:pointer;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);
  font:inherit;font-size:12px;line-height:1;font-family:inherit}
.dshmemo-trigger:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dshmemo-trigger-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary)}
.dshmemo-trigger-compact{width:32px;height:32px;padding:0;justify-content:center;border-radius:10px}
.dshmemo-trigger-glyph{font-size:12px;font-weight:600;line-height:1}
.dshmemo-layer{position:fixed;inset:0;z-index:9999;display:flex;justify-content:flex-end;pointer-events:auto}
.dshmemo-backdrop{position:absolute;inset:0;background:var(--dsw-alias-bg-overlay);opacity:.72}
.dshmemo-panel{position:relative;display:flex;flex-direction:column;width:min(620px,94vw);
  margin-top:34px;height:calc(100% - 34px);
  pointer-events:auto;background:var(--dsw-alias-bg-layer-1);
  border-left:1px solid var(--dsw-alias-border-l1);box-shadow:-18px 0 48px var(--dsw-alias-border-l2);
  color:var(--dsw-alias-label-primary);font-size:13px;font-family:inherit}
.dshmemo-head{display:flex;align-items:center;gap:12px;flex-wrap:nowrap;
  padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dshmemo-tabs{display:flex;gap:4px;min-width:0;overflow:hidden}
.dshmemo-tab{height:28px;padding:0 12px;border-radius:8px;cursor:pointer;font:inherit;font-size:12.5px;
  white-space:nowrap;flex:none;
  border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary)}
.dshmemo-tab.is-active{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);
  border-color:var(--dsw-alias-border-l1)}
.dshmemo-head-right{display:flex;gap:8px;margin-left:auto;flex:none}
.dshmemo-ghost{height:26px;padding:0 10px;border-radius:8px;cursor:pointer;font:inherit;font-size:12px;
  white-space:nowrap;flex:none;
  border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary)}
.dshmemo-ghost:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2)}
.dshmemo-ghost:disabled{opacity:.55;cursor:default}
.dshmemo-files{display:flex;flex-direction:column;gap:10px;padding:14px 18px 22px}
.dshmemo-glass{display:flex;flex-direction:column;gap:4px;padding:12px 14px;border-radius:10px;
  background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}
.dshmemo-glass-title{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshmemo-path{font-size:12px;word-break:break-all;color:var(--dsw-alias-label-primary)}
.dshmemo-glass-line{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshmemo-filebrowser{display:grid;grid-template-columns:180px minmax(0,1fr);gap:12px;align-items:start;min-height:260px}
.dshmemo-filelist{display:flex;flex-direction:column;gap:6px;min-width:0}
.dshmemo-filelist-title{font-size:11px;letter-spacing:.08em;color:var(--dsw-alias-label-secondary);padding:0 4px 2px}
.dshmemo-filerow{display:flex;flex-direction:column;align-items:flex-start;gap:3px;width:100%;padding:8px 10px;
  border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}
.dshmemo-filerow:hover{border-color:var(--dsw-alias-border-l2)}
.dshmemo-filerow.is-active{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.dshmemo-filename{font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.dshmemo-filemeta{font-size:11px;color:var(--dsw-alias-label-secondary);display:flex;gap:5px;align-items:center}
.dshmemo-fileview{min-width:0;display:flex;flex-direction:column;gap:8px;max-height:56vh;overflow:auto;
  padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base)}
.dshmemo-fileview-head{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dshmemo-fileview-meta{margin-left:auto;font-size:10.5px;font-weight:400;color:var(--dsw-alias-label-secondary)}
.dshmemo-filecontent{margin:0;white-space:pre-wrap;word-break:break-word;font-size:11.5px;line-height:1.6;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--dsw-alias-label-primary)}
.dshmemo-groupfile{height:22px;padding:0 7px;font-size:11px}
.dshmemo-groupdel{height:22px;padding:0 7px;font-size:11px}
.dshmemo-groupdel:hover{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.dshmemo-newrow{display:flex;gap:8px;align-items:center;padding:0 2px 4px}
.dshmemo-newbtn{height:26px;padding:0 10px;border-radius:8px;border:1px dashed var(--dsw-alias-border-l2);
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.dshmemo-newbtn:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l1)}
.dshmemo-current{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;
  background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);margin-bottom:4px}
.dshmemo-current-main{flex:1;min-width:0}
.dshmemo-current-title{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dshmemo-current-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:2px}
.dshmemo-initerow{display:flex;gap:8px;align-items:center}
.dshmemo-input{flex:1;min-width:0;height:28px;padding:0 10px;border-radius:8px;font:inherit;font-size:12.5px;
  background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);
  border:1px solid var(--dsw-alias-border-l1)}
.dshmemo-chips{display:flex;flex-wrap:wrap;gap:6px;padding:10px 18px 0}
.dshmemo-chip{height:24px;padding:0 10px;border-radius:999px;cursor:pointer;font:inherit;font-size:12px;
  border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary)}
.dshmemo-chip.is-active{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dshmemo-path{padding:12px 18px 0;font-size:11px;color:var(--dsw-alias-label-secondary);opacity:.8;
  word-break:break-all}
.dshmemo-error{margin:10px 18px 0;padding:8px 10px;border-radius:8px;font-size:12px;
  border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.dshmemo-notice{margin:10px 18px 0;padding:8px 10px;border-radius:8px;font-size:12px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);
  color:var(--dsw-alias-label-primary)}
.dshmemo-row-actions{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;flex:none}
.dshmemo-bankbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 14px 0}
.dshmemo-bankbar-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshmemo-importbtn{height:24px;padding:0 8px;font-size:11px;opacity:.85}
.dshmemo-source{margin:2px 0 4px;font-size:10.5px;color:var(--dsw-alias-label-secondary);opacity:.8;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshmemo-body{flex:1;overflow:auto;padding:14px 18px 10px}
.dshmemo-section{margin-bottom:18px}
.dshmemo-section-title{font-size:11px;letter-spacing:.08em;text-transform:uppercase;
  color:var(--dsw-alias-label-secondary);margin-bottom:8px}
.dshmemo-tip{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary);
  margin-bottom:12px;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);
  border:1px solid var(--dsw-alias-border-l1)}
.dshmemo-tip code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;
  padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-base)}
.dshmemo-tip-quiet{background:transparent;border-style:dashed}
.dshmemo-group{margin:0 0 6px}
.dshmemo-group-head{display:flex;align-items:center;gap:8px;width:100%;padding:8px 8px;
  border:0;border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary);
  cursor:pointer;font:inherit;text-align:left}
.dshmemo-group-head:hover{background:var(--dsw-alias-bg-layer-2)}
.dshmemo-caret{width:12px;font-size:11px;opacity:.6}
.dshmemo-group-name{font-size:13px;font-weight:600}
.dshmemo-group.is-loose .dshmemo-group-name{color:var(--dsw-alias-label-secondary);font-weight:500}
.dshmemo-group-count{margin-left:auto;font-size:11px;opacity:.6;
  font-variant-numeric:tabular-nums}
.dshmemo-group-body{margin-left:14px;padding-left:10px;
  border-left:1px solid var(--dsw-alias-border-l2);display:flex;flex-direction:column;gap:2px}
.dshmemo-row{display:flex;align-items:center;gap:12px;padding:7px 8px;border-radius:10px;
  border:1px solid transparent}
.dshmemo-row:hover{background:var(--dsw-alias-bg-layer-2)}
.dshmemo-row.is-current{border-color:var(--dsw-alias-brand-primary);
  background:var(--dsw-alias-bg-layer-2)}
.dshmemo-row-main{flex:1;min-width:0;border-radius:6px;cursor:pointer}
.dshmemo-row-main:hover .dshmemo-row-title{color:var(--dsw-alias-brand-primary)}
.dshmemo-row-main:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dshmemo-row-title{font-size:13px;line-height:1.4;overflow:hidden;text-overflow:ellipsis;
  white-space:nowrap;display:flex;align-items:center;gap:8px}
.dshmemo-row-meta{font-size:11px;color:var(--dsw-alias-label-secondary);opacity:.8;margin-top:1px;
  display:flex;gap:6px;align-items:center;overflow:hidden;white-space:nowrap}
.dshmemo-dot{opacity:.45}
.dshmemo-badge{font-size:10px;padding:1px 6px;border-radius:999px;font-weight:400;
  border:1px solid var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}
.dshmemo-badge-latest{border-color:var(--dsw-alias-state-success-primary);
  color:var(--dsw-alias-state-success-primary)}
.dshmemo-current-flag{display:block;margin-top:3px;font-size:11px;
  color:var(--dsw-alias-label-secondary)}
.dshmemo-current-flag.is-latest{color:var(--dsw-alias-brand-primary)}
.dshmemo-remove{font:inherit;font-size:11px;padding:3px 8px;border-radius:8px;cursor:pointer;
  background:transparent;color:var(--dsw-alias-label-secondary);
  border:1px solid var(--dsw-alias-border-l1);opacity:0;transition:opacity .12s}
.dshmemo-row:hover .dshmemo-remove{opacity:.85}
.dshmemo-remove:hover{border-color:var(--dsw-alias-border-l2);
  color:var(--dsw-alias-label-primary)}
.dshmemo-select{height:26px;padding:0 6px;border-radius:8px;font:inherit;font-size:12px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  border:1px solid var(--dsw-alias-border-l1);cursor:pointer;max-width:130px;opacity:.85}
.dshmemo-select:hover{border-color:var(--dsw-alias-border-l2);opacity:1}
.dshmemo-select.is-busy{opacity:.5;cursor:default}
.dshmemo-where{margin:0;padding:12px 14px;border-radius:12px;background:var(--dsw-alias-bg-layer-2);
  border:1px solid var(--dsw-alias-border-l1);white-space:pre-wrap;word-break:break-word;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.6;
  max-height:34vh;overflow:auto}
.dshmemo-list{display:flex;flex-direction:column;gap:8px}
.dshmemo-empty{color:var(--dsw-alias-label-secondary);font-size:12px}
.dshmemo-entry{padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);
  border:1px solid var(--dsw-alias-border-l1)}
.dshmemo-entry-head{display:flex;align-items:center;gap:8px;margin-bottom:4px;font-size:11px;
  color:var(--dsw-alias-label-secondary)}
.dshmemo-id{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;opacity:.75}
.dshmemo-who{padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);font-size:10px}
.dshmemo-who.is-owner{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.dshmemo-entry-text{white-space:pre-wrap;word-break:break-word;line-height:1.55}
.dshmemo-thoughts{margin-top:6px;padding-left:10px;border-left:2px solid var(--dsw-alias-border-l2);
  display:flex;flex-direction:column;gap:4px}
.dshmemo-thought{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.dshmemo-thought-tag{margin-right:6px;font-size:10px;opacity:.7}
.dshmemo-act{margin-top:6px;font-size:11px;color:var(--dsw-alias-label-secondary);opacity:.75}
.dshmemo-ledger{margin:0;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);
  border:1px solid var(--dsw-alias-border-l1);white-space:pre-wrap;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;line-height:1.6}
.dshmemo-foot{display:flex;gap:14px;padding:10px 18px;border-top:1px solid var(--dsw-alias-border-l1);
  font-size:11px;color:var(--dsw-alias-label-secondary)}
.dshmemo-pending-card{margin:10px 18px 0;padding:10px 12px;border-radius:10px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);
  display:flex;flex-direction:column;gap:6px}
.dshmemo-pending-title{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dshmemo-pending-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.dshmemo-pending-list{display:flex;flex-wrap:wrap;gap:5px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.dshmemo-pending-list span{padding:2px 6px;border-radius:6px;background:var(--dsw-alias-bg-base);
  border:1px solid var(--dsw-alias-border-l1)}
.dshmemo-schedule{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px;margin-bottom:4px;
  border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1)}
.dshmemo-schedule-label{font-size:12px;color:var(--dsw-alias-label-primary);font-weight:600}
.dshmemo-schedule .dshmemo-time{flex:0 0 110px}
.dshmemo-schedule-state{font-size:11px;color:var(--dsw-alias-label-secondary)}
.dshmemo-confirm{margin:10px 18px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--dsw-alias-state-error-primary);
  background:var(--dsw-alias-bg-layer-2);display:flex;flex-direction:column;gap:6px}
.dshmemo-backtab{margin-left:2px}
`;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          runtimeCtx = ctx;
          return () => {
            if (runtimeCtx === ctx) runtimeCtx = null;
          };
        }, 'dsh-memory: runtime services');

        ctx.effect(() => {
          const disposeLocale = ctx.locale.register(LOCALE_NS, {
            zh: LOCALE_DICTS.zh,
            en: LOCALE_DICTS.en,
          });
          translate = ctx.locale.bind(LOCALE_NS);
          localeFace = {
            subscribe: (fn) => ctx.locale.subscribe(fn),
            getSnapshot: () => ctx.locale.getSnapshot(),
          };
          return () => {
            localeFace = null;
            translate = fallbackTranslate;
            disposeLocale();
          };
        }, 'dsh-memory: locale dictionaries');

        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.dshMemo = 'dsh-memo';
          style.textContent = CSS;
          document.head.appendChild(style);
          return () => style.remove();
        });

        ctx.slots.inject('conversation.session.header.actions', () =>
          ctx.slots.register(
            { name: 'conversation.session.header.actions', id: 'dsh-memo.trigger', order: 30 },
            Trigger,
          ),
        );

        ctx.slots.inject('conversation.hero.options', () =>
          ctx.slots.register(
            { name: 'conversation.hero.options', id: 'dsh-memo.hero-trigger', order: 30 },
            Trigger,
          ),
        );

        ctx.slots.inject('sidebar.footer.action', () =>
          ctx.slots.register(
            {
              name: 'sidebar.footer.action',
              id: 'dsh-memo.sidebar-trigger',
              order: 110,
              label: T('trigger.label'),
            },
            SidebarTrigger,
          ),
        );

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-memo.panel', order: 2000 },
            Panel,
          ),
        );
      },
    };
  },
});
