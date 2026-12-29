/**
 * IPC 通道名常量表。
 *
 * ★ 单独放一个不 import electron 的模块：preload（渲染侧）与 ipc.ts（主进程）都要用，
 *   两边共用同一份常量才不会出现"主进程注册了 items:list、preload 却 invoke items:listAll"。
 *   通道名是契约（spec §8.1），新增能力必须先加到 core 的 ClipchanApi 再改这里。
 */

export const CH = {
  clipboard: {
    writeText: 'clipboard:writeText',
  },
  items: {
    list: 'items:list',
    paste: 'items:paste',
    remove: 'items:remove',
    togglePin: 'items:togglePin',
    clearUnpinned: 'items:clearUnpinned',
    clearAll: 'items:clearAll',
    mergeSelected: 'items:mergeSelected',
    copy: 'items:copy',
    getFullImage: 'items:getFullImage',
    count: 'items:count',
    /** 带表达式的搜索：一次返回"这一页 + 总数"，避免 list 与 count 各扫一遍候选（T-M1）。 */
    searchPage: 'items:searchPage',
    exportAll: 'items:exportAll',
    importAll: 'items:importAll',
    // v1.2 E1 通用格式导出：payload 是格式串（'md'|'json'|'csv'），回 ExportResult（与 exportAll 同形状）。
    exportText: 'items:exportText',
    getText: 'items:getText',
    // ★ 回收站五通道：加在这里就自动进 ALL_INVOKE_CHANNELS（它由 ...Object.values(CH.items) 展平），
    //   所以 channels.ts 只需要改这一处，别再手工往下面那个数组里补。
    trashList: 'items:trashList',
    trashCount: 'items:trashCount',
    restore: 'items:restore',
    purge: 'items:purge',
    emptyTrash: 'items:emptyTrash',
    // v0.5.0：OCR 结果「存为一条新记录」。
    saveText: 'items:saveText',
    // v0.6.0：批量操作与纯文本粘贴。
    pastePlain: 'items:pastePlain',
    pasteMany: 'items:pasteMany',
    removeMany: 'items:removeMany',
    pinMany: 'items:pinMany',
    // v1.2：通用 pasteText——把「写剪贴板 + 回贴原窗口」的编排（原 ai:copyAndPaste /
    // snippets:use 内部路径）开放为可复用通道，编辑再粘贴、OCR 直贴都走它。
    pasteText: 'items:pasteText',
    // v0.6.0：拖到外部应用。
    startDrag: 'items:startDrag',
    // v1.0.0 ⑥：标签与文件夹归类。两条都是写操作（落库 + 广播刷新），
    // 返回 void 而不是整表：界面只需要知道改成功了，列表由 items:changed 拉。
    setTags: 'items:setTags',
    setFolder: 'items:setFolder',
    // v1.2 C1 一键整理：批量整体替换标签。写操作（落库 + 广播刷新），返回实际改动条数
    // ——向导要拿它算「已整理 N 条」并按应用条数推进下一批。
    applyTagsBulk: 'items:applyTagsBulk',
    // 标签筛选面板要枚举"有哪些标签、各多少条"：只读，回统计表，不广播。
    listTags: 'items:listTags',
  },
  settings: { get: 'settings:get', set: 'settings:set' },
  ghost: { get: 'ghost:get', set: 'ghost:set' },
  app: {
    setMode: 'app:setMode',
    hide: 'app:hide',
    setWidgetSize: 'app:setWidgetSize',
    setWidgetHeight: 'app:setWidgetHeight',
    resizeBy: 'app:resizeBy',
    getHotkeyStatus: 'app:getHotkeyStatus',
    getAutoStart: 'app:getAutoStart',
    setAutoStart: 'app:setAutoStart',
    openDataFolder: 'app:openDataFolder',
    capabilities: 'app:capabilities',
    // v0.6.0：自动更新（electron-updater；GitHub Releases 分发，不需要服务器）。
    checkUpdate: 'app:checkUpdate',
    applyUpdate: 'app:applyUpdate',
  },
  wordcloud: { today: 'wordcloud:today', exportPng: 'wordcloud:exportPng' },
  ai: {
    listProviders: 'ai:listProviders',
    saveProvider: 'ai:saveProvider',
    removeProvider: 'ai:removeProvider',
    listModels: 'ai:listModels',
    test: 'ai:test',
    optimize: 'ai:optimize',
    assist: 'ai:assist',
    cancel: 'ai:cancel',
    scenes: 'ai:scenes',
    copyAndPaste: 'ai:copyAndPaste',
    // v0.5.0：提示词优化历史（主进程写、渲染层只读）。
    history: 'ai:history',
    historyRemove: 'ai:historyRemove',
    historyClear: 'ai:historyClear',
    // v1.2 D1：自定义 AI 动作（KV 持久化）。写操作回变更后的整表（与 snippets 同范式）。
    customActions: 'ai:customActions',
    saveCustomAction: 'ai:saveCustomAction',
    removeCustomAction: 'ai:removeCustomAction',
  },
  // ★ 截图 overlay 是独立渲染页面（capture.html），所以这四条与主窗口的 items.* 分开：
  //   它们服务的是一次性的截图会话，不是列表数据。
  capture: {
    begin: 'capture:begin',
    target: 'capture:target',
    finish: 'capture:finish',
    cancel: 'capture:cancel',
  },
  ocr: {
    status: 'ocr:status',
    download: 'ocr:download',
    recognize: 'ocr:recognize',
  },
  // 二维码识别与 ocr 同为「主进程跑引擎、渲染层只要结果」，但只有一条通道。
  qr: {
    recognize: 'qr:recognize',
  },
  // v0.6.0 片段库：与 items 分开，因为它是"用户刻意存的"，不参与历史上限淘汰。
  snippets: {
    list: 'snippets:list',
    save: 'snippets:save',
    remove: 'snippets:remove',
    use: 'snippets:use',
    paste: 'snippets:paste',
  },
  pin: {
    open: 'pin:open',
    closeAll: 'pin:closeAll',
    count: 'pin:count',
  },
  // v1.0.0 ⑥ 整理文件夹：与 snippets 同一范式 —— 写操作回**变更后的整张平表**，
  // 界面直接替换即可重建树，不必再拉一次（少一次往返就少一帧闪烁）。
  folders: {
    list: 'folders:list',
    create: 'folders:create',
    rename: 'folders:rename',
    move: 'folders:move',
    remove: 'folders:remove',
  },
} as const;

