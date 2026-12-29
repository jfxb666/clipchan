import type { ClipchanApi, PlatformAdapter } from '../types';

/**
 * 平台适配器的注入点。渲染进程里由 preload 通过 contextBridge 把实现挂到
 * `globalThis.clipchan`；单测与浏览器预览时用 setPlatform 注入假实现。
 *
 * 没有实现时返回一个**每个方法都 reject 并带中文说明**的桩，这样界面在
 * 非 Electron 环境下不会静默白屏，而是能显示"当前环境不支持"。
 */

let injected: PlatformAdapter | null = null;

function notAvailable(name: string): never {
  throw new Error('当前环境没有实现 ' + name + '（不在 Electron 中运行，或 preload 未加载）');
}

const unsubscribe = () => () => {};

const stub: PlatformAdapter = {
  items: {
    list: () => Promise.reject(new Error('当前环境没有实现 items.list')),
    paste: () => Promise.reject(new Error('当前环境没有实现 items.paste')),
    remove: () => Promise.reject(new Error('当前环境没有实现 items.remove')),
    togglePin: () => Promise.reject(new Error('当前环境没有实现 items.togglePin')),
    clearUnpinned: () => Promise.reject(new Error('当前环境没有实现 items.clearUnpinned')),
    clearAll: () => Promise.reject(new Error('当前环境没有实现 items.clearAll')),
    mergeSelected: () => Promise.reject(new Error('当前环境没有实现 items.mergeSelected')),
    copy: () => Promise.reject(new Error('当前环境没有实现 items.copy')),
    getFullImage: () => Promise.reject(new Error('当前环境没有实现 items.getFullImage')),
    count: () => Promise.reject(new Error('当前环境没有实现 items.count')),
    searchPage: () => Promise.reject(new Error('当前环境没有实现 items.searchPage')),
    exportAll: () => Promise.reject(new Error('当前环境没有实现 items.exportAll')),
    importAll: () => Promise.reject(new Error('当前环境没有实现 items.importAll')),
    // v1.2 E1 通用格式导出：与其余 items 方法同款——没实现就如实拒绝。
    exportText: () => Promise.reject(new Error('当前环境没有实现 items.exportText')),
    getText: () => Promise.reject(new Error('当前环境没有实现 items.getText')),
    saveText: () => Promise.reject(new Error('当前环境没有实现 items.saveText')),
    pastePlain: () => Promise.reject(new Error('当前环境没有实现 items.pastePlain')),
    pasteMany: () => Promise.reject(new Error('当前环境没有实现 items.pasteMany')),
    pasteText: () => Promise.reject(new Error('当前环境没有实现 items.pasteText')),
    removeMany: () => Promise.reject(new Error('当前环境没有实现 items.removeMany')),
    pinMany: () => Promise.reject(new Error('当前环境没有实现 items.pinMany')),
    startDrag: () => Promise.reject(new Error('当前环境没有实现 items.startDrag')),
    trashList: () => Promise.reject(new Error('当前环境没有实现 items.trashList')),
    trashCount: () => Promise.reject(new Error('当前环境没有实现 items.trashCount')),
    restore: () => Promise.reject(new Error('当前环境没有实现 items.restore')),
    purge: () => Promise.reject(new Error('当前环境没有实现 items.purge')),
    emptyTrash: () => Promise.reject(new Error('当前环境没有实现 items.emptyTrash')),
    setTags: () => Promise.reject(new Error('当前环境没有实现 items.setTags')),
    // v1.2 C1 一键整理：与其余 items 方法同款——没实现就如实拒绝。
    applyTagsBulk: () => Promise.reject(new Error('当前环境没有实现 items.applyTagsBulk')),
    setFolder: () => Promise.reject(new Error('当前环境没有实现 items.setFolder')),
    listTags: () => Promise.reject(new Error('当前环境没有实现 items.listTags')),
    onChanged: () => unsubscribe(),
    onBurstHint: () => unsubscribe(),
  },
  settings: {
    get: () => Promise.reject(new Error('当前环境没有实现 settings.get')),
    set: () => Promise.reject(new Error('当前环境没有实现 settings.set')),
    onChanged: () => unsubscribe(),
  },
  ghost: {
    get: () => Promise.reject(new Error('当前环境没有实现 ghost.get')),
    set: () => Promise.reject(new Error('当前环境没有实现 ghost.set')),
    onChanged: () => unsubscribe(),
  },
  app: {
    setMode: () => Promise.reject(new Error('当前环境没有实现 app.setMode')),
    hide: () => Promise.reject(new Error('当前环境没有实现 app.hide')),
    setWidgetSize: () => Promise.reject(new Error('当前环境没有实现 app.setWidgetSize')),
    setWidgetHeight: () => Promise.reject(new Error('当前环境没有实现 app.setWidgetHeight')),
    resizeBy: (_dw, _dh, _shape) => Promise.reject(new Error('当前环境没有实现 app.resizeBy')),
    getHotkeyStatus: () => Promise.reject(new Error('当前环境没有实现 app.getHotkeyStatus')),
    getAutoStart: () => Promise.reject(new Error('当前环境没有实现 app.getAutoStart')),
    setAutoStart: () => Promise.reject(new Error('当前环境没有实现 app.setAutoStart')),
    openDataFolder: () => Promise.reject(new Error('当前环境没有实现 app.openDataFolder')),
    checkUpdate: () => Promise.reject(new Error('当前环境没有实现 app.checkUpdate')),
    applyUpdate: () => Promise.reject(new Error('当前环境没有实现 app.applyUpdate')),
    onMode: () => unsubscribe(),
    onShown: () => unsubscribe(),
    onNavigate: () => unsubscribe(),
    // 订阅类一律 no-op 而不是 reject：调用方在挂载时就订阅，抛错会把整个界面拖崩。
    onToast: () => unsubscribe(),
    onUpdate: () => unsubscribe(),
  },
  wordcloud: {
    today: () => Promise.reject(new Error('当前环境没有实现 wordcloud.today')),
    exportPng: () => Promise.reject(new Error('当前环境没有实现 wordcloud.exportPng')),
  },
  clipboard: {
    writeText: () => Promise.reject(new Error('当前环境没有实现 clipboard.writeText')),
  },
  snippets: {
    list: () => Promise.reject(new Error('当前环境没有实现 snippets.list')),
    save: () => Promise.reject(new Error('当前环境没有实现 snippets.save')),
    remove: () => Promise.reject(new Error('当前环境没有实现 snippets.remove')),
    use: () => Promise.reject(new Error('当前环境没有实现 snippets.use')),
    paste: () => Promise.reject(new Error('当前环境不支持将片段直接粘贴回原窗口')),
    onChanged: () => unsubscribe(),
  },
  pin: {
    open: () => Promise.reject(new Error('当前环境不支持屏幕置顶')),
    closeAll: () => Promise.reject(new Error('当前环境不支持屏幕置顶')),
    count: () => Promise.reject(new Error('当前环境不支持屏幕置顶')),
  },
  folders: {
    list: () => Promise.reject(new Error('当前环境没有实现 folders.list')),
    create: () => Promise.reject(new Error('当前环境没有实现 folders.create')),
    rename: () => Promise.reject(new Error('当前环境没有实现 folders.rename')),
    move: () => Promise.reject(new Error('当前环境没有实现 folders.move')),
    remove: () => Promise.reject(new Error('当前环境没有实现 folders.remove')),
  },
  ai: {
    listProviders: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    saveProvider: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    removeProvider: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    listModels: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    test: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    optimize: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    assist: () => Promise.reject(new Error('当前环境没有实现 ai.assist')),
    cancel: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    scenes: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    copyAndPaste: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    history: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    historyRemove: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    historyClear: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    // v1.2 D1：自定义动作与 ai 其余方法同款——没实现就如实拒绝，界面自己降级为空列表。
    listCustomActions: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    saveCustomAction: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    removeCustomAction: () => Promise.reject(new Error(notAvailable('AI 提示词优化'))),
    onChanged: () => unsubscribe(),
    onOptimizeDelta: () => unsubscribe(),
  },
  capture: {
    begin: () => Promise.reject(new Error('当前环境没有实现 capture.begin')),
    target: () => Promise.reject(new Error('当前环境没有实现 capture.target')),
    finish: () => Promise.reject(new Error('当前环境没有实现 capture.finish')),
    cancel: () => Promise.reject(new Error('当前环境没有实现 capture.cancel')),
  },
  ocr: {
    status: () => Promise.reject(new Error('当前环境没有实现 ocr.status')),
    download: () => Promise.reject(new Error('当前环境没有实现 ocr.download')),
    recognize: () => Promise.reject(new Error('当前环境没有实现 ocr.recognize')),
    // 订阅类一律 no-op 而不是 reject（同 onToast）：挂载时订阅，抛错会拖崩界面。
    onProgress: () => unsubscribe(),
  },
  qr: {
    recognize: () => Promise.reject(new Error('当前环境没有实现 qr.recognize')),
  },
  capabilities: {
    autoPaste: false,
    globalHotkey: false,
    backgroundCapture: false,
    frostedGlass: false,
  },
};

export function getPlatform(): PlatformAdapter {
  if (injected) return injected;
  const g = globalThis as unknown as { clipchan?: ClipchanApi };
  if (g.clipchan) return g.clipchan;
  return stub;
}

/** 测试与浏览器预览用；传 null 恢复默认探测。 */
export function setPlatform(p: PlatformAdapter | null): void {
  injected = p;
}
