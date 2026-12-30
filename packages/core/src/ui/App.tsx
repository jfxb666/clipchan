import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AppWindow,
  CalendarClock,
  Cloud,
  Columns2,
  FolderTree,
  LayoutGrid,
  List,
  PanelRight,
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
import { bindClipStore, useClipStore, type AppMode, type View } from '../state/store';
import { InspectorPane, type InspectorPaneProps } from './InspectorPane';
import { ListPanel } from './ListPanel';
import { useRespectReducedMotion, viewMotion } from './motion';
import { ResizeHandles } from './ResizeHandles';
import { SearchBar } from './SearchBar';
import { QuickFilterBar, Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import { ToastStack } from './Toast';
import { appToastTone, copyToast, mergeSeparatorLabel, pasteToast, type ToastTone } from './toastText';
import { ContextMenu } from './ContextMenuView';
import { menuItemsFor, type MenuAction } from './contextMenu';
import { TextViewer } from './TextViewer';
import { OcrResultView } from './OcrResultView';
import { QrResultView } from './QrResultView';
import { qrStatusOf } from './qrView';
import { isCurrentViewerRequest, previewTargetId, viewerKindOf, viewerTitleOf } from './viewer';
import { WidgetView, WIDGET_PREVIEW_COUNT } from './WidgetView';
import { widgetWindowHeight } from './widgetFit';
import { AssistView } from './AssistViewCard';
import { ocrErrorText, ocrSavedToast } from './ocrView';
import { resolveKey, shouldPreventDefault } from './keymap';
import { useAutoStart, useHotkeyStatus } from './usePlatformValue';
import { OrganizeItemDialog } from './OrganizeItemDialog';
import { filterBarState, removeFilterTag, type FilterChip } from './organizeView';
import { batchActions, batchBarText, canBatchRemove } from './batchBar';
import { itemIdAtVisibleIndex } from './visibleOrder';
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

/**
 * 应用外壳（spec §6.3）：主面板 900×620，自定义标题栏 + 64px 侧栏 + 搜索栏 + 卡片列表。
 *
 * 键盘（spec §7.7）：↑/↓ 移动、Enter 粘贴、Esc 隐藏面板、Ctrl+D 收藏、
 * Ctrl+M 拼接、Delete 删除、Ctrl+Delete 清空未收藏、Ctrl+F 聚焦搜索框。
 */
/** 连续复制提示条的存活时间（spec §7.5：5 秒后淡出，选中保持不动）。 */
const MERGE_HINT_TTL_MS = 5000;

/** 关闭时恢复完整侧栏、独立条件条和原底栏。 */
const COMPACT_MAIN_NAV = true;

const NARROW_WINDOW = '(width < 820px)';

/** 右键菜单的落点（屏幕坐标，由 ClipCard 的 clientX/clientY 带出）。 */
interface MenuAnchor {
  id: string;
  x: number;
  y: number;
}

/** 全文 / 大图浮层的状态：内容异步取，取之前先开壳显示「正在读取…」。 */
interface ViewerState {
  id: string;
  requestId: number;
  kind: 'text' | 'image';
  title: string;
  text?: string;
  partial?: boolean;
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
  const reduced = useRespectReducedMotion();
  const view = useClipStore((s) => s.view);
  const mode = useClipStore((s) => s.mode);
  const kind = useClipStore((s) => s.kind);
  const q = useClipStore((s) => s.q);
  const items = useClipStore((s) => s.items);
  const selectedIds = useClipStore((s) => s.selectedIds);
  const loading = useClipStore((s) => s.loading);
  const searchPending = useClipStore((s) => s.searchPending);
  const searchError = useClipStore((s) => s.searchError);
  const total = useClipStore((s) => s.total);
  const settings = useClipStore((s) => s.settings);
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
  const folders = useClipStore((s) => s.folders);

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
  const listRef = useRef<HTMLDivElement | null>(null);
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
  const viewerSeqRef = useRef(0);

  // 只在跨入窄窗时自动收起。窄窗内手动打开的抽屉不随每次缩放消失。
  const [inspectorOpen, setInspectorOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 860,
  );
  const [isNarrow, setIsNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(NARROW_WINDOW).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(NARROW_WINDOW);
    const sync = () => {
      setIsNarrow(query.matches);
      if (query.matches) setInspectorOpen(false);
    };
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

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

  /** 小组件形态下收起侧栏，把宽度让给内容（spec §6.6 切形态改布局）。 */
  const widgetCompact = mode === 'widget';
  const showMainList = view === 'list' && !widgetCompact;
  const compactMainList = COMPACT_MAIN_NAV && showMainList;
  const inspectorVisible = inspectorOpen && showMainList;
  const drawerOpen = inspectorVisible && isNarrow;
  const toolbarLabelClass = isNarrow ? 'sr-only' : undefined;

  /**
   * ★ Esc 的所有权快照（BL-1）：这几个浮层 / 接管 Esc 的视图开着时，全局键盘表必须让路，
   *   否则一次按键会既关浮层又关面板。全局 keydown 那个 effect 依赖是 []，直接读 state
   *   会拿到挂载那一刻的旧值，所以每次提交后把最新值刷进 ref。
   */
  const overlayOpen =
    menu !== null ||
    organizeItemId !== null ||
    viewer !== null ||
    ocr !== null ||
    qr !== null ||
    view === 'assist';
  const organizeOpen = view === 'organize';
  const escapeCtx = useRef({ overlayOpen, organizeOpen, drawerOpen });
  useEffect(() => {
    escapeCtx.current = { overlayOpen, organizeOpen, drawerOpen };
  }, [overlayOpen, organizeOpen, drawerOpen]);

  // ★ 小组件按内容自适应高度（用户反馈「小组件有一大部分是空白」）：
  //   窗口高度跟着可见条数走，条数少就变矮，不再用固定 420 把列表撑出留白。
  useEffect(() => {
    if (!widgetCompact) return;
    const rows = Math.min(items.length, WIDGET_PREVIEW_COUNT);
    void getPlatform().app.setWidgetHeight(widgetWindowHeight(rows));
  }, [widgetCompact, items.length]);

  // 挂载：订阅主进程事件 + 首屏取数 + 幽灵倒计时。
  useEffect(() => {
    const unbind = bindClipStore();
    const store = useClipStore.getState();
    void store.load();
    void (async () => {
      try {
        const platform = getPlatform();
        const [nextSettings, nextGhost] = await Promise.all([
          platform.settings.get(),
          platform.ghost.get(),
        ]);
        useClipStore.setState({ settings: nextSettings, ghost: nextGhost });
        document.documentElement.setAttribute('data-theme', nextSettings.theme);
      } catch {
        // 非 Electron 环境（浏览器预览）用默认主题，不弹错。
      }
    })();
    const tick = setInterval(() => useClipStore.getState().tickGhost(), 1000);
    return () => {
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

  // 全局键盘（spec §7.7）。判定收在 ./keymap 的纯函数里，这里只把动作派发给 store：
  // 仓库没有 jsdom（vitest 只跑 node），判定逻辑必须能脱离 DOM 单测。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const store = useClipStore.getState();
      const target = event.target as HTMLElement | null;
      const inSearch = target?.dataset?.['ccSearch'] !== undefined;
      // ★ inEditable：焦点在任意可编辑元素里（input / textarea / contentEditable）。
      //   数字速贴在这些地方让路——设置 / 片段 / 优化等页面的文本框里打的数字是内容
      //   不是指令（v1.2 数字速贴回归）。搜索框是 HTMLInputElement 的特例且已被
      //   inSearch 覆盖，inEditable 是它的一般化。事件时刻读 target，无需走 ref。
      const inEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable === true;
      const inInteractiveControl = Boolean(
        target?.closest?.('button, a, select, summary, [role=button], [role=menuitem]'),
      );
      const searchReady = !store.searchPending && store.searchError === null && !store.loading;
      const action = resolveKey(
        {
          key: event.key,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          keyCode: event.keyCode,
        },
        {
          inSearch,
          inEditable,
          inList: store.view === 'list' && store.mode !== 'widget',
          searchReady,
          inInteractiveControl,
          selectedIds: store.selectedIds,
          previewId: event.key === ' ' ? previewTargetId(store.items, store.selectedIds) : null,
          ...escapeCtx.current,
        },
      );
      if (action.type === 'none') return;
      if (shouldPreventDefault(action)) event.preventDefault();

      switch (action.type) {
        case 'hide':
          // 全文浮层优先。常驻预览不占用列表的 Esc，抽屉或预览内焦点才先回到列表。
          if (escapeCtx.current.drawerOpen || target?.closest?.('aside[aria-label="记录预览"]')) {
            setInspectorOpen(false);
            listRef.current?.focus({ preventScroll: true });
            return;
          }
          void hidePanel();
          return;
        case 'close-organize':
          useClipStore.getState().closeOrganize();
          return;
        case 'focus-search':
          searchRef.current?.focus();
          searchRef.current?.select();
          return;
        case 'merge':
          void store.mergeSelected();
          return;
        case 'pin':
          void store.togglePin(action.id);
          return;
        case 'clear-unpinned':
          // 键盘路径也要二次确认（设置页是「再点一次」，这里改成 3 秒内再按一次）。
          store.pressClearUnpinned();
          return;
        case 'remove-selected':
          void store.removeSelected();
          return;
        case 'move':
          // 搜索框里按 ↑ / ↓：先跳出到列表再移动（spec §7.7：↓ 跳列表、↑ 回搜索框）。
          if (action.fromSearch) searchRef.current?.blur();
          store.moveSelection(action.delta);
          return;
        case 'copy':
          void copySelected();
          return;
        case 'preview':
          store.cancelConfirmClear();
          void openViewer(action.id);
          return;
        case 'paste':
          void store.pasteSelected();
          return;
        case 'paste-index': {
          // ★ 数字键速贴（v1.2 A1）：按真实可见顺序取第 N 条；瀑布流返回 null 时静默忽略。
          if (store.searchPending || store.searchError !== null || store.loading) return;
          const id = itemIdAtVisibleIndex(store.items, store.settings.listLayout, action.index);
          if (id) void paste(id);
          return;
        }
        case 'paste-plain': {
          // 键盘路径与右键菜单同一个动作：只贴当前选中项，失败静默（主进程会自己 toast）。
          const id = store.selectedIds[0];
          if (id) void pastePlain(id);
          return;
        }
        case 'undo':
          void store.undoRemove();
          return;
      }
    };
    const onWindowBlur = () => useClipStore.getState().cancelConfirmClear();
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.dataset?.['ccSearch'] !== undefined ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable === true
      ) {
        useClipStore.getState().cancelConfirmClear();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  // 连续复制提示条 5 秒后自动消失；只清提示，不动选中集（spec §7.5）。
  useEffect(() => {
    if (!mergeHint) return;
    const timer = setTimeout(() => useClipStore.getState().setMergeHint(null), MERGE_HINT_TTL_MS);
    return () => clearTimeout(timer);
  }, [mergeHint]);

  const paste = useCallback(async (id: string) => {
    const store = useClipStore.getState();
    if (store.searchPending || store.searchError !== null) return;
    store.select(id);
    try {
      const result = await getPlatform().items.paste(id);
      const { text, tone } = pasteToast(result);
      store.toast(text, tone);
      // P3 动效层 b 项：粘贴成功的行闪一次（双击 / 右键 / 数字键共用这条路径；
      // Enter 路径的信号在 store.pasteSelected 里发）。失败不闪——没有可指的成功。
      if (result.ok) store.flashItem(id);
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, []);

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

  /**
   * 只贴纯文本（丢掉原记录的富文本）：右键菜单与 Ctrl+Shift+V 共用。
   * 失败静默 —— 主进程已经处理了 toast，这里再弹一次会重复。
   */
  const pastePlain = useCallback(async (id: string) => {
    try {
      await getPlatform().items.pastePlain(id);
    } catch {
      // 浏览器预览 / 主进程未实现：忽略。
    }
  }, []);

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
    if (!item || kind === 'none') return;
    const requestId = ++viewerSeqRef.current;
    setViewer({ id, requestId, kind, title: viewerTitleOf(item), loading: true });
    let content = '';
    try {
      const api = getPlatform().items;
      content = kind === 'image' ? await api.getFullImage(id) : await api.getText(id);
    } catch {
      // 读取异常与空结果同样处理：图片显示不可用，文本仅供阅读摘要。
    }
    const result = kind === 'image' ? { imageUrl: content } : { text: content || item.preview, partial: !content };
    setViewer((cur) =>
      cur && isCurrentViewerRequest(cur, id, requestId) ? { ...cur, ...result, loading: false } : cur,
    );
  }, []);

  const closeViewer = useCallback((reason: 'dismiss' | 'paste') => {
    setViewer(null);
    if (reason === 'paste') return;
    const store = useClipStore.getState();
    if (store.view === 'list' && store.mode !== 'widget' && document.hasFocus()) {
      listRef.current?.focus({ preventScroll: true });
    }
  }, []);

  /**
   * 查看浮层「粘贴修改后内容」（v1.2 A2）：走通用 pasteText 通道贴编辑后的文本。
   * ★ 历史条目不可变——编辑只是浮层里的暂存态，粘贴的是修改后内容，不回写历史条目。
   *   toast 与卡片粘贴同一份 pasteToast 文案；成功才关浮层，失败留着让用户改完重试。
   */
  const pasteViewerText = useCallback(async (edited: string) => {
    const store = useClipStore.getState();
    const requestId = viewerSeqRef.current;
    try {
      const result = await getPlatform().items.pasteText(edited);
      const { text, tone } = pasteToast(result);
      store.toast(text, tone);
      if (result.ok && requestId === viewerSeqRef.current) closeViewer('paste');
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [closeViewer]);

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
  const copyAndPaste = useCallback((text: string) => getPlatform().ai.copyAndPaste(text), []);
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

  /**
   * OCR 结果「直接粘贴」（v1.2 D2）：识别文字走通用 pasteText 通道贴回原窗口。
   * toast 与卡片粘贴同一份 pasteToast 文案；成功才关浮层，失败留着让用户改用复制兜底。
   */
  const pasteOcrText = useCallback(
    async (text: string) => {
      const store = useClipStore.getState();
      try {
        const result = await getPlatform().items.pasteText(text);
        const { text: message, tone } = pasteToast(result);
        store.toast(message, tone);
        if (result.ok) closeOcr();
      } catch (err) {
        store.toast(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [closeOcr],
  );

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
      return true;
    } catch (err) {
      useClipStore.getState().toast(err instanceof Error ? err.message : String(err), 'error');
      return false;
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
    const ids = store.selectedIds;
    if (ids.length < 2) return;
    try {
      const res = await getPlatform().items.pasteMany(ids);
      const { text, tone } = pasteToast(res);
      store.toast(text, tone);
      if (res.ok) store.select(null);
    } catch (err) {
      store.toast(err instanceof Error ? err.message : String(err), 'error');
    }
    await store.load();
  }, []);

  const batchPin = useCallback(async (pinned: boolean) => {
    const store = useClipStore.getState();
    const ids = store.selectedIds;
    if (ids.length < 2) return;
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
    (patch: Partial<Settings>) => useClipStore.getState().updateSettings(patch),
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
  const inspectorItem = inspectorVisible && selectedIds.length === 1 && !searchPending && searchError === null
    ? selectedItems[0] ?? null
    : null;
  const inspectorShowingSingle = inspectorItem !== null && !drawerOpen;
  const batchAllPinned = selectedItems.length > 0 && selectedItems.every((it) => it.pinned);
  const visibleBatchActions = batchActions(selectedIds.length, batchAllPinned);

  // 文件可以单条复制和贴回，但没有全文预览。刷新期间不允许提交旧结果。
  const searchReady = !searchPending && searchError === null && !loading;
  const singleId = compactMainList && searchReady && selectedIds.length === 1 ? selectedItems[0]?.id : undefined;
  const showPreviewHint = singleId !== undefined && previewTargetId(items, selectedIds) === singleId;
  const footerHint = compactMainList && searchPending ? (
    '正在搜索…'
  ) : compactMainList && searchError !== null ? (
    <span className="text-danger">刷新失败</span>
  ) : showPreviewHint ? (
    <span className="text-primary">Space 放大</span>
  ) : null;
  const { chips, canClear, filterKey, hasOrgFilter } = filterBarState({ kind, q, tagFilter, folderFilter }, folders);
  const removeFilterChip = (chip: FilterChip) => {
    const s = useClipStore.getState();
    if (chip.kind === 'tag') s.setTagFilter(removeFilterTag(s.tagFilter, chip.value));
    else s.setFolderFilter(undefined);
  };
  const clearFilters = () => void useClipStore.getState().clearFilters();

  const glassClass = capabilities.frostedGlass ? 'cc-shell--glass' : 'cc-shell--glass-fallback';

  return (
    <div className={cn('cc-shell relative rounded-card bg-bg', glassClass)}>
      <TitleBar
        view={view}
        mode={mode}
        ghostActive={ghost.active}
        ghostRemainingMs={ghost.remainingMs}
        onBack={() => useClipStore.getState().setView('list')}
        onHide={onHide}
        onClose={onHide}
      />

      {widgetCompact ? (
        <WidgetView
          items={items}
          q={q}
          selectedIds={selectedIds}
          onSelect={(id) => useClipStore.getState().select(id)}
          onPaste={(id) => {
            const s = useClipStore.getState();
            if (s.searchPending || s.searchError !== null || s.loading) return;
            void paste(id);
          }}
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
            compactNav={COMPACT_MAIN_NAV}
            themeMode={settings.theme}
            onThemeChange={(mode) => void useClipStore.getState().updateSettings({ theme: mode })}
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

        {/* 懒加载期间只显示骨架。切页仅让新视图入场，旧视图的控件和键盘监听立即卸载。 */}
        <Suspense fallback={widgetCompact ? null : <ViewSkeleton />}>
          <motion.div
            key={view}
            className={cn('flex min-h-0 min-w-0 flex-1 flex-col', widgetCompact && 'hidden')}
            {...viewMotion(reduced)}
          >
          {view === 'list' ? (
            <>
              <div className={cn('flex shrink-0 items-center gap-tight px-base', compactMainList ? 'py-tight' : 'py-snug')}>
                <SearchBar
                  ref={searchRef}
                  value={q}
                  showShortcutHint={true}
                  onChange={(next) => useClipStore.getState().setQuery(next)}
                  onArrowDown={() => {
                    const s = useClipStore.getState();
                    if (s.searchPending || s.searchError !== null || s.loading) return;
                    searchRef.current?.blur();
                    const firstId = itemIdAtVisibleIndex(s.items, s.settings.listLayout, 1) ?? s.items[0]?.id;
                    if (firstId) s.select(firstId);
                  }}
                  className="flex-1"
                />
                {LAYOUT_BUTTONS.map(({ key, icon: Icon, label }) => (
                  <button
                    key={key}
                    type="button"
                    title={'布局：' + label}
                    onClick={() => void useClipStore.getState().updateSettings({ listLayout: key })}
                    className={cn(
                      'cc-no-drag flex h-8 w-8 shrink-0 items-center justify-center rounded-button border motion-safe:transition-colors',
                      settings.listLayout === key
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-line text-ink-2 hover:bg-surface-2',
                    )}
                  >
                    <Icon size={14} aria-hidden />
                  </button>
                ))}
                <button
                  type="button"
                  title={inspectorOpen ? '收起预览' : '展开预览'}
                  aria-pressed={inspectorOpen}
                  onClick={() => setInspectorOpen((open) => !open)}
                  className={cn(
                    'cc-no-drag flex h-8 shrink-0 items-center gap-micro rounded-button border px-tight text-[12px] motion-safe:transition-colors',
                    inspectorOpen
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-line text-ink-2 hover:bg-surface-2',
                  )}
                >
                  <PanelRight size={14} aria-hidden />
                  <span className={toolbarLabelClass}>预览</span>
                </button>
                <button
                  type="button"
                  title="今日词云"
                  onClick={openWordCloud}
                  className="cc-no-drag flex h-8 shrink-0 items-center gap-micro rounded-button border border-line px-tight text-[12px] text-ink-2 hover:bg-surface-2"
                >
                  <Cloud size={14} aria-hidden />
                  <span className={toolbarLabelClass}>词云</span>
                </button>
                <button
                  type="button"
                  title="切换小组件形态"
                  onClick={toggleMode}
                  className="cc-no-drag flex h-8 shrink-0 items-center gap-micro rounded-button border border-line px-tight text-[12px] text-ink-2 hover:bg-surface-2"
                >
                  {mode === 'widget' ? <List size={14} aria-hidden /> : <LayoutGrid size={14} aria-hidden />}
                  <span className={toolbarLabelClass}>小组件</span>
                </button>
              </div>

              {compactMainList ? (
                <QuickFilterBar
                  kind={kind}
                  chips={chips}
                  canClear={canClear}
                  onKind={(next) => useClipStore.getState().setKind(next)}
                  onRemove={removeFilterChip}
                  onClear={clearFilters}
                />
              ) : showMainList && chips.length > 0 ? (
                <div className="cc-no-drag mx-base mb-snug flex shrink-0 flex-wrap items-center gap-tight rounded-button border border-line bg-surface-2 px-snug py-[6px] text-[11px] text-ink-2">
                  {chips.map((chip) => (
                    <button
                      key={chip.kind + ':' + chip.value}
                      type="button"
                      title="移除这条筛选"
                      onClick={() => removeFilterChip(chip)}
                      className="flex shrink-0 items-center gap-[3px] rounded-button border border-line bg-surface px-snug py-[1px] hover:text-ink"
                    >
                      {chip.kind === 'tag' ? <Tags size={11} aria-hidden /> : <FolderTree size={11} aria-hidden />}
                      <span>{chip.label}</span>
                      <X size={11} aria-hidden />
                    </button>
                  ))}
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="shrink-0 rounded-button px-[6px] py-[1px] hover:bg-surface hover:text-ink"
                  >
                    清空筛选
                  </button>
                </div>
              ) : null}

              {mergeHint ? (
                <div className="cc-no-drag mx-base mb-snug flex shrink-0 items-center gap-tight rounded-button border border-line bg-surface-2 px-snug py-[6px] text-[11px] text-ink-2">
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
                批量操作栏（P2-8）：仅多选时出现。
                ★ 按钮集合由 batchBar 的纯函数决定（能单测），这里只负责派发。
              */}
              {visibleBatchActions.length > 0 ? (
                <div className="cc-no-drag mx-base mb-snug flex shrink-0 items-center gap-tight rounded-button border border-line bg-surface-2 px-snug py-[6px] text-[11px] text-ink-2">
                  <span>{batchBarText(selectedIds.length)}</span>
                  <div className="flex-1" />
                  {visibleBatchActions.map((action) => (
                    <button
                      key={action.key}
                      type="button"
                      disabled={action.key === 'remove' && !canBatchRemove(selectedIds.length)}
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

              <div className="relative flex h-full min-h-0 min-w-0 flex-1 overflow-hidden">
                <ListPanel
                  listRef={listRef}
                  filterKey={filterKey}
                  hasOrgFilter={hasOrgFilter}
                  onClearFilters={clearFilters}
                  items={items}
                  kind={kind}
                  q={q}
                  selectedIds={selectedIds}
                  loading={loading}
                  searchPending={searchPending}
                  searchError={searchError}
                  onRetrySearch={() => void useClipStore.getState().load()}
                  onSelect={(id, opts) => useClipStore.getState().select(id, opts)}
                  onPaste={(id) => void paste(id)}
                  onTogglePin={(id) => void useClipStore.getState().togglePin(id)}
                  onOptimize={(id) => void openOptimize(id)}
                  onLoadMore={() => void useClipStore.getState().loadMore()}
                  onContextMenu={(id, x, y) => setMenu({ id, x, y })}
                  onDragStart={(id) => void startDrag(id)}
                  hasAnyItems={total > 0}
                  layout={settings.listLayout}
                />
                {inspectorVisible ? (
                  <LiveInspector
                    item={inspectorItem}
                    term={q}
                    showPaste={settings.autoPaste}
                    className={cn(
                      'w-[296px] shrink-0 lg:w-[320px]',
                      isNarrow && 'absolute inset-y-0 right-0 z-20 max-w-full shadow-panel',
                    )}
                    onClose={() => setInspectorOpen(false)}
                    onPaste={(id) => void paste(id)}
                    onCopy={(id) => void copyItem(id)}
                    onTogglePin={(id) => void useClipStore.getState().togglePin(id)}
                    onOpenViewer={(id) => void openViewer(id)}
                    onOptimize={(id) => void openOptimize(id)}
                    onSaveAsSnippet={async (text) => {
                      if (await createSnippet({ title: '', content: text })) toast('已存为片段', 'ok');
                    }}
                    onOcr={(id) => void openOcr(id)}
                    onQr={(id) => void openQr(id)}
                  />
                ) : null}
              </div>

              {showMainList ? (
                <footer
                  className={cn(
                    'cc-no-drag flex min-w-0 shrink-0 items-center gap-tight whitespace-nowrap border-t border-line px-base text-ink-3',
                    compactMainList ? 'h-[40px] bg-surface text-[12px]' : 'py-[6px] text-[11px]',
                  )}
                >
                  {/* total 是筛选后的总数，含尚未加载的分页。 */}
                  <span className="min-w-0 truncate">
                    <span className="tabular-nums">共 {total} 条</span>
                    {footerHint && <> · {footerHint}</>}
                    <span className="hidden md:inline"> · 单击选中 · 双击{settings.autoPaste ? '粘贴' : '复制'} · 右键更多</span>
                  </span>
                  <div className="ml-auto flex shrink-0 items-center gap-tight">
                    {inspectorShowingSingle ? (
                      <span className="text-ink-2">预览已打开</span>
                    ) : compactMainList ? (
                      <button
                        type="button"
                        disabled={!singleId}
                        onClick={() => singleId && void copyItem(singleId)}
                        className="h-8 w-14 rounded-button border border-line text-ink-2 enabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-ink-3"
                      >
                        复制
                      </button>
                    ) : null}
                    {compactMainList && !inspectorShowingSingle && settings.autoPaste ? (
                      <button
                        type="button"
                        disabled={!singleId}
                        onClick={() => singleId && void paste(singleId)}
                        className="h-8 w-14 rounded-button bg-primary text-on-primary enabled:hover:opacity-90 disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3"
                      >
                        贴回
                      </button>
                    ) : null}
                    {!compactMainList ? (
                      <button
                        type="button"
                        title="设置"
                        onClick={() => useClipStore.getState().setView('settings')}
                        className="flex items-center gap-micro rounded-button px-tight py-[2px] hover:bg-surface-2 hover:text-ink-2"
                      >
                        <Settings2 size={12} aria-hidden />
                        设置
                      </button>
                    ) : null}
                  </div>
                </footer>
              ) : null}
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
          </motion.div>
        </Suspense>
      </div>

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
        kind={viewer?.kind}
        partial={viewer?.partial}
        text={viewer?.text}
        imageUrl={viewer?.imageUrl}
        loading={viewer?.loading}
        // 搜索命中高亮（v1.2 C2）：与列表卡片同源取词——同一个 store 的 q 原文
        // （ListPanel 的 term 也是它），语法查询不做二次加工，规则与卡片一字不差。
        term={q}
        onCopy={(text) => void writeClipboard(text).then(() => toast('已复制到剪贴板', 'ok'))}
        onClose={() => closeViewer('dismiss')}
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
        onCopy={(text) => void writeClipboard(text).then(() => toast('已复制到剪贴板', 'ok'))}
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
        onCopy={(text) => void writeClipboard(text).then(() => toast('已复制到剪贴板', 'ok'))}
        onSaveAsItem={(text) => void saveQrAsItem(text)}
        onClose={closeQr}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => useClipStore.getState().dismissToast(id)}
        className={showMainList ? 'bottom-[56px]' : undefined}
      />
    </div>
  );
}

/** 异步结果只重绘检查器。切换目标的首帧也按 id 隔离，避免旧内容或操作短暂串到新行。 */
function LiveInspector(props: InspectorPaneProps) {
  const { item } = props;
  const id = item?.id;
  const kind = item?.kind;
  const inspectorSeqRef = useRef(0);
  const [result, setResult] = useState<{ id: string; content: string } | null>(null);

  useEffect(() => {
    const seq = ++inspectorSeqRef.current;
    setResult(null);
    if (!id || kind === 'files') return;
    void (async () => {
      let content = '';
      try {
        const api = getPlatform().items;
        content = kind === 'image' ? await api.getFullImage(id) : await api.getText(id);
      } catch {
        // 本地读取失败等同空结果。图片显示不可用，文字只读摘要。
      }
      const selected = useClipStore.getState().selectedIds;
      if (seq !== inspectorSeqRef.current || selected.length !== 1 || selected[0] !== id) return;
      setResult({ id, content });
    })();
    return () => { inspectorSeqRef.current++; };
  }, [id, kind]);

  const content = result?.id === id ? result?.content : undefined;
  const isText = item && kind !== 'files' && kind !== 'image';
  return (
    <InspectorPane
      {...props}
      loading={!!item && kind !== 'files' && content === undefined}
      text={isText ? content || item.preview : undefined}
      partial={!!isText && !content}
      imageUrl={kind === 'image' ? content : undefined}
    />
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