/** 主进程 -> 渲染进程的单向事件。 */
export const EV = {
  aiOptimizeDelta: 'ai:optimize:delta',
  itemsChanged: 'items:changed',
  settingsChanged: 'settings:changed',
  ghostChanged: 'ghost:changed',
  modeChanged: 'app:mode',
  panelShown: 'app:shown',
  navigate: 'app:navigate',
  toast: 'app:toast',
  /** 连续复制提示（主进程 -> 界面）。 */
  burstHint: 'items:burstHint',
  /** provider 增删改后通知界面重取列表（Key 本身绝不随事件下发）。 */
  aiChanged: 'ai:changed',
  /** OCR 下载/识别进度（主进程 -> 界面；语言包下载可能几十秒，没有进度就是假死）。 */
  ocrProgress: 'ocr:progress',
  /** 自动更新进度（主进程 -> 设置页）。 */
  updateStatus: 'app:update:status',
  /** 片段库变更（主进程 -> 界面）。 */
  snippetsChanged: 'snippets:changed',
} as const;

/** 所有 invoke 通道的扁平清单（--smoke 用来断言"一个都没漏"）。 */
export const ALL_INVOKE_CHANNELS: string[] = [
  ...Object.values(CH.items),
  ...Object.values(CH.settings),
  ...Object.values(CH.ghost),
  ...Object.values(CH.app),
  ...Object.values(CH.wordcloud),
  ...Object.values(CH.clipboard),
  ...Object.values(CH.ai),
  ...Object.values(CH.capture),
  ...Object.values(CH.ocr),
  ...Object.values(CH.qr),
  ...Object.values(CH.snippets),
  ...Object.values(CH.pin),
  ...Object.values(CH.folders),
];
