import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  AppWindow,
  AlertTriangle,
  Command,
  Layers,
  PanelRight,
  RotateCcw,
  Rows3,
  CalendarClock,
  Columns2,
  FolderTree,
  LayoutGrid,
  List,
  Settings2,
  Sparkles,
  Tags,
  X,
} from 'lucide-react';
import type {
  AiError,
  AiProvider,
  AiProviderInput,
  AssistRequest,
  ClipItemDTO,
  KindFilter,
  CustomAction,
  CustomActionInput,
  OcrProgress,
  OcrResult,
  OcrStatus,
  OptimizeDelta,
  OptimizeRequest,
  Settings,
  Snippet,
  SnippetInput,
  UpdateStatus,
} from '../types';
import { getPlatform } from '../platform/adapter';
import { detectSmartMeta } from '../logic/smartDetect';
import { applyTransform, applicableTransforms } from '../logic/transforms';
import { peekNextItem } from '../logic/pasteStack';
import { InspectorPane, type InspectorTransformPreview } from './InspectorPane';
import { ActionPalette, type PaletteAction } from './ActionPalette';
import { PasteStackBar } from './PasteStackBar';
import { validateSnippet } from './snippetView';
import { applyStoredTheme, bindClipStore, errorText, useClipStore, type AppMode, type View } from '../state/store';
import { ListPanel } from './ListPanel';
import { ResizeHandles } from './ResizeHandles';
import { SearchBar } from './SearchBar';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import { ToastStack } from './Toast';
import { appToastTone, copyToast, mergeSeparatorLabel, type ToastTone } from './toastText';
import { ContextMenu } from './ContextMenuView';
import { menuItemsFor, type MenuAction } from './contextMenu';
import { TextViewer } from './TextViewer';
import { OcrResultView } from './OcrResultView';
import { QrResultView } from './QrResultView';
import { qrStatusOf } from './qrView';
import { viewerKindOf, viewerTitleOf } from './viewer';
import { WidgetView, WIDGET_PREVIEW_COUNT } from './WidgetView';
import { widgetWindowHeight } from './widgetFit';
import { AssistView } from './AssistViewCard';
import { ocrErrorText, ocrSavedToast } from './ocrView';
import { resolveKey, shouldPreventDefault } from './keymap';
import { useAutoStart, useHotkeyStatus } from './usePlatformValue';
import { OrganizeItemDialog } from './OrganizeItemDialog';
import { filterChips } from './organizeView';
import { batchActions, batchBarText, canBatchRemove } from './batchBar';
import { cn } from './util';

/**
 * ★ 低频视图懒加载（Task 12 / T-N7）：826 行的设置页、598 行的优化页这类"重且低频"
 *   的页面如果静态引入，全部视图都会进主 chunk —— 每个用户首次唤起面板都要吃下
 *   它们的下载和解析，而多数人大多数时候只停在列表页。这里只切低频页，列表/搜索
 *   等首屏组件保持静态引入。各组件的真实导出名都用 grep 核对过（export function XxxView）。
 *   截图 overlay 不在此列：它是独立页面入口（capture.html），根本不经过 App 的视图切换。
 *   ★ 每个调用带 #__PURE__ 注记（即「斜杠星号 #__PURE__ 星号斜杠」）：顶层的未知函数调用
 *     会被 rollup 当成模块副作用，把整个 App.tsx 判成"不可摇树"，进而被塞进两个入口
 *     共享的 chunk（capture 页也得跟着加载全部主面板代码）。标注后模块恢复可摇树，
 *     App 代码回到主窗口入口。
 */
const SettingsView = /*#__PURE__*/ lazy(() => import('./SettingsView').then((m) => ({ default: m.SettingsView })));
const OptimizeView = /*#__PURE__*/ lazy(() => import('./OptimizeViewCard').then((m) => ({ default: m.OptimizeView })));
const TrashView = /*#__PURE__*/ lazy(() => import('./TrashView').then((m) => ({ default: m.TrashView })));
const SnippetView = /*#__PURE__*/ lazy(() => import('./SnippetViewCard').then((m) => ({ default: m.SnippetView })));
const WordCloudView = /*#__PURE__*/ lazy(() => import('./WordCloudView').then((m) => ({ default: m.WordCloudView })));
const OrganizeView = /*#__PURE__*/ lazy(() => import('./OrganizeViewCard').then((m) => ({ default: m.OrganizeView })));

/** 连续复制提示条的存活时间（spec §7.5：5 秒后淡出，选中保持不动）。 */
const MERGE_HINT_TTL_MS = 5000;

/** 右键菜单的落点（屏幕坐标，由 ClipCard 的 clientX/clientY 带出）。 */
interface MenuAnchor {
  id: string;
  x: number;
  y: number;
}

/** 全文 / 大图浮层的状态：内容异步取，取之前先开壳显示「正在读取…」。 */
interface ViewerState {
  id: string;
  kind: 'text' | 'image';
  title: string;
  text?: string;
  imageUrl?: string;
  loading: boolean;
}

/** 顶部布局切换器的四个按钮：图标 + 中文名 + title 提示。 */
const LAYOUT_BUTTONS = [
  { key: 'list', icon: List, label: '列表' },
  { key: 'timeline', icon: CalendarClock, label: '时间轴' },
  { key: 'masonry', icon: Columns2, label: '瀑布流' },
  { key: 'source', icon: AppWindow, label: '按来源' },
] as const;

export function App() {
  const view = useClipStore((s) => s.view);
  const mode = useClipStore((s) => s.mode);
  const kind = useClipStore((s) => s.kind);
  const q = useClipStore((s) => s.q);
  const items = useClipStore((s) => s.items);
  const selectedIds = useClipStore((s) => s.selectedIds);
  const selectedId = useClipStore((s) => s.selectedId);
  const queryPending = useClipStore((s) => s.queryPending);
  const stack = useClipStore((s) => s.pasteStack);
  const pastingId = useClipStore((s) => s.pastingId);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const widgetSearchRef = useRef<HTMLInputElement | null>(null);
  const settings = useClipStore((s) => s.settings);
  const { inspectorVisible, setInspectorVisible, narrow } = useInspectorVisibility(settings.inspectorOpen !== false);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const detail = useInspectorContent(view === 'list' && mode === 'main' && (inspectorVisible || paletteOpen) ? selected : null);
  const queuePreview = useQueuePreview(stack.queue, items);
  const nextQueueId = peekNextItem(stack);
  const loading = useClipStore((s) => s.loading);
  const total = useClipStore((s) => s.total);
  const ghost = useClipStore((s) => s.ghost);
  const capabilities = useClipStore((s) => s.capabilities);
  const toasts = useClipStore((s) => s.toasts);
  const wordcloud = useClipStore((s) => s.wordcloud);
  const mergeHint = useClipStore((s) => s.mergeHint);
  const trashItems = useClipStore((s) => s.trashItems);
  const trashTotal = useClipStore((s) => s.trashTotal);
  const trashLoading = useClipStore((s) => s.trashLoading);
  /** 优化面板的原文初值：由卡片「优化」按钮写进来。 */
  const optimizeSource = useClipStore((s) => s.optimizeSource);
  /** AI 助手面板的原文初值：由右键菜单「AI 助手…」写进来。 */
  const assistSource = useClipStore((s) => s.assistSource);
  const tagFilter = useClipStore((s) => s.tagFilter);
  const folderFilter = useClipStore((s) => s.folderFilter);

  /**
   * 片段库全表。
   * ★ 不进 store：片段只有这一个视图用得到，且四个动作（保存 / 删除 / 使用）
   *   都由主进程返回**整张表**，放本地 state 比在 store 里再开一份切片简单。
   */
  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [snippetsLoading, setSnippetsLoading] = useState(false);

  /** 更新检查状态；null = 还没点过（设置页据此显示「当前版本」而不是「已是最新」）。 */
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  // ★ 传整个 settings 当 refreshKey：设置页改完快捷键后要重新读一次注册结果，
  //   否则「已生效 / 注册失败」永远停在启动那一刻的答案。
  //   用对象而不是拼接字符串：updateSettings 先乐观 set 一次、落库后再 set 一次，
  //   只有后者那次读到的才是主进程重注册之后的真实状态。
  const hotkeys = useHotkeyStatus(settings);
  const autoStart = useAutoStart();

  /**
   * AI 模型列表：主进程是唯一事实来源（Key 只在那边存）。
   * 这里不放进 store —— 只有设置页用得到，也没必要跟着全局状态走。
   */
  const [aiProviders, setAiProviders] = useState<AiProvider[]>([]);

  /** 自定义 AI 动作（v1.2 D1）：主进程是唯一事实来源；只有设置页直接用（助手面板自己拉）。 */
  const [aiCustomActions, setAiCustomActions] = useState<CustomAction[]>([]);

  /** 右键菜单落点；null = 不显示。 */
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  /**
   * 整理弹窗（右键「标签…」/「移动到文件夹…」）针对的记录 id；null = 关闭。
   * ★ 两个菜单项共用同一个弹窗：它们改的都是同一条记录的分类属性，
   *   分成两个弹窗只会让用户在两个几乎一样的界面之间来回跳。
   */
  const [organizeItemId, setOrganizeItemId] = useState<string | null>(null);
  /** 全文 / 大图浮层；null = 关闭。 */
  const [viewer, setViewer] = useState<ViewerState | null>(null);

  /**
   * OCR 结果浮层：itemId 非空即打开。
   * 状态、进度、结果、错误分开存 —— 它们由四条不同的路径更新（打开 / 订阅 / 识别 / 下载），
   * 合成一个对象的话每次都要整体重建，容易出现"改了进度把结果清掉"这类错。
   */
  const [ocr, setOcr] = useState<{ itemId: string } | null>(null);
  const [ocrStatus, setOcrStatus] = useState<OcrStatus | null>(null);
  const [ocrProgress, setOcrProgress] = useState<OcrProgress | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);

  /**
   * 二维码结果浮层：与 OCR 分开存。
   * ★ 不并进上面那几个 state：两者的生命周期完全独立（OCR 面板可能开着去下载语言包，
   *   用户顺手又对另一张图点了「识别二维码」），共用一套状态会互相清掉对方的结果。
   */
  const [qr, setQr] = useState<{ itemId: string } | null>(null);
  const [qrResult, setQrResult] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [qrLoading, setQrLoading] = useState(false);

  /**
   * ★ Esc 的所有权快照（BL-1）：这几个浮层 / 接管 Esc 的视图开着时，全局键盘表必须让路，
   *   否则一次按键会既关浮层又关面板。全局 keydown 那个 effect 依赖是 []，直接读 state
   *   会拿到挂载那一刻的旧值，所以每次提交后把最新值刷进 ref。
   */
  const overlayOpen =
    paletteOpen ||
    menu !== null ||
    organizeItemId !== null ||
    viewer !== null ||
    ocr !== null ||
    qr !== null ||
    view === 'assist';
  const organizeOpen = view === 'organize';
  const escapeCtx = useRef({ overlayOpen, organizeOpen });
  useEffect(() => {
    escapeCtx.current = { overlayOpen, organizeOpen };
  }, [overlayOpen, organizeOpen]);

  /** 小组件形态下收起侧栏，把宽度让给内容（spec §6.6 切形态改布局）。 */
  const widgetCompact = mode === 'widget';

  useEffect(() => {
    // 小组件只有前十条，不能保留主列表里不可见的焦点或多选。
    if (!widgetCompact || queryPending || !items.length) return;
    const visible = items.slice(0, WIDGET_PREVIEW_COUNT);
    if (selectedIds.length !== 1 || !visible.some((entry) => entry.id === selectedId)) {
      useClipStore.getState().select(visible.find((entry) => entry.id === selectedId)?.id ?? visible[0]!.id);
    }
  }, [widgetCompact, queryPending, items, selectedIds, selectedId]);

  // ★ 小组件按内容自适应高度（用户反馈「小组件有一大部分是空白」）：
  //   窗口高度跟着可见条数走，条数少就变矮，不再用固定 420 把列表撑出留白。
  useEffect(() => {
    if (!widgetCompact) return;
    const rows = Math.min(items.length, WIDGET_PREVIEW_COUNT);
    void getPlatform().app.setWidgetHeight(widgetWindowHeight(rows));
  }, [widgetCompact, items.length]);

  const focusSearch = useCallback(() => {
    const state = useClipStore.getState();
    const field = state.mode === 'widget' ? widgetSearchRef.current : searchRef.current;
    field?.focus();
    field?.select();
  }, []);

  useEffect(() => {
    if (view === 'list' || widgetCompact) focusSearch();
    if (view !== 'list' || widgetCompact) setPaletteOpen(false);
  }, [view, widgetCompact, focusSearch]);

  // 同一形态重复唤起不会触发 onMode。直接聚焦当前输入框，形态切换由上面的 effect 补齐。
  useEffect(() => getPlatform().app.onShown?.(({ mode: shownMode }) => {
    const state = useClipStore.getState();
    if (shownMode === 'widget' || state.view === 'list') {
      setPaletteOpen(false);
      focusSearch();
    }
  }), [focusSearch]);

  useEffect(() => {
    const unbind = bindClipStore();
    const store = useClipStore.getState();
    let alive = true;
    void store.load();
    const platform = getPlatform();
    void platform.settings.get().then((nextSettings) => {
      if (!alive || useClipStore.getState().settings !== store.settings) return;
      useClipStore.setState({ settings: nextSettings });
      applyStoredTheme();
    }).catch(() => { /* 浏览器预览保留缓存外观。 */ });
    void platform.ghost.get().then((nextGhost) => {
      if (alive && useClipStore.getState().ghost === store.ghost) useClipStore.setState({ ghost: nextGhost });
    }).catch(() => {});
    const tick = setInterval(() => useClipStore.getState().tickGhost(), 1000);
    return () => {
      alive = false;
      unbind();
      clearInterval(tick);
    };
  }, []);

  // AI 模型列表：读一次 + 订阅主进程的变更（新增/编辑/删除后刷新）。
  // 非 Electron 环境读不到就保持空列表，不打扰用户（照 store.ts 的订阅写法）。
  useEffect(() => {
    const platform = getPlatform();
    let alive = true;
    const refresh = () => {
      platform.ai
        .listProviders()
        .then((list) => {
          if (alive) setAiProviders(list);
        })
        .catch(() => {
          /* 没有实现（浏览器预览 / 手机端）就保持空列表 */
        });
    };
    refresh();
    const off = platform.ai.onChanged(refresh);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // 自定义 AI 动作（v1.2 D1）：与 aiProviders 同一套读法，读一次即可——
  // 写操作直接拿主进程返回的整表更新 state（没有专门的广播事件，单窗口也不需要）。
  useEffect(() => {
    const platform = getPlatform();
    let alive = true;
    platform.ai
      .listCustomActions()
      .then((list) => {
        if (alive) setAiCustomActions(list);
      })
      .catch(() => {
        /* 没有实现（浏览器预览 / 手机端）就保持空列表 */
      });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * 更新状态：只订阅，不主动检查。
   * ★ 启动时检查更新会打一次 GitHub 请求（未打包时还会在控制台刷错），
   *   所以主进程只在设置页手动点「检查更新」时才发请求，这里负责接结果。
   */
  useEffect(() => {
    const platform = getPlatform();
    const off = platform.app.onUpdate((s) => setUpdateStatus(s));
    return () => off();
  }, []);

  /**
   * 片段库：进视图时拉一次全表，并订阅主进程的变更（别的窗口/托盘改了也同步）。
   * ★ 只在视图打开期间订阅：片段表可能有几十条，没必要常驻一份。
   */
  useEffect(() => {
    if (view !== 'snippets') return;
    const platform = getPlatform();
    let alive = true;
    const refresh = () => {
      platform.snippets
        .list()
        .then((list) => {
          if (alive) setSnippets(list);
        })
        .catch(() => {
          // 非 Electron 环境没有实现：保持空表，页面显示空状态而不是报错。
        })
        .finally(() => {
          if (alive) setSnippetsLoading(false);
        });
    };
    setSnippetsLoading(true);
    refresh();
    // ★ onChanged 不带参数（主进程只说"变了"），所以订阅里再拉一次全表 ——
    //   与 ai.onChanged 同一套写法。
    const off = platform.snippets.onChanged(refresh);
    return () => {
      alive = false;
      off();
    };
  }, [view]);

  /**
   * 设置页要显示语言包状态，而它平时是 null（只有 OCR 面板会去问）。
   * ★ 进设置页时补一次：不问就永远停在「正在读取状态…」，而主进程的 status 只是
   *   看两个文件在不在（不起 worker），代价可以忽略。
   */
  useEffect(() => {
    if (view !== 'settings' || ocrStatus !== null) return;
    let alive = true;
    getPlatform()
      .ocr.status()
      .then((next) => {
        if (alive) setOcrStatus(next);
      })
      .catch(() => {
        // 非 Electron 环境 / preload 未加载：保持 null，设置页继续显示"正在读取状态…"。
      });
    return () => {
      alive = false;
    };
  }, [view, ocrStatus]);

  // OCR 进度：只在面板打开期间订阅（关掉就退订，否则主进程会一直往一个死面板推事件）。
  useEffect(() => {
    if (!ocr) return;
    const off = getPlatform().ocr.onProgress(setOcrProgress);
    return off;
  }, [ocr]);

  const showPalette = useCallback(() => {
    void useClipStore.getState().flushQuery();
    setPaletteOpen(true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.defaultPrevented) return;
      const store = useClipStore.getState();
      const target = event.target instanceof HTMLElement ? event.target : null;
      const inSearch = target?.dataset['ccSearch'] !== undefined;
      const inEditable = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
        || target instanceof HTMLSelectElement || target?.isContentEditable === true;
      // 按钮由浏览器或所属组件激活，不能同时贴出列表内容。
      if (target?.closest('button, a') && (event.key === 'Enter' || event.key === ' ')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && window.getSelection()?.toString()) return;
      const action = resolveKey(event, { inSearch, inEditable, selectedIds: store.selectedIds, ...escapeCtx.current });
      if (action.type === 'none') return;
      if (action.type === 'focus-search') {
        if (escapeCtx.current.overlayOpen) return;
        const field = document.querySelector<HTMLInputElement>('[data-settings-search]');
        if (store.view === 'settings' && field && store.mode !== 'widget') {
          field.focus();
          field.select();
        } else {
          if (store.view !== 'list' && store.mode === 'main') store.setView('list');
          focusSearch();
        }
        event.preventDefault();
        return;
      }
      if (action.type === 'hide' || action.type === 'close-organize') {
        event.preventDefault();
        if (action.type === 'hide') void hidePanel();
        else store.closeOrganize();
        return;
      }
      if (store.view !== 'list' && store.mode !== 'widget') return;
      if (shouldPreventDefault(action)) event.preventDefault();
      if (event.repeat && action.type !== 'move') return;
      switch (action.type) {
        case 'toggle-palette':
          if (store.mode === 'main') showPalette();
          return;
        case 'toggle-inspector':
          if (store.mode === 'main') setInspectorVisible(!inspectorVisible);
          return;
        case 'move':
          if (action.fromSearch) target?.blur();
          void store.moveSelection(action.delta, store.mode === 'widget' ? WIDGET_PREVIEW_COUNT : undefined);
          return;
        case 'paste':
        case 'paste-plain':
          void store.pasteSelected(action.type === 'paste-plain');
          return;
        case 'paste-index':
          void store.flushQuery().then(() => {
            const item = useClipStore.getState().items[action.index - 1];
            if (item) void store.pasteItem(item.id);
          });
          return;
        case 'clear-unpinned':
          store.pressClearUnpinned();
          return;
        case 'undo':
          void store.undoRemove();
          return;
      }
      // 其他作用于列表的命令也不能处理筛选前的选择。
      void store.flushQuery().then(() => {
        const latest = useClipStore.getState();
        if (latest.queryPending || escapeCtx.current.overlayOpen) return;
        switch (action.type) {
          case 'pin-to-screen':
            if (latest.selectedId) void pinToScreen(latest.selectedId);
            break;
          case 'enqueue-stack':
            latest.enqueueToStack(latest.selectedIds);
            break;
          case 'merge':
            void latest.mergeSelected();
            break;
          case 'pin':
            if (latest.selectedId) void latest.togglePin(latest.selectedId);
            break;
          case 'remove-selected':
            void latest.removeSelected();
            break;
          case 'copy':
            void copySelected();
            break;
        }
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusSearch, inspectorVisible, setInspectorVisible, showPalette]);

  // 连续复制提示条 5 秒后自动消失；只清提示，不动选中集（spec §7.5）。
  useEffect(() => {
    if (!mergeHint) return;
    const timer = setTimeout(() => useClipStore.getState().setMergeHint(null), MERGE_HINT_TTL_MS);
    return () => clearTimeout(timer);
  }, [mergeHint]);

  const paste = useCallback((id: string) => useClipStore.getState().pasteItem(id), []);
  const onMenu = useCallback((id: string, x: number, y: number) => setMenu({ id, x, y }), []);

  const toggleMode = useCallback(() => {
    const next: AppMode = useClipStore.getState().mode === 'widget' ? 'main' : 'widget';
    void (async () => {
      try {
        await getPlatform().app.setMode(next);
      } catch {
        // 非 Electron 环境只切本地状态。
      }
      useClipStore.getState().setMode(next);
    })();
  }, []);

  /**
   * 卡片「优化」按钮：先取全文，取不到就不打开空面板（不假装成功）。
   * 通道报错时也要出声，不能让按钮点了毫无反应。
   */
  const openOptimize = useCallback(async (id: string) => {
    try {
      const text = await getPlatform().items.getText(id);
      if (text === '') {
        useClipStore.getState().toast('这条记录没有可优化的文本', 'warn');
        return;
      }
      useClipStore.getState().openOptimize(text);
    } catch {
      useClipStore.getState().toast('读取全文失败，请重试', 'warn');
    }
  }, []);

  /** 右键「AI 助手…」：同样先取全文，取不到就不开空面板。 */
  const openAssist = useCallback(async (id: string) => {
    try {
      const text = await getPlatform().items.getText(id);
      if (text === '') {
        useClipStore.getState().toast('这条记录没有可处理的文本', 'warn');
        return;
      }
      useClipStore.getState().openAssist(text);
    } catch {
      useClipStore.getState().toast('读取全文失败，请重试', 'warn');
    }
  }, []);

  const pastePlain = useCallback((id: string) => useClipStore.getState().pasteItem(id, true), []);

  /**
   * 拖出到外部应用：主进程接管 startDrag，失败静默（拖拽本身已经是"尽力而为"的交互）。
   * ★ 这条链路是 ClipCard → ListPanel（含三种布局）→ 主进程 webContents.startDrag：
   *   ListBodyProps 少了 onDragStart 就会一路编译通过但拖不动，改的时候四处都要看。
   */
  const startDrag = useCallback(async (id: string) => {
    try {
      await getPlatform().items.startDrag(id);
    } catch {
      // 同上。
    }
  }, []);

  /** 只复制不粘贴（右键菜单 / 与双击粘贴区分开）：不刷新排序、不贴回前台窗口。 */
  const copyItem = useCallback(async (id: string) => {
    useClipStore.getState().select(id);
    try {
      const { text, tone } = copyToast(await getPlatform().items.copy(id));
      useClipStore.getState().toast(text, tone);
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

  /**
   * 查看全文 / 大图：先开壳再取内容（取图是异步的，空壳比空白更可解释）。
   * 图片走协议 URL（主进程不出磁盘路径），文本走 items.getText 拿未截断的原文。
   */
  const openViewer = useCallback(async (id: string) => {
    const item = useClipStore.getState().items.find((it) => it.id === id);
    const kind = viewerKindOf(item);
    if (kind === 'none') return;
    const title = viewerTitleOf(item);
    if (kind === 'image') {
      setViewer({ id, kind, title, loading: true });
      try {
        const url = await getPlatform().items.getFullImage(id);
        setViewer((cur) => (cur && cur.id === id ? { ...cur, imageUrl: url, loading: false } : cur));
      } catch {
        setViewer((cur) => (cur && cur.id === id ? { ...cur, loading: false } : cur));
      }
      return;
    }
    setViewer({ id, kind, title, loading: true });
    try {
      const text = await getPlatform().items.getText(id);
      setViewer((cur) =>
        cur && cur.id === id
          ? { ...cur, text: text === '' ? (item?.preview ?? '') : text, loading: false }
          : cur,
      );
    } catch {
      // 取全文失败就退回卡片上已有的预览，不让用户面对一个空壳。
      setViewer((cur) => (cur && cur.id === id ? { ...cur, text: item?.preview ?? '', loading: false } : cur));
    }
  }, []);

  const pasteViewerText = useCallback((text: string) => pasteText(text, () => setViewer(null)), []);

  /**
   * 识别当前这一条。
   * ★ 失败原因翻成中文后放进 error（面板红字），loading 由 finally 收掉 ——
   *   否则识别一失败按钮就永远停在「识别中…」。
   */
  const recognizeOcr = useCallback(async (itemId: string) => {
    setOcrLoading(true);
    setOcrError(null);
    try {
      setOcrResult(await getPlatform().ocr.recognize(itemId));
    } catch (err) {
      setOcrError(ocrErrorText(err));
    } finally {
      setOcrLoading(false);
      // ★ 收尾必须清进度：设置页只要 progress 非 null 就会显示「正在识别…」，
      //   不清的话识别完那条文案会一直挂在那里。
      setOcrProgress(null);
    }
  }, []);

  /**
   * 右键「识别文字」：开面板 + 问一次状态，就绪才自动识别。
   * ★ 未就绪时不调 recognize：那只会拿到一句「尚未下载文字识别语言包」，
   *   不如让面板直接把下载按钮摆出来（OcrResultView 按 status.ready 分支渲染）。
   * ★ 不做「是不是图片」判断：menuItemsFor 已经只在图片记录上给 ocr。
   */
  const openOcr = useCallback(
    async (id: string) => {
      setOcr({ itemId: id });
      setOcrResult(null);
      setOcrError(null);
      setOcrProgress(null);
      setOcrLoading(true);
      try {
        const status = await getPlatform().ocr.status();
        setOcrStatus(status);
        if (!status.ready) return;
        setOcrResult(await getPlatform().ocr.recognize(id));
      } catch (err) {
        setOcrError(ocrErrorText(err));
      } finally {
        setOcrLoading(false);
        setOcrProgress(null);
      }
    },
    [],
  );

  /**
   * 右键「识别二维码」：开面板即识别，没有语言包那套前置流程。
   * ★ 先把三个状态清空再调主进程：上一张图的结果若不清，识别期间会短暂显示
   *   "上一张的二维码"，用户很容易复制错。
   * ★ 主进程约定未识别到返回空串、永不抛；这里的 catch 只兜真正的异常
   *   （例如记录已被删除）。空串由 qrStatusOf 判成 empty。
   */
  const openQr = useCallback(async (id: string) => {
    setQr({ itemId: id });
    setQrLoading(true);
    setQrError(null);
    setQrResult(null);
    try {
      setQrResult(await getPlatform().qr.recognize(id));
    } catch (err) {
      // 不用 ocrErrorText：它的兜底文案是「文字识别失败」，放在二维码面板上是错的。
      const message = err instanceof Error ? err.message.trim() : String(err).trim();
      setQrError(message === '' ? '识别二维码失败，请重试' : message);
    } finally {
      setQrLoading(false);
    }
  }, []);

  const menuItems = useCallback((id: string) => {
    const item = useClipStore.getState().items.find((it) => it.id === id);
    if (!item) return [];
    return menuItemsFor({
      kind: item.kind,
      pinned: item.pinned,
      truncated: item.truncated,
      // 文本记录一律给「查看全文」：列表预览固定截到 200 字，库里最多 10 万字。
      hasFullText: item.kind !== 'image',
    });
  }, []);

  const pickMenu = useCallback(
    (action: MenuAction, id: string) => {
      setMenu(null);
      switch (action) {
        case 'pin-to-screen':
          void pinToScreen(id);
          return;
        case 'enqueue-stack': {
          const store = useClipStore.getState();
          store.enqueueToStack(store.selectedIds.includes(id) ? store.selectedIds : [id]);
          return;
        }
        case 'save-snippet':
          void saveItemAsSnippet(id);
          return;
        case 'copy':
          void copyItem(id);
          return;
        case 'paste':
          void paste(id);
          return;
        case 'paste-plain':
          void pastePlain(id);
          return;
        case 'view':
          void openViewer(id);
          return;
        case 'ocr':
          void openOcr(id);
          return;
        case 'qr':
          void openQr(id);
          return;
        case 'optimize':
          void openOptimize(id);
          return;
        case 'assist':
          void openAssist(id);
          return;
        case 'tags':
        case 'folder':
          // 两个入口都落到同一个整理弹窗：弹窗里既能改标签也能改文件夹。
          setOrganizeItemId(id);
          return;
        case 'pin':
          void useClipStore.getState().togglePin(id);
          return;
        case 'remove':
          void useClipStore.getState().remove(id);
          return;
      }
    },
    [copyItem, openAssist, openOcr, openOptimize, openQr, openViewer, paste, pastePlain],
  );

  // 优化面板的平台动作：组件不碰 getPlatform，一律由 App 注入（与设置页一致）。
  const loadScenes = useCallback(() => getPlatform().ai.scenes(), []);
  const runOptimize = useCallback((req: OptimizeRequest) => getPlatform().ai.optimize(req), []);
  // AI 助手的执行入口：与 runOptimize 同一范式，组件不碰 getPlatform。
  const runAssist = useCallback((req: AssistRequest) => getPlatform().ai.assist(req), []);
  const copyAndPaste = useCallback((text: string) => useClipStore.getState().runPaste({
    handlesToast: true,
    send: () => getPlatform().ai.copyAndPaste(text),
  }), []);
  /** 「复制」只写剪贴板（不贴回），与「直接粘贴」是两条路径。 */
  const writeClipboard = useCallback((text: string) => getPlatform().clipboard.writeText(text), []);
  /**
   * Ctrl+C 复制当前选中项。
   * ★ 单条走 items.copy（富文本 / 图片 / 文件都原样带走），多条只能拼纯文本 ——
   *   剪贴板一次只装一种格式，拼富文本没有可预期的结果。
   * ★ 依赖 writeClipboard，所以只能定义在它之后：useCallback 的依赖数组是**当场求值**的，
   *   提前引用会撞上 const 的 TDZ（渲染即崩，不是类型错误）。
   */
  const copySelected = useCallback(async () => {
    const store = useClipStore.getState();
    const ids = store.selectedIds;
    const only = ids.length === 1 ? ids[0] : undefined;
    if (only !== undefined) {
      await copyItem(only);
      return;
    }
    if (ids.length === 0) return;
    const texts: string[] = [];
    for (const id of ids) {
      try {
        const text = await getPlatform().items.getText(id);
        // 图片 / 文件记录没有文本：跳过而不是把空串拼进结果。
        if (text !== '') texts.push(text);
      } catch {
        // 单条读失败只跳过这一条，不让整次复制作废。
      }
    }
    if (texts.length === 0) {
      store.toast('没有可复制的文本', 'warn');
      return;
    }
    try {
      await writeClipboard(texts.join('\n'));
      store.toast('已复制 ' + texts.length + ' 条', 'ok');
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [copyItem, writeClipboard]);
  /**
   * 流式增量订阅：取消函数原样交给面板（面板的 useEffect 返回它，
   * 切换视图卸载面板时就地清理），App 不额外持有订阅句柄。
   */
  const subscribeOptimizeDelta = useCallback(
    (cb: (delta: OptimizeDelta) => void) => getPlatform().ai.onOptimizeDelta(cb),
    [],
  );
  // 优化历史的读写都在主进程（写入口在 ai.optimize 成功之后），这里只转发。
  const loadHistory = useCallback(() => getPlatform().ai.history(), []);
  const removeHistory = useCallback((id: string) => getPlatform().ai.historyRemove(id), []);
  const clearHistory = useCallback(() => getPlatform().ai.historyClear(), []);
  const toast = useCallback((text: string, tone?: ToastTone) => useClipStore.getState().toast(text, tone), []);

  /**
   * 检查更新 / 重启安装。
   * ★ 状态不在这里存 —— 主进程推 EV.updateStatus，上面那个订阅统一 setUpdateStatus，
   *   所以这里只发请求、不做乐观更新（否则会和推送来的真实状态打架）。
   *   失败也不 toast：设置页那一行会把 error 文案显示出来。
   */
  const checkUpdate = useCallback(async () => {
    try {
      setUpdateStatus(await getPlatform().app.checkUpdate());
    } catch {
      setUpdateStatus({ state: 'error', message: '检查更新失败，请稍后重试' });
    }
  }, []);
  const applyUpdate = useCallback(async () => {
    try {
      await getPlatform().app.applyUpdate();
    } catch {
      useClipStore.getState().toast('重启安装失败，请手动退出后重开', 'warn');
    }
  }, []);

  // OCR 面板的平台动作：组件不碰 getPlatform，全部由 App 注入（与优化面板一致）。
  /**
   * 下载语言包：成功且已就绪就顺手把当前这条识别掉 —— 用户点下载的意图就是"我要看字"。
   * 下载可能几十秒，loading 全程为 true（OcrResultView 据此显示进度条而不是空面板）。
   */
  const downloadOcr = useCallback(async () => {
    const current = ocr;
    setOcrLoading(true);
    setOcrError(null);
    try {
      const status = await getPlatform().ocr.download();
      setOcrStatus(status);
      if (!status.ready) {
        // 下载失败的原因已经在 status.error 里（ocrStatusText 会优先显示它）。
        return;
      }
      if (current) setOcrResult(await getPlatform().ocr.recognize(current.itemId));
    } catch (err) {
      setOcrError(ocrErrorText(err));
    } finally {
      setOcrLoading(false);
      setOcrProgress(null);
    }
  }, [ocr]);

  const recognizeCurrentOcr = useCallback(() => {
    if (ocr) void recognizeOcr(ocr.itemId);
  }, [ocr, recognizeOcr]);

  /**
   * 存为一条新记录。
   * ★ 不手动 reload：主进程 items:saveText 写库后会自己发 itemsChanged，列表会刷新；
   *   这里再刷一次只会白跑一遍查询。
   */
  const saveOcrAsItem = useCallback(
    async (text: string) => {
      try {
        const result = await getPlatform().items.saveText(text);
        const { text: message, tone } = result.ok ? ocrSavedToast() : { text: '存为记录失败，请重试', tone: 'warn' as const };
        toast(message, tone);
      } catch (err) {
        toast(ocrErrorText(err), 'error');
      }
    },
    [toast],
  );

  const closeOcr = useCallback(() => {
    setOcr(null);
    setOcrStatus(null);
    setOcrProgress(null);
    setOcrResult(null);
    setOcrError(null);
    setOcrLoading(false);
  }, []);

  const pasteOcrText = useCallback((text: string) => pasteText(text, closeOcr), [closeOcr]);

  /** OCR 结果「送 AI 助手」：带原文打开助手视图（assistSource 预选）并关掉 OCR 浮层，动作由用户在那边自选。 */
  const sendOcrToAssist = useCallback(
    (text: string) => {
      useClipStore.getState().openAssist(text);
      closeOcr();
    },
    [closeOcr],
  );

  const closeQr = useCallback(() => {
    setQr(null);
    setQrResult(null);
    setQrError(null);
    setQrLoading(false);
  }, []);

  /**
   * 「存为文本记录」：复用 OCR 那条路径（items.saveText 写库后主进程自己发 itemsChanged）。
   * ★ 存完不关面板：用户可能还想把同一串二维码内容复制走，关掉就得重新识别一次。
   */
  const saveQrAsItem = useCallback(
    async (text: string) => {
      try {
        const result = await getPlatform().items.saveText(text);
        const { text: message, tone } = result.ok
          ? ocrSavedToast()
          : { text: '存为记录失败，请重试', tone: 'warn' as const };
        toast(message, tone);
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [toast],
  );

  /**
   * AI 助手的「存为记录」：与 saveQrAsItem 同一条路径（items.saveText 写库后主进程自己发
   * itemsChanged）。存完同样不关面板 —— 用户可能还想把结果复制走或再换一种动作。
   */
  const saveAssistAsItem = useCallback(
    async (text: string) => {
      try {
        const result = await getPlatform().items.saveText(text);
        const { text: message, tone } = result.ok
          ? ocrSavedToast()
          : { text: '存为记录失败，请重试', tone: 'warn' as const };
        toast(message, tone);
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [toast],
  );

  /**
   * 片段库的四个动作：主进程一律返回整张表，直接替换本地 state 即可（不再多拉一次）。
   * ★ 失败要出声：片段是用户亲手存的东西，"点了保存没反应"比报错难受得多。
   */
  const createSnippet = useCallback(async (input: SnippetInput) => {
    try {
      setSnippets(await getPlatform().snippets.save(input));
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

  const updateSnippet = useCallback(async (input: SnippetInput) => {
    try {
      setSnippets(await getPlatform().snippets.save(input));
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

  const removeSnippet = useCallback(async (id: string) => {
    try {
      setSnippets(await getPlatform().snippets.remove(id));
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

  const useSnippet = useCallback(async (id: string) => {
    try {
      setSnippets(await getPlatform().snippets.use(id));
      useClipStore.getState().toast('已复制片段');
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

  /**
   * 批量操作（P2-8）：三个动作做完都要刷新列表并清空选择。
   * 选择清空的时机不同：删除必须清（那些行已经没了），粘贴/收藏成功后也清
   * —— 操作栏留在屏幕上会让人以为还能再点一次同一批。
   */
  const batchPaste = useCallback(async () => {
    const store = useClipStore.getState();
    if (store.queryPending || !store.selectedIds.length) return;
    const ids = [...store.selectedIds];
    await store.runPaste({
      send: () => getPlatform().items.pasteMany(ids),
      onSuccess: () => {
        store.select(null);
        void store.load();
      },
    });
  }, []);

  const batchPin = useCallback(async (pinned: boolean) => {
    const store = useClipStore.getState();
    const ids = store.selectedIds;
    if (ids.length === 0) return;
    try {
      await getPlatform().items.pinMany(ids, pinned);
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
    store.select(null);
    await store.load();
  }, []);

  const batchRemove = useCallback(async () => {
    const store = useClipStore.getState();
    const ids = store.selectedIds;
    if (!canBatchRemove(ids.length)) return;
    try {
      await getPlatform().items.removeMany(ids);
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
    // 删除后选择必须清空：ids 里那些行已经不在列表里了。
    store.select(null);
    await store.load();
  }, []);

  const openWordCloud = useCallback(() => {
    useClipStore.getState().setView('wordcloud');
    void useClipStore.getState().loadWordCloud();
  }, []);

  const onHide = useCallback(() => void hidePanel(), []);
  const setGhost = useCallback((minutes: number) => void useClipStore.getState().setGhost(minutes), []);
  const clearUnpinned = useCallback(() => void useClipStore.getState().clearUnpinned(), []);
  const clearAll = useCallback(() => void useClipStore.getState().clearAll(), []);
  const setAutoStart = useCallback(
    (on: boolean) => useClipStore.getState().setAutoStart(on),
    [],
  );
  const openDataFolder = useCallback(() => void useClipStore.getState().openDataFolder(), []);
  const updateSettings = useCallback(
    (patch: Partial<Settings>) => void useClipStore.getState().updateSettings(patch),
    [],
  );

  // 设置页「AI 模型」区的四个动作：全部走主进程，渲染层只拿掩码（Review Focus 6）。
  // 失败一律往上抛（由表单显示中文错误），不在这里吞掉。
  const saveAiProvider = useCallback(async (input: AiProviderInput) => {
    const next = await getPlatform().ai.saveProvider(input);
    setAiProviders(next);
  }, []);

  const removeAiProvider = useCallback(async (id: string) => {
    const next = await getPlatform().ai.removeProvider(id);
    setAiProviders(next);
  }, []);

  // 设置页「AI 自定义动作」区的两个动作（v1.2 D1）：与 saveAiProvider 同一范式，
  // 失败往上抛（由表单显示中文错误），成功直接采用主进程返回的整表。
  const saveCustomAction = useCallback(async (input: CustomActionInput) => {
    const next = await getPlatform().ai.saveCustomAction(input);
    setAiCustomActions(next);
  }, []);

  const removeCustomAction = useCallback(async (id: string) => {
    const next = await getPlatform().ai.removeCustomAction(id);
    setAiCustomActions(next);
  }, []);

  const testAiProvider = useCallback(
    (id: string): Promise<{ ok: boolean; error?: AiError; model?: string }> =>
      getPlatform().ai.test(id),
    [],
  );

  const listAiModels = useCallback((id: string): Promise<string[]> => getPlatform().ai.listModels(id), []);

  /**
   * 批量操作栏的输入。
   * ★ 只看**已加载**的选中项：选中集里可能还留着上一页的 id（换分类时 store 会过滤，
   *   但翻页期间不会），拿不到的项当"未收藏"处理 —— 宁可显示「收藏」也不要显示
   *   一个会对空集合执行的「取消收藏」。
   */
  const selectedItems = items.filter((it) => selectedIds.includes(it.id));
  const batchAllPinned = selectedItems.length > 0 && selectedItems.every((it) => it.pinned);

  const previewTransform = (id: string) => {
    if (!detail.previewTransform(id)) return;
    if (!inspectorVisible) setInspectorVisible(true);
  };
  const commands = paletteOpen && !queryPending ? buildCommands({
    item: selected, transforms: detail.transforms, previewTransform,
    pick: (action) => { if (selected) pickMenu(action, selected.id); },
    copySelected, queuePreview,
  }) : [];

  const glassClass = capabilities.frostedGlass ? 'cc-shell--glass' : 'cc-shell--glass-fallback';

  return (
    <div className={cn('cc-shell relative rounded-card', glassClass)}>
      <TitleBar
        view={view}
        favorite={kind === 'favorite'}
        mode={mode}
        onOpenWordCloud={openWordCloud}
        onSwitchAi={(next) => {
          const store = useClipStore.getState();
          if (next === 'assist') store.openAssist(optimizeSource);
          else store.openOptimize(assistSource);
        }}
        ghostActive={ghost.active}
        ghostRemainingMs={ghost.remainingMs}
        onBack={() => useClipStore.getState().setView('list')}
        onHide={onHide}
        onClose={onHide}
      />

      {(widgetCompact || view !== 'list') && <PasteBanner />}
      {widgetCompact ? (
        <WidgetView
          searchRef={widgetSearchRef}
          items={items}
          q={q}
          selectedIds={selectedIds}
          onSelect={(id) => useClipStore.getState().select(id)}
          onPaste={(id) => void paste(id)}
          onTogglePin={(id) => void useClipStore.getState().togglePin(id)}
          onSearch={(next) => useClipStore.getState().setQuery(next)}
          onShowAll={toggleMode}
        />
      ) : null}

      {/*
        ★ 小组件形态下这一层必须真正 display:none（而不是只隐藏子列）。
           否则它作为 flex-1 兄弟仍会分走一半高度，WidgetView 只能占上半，
           下半留出一大片空白 —— 用户报的「小组件有一大部分是空白」就是这个。
      */}
      <div className={cn('flex min-h-0 flex-1', widgetCompact && 'hidden')}>
        {!widgetCompact ? (
          <Sidebar
            kind={kind}
            view={view}
            settings={settings}
            onUpdate={updateSettings}
            onSelectKind={(next) => {
              useClipStore.getState().setView('list');
              useClipStore.getState().setKind(next);
            }}
            onOpenTrash={() => void useClipStore.getState().openTrash()}
            onOpenSettings={() => useClipStore.getState().setView('settings')}
            onOpenOptimize={() => useClipStore.getState().openOptimize('')}
            onOpenSnippets={() => useClipStore.getState().openSnippets()}
            onOpenOrganize={() => useClipStore.getState().openOrganize()}
          />
        ) : null}

        <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', widgetCompact && 'hidden')}>
          {/*
            ★ 一个 Suspense 包住全部视图分支（Task 12）：懒加载视图等 chunk 下载期间落到
              ViewSkeleton。列表页全是静态组件、永远不会 suspend，包进来不改变它的渲染；
              Esc/键盘判定在组件树外（escapeCtx + 全局 keydown），不受影响。ErrorBoundary
              仍在外层（main.tsx 包住 App），chunk 加载失败照常上抛，不被 Suspense 吞掉。
              （分支体保持原缩进不动，减小 diff。）
          */}
          <Suspense fallback={<ViewSkeleton />}>
          {view === 'list' ? (
            <>
              <HistoryToolbar
                searchRef={searchRef}
                onPalette={showPalette}
                onWidget={toggleMode}
                inspectorVisible={inspectorVisible}
                onToggleInspector={() => setInspectorVisible(!inspectorVisible)}
              />
              {stack.active && (
                <div className="shrink-0 px-snug pt-tight">
                  <PasteStackBar
                    count={stack.queue.length}
                    order={stack.order}
                    nextPreview={nextQueueId ? queuePreview.get(nextQueueId) : undefined}
                    busy={pastingId !== null}
                    onOrderChange={() => useClipStore.getState().togglePasteStackOrder()}
                    onPasteNext={() => void useClipStore.getState().pasteNextFromStack()}
                    onSkip={() => useClipStore.getState().skipNextFromStack()}
                    onClear={() => useClipStore.getState().clearStack()}
                  />
                </div>
              )}
              {!widgetCompact && <PasteBanner />}

              {mergeHint ? (
                <div className="cc-no-drag mx-snug mt-tight flex shrink-0 flex-wrap items-center gap-tight rounded-button border border-line bg-surface-2 px-snug py-[6px] text-[11px] text-ink-2">
                  <Sparkles size={12} aria-hidden />
                  <span>连续复制了 {mergeHint.count} 条，按 Ctrl+M 拼接（{mergeSeparatorLabel(settings.mergeSeparator)}分隔）</span>
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={() => useClipStore.getState().setMergeHint(null)}
                    className="rounded-button px-[6px] py-[1px] hover:bg-surface hover:text-ink"
                  >
                    知道了
                  </button>
                </div>
              ) : null}

              {/*
                批量操作栏仅在多选时显示，默认首选不占用额外高度。
                ★ 按钮集合由 batchBar 的纯函数决定（能单测），这里只负责派发。
              */}
              {!queryPending && selectedIds.length > 1 ? (
                <div className="cc-no-drag mx-snug mt-tight flex shrink-0 flex-wrap items-center gap-tight rounded-button border border-line bg-surface-2 px-snug py-[6px] text-[11px] text-ink-2">
                  <span>{batchBarText(selectedIds.length)}</span>
                  <div className="flex-1" />
                  {batchActions(selectedIds.length, batchAllPinned).map((action) => (
                    <button
                      key={action.key}
                      type="button"
                      disabled={pastingId !== null || (action.key === 'remove' && !canBatchRemove(selectedIds.length))}
                      onClick={() => {
                        if (action.key === 'paste') void batchPaste();
                        else if (action.key === 'pin') void batchPin(true);
                        else if (action.key === 'unpin') void batchPin(false);
                        else void batchRemove();
                      }}
                      className={cn(
                        'shrink-0 rounded-button border px-snug py-[3px] transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                        action.danger
                          ? 'border-line text-ink-2 hover:bg-surface hover:text-accent'
                          : 'border-line text-ink-2 hover:bg-surface hover:text-ink',
                      )}
                    >
                      {action.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => useClipStore.getState().select(null)}
                    className="shrink-0 rounded-button px-[6px] py-[3px] text-ink-3 hover:bg-surface hover:text-ink"
                  >
                    取消选择
                  </button>
                </div>
              ) : null}

              <div className="relative flex min-h-0 min-w-0 flex-1">
                <ListPanel
                  items={items}
                  kind={kind}
                  q={q}
                  selectedIds={selectedIds}
                  loading={loading}
                  onSelect={useClipStore.getState().select}
                  onPaste={paste}
                  onTogglePin={useClipStore.getState().togglePin}
                  onPinToScreen={pinToScreen}
                  onOptimize={openOptimize}
                  onLoadMore={useClipStore.getState().loadMore}
                  onContextMenu={onMenu}
                  onDragStart={startDrag}
                  hasAnyItems={total > 0 || tagFilter.length > 0 || folderFilter !== undefined}
                  layout={settings.listLayout}
                  density={settings.uiDensity}
                />
                {inspectorVisible && !widgetCompact && (
                  <div
                    className={cn(
                      'flex w-[320px] shrink-0 flex-col border-l border-line bg-surface p-tight',
                      narrow && 'absolute bottom-0 right-0 top-0 z-40 max-w-full shadow-panel',
                    )}
                    onKeyDownCapture={(event) => {
                      // 文件摘要模式没有内置贴图按钮，提前接管这一种模式下的贴图键。
                      if (selected?.kind !== 'files' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                      if ((!event.ctrlKey && !event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 't') return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (!event.repeat && !queryPending) void pinToScreen(selected.id);
                    }}
                  >
                    {selected?.kind === 'files' && (
                      <button
                        type="button"
                        className="cc-control mb-tight shrink-0 bg-surface-2 text-[12px] text-ink"
                        title="贴图置顶（Ctrl+T）"
                        disabled={queryPending}
                        onClick={() => void pinToScreen(selected.id)}
                      >
                        文件名列表贴图置顶 <kbd className="cc-keycap">Ctrl+T</kbd>
                      </button>
                    )}
                    {selected?.truncated && <span className="text-[11px] text-warm-ink">此记录保存时已截断</span>}
                    {detail.error && <span role="alert" className="text-[11px] text-danger-ink">{detail.error}</span>}
                    <InspectorPane
                      item={selected}
                      loading={queryPending || detail.loading}
                      fullText={detail.fullText}
                      imageUrl={detail.fullImageUrl}
                      smartMeta={detail.meta}
                      quickTransforms={detail.transforms.map(({ id, label, group }) => ({ id, label, category: group }))}
                      transformPreview={detail.preview}
                      onApplyTransform={previewTransform}
                      onClearTransformPreview={detail.clearPreview}
                      onClose={() => setInspectorVisible(false)}
                      onPaste={() => { if (selected) void paste(selected.id); }}
                      onPastePlain={() => { if (selected) void pastePlain(selected.id); }}
                      onCopy={copyText}
                      onTogglePin={() => { if (selected) void useClipStore.getState().togglePin(selected.id); }}
                      onPinToScreen={() => { if (selected) void pinToScreen(selected.id, detail.preview); }}
                      onSaveAsSnippet={saveAsSnippet}
                      onEnqueueStack={() => useClipStore.getState().enqueueToStack(selectedIds)}
                      onOpenOcr={() => { if (selected) void openOcr(selected.id); }}
                      onOpenQr={() => { if (selected) void openQr(selected.id); }}
                      onOpenOptimize={() => useClipStore.getState().openOptimize(detail.fullText)}
                      onOpenAssist={() => useClipStore.getState().openAssist(detail.fullText)}
                      onPasteTransformed={pasteText}
                      onPasteEdited={pasteText}
                      onSaveTransformed={saveAssistAsItem}
                    />
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-tight border-t border-line bg-surface px-snug py-[4px] text-[11px] text-ink-2">
                {/* 真实总数（不是已加载条数）：列表分页 200 条一页，用 items.length 会少报。 */}
                <span>{queryPending ? '查询中…' : '共 ' + total + ' 条'}</span>
                {stack.active && <span>累计入队 {stack.totalQueued} 条</span>}
                <span>·</span>
                <span className="truncate">单击选中 · 双击粘贴 · 右键更多 · 空格预览</span>
                <div className="flex-1" />
                <button
                  type="button"
                  title="设置"
                  onClick={() => useClipStore.getState().setView('settings')}
                  className="flex items-center gap-[4px] rounded-button px-tight py-[2px] hover:bg-surface-2 hover:text-ink-2"
                >
                  <Settings2 size={12} aria-hidden />
                  设置
                </button>
              </div>
            </>
          ) : null}

          {view === 'settings' ? (
            <SettingsView
              settings={settings}
              ghost={ghost}
              capabilities={capabilities}
              hotkeys={hotkeys}
              autoStart={autoStart}
              mode={mode}
              onUpdate={updateSettings}
              onGhost={setGhost}
              onClearUnpinned={clearUnpinned}
              onClearAll={clearAll}
              onOpenDataFolder={openDataFolder}
              onExportAll={() => void useClipStore.getState().exportAll()}
              onExportText={(format) => void useClipStore.getState().exportText(format)}
              onImportAll={() => void useClipStore.getState().importAll()}
              onSetAutoStart={setAutoStart}
              onToggleMode={toggleMode}
              aiProviders={aiProviders}
              onAiSave={saveAiProvider}
              onAiRemove={removeAiProvider}
              onAiTest={testAiProvider}
              onAiListModels={listAiModels}
              aiCustomActions={aiCustomActions}
              onCustomActionSave={saveCustomAction}
              onCustomActionRemove={removeCustomAction}
              ocrStatus={ocrStatus}
              ocrProgress={ocrProgress}
              onOcrDownload={() => void downloadOcr()}
              updateStatus={updateStatus}
              onCheckUpdate={() => void checkUpdate()}
              onApplyUpdate={() => void applyUpdate()}
            />
          ) : null}

          {view === 'optimize' ? (
            <OptimizeView
              source={optimizeSource}
              providers={aiProviders}
              onScenes={loadScenes}
              onOptimize={runOptimize}
              onCopyAndPaste={copyAndPaste}
              onCopyToClipboard={writeClipboard}
              onOptimizeDelta={subscribeOptimizeDelta}
              onToast={toast}
              onCancel={(requestId) => void getPlatform().ai.cancel(requestId)}
              onGoSettings={() => useClipStore.getState().setView('settings')}
              onHistory={loadHistory}
              onHistoryRemove={removeHistory}
              onHistoryClear={clearHistory}
            />
          ) : null}

          {view === 'assist' ? (
            <AssistView
              source={assistSource}
              providers={aiProviders}
              onAssist={runAssist}
              onCopyToClipboard={writeClipboard}
              onSaveAsItem={(text) => void saveAssistAsItem(text)}
              onToast={(message, kind) => toast(message, appToastTone(kind ?? 'info'))}
              onClose={() => useClipStore.getState().closeAssist()}
              onGoSettings={() => useClipStore.getState().setView('settings')}
            />
          ) : null}

          {view === 'trash' ? (
            <TrashView
              items={trashItems}
              total={trashTotal}
              loading={trashLoading}
              onLoadMore={() => void useClipStore.getState().loadMoreTrash()}
              onRestore={(id) => void useClipStore.getState().restoreFromTrash(id)}
              onPurge={(id) => void useClipStore.getState().purgeFromTrash(id)}
              onEmptyTrash={() => void useClipStore.getState().emptyTrash()}
            />
          ) : null}

          {view === 'snippets' ? (
            <SnippetView
              snippets={snippets}
              loading={snippetsLoading}
              onCreate={(input) => void createSnippet(input)}
              onUpdate={(input) => void updateSnippet(input)}
              onRemove={(id) => void removeSnippet(id)}
              onUse={(id) => void useSnippet(id)}
            />
          ) : null}

          {view === 'wordcloud' ? (
            <WordCloudView
              data={wordcloud}
              loading={loading}
              onExport={() => void useClipStore.getState().exportWordCloud()}
              onRefresh={() => void useClipStore.getState().loadWordCloud()}
            />
          ) : null}

          {view === 'organize' ? (
            <OrganizeView onClose={() => useClipStore.getState().closeOrganize()} />
          ) : null}
          </Suspense>
        </div>
      </div>

      <ActionPalette
        open={paletteOpen && view === 'list' && !widgetCompact}
        actions={commands}
        onClose={() => setPaletteOpen(false)}
        onExecute={(id) => commands.find((command) => command.id === id)?.run()}
      />

      <ResizeHandles
        mode={mode}
        onResizeBy={(dw, dh, shape) => void getPlatform().app.resizeBy(dw, dh, shape)}
        onWidgetWidth={(px) => void useClipStore.getState().setWidgetSize(px)}
      />

      {/*
        右键菜单与查看器都渲染在最后：它们要盖住所有视图（含小组件形态）。
        ★ P3 动效层（a 项）：AnimatePresence 包住条件挂载的浮层，关闭时先播 150ms 退场
          再真正卸载（菜单本体/弹窗是 motion 节点，自带 exit）。退出期间冻结的是关闭前
          最后一帧元素（x/y/items 原样），且 onClose 已指向置空操作、重复触发是空操作
          ——关闭时序不变，Esc 不会因退场动画二次弹窗。
      */}
      <AnimatePresence>
        {menu ? (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            items={menuItems(menu.id)}
            onPick={(action) => pickMenu(action, menu.id)}
            onClose={() => setMenu(null)}
          />
        ) : null}
      </AnimatePresence>

      {/* 整理弹窗与右键菜单同层：从菜单里打开，也要盖住所有视图（退场处理同上）。 */}
      <AnimatePresence>
        {organizeItemId !== null ? (
          <OrganizeItemDialog itemId={organizeItemId} onClose={() => setOrganizeItemId(null)} />
        ) : null}
      </AnimatePresence>

      <TextViewer
        open={viewer !== null}
        title={viewer?.title ?? ''}
        text={viewer?.text}
        imageUrl={viewer?.imageUrl}
        loading={viewer?.loading}
        // 搜索命中高亮（v1.2 C2）：与列表卡片同源取词——同一个 store 的 q 原文
        // （ListPanel 的 term 也是它），语法查询不做二次加工，规则与卡片一字不差。
        term={q}
        onCopy={copyText}
        onClose={() => setViewer(null)}
        onPasteText={(edited) => void pasteViewerText(edited)}
        onSaveAsSnippet={(text) => void createSnippet({ title: '', content: text })}
      />

      {/* 与 TextViewer 同层：都要盖住所有视图（含小组件形态）。 */}
      <OcrResultView
        open={ocr !== null}
        itemId={ocr?.itemId ?? ''}
        status={ocrStatus}
        progress={ocrProgress}
        result={ocrResult}
        error={ocrError}
        loading={ocrLoading}
        onDownload={() => void downloadOcr()}
        onRecognize={recognizeCurrentOcr}
        onSaveAsItem={(text) => void saveOcrAsItem(text)}
        onCopy={copyText}
        onPasteText={(text) => void pasteOcrText(text)}
        onSendToAssist={sendOcrToAssist}
        onClose={closeOcr}
      />

      {/* 二维码与 OCR 同层：都是「把图里的信息抠出来」的浮层，层级一致才不会互相盖住。 */}
      <QrResultView
        open={qr !== null}
        status={qrLoading ? 'loading' : qrStatusOf(qrResult, qrError)}
        result={qrResult ?? ''}
        error={qrError}
        onCopy={copyText}
        onSaveAsItem={(text) => void saveQrAsItem(text)}
        onClose={closeQr}
      />

      <ToastStack toasts={toasts} onDismiss={(id) => useClipStore.getState().dismissToast(id)} />
    </div>
  );
}

/** Esc / 关闭按钮：让主进程把面板藏进托盘；非 Electron 环境静默忽略。 */
async function hidePanel(): Promise<void> {
  try {
    await getPlatform().app.hide();
  } catch {
    // 浏览器预览里没有托盘，忽略。
  }
}

/** 懒加载视图的占位（Task 12）：只撑高度，不做动画 —— 面板是秒开工具，转圈反而显得慢。 */
function ViewSkeleton(): JSX.Element {
  return <div className="flex min-h-0 flex-1 items-center justify-center text-[12px] text-ink-3">加载中…</div>;
}

export type { View };

/** 窄窗口临时覆盖，不把窗口尺寸变化写入用户偏好。 */
function useInspectorVisibility(preferred: boolean) {
  const [media] = useState(() => typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 780px)') : undefined);
  const [narrow, setNarrow] = useState(media?.matches ?? false);
  const [overlay, setOverlay] = useState(false);
  useEffect(() => {
    if (!media) return;
    const onChange = () => {
      setNarrow(media.matches);
      setOverlay(false);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [media]);
  const setInspectorVisible = useCallback((open: boolean) => {
    if (narrow) setOverlay(open);
    else void useClipStore.getState().updateSettings({ inspectorOpen: open });
  }, [narrow]);
  return { inspectorVisible: narrow ? overlay : preferred, setInspectorVisible, narrow };
}

interface InspectorContent {
  id: string;
  fullText: string;
  fullImageUrl?: string;
  error?: string;
}

function useInspectorContent(item: ClipItemDTO | null) {
  const id = item?.id;
  const kind = item?.kind;
  const [content, setContent] = useState<InspectorContent | null>(null);
  const [preview, setPreview] = useState<InspectorTransformPreview | null>(null);
  useEffect(() => {
    setContent(null);
    setPreview(null);
    if (!id || !kind || kind === 'files') return;
    let active = true;
    const api = getPlatform().items;
    const image = kind === 'image';
    void (image ? api.getFullImage(id) : api.getText(id)).then((value) => {
      if (!active) return;
      setContent(image ? { id, fullText: '', fullImageUrl: value } : { id, fullText: value });
    }).catch(() => {
      if (active) setContent({ id, fullText: '', error: image ? '原图加载失败，尝试显示缩略图' : '全文加载失败，请重新选择' });
    });
    return () => { active = false; };
  }, [id, kind]);

  // effect 在提交后才清理。渲染时也要按 id 过滤，杜绝新标题下闪出上一条正文。
  const current = content?.id === id ? content : null;
  const fullText = current?.fullText ?? '';
  const meta = useMemo(() => kind && fullText ? detectSmartMeta(fullText, kind) : undefined, [kind, fullText]);
  const transforms = useMemo(() => applicableTransforms(fullText, meta), [fullText, meta]);
  return {
    fullText,
    fullImageUrl: current?.fullImageUrl,
    error: current?.error,
    loading: !!id && kind !== 'files' && !current,
    meta,
    transforms,
    preview: current ? preview : null,
    clearPreview: () => setPreview(null),
    previewTransform: (transformId: string) => {
      const action = transforms.find((entry) => entry.id === transformId);
      if (!action || id !== useClipStore.getState().selectedId) return false;
      setPreview({ id: action.id, ...applyTransform(action.id, fullText) });
      return true;
    },
  };
}

/** 只保留仍在队列中的摘要，换筛选后仍可核对下一项。 */
function useQueuePreview(ids: string[], items: ClipItemDTO[]) {
  const cache = useRef(new Map<string, string>());
  const summaries = useMemo(() => {
    const result = new Map<string, string>();
    if (!ids.length) return result;
    const rows = new Map(items.map((item) => [item.id, item.preview]));
    for (const id of ids) result.set(id, rows.get(id) ?? cache.current.get(id) ?? '暂无预览');
    return result;
  }, [ids, items]);
  useEffect(() => { cache.current = summaries; }, [summaries]);
  return summaries;
}

async function pinToScreen(id: string, preview?: InspectorTransformPreview | null): Promise<void> {
  const store = useClipStore.getState();
  const item = store.items.find((entry) => entry.id === id);
  if (!item) {
    store.toast('记录已不可用，请重新选择', 'warn');
    return;
  }
  try {
    // 仅检查器可携带有效的转换结果。文件记录只发送 id，由宿主安全展示文件名。
    const payload = preview?.ok && preview.output.trim() !== ''
      ? { itemId: id, text: preview.output, title: preview.label }
      : { itemId: id };
    const result = await getPlatform().pin.open(payload);
    if (!result.ok) store.toast(result.reason || '贴图置顶失败，请重试', 'warn');
    else store.toast('已贴图置顶');
  } catch (err) {
    store.toast('贴图置顶失败。' + errorText(err), 'error');
  }
}

function pasteText(text: string, onSuccess?: () => void) {
  return useClipStore.getState().runPaste({ send: () => getPlatform().items.pasteText(text), onSuccess });
}

async function copyText(text: string) {
  const { toast } = useClipStore.getState();
  try {
    await getPlatform().clipboard.writeText(text);
    toast('已复制到剪贴板');
  } catch (err) {
    toast('复制失败。' + errorText(err), 'error');
  }
}

async function saveAsSnippet(content: string) {
  const { toast } = useClipStore.getState();
  const input = { title: '', content };
  const problem = validateSnippet(input);
  if (problem) {
    toast(problem, 'warn');
    return;
  }
  try {
    await getPlatform().snippets.save(input);
    toast('已存入片段库');
  } catch (err) {
    toast('片段保存失败。' + errorText(err), 'error');
  }
}

async function saveItemAsSnippet(id: string) {
  try {
    await saveAsSnippet(await getPlatform().items.getText(id));
  } catch {
    useClipStore.getState().toast('读取全文失败，请重试', 'warn');
  }
}

interface CommandEntry extends PaletteAction {
  run: () => void;
}

function buildCommands({ item, transforms, previewTransform, pick, copySelected, queuePreview }: {
  item: ClipItemDTO | null;
  transforms: ReturnType<typeof applicableTransforms>;
  previewTransform: (id: string) => void;
  pick: (action: MenuAction) => void;
  copySelected: () => void;
  queuePreview: Map<string, string>;
}): CommandEntry[] {
  const store = useClipStore.getState();
  const busy = store.pastingId !== null;
  const image = item?.kind === 'image';
  const hasText = !!item && !image && item.kind !== 'files';
  const paste = '粘贴与队列';
  const extract = '屏幕贴图与提取';
  const organize = '整理与片段';
  const ai = 'AI 智能处理';
  const entries: CommandEntry[] = [
    { id: 'paste', label: '贴回原窗口', category: paste, shortcut: 'Enter', disabled: !item || busy, run: () => pick('paste') },
    { id: 'paste-plain', label: '纯文本粘贴', category: paste, shortcut: 'Ctrl+Shift+Enter', disabled: !hasText || busy, run: () => pick('paste-plain') },
    { id: 'enqueue-stack', label: '加入顺序粘贴队列', category: paste, shortcut: 'Ctrl+Shift+S', disabled: !item || busy, run: () => pick('enqueue-stack') },
    { id: 'copy', label: '复制到剪贴板', category: paste, shortcut: 'Ctrl+C', disabled: !item, run: copySelected },
  ];
  if (store.pasteStack.active) {
    entries.push(
      { id: 'next', label: '粘贴下一条', category: paste, disabled: busy, run: store.pasteNextFromStack },
      { id: 'order', label: '切换队列顺序', category: paste, disabled: busy, run: store.togglePasteStackOrder },
      ...store.pasteStack.queue.map((id, i) => ({
        id: 'remove-queue-' + i, label: '从队列移除第 ' + (i + 1) + ' 项',
        subtitle: queuePreview.get(id), category: paste, disabled: busy, run: () => store.removeFromStack(id),
      })),
    );
  }
  for (const action of transforms) {
    entries.push({
      id: action.id, label: action.label, category: '本地秒级转换', keywords: [action.group, action.id],
      run: () => previewTransform(action.id),
    });
  }
  entries.push(
    { id: 'pin-to-screen', label: '贴图置顶', category: extract, shortcut: 'Ctrl+T', disabled: !item, run: () => pick('pin-to-screen') },
    { id: 'ocr', label: 'OCR 识别文字', category: extract, disabled: !image, run: () => pick('ocr') },
    { id: 'qr', label: '识别二维码', category: extract, keywords: 'QR', disabled: !image, run: () => pick('qr') },
    { id: 'save-snippet', label: '存为片段', category: organize, disabled: !hasText, run: () => pick('save-snippet') },
    { id: 'pin', label: item?.pinned ? '取消收藏' : '收藏', category: organize, shortcut: 'Ctrl+D', disabled: !item, run: () => pick('pin') },
    { id: 'tags', label: '标签与文件夹', category: organize, disabled: !item, run: () => pick('tags') },
    { id: 'clear-filters', label: '清空筛选', category: organize, keywords: '重置筛选', run: store.clearFilters },
    { id: 'optimize', label: '提示词优化', category: ai, disabled: !hasText, run: () => pick('optimize') },
    { id: 'assist', label: 'AI 助手', category: ai, disabled: !hasText, run: () => pick('assist') },
  );
  return entries;
}

function PasteBanner() {
  const banner = useClipStore((state) => state.pasteBanner);
  if (!banner) return null;
  return (
    <div role="alert" className="cc-no-drag mx-snug mt-tight flex shrink-0 flex-wrap items-center gap-tight rounded-button border border-danger bg-surface px-tight py-[4px] text-[12px]">
      <AlertTriangle size={16} aria-hidden className="shrink-0 text-danger-ink" />
      <span className="min-w-[96px] flex-1 break-words text-danger-ink">{banner.text}</span>
      <button type="button" className="cc-control bg-primary text-on-primary" onClick={() => void useClipStore.getState().retryPaste()}>重试</button>
      <button type="button" className="cc-control bg-surface-2 text-ink" onClick={() => useClipStore.getState().dismissPasteBanner()}>关闭</button>
    </div>
  );
}

const TYPE_FILTERS: readonly [KindFilter, string][] = [
  ['all', '全部'], ['text-group', '文本'], ['code', '代码'], ['link', '链接'], ['image', '图片'], ['files', '文件'],
];

function HistoryToolbar({ searchRef, onPalette, onWidget, inspectorVisible, onToggleInspector }: {
  searchRef: Ref<HTMLInputElement>;
  onPalette: () => void;
  onWidget: () => void;
  inspectorVisible: boolean;
  onToggleInspector: () => void;
}) {
  const settings = useClipStore((state) => state.settings);
  const q = useClipStore((state) => state.q);
  const errors = useClipStore((state) => state.searchErrors);
  const kind = useClipStore((state) => state.kind);
  const tags = useClipStore((state) => state.tagFilter);
  const folder = useClipStore((state) => state.folderFilter);
  const folders = useClipStore((state) => state.folders);
  const stack = useClipStore((state) => state.pasteStack);
  const canQueue = useClipStore((state) => !!state.selectedIds.length && state.pastingId === null && !state.queryPending);
  const store = useClipStore.getState();
  const compact = settings.uiDensity !== 'comfortable';
  const tool = 'cc-control shrink-0 bg-surface-2 text-ink-2 hover:text-ink';
  const chips = filterChips(tags, folder, folders);
  return (
    <div className="cc-no-drag flex shrink-0 flex-col gap-[6px] border-b border-line bg-surface px-snug py-tight text-[12px]">
      <div className="flex min-w-0 items-start gap-tight max-[640px]:flex-wrap">
        <SearchBar ref={searchRef} value={q} errors={errors} onChange={store.setQuery} className="flex-1 max-[640px]:basis-full" />
        <div className="cc-scroll flex min-h-[34px] min-w-0 items-center gap-[4px] overflow-x-auto">
          <button type="button" title="命令面板（Ctrl+K）" aria-label="动作" onClick={onPalette} className={tool}>
            <Command size={14} aria-hidden />动作<kbd className="cc-keycap max-[780px]:hidden">Ctrl+K</kbd>
          </button>
          <button
            type="button"
            className={cn(tool, stack.active && 'bg-primary-soft text-ink')}
            title="将选中项加入顺序粘贴队列（Ctrl+Shift+S）"
            disabled={!canQueue}
            onClick={() => store.enqueueToStack(useClipStore.getState().selectedIds)}
          >
            <Layers size={14} aria-hidden />队列{stack.active && ' ' + stack.queue.length}
          </button>
          <button
            type="button"
            title={compact ? '切换为舒适密度' : '切换为紧凑密度'}
            aria-label="紧凑密度"
            aria-pressed={compact}
            className={tool}
            onClick={() => void store.updateSettings({ uiDensity: compact ? 'comfortable' : 'compact' })}
          >
            <Rows3 size={14} aria-hidden />{compact ? '紧凑' : '舒适'}
          </button>
          <div role="group" aria-label="列表布局" className="flex shrink-0 items-center gap-[2px] rounded-button bg-surface-2">
            {LAYOUT_BUTTONS.map(({ key, icon: Icon, label }) => (
              <button
                key={key}
                type="button"
                title={'布局 · ' + label}
                aria-label={'布局 · ' + label}
                aria-pressed={settings.listLayout === key}
                onClick={() => void store.updateSettings({ listLayout: key })}
                className={cn('cc-control px-[6px]', settings.listLayout === key ? 'bg-primary text-on-primary' : 'bg-transparent text-ink-2 hover:text-ink')}
              >
                <Icon size={14} aria-hidden />
              </button>
            ))}
          </div>
          <button
            type="button"
            title="预览栏（空格或 Ctrl+\）"
            aria-label="预览栏"
            aria-pressed={inspectorVisible}
            className={cn(tool, inspectorVisible && 'bg-primary-soft text-ink')}
            onClick={onToggleInspector}
          >
            <PanelRight size={14} aria-hidden /><span className="max-[780px]:hidden">预览栏</span>
          </button>
          <button type="button" title="切换到小组件" aria-label="小组件" className={tool} onClick={onWidget}>
            <LayoutGrid size={14} aria-hidden /><span className="max-[780px]:hidden">小组件</span>
          </button>
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-tight">
        <div className="cc-scroll flex min-w-0 flex-1 items-center gap-tight overflow-x-auto">
          <div role="group" aria-label="筛选类型" className="flex shrink-0 items-center gap-[2px] rounded-button bg-surface-2">
            {TYPE_FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={kind === key}
                className={cn('cc-control', kind === key ? 'bg-primary font-semibold text-on-primary' : 'bg-transparent text-ink-2 hover:text-ink')}
                onClick={() => store.setKind(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {chips.map((chip) => (
            <button
              key={chip.kind + ':' + chip.value}
              type="button"
              title={'移除筛选 · ' + chip.label}
              onClick={() => chip.kind === 'tag'
                ? store.setTagFilter(tags.filter((tag) => tag !== chip.value))
                : store.setFolderFilter(undefined)}
              className="cc-control shrink-0 rounded-full bg-primary-soft text-[11px] text-ink"
            >
              {chip.kind === 'tag' ? <Tags size={12} aria-hidden /> : <FolderTree size={12} aria-hidden />}
              <span className="max-w-[128px] truncate">{chip.label}</span>
              <X size={11} aria-hidden />
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void store.clearFilters()} className="cc-control shrink-0 bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink">
          <RotateCcw size={13} aria-hidden />重置筛选
        </button>
      </div>
    </div>
  );
}
