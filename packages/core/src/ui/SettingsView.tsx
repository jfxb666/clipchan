import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Download, FolderOpen, Ghost, Search, Upload, X } from 'lucide-react';
import type {
  AiError,
  AiProvider,
  AiProviderInput,
  Capabilities,
  CustomAction,
  CustomActionInput,
  GhostState,
  HotkeyStatus,
  OcrProgress,
  OcrStatus,
  Settings,
  TextExportFormat,
  ThemeMode,
  UpdateStatus,
} from '../types';
import { DEFAULT_SETTINGS } from '../types';
import { cn, formatClock, formatRemaining } from './util';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, URL_PREVIEW_LABEL, matchSettingsGroups, type SettingsSection } from './searchHints';
import { autoStartClick, autoStartSettle, initialAutoStartToggle } from './autoStartToggle';
import { useRespectReducedMotion } from './motion';
import { HotkeyRecorder, type HotkeyRecorderProps } from './HotkeyRecorder';
import { acceleratorLabel } from './settingsHotkey';
import { AiProviderForm } from './AiProviderFormCard';
import { aiErrorMessage, protocolLabel } from './aiProviderForm';
import {
  CUSTOM_ACTIONS_MAX,
  customActionsRemaining,
  customPromptSummary,
  validateCustomAction,
} from './customActions';
import { ocrProgressText, ocrStatusText } from './ocrView';
import { canClickUpdate, updateButtonLabel, updateStatusText } from './updateView';
import {
  EXCLUDE_APPS_MAX,
  addExcludeApp,
  excludeAppsHint,
  removeExcludeApp,
  suggestExcludeApps,
} from './excludeApps';

/**
 * 设置页（spec §6.7）：顶部索引只定位，正文保持原来的顺序与表单状态。
 * 所有改动直接写回 store（store 负责落库与乐观回滚），这里只管交互与文案。
 */

/** 历史条数上限：滑块 100–9900 步长 100；数字输入框可填到 9999（spec §6.7）。 */
export const HISTORY_SLIDER_MIN = 100;
export const HISTORY_SLIDER_MAX = 9900;
export const HISTORY_SLIDER_STEP = 100;
export const HISTORY_INPUT_MAX = 9999;
/** 图片磁盘预算档位（MB）。 */
export const IMAGE_BUDGET_OPTIONS = [256, 512, 1024, 2048] as const;
/**
 * 回收站上限的预设档位（条）。
 * 与历史条数上限一样保留数字输入框：9999 这种极端值用档位表达不出来，
 * 但主进程的 sanitizeSettings 会 clamp 1–9999，所以手输越界也不会写坏库。
 */
export const TRASH_LIMIT_OPTIONS = [100, 200, 500, 1000] as const;
/** 回收站上限的硬边界，与主进程 sanitizeSettings 的 clamp 区间一致。 */
export const TRASH_LIMIT_MIN = 1;
export const TRASH_LIMIT_MAX = 9999;
/** 小组件宽度范围（spec §6.6）。 */
export const WIDGET_SIZE_MIN = 240;
export const WIDGET_SIZE_MAX = 400;
/**
 * 拼接分隔符的三个预设值（v1.2 A3）。
 * 输入框只在当前值不是预设时才显示内容——预设里 \r\n 是看不见的控制字符，
 * 摆进输入框里像是个空框，不如让它留空显示占位符「自定义」。
 */
export const MERGE_SEPARATOR_PRESETS: readonly string[] = ['\r\n', ', ', ' '];
/** 幽灵模式上限 720 分钟（spec §6.8）。 */
export const GHOST_MAX_MINUTES = 720;
export const GHOST_PRESETS = [5, 10, 30, 60] as const;
/** 底部展示的版本号。 */
export const APP_VERSION = '2.1.0-cplus';

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'auto', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const INDEX_BUTTON =
  'relative min-h-8 shrink-0 rounded-full px-[10px] text-[12px] font-medium transition-colors motion-reduce:transition-none';
// 索引与正文各自滚动，使用同一滚动条宽度和留槽规则，避免内容增减时右缘跳动。
const SETTINGS_INSET = 'cc-scroll px-base [scrollbar-gutter:stable] min-[860px]:px-comfortable';
const FIRST_GROUP = SETTINGS_GROUPS[0]?.title ?? null;

/** 索引和各分段独立滑动，减弱动效时仅切换选中底色。 */
function SelectionPill({ id }: { id: string }) {
  const reduced = useRespectReducedMotion();
  return (
    <motion.span
      aria-hidden
      initial={false}
      layoutId={reduced ? undefined : id}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="pointer-events-none absolute inset-0 rounded-full bg-surface shadow-card ring-1 ring-line"
    />
  );
}

function SettingsLayout({ cancelClear, children }: { cancelClear: () => void; children: ReactNode }) {
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(FIRST_GROUP);
  const search = useRef<HTMLInputElement>(null);
  const groupSlider = useId();
  const groups = matchSettingsGroups(query);
  const searching = query.trim() !== '';
  const sections = searching
    ? groups.flatMap((group) => group.sections)
    : groups.find((group) => group.title === selectedGroup)?.sections ?? [];

  function changeQuery(value: string) {
    cancelClear();
    setQuery(value);
    setSelectedGroup(value.trim() ? null : FIRST_GROUP);
  }

  function clearSearch() {
    changeQuery('');
    search.current?.focus();
  }

  function jumpTo(id: string) {
    cancelClear();
    const heading = document.getElementById(id);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start', inline: 'nearest' });
  }

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'Escape' && query !== '') {
          event.preventDefault();
          event.stopPropagation();
          clearSearch();
        } else if (event.key === 'Enter' && event.target === search.current && sections[0]) {
          event.preventDefault();
          event.stopPropagation();
          jumpTo(sections[0].id);
        }
      }}
    >
      {/* 索引独立于正文滚动区，跳转时不遮挡标题，搜索也不会卸载编辑中的表单。 */}
      <nav
        aria-label="设置索引"
        className={cn(
          SETTINGS_INSET,
          'sticky top-0 z-10 shrink-0 overflow-hidden border-b border-line bg-[color:var(--cc-glass-fallback,var(--cc-surface))] pb-tight pt-snug backdrop-blur-xl',
        )}
      >
        <div className="mx-auto flex max-w-[840px] flex-wrap items-center gap-tight">
          <label className="flex min-h-9 min-w-0 flex-[1_1_150px] items-center gap-tight rounded-full border border-line bg-surface px-snug shadow-card focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
            <Search size={16} aria-hidden className="shrink-0 text-ink-2" />
            <input
              ref={search}
              value={query}
              aria-label="搜索设置"
              placeholder="搜索设置"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => changeQuery(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
            />
          </label>
          <span role="status" className="shrink-0 text-[12px] tabular-nums text-ink-2 empty:hidden">
            {searching ? (sections.length ? '匹配 ' + sections.length + ' 个区块' : '未找到设置') : null}
          </span>
          {query !== '' ? (
            <button type="button" className={cn(INDEX_BUTTON, 'bg-surface-2 text-ink-2 hover:text-ink')} onClick={clearSearch}>
              清除搜索
            </button>
          ) : null}
        </div>
        {!searching ? (
          <motion.div layoutScroll className="cc-scroll mx-auto mt-tight flex max-w-[840px] gap-[2px] overflow-x-auto rounded-full bg-surface-2 p-micro">
            {groups.map((group) => (
              <button
                key={group.title}
                type="button"
                aria-pressed={selectedGroup === group.title}
                className={cn(
                  INDEX_BUTTON,
                  'grow',
                  selectedGroup === group.title ? 'font-semibold text-ink' : 'text-ink-2 hover:text-ink',
                )}
                onClick={() => {
                  cancelClear();
                  setSelectedGroup(selectedGroup === group.title ? null : group.title);
                }}
              >
                {selectedGroup === group.title ? <SelectionPill id={groupSlider} /> : null}
                <span className="relative whitespace-nowrap">{group.title}</span>
              </button>
            ))}
          </motion.div>
        ) : null}
        {sections.length > 0 ? (
          <div className="cc-scroll mx-auto mt-micro flex max-w-[840px] gap-micro overflow-x-auto p-micro">
            {sections.map((section) => (
              <button
                type="button"
                key={section.id}
                aria-controls={section.id}
                className="min-h-7 shrink-0 rounded-button px-tight text-[12px] text-ink-2 underline-offset-4 hover:text-primary hover:underline focus-visible:text-primary active:bg-primary-soft active:text-primary motion-safe:transition-colors"
                onClick={() => jumpTo(section.id)}
              >
                {section.title}
              </button>
            ))}
          </div>
        ) : null}
      </nav>
      <motion.div layoutScroll className={cn(SETTINGS_INSET, 'min-h-0 flex-1 overflow-y-auto pb-comfortable pt-base')}>
        {/* 录制器用等宽字体，收掉加号两侧的空格，保留原始快捷键值。 */}
        <div className="mx-auto max-w-[840px] space-y-6 [&_kbd]:whitespace-nowrap [&_kbd]:[word-spacing:-1ch] [&_kbd+button]:w-[52px]">{children}</div>
      </motion.div>
    </div>
  );
}

const HOTKEY_CAP = 'rounded-input border border-line bg-surface-2 px-snug py-[3px] font-mono text-[11px] text-ink-2';

function SettingsHotkey(props: HotkeyRecorderProps) {
  const label = acceleratorLabel(props.value) || acceleratorLabel(props.defaultValue);
  if (!label.endsWith('`')) return <HotkeyRecorder {...props} />;

  // 录制器把组合键输出为单个文本节点。仅在它显示键帽时拆出反引号，录制中同步隐藏。
  return (
    <div className="flex items-center gap-tight [&>div>kbd]:hidden">
      <kbd className={cn(HOTKEY_CAP, 'hidden [&:has(+div>kbd)]:block')}>
        {label.slice(0, -1)}
        <span className="relative top-micro text-[12px] font-semibold leading-none">`</span>
      </kbd>
      <HotkeyRecorder {...props} />
    </div>
  );
}

function Section({ section, children }: { section: SettingsSection; children: ReactNode }) {
  return (
    <section aria-labelledby={section.id}>
      <h3 id={section.id} tabIndex={-1} className="mb-tight scroll-mt-base rounded-button px-micro text-[15px] font-semibold text-ink">
        {section.title}
      </h3>
      <div className="divide-y divide-line rounded-[16px] border border-line bg-surface px-base shadow-card [&>*]:py-snug">
        {children}
      </div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-base gap-y-tight">
      <div className="min-w-0 flex-[1_1_150px] [overflow-wrap:anywhere]">
        <p className="text-[14px] font-medium text-ink">{label}</p>
        {hint ? <p className="mt-[3px] text-[12px] leading-[1.6] tabular-nums text-ink-3">{hint}</p> : null}
      </div>
      {children ? (
        <div className="flex max-w-full flex-wrap items-center gap-tight tabular-nums has-[kbd]:ml-auto [&>div]:max-w-full [&>div]:flex-wrap">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const slider = useId();
  return (
    <div className="flex max-w-full flex-wrap items-center gap-[2px] rounded-[16px] bg-surface-2 p-[3px]">
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'relative min-h-7 rounded-full px-[10px] text-[12px] font-medium transition-colors motion-reduce:transition-none',
            option.value === value ? 'text-primary' : 'text-ink-2 hover:text-ink',
          )}
        >
          {option.value === value ? <SelectionPill id={slider} /> : null}
          <span className="relative">{option.label}</span>
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, on, onChange, saving = false }: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  saving?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      aria-busy={saving}
      disabled={saving}
      onClick={() => onChange(!on)}
      className="flex h-9 w-12 shrink-0 items-center justify-center rounded-full hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none active:opacity-80 disabled:cursor-wait"
    >
      <span className={cn('relative h-6 w-[42px] rounded-full motion-safe:transition-colors', on ? 'bg-primary' : 'bg-line-strong')}>
        <span
          className={cn(
            'absolute left-[2px] top-[2px] h-5 w-5 rounded-full shadow-card motion-safe:transition-transform',
            on ? 'translate-x-[18px] bg-on-primary' : 'bg-surface',
          )}
        />
      </span>
    </button>
  );
}

type UpdateSettings = (patch: Partial<Settings>) => void | Promise<void>;

function UrlPreviewSetting({ enabled, onUpdate }: { enabled: boolean; onUpdate: UpdateSettings }) {
  const saving = useRef(false);
  const [savingFrom, setSavingFrom] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  async function save(next: boolean) {
    if (saving.current) return;
    saving.current = true;
    setSavingFrom(enabled);
    setFailed(false);
    try {
      await onUpdate({ urlPreviewEnabled: next });
    } catch {
      setFailed(true);
    } finally {
      // store 在内部处理回滚，Promise 结算后只展示 settings 回读值。
      saving.current = false;
      setSavingFrom(null);
    }
  }

  return (
    <Row
      label={URL_PREVIEW_LABEL}
      hint="默认关闭。开启后会访问链接所在网站，可能带上路径和查询参数。关闭不清除已有本地缓存。"
    >
      <span role="status" className={cn('shrink-0 text-[12px]', failed ? 'text-danger' : 'text-ink-2')}>
        {savingFrom !== null ? '保存中…' : failed ? '保存失败' : enabled ? '已开启' : '已关闭'}
      </span>
      <Toggle
        label={URL_PREVIEW_LABEL}
        on={savingFrom ?? enabled}
        saving={savingFrom !== null}
        onChange={(next) => void save(next)}
      />
    </Row>
  );
}

/**
 * 单条自定义动作的编辑表单（v1.2 D1）。
 * 以 AiProviderForm 为模板的极简版：两个字段（名称 + 提示词），校验在 customActions.ts 纯函数里，
 * 保存失败（主进程是最后一道闸）把中文错误显示在表单里。
 */
/*
 * ★ 输入框焦点指示的统一规范（P2）：文本输入框一律 focus:border-primary——
 *   本页此前一半 focus:border-primary、一半 focus:border-line-strong，键盘 Tab 过去
 *   有的变主色有的只加深一点，看不出是同一套系统。带 outline-none 的输入框不走
 *   tokens.css 的全局焦点环（避免描边+外环双重指示），主色边框就是它们的焦点指示。
 */
const CUSTOM_INPUT_CLASS =
  'w-full rounded-input border border-line bg-surface px-snug py-[5px] text-[12px] text-ink outline-none placeholder:text-ink-3 focus:border-primary';
const ACTION_BUTTON =
  'inline-flex min-h-8 shrink-0 items-center justify-center gap-micro rounded-button border border-line bg-surface-2 px-snug text-[12px] font-medium text-ink-2 enabled:hover:bg-primary-soft enabled:hover:text-ink disabled:cursor-not-allowed disabled:opacity-60';
const REMOVE_BUTTON =
  'min-h-8 shrink-0 rounded-button px-snug text-[12px] font-medium text-danger hover:bg-accent-soft';
/* 实心按钮的按压态：hover:opacity-90 之上再压一档（与 AiProviderForm 的主按钮同语言）。 */
const CUSTOM_PRIMARY_BUTTON_CLASS =
  'min-h-8 shrink-0 rounded-button bg-primary px-snug text-[12px] text-on-primary hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-60';

function CustomActionForm({
  action,
  onSave,
  onCancel,
}: {
  /** 有值 = 编辑既有动作；无值 = 新增。 */
  action?: CustomAction;
  onSave: (input: CustomActionInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(action?.name ?? '');
  const [prompt, setPrompt] = useState(action?.prompt ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    const found = validateCustomAction({ name, prompt });
    if (!found.ok) {
      setError(found.error);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({ ...(action ? { id: action.id } : {}), name: found.name, prompt: found.prompt });
    } catch (err) {
      setError(aiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-snug rounded-card border border-line bg-surface-2 px-snug py-snug">
      <p className="text-[12px] font-semibold text-ink">{action ? '编辑动作' : '添加动作'}</p>

      <label className="flex flex-col gap-[4px]">
        <span className="text-[12px] text-ink">名称（按钮上显示，最多 12 个字）</span>
        <input
          className={CUSTOM_INPUT_CLASS}
          value={name}
          placeholder="例如 周报"
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <label className="flex flex-col gap-[4px]">
        <span className="text-[12px] text-ink">提示词（发给模型的任务说明，最多 2000 字符）</span>
        <textarea
          className={cn(CUSTOM_INPUT_CLASS, 'min-h-[72px] resize-y leading-[1.6]')}
          value={prompt}
          placeholder="例如：把正文整理成一封周报，按「进展 / 风险 / 下周计划」分三段"
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>

      {error !== null ? <p className="text-[12px] leading-[1.6] text-danger">{error}</p> : null}

      <div className="flex items-center gap-snug">
        <button type="button" className={CUSTOM_PRIMARY_BUTTON_CLASS} disabled={saving} onClick={() => void submit()}>
          {saving ? '保存中…' : '保存'}
        </button>
        <button type="button" className={cn(ACTION_BUTTON, 'bg-surface')} onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}

export function SettingsView({
  settings,
  ghost,
  capabilities,
  hotkeys,
  autoStart,
  onUpdate,
  onGhost,
  onClearUnpinned,
  onClearAll,
  onOpenDataFolder,
  onExportAll,
  onExportText,
  onImportAll,
  onSetAutoStart,
  onToggleMode,
  mode,
  aiProviders,
  onAiSave,
  onAiRemove,
  onAiTest,
  onAiListModels,
  aiCustomActions,
  onCustomActionSave,
  onCustomActionRemove,
  ocrStatus,
  ocrProgress,
  onOcrDownload,
  updateStatus,
  onCheckUpdate,
  onApplyUpdate,
}: {
  settings: Settings;
  ghost: GhostState;
  capabilities: Capabilities;
  hotkeys: HotkeyStatus;
  /** 开机自启动的当前值；null = 尚未读到。 */
  autoStart: boolean | null;
  onUpdate: UpdateSettings;
  onGhost: (minutes: number) => void;
  onClearUnpinned: () => void;
  onClearAll: () => void;
  onOpenDataFolder: () => void;
  /** 导出全部记录为 zip；结果（含失败）由 store 统一 toast。 */
  onExportAll: () => void;
  /** v1.2 E1：导出全部记录为通用文本格式（Markdown/JSON/CSV 由下面的 Segmented 选定）。 */
  onExportText: (format: TextExportFormat) => void;
  /** 从 zip 备份包导入（纯加法，重复项跳过，所以不需要二次确认）。 */
  onImportAll: () => void;
  /** 返回 false 表示写入没成功（例如注册表被拒），此时开关要回滚，不能假装成功。 */
  onSetAutoStart: (on: boolean) => void | Promise<boolean>;
  onToggleMode: () => void;
  mode: 'main' | 'widget';
  /** 已保存的模型列表（Key 已掩码，渲染层拿不到明文）。 */
  aiProviders: AiProvider[];
  /** 保存（apiKey 留空则沿用主进程里存的原 Key）。 */
  onAiSave: (input: AiProviderInput) => Promise<void>;
  onAiRemove: (id: string) => Promise<void>;
  /** 连通性测试：结果由主进程返回，这里只负责显示。 */
  onAiTest: (id: string) => Promise<{ ok: boolean; error?: AiError; model?: string }>;
  /** 拉取模型列表；返回空数组或抛错时降级为手输，不报错。 */
  onAiListModels: (id: string) => Promise<string[]>;
  /** v1.2 D1：自定义 AI 动作列表（主进程是唯一事实来源，KV 持久化）。 */
  aiCustomActions: CustomAction[];
  /** 新增或覆盖一条（App 内部用主进程返回的整表更新状态，这里只关心成败）。 */
  onCustomActionSave: (input: CustomActionInput) => Promise<void>;
  onCustomActionRemove: (id: string) => Promise<void>;
  /** 语言包就绪状态；null = 还没问过主进程（面板关着时就是 null）。 */
  ocrStatus: OcrStatus | null;
  /** 下载 / 识别进度；没有在途任务时为 null。 */
  ocrProgress: OcrProgress | null;
  /** 下载缺失语言包。设置页不 getPlatform，一律由 App 注入（同 aiProviders 那一组）。 */
  onOcrDownload: () => void;
  /** 更新检查的当前状态；null = 还没点过（不显示「已是最新」误导人）。 */
  updateStatus: UpdateStatus | null;
  onCheckUpdate: () => void;
  /** 只有 downloaded 状态才真的重启安装，其余状态按钮不出现。 */
  onApplyUpdate: () => void;
}) {
  // 危险操作两次点击确认（spec §6.7）：第一次点变成"再点一次"，3 秒后自动复位。
  const [pendingClear, setPendingClear] = useState<'unpinned' | 'all' | null>(null);
  const [customMinutes, setCustomMinutes] = useState('15');
  // v1.2 E1：通用文本导出的目标格式（纯 UI 选择，不进 Settings —— 它不是设置项，是一次导出的参数）。
  const [exportFormat, setExportFormat] = useState<TextExportFormat>('md');

  /**
   * ★ 自启动开关必须自己留一份现值（状态推进见 autoStartToggle.ts，带回归单测）。
   * autoStart 由 usePlatformValue 在挂载时只读一次、且没有任何刷新通道，
   * 若直接用 onChange(!autoStart)，第一次点击写入 true 之后 prop 仍是 false，
   * 之后每一次点击都继续算成 true —— 开关只能打开、永远关不掉。
   */
  const [autoStartOn, setAutoStartOn] = useState<boolean>(() => initialAutoStartToggle(autoStart).on);
  useEffect(() => {
    setAutoStartOn(initialAutoStartToggle(autoStart).on);
  }, [autoStart]);

  useEffect(() => {
    if (!pendingClear) return;
    const timer = setTimeout(() => setPendingClear(null), 3000);
    return () => clearTimeout(timer);
  }, [pendingClear]);

  const historyValue = Math.min(HISTORY_SLIDER_MAX, Math.max(HISTORY_SLIDER_MIN, settings.historyLimit));
  const custom = Number(customMinutes);
  const customValid = Number.isFinite(custom) && custom > 0 && custom <= GHOST_MAX_MINUTES;

  /** 「排除的应用」输入框的草稿；提交后清空。 */
  const [excludeDraft, setExcludeDraft] = useState('');

  // 「AI 模型」区：'new' = 新增中，字符串 = 正在编辑的 provider id，null = 都没展开。
  const [aiEditing, setAiEditing] = useState<'new' | string | null>(null);
  const [aiTesting, setAiTesting] = useState<string | null>(null);
  const [aiTestText, setAiTestText] = useState<Record<string, string>>({});

  // 「AI 自定义动作」区（v1.2 D1）：'new' = 新增中，字符串 = 正在编辑的动作 id，null = 都没展开。
  const [customEditing, setCustomEditing] = useState<'new' | string | null>(null);
  const customEditingAction = aiCustomActions.find((c) => c.id === customEditing) ?? null;

  const aiEditingProvider = aiProviders.find((p) => p.id === aiEditing) ?? null;

  async function testProvider(id: string) {
    setAiTesting(id);
    try {
      const result = await onAiTest(id);
      setAiTestText((prev) => ({
        ...prev,
        [id]: result.ok ? `${result.model ?? '模型'} 可用` : aiErrorMessage(result.error),
      }));
    } catch (err) {
      setAiTestText((prev) => ({ ...prev, [id]: aiErrorMessage(err) }));
    } finally {
      setAiTesting(null);
    }
  }

  /**
   * 加一条排除项。
   * ★ 归一化与去重都在 excludeApps 的纯函数里（能单测）；这里只负责把结果写回 settings，
   *   输入框无论成功与否都清空 —— 留着原文会让人以为没加上而再点一次。
   */
  function addExclude() {
    onUpdate({ excludeApps: addExcludeApp(settings.excludeApps, excludeDraft) });
    setExcludeDraft('');
  }

  async function removeProvider(id: string) {
    await onAiRemove(id);
    setAiEditing((current) => (current === id ? null : current));
  }

  async function removeCustomAction(id: string) {
    await onCustomActionRemove(id);
    setCustomEditing((current) => (current === id ? null : current));
  }

  return (
    <SettingsLayout cancelClear={() => setPendingClear(null)}>
      <Section section={SETTINGS_SECTIONS.hotkeys}>
        <Row
          label="唤起面板"
          hint={
            hotkeys.activate
              ? '已生效'
              : hotkeys.conflicts.length > 0
                ? '与系统或其他程序冲突：' + hotkeys.conflicts.join('、')
                : '注册失败'
          }
        >
          <SettingsHotkey
            label="唤起面板"
            value={settings.hotkeyActivate}
            defaultValue={DEFAULT_SETTINGS.hotkeyActivate}
            onChange={(v) => onUpdate({ hotkeyActivate: v === '' ? DEFAULT_SETTINGS.hotkeyActivate : v })}
          />
        </Row>
        <Row label="切换小组件" hint={hotkeys.widget ? '已生效' : '注册失败'}>
          <SettingsHotkey
            label="切换小组件"
            value={settings.hotkeyWidget}
            defaultValue={DEFAULT_SETTINGS.hotkeyWidget}
            onChange={(v) => onUpdate({ hotkeyWidget: v === '' ? DEFAULT_SETTINGS.hotkeyWidget : v })}
          />
        </Row>
        <Row label="截图标注" hint={hotkeys.capture ? '已生效' : '注册失败'}>
          <SettingsHotkey
            label="截图标注"
            value={settings.hotkeyCapture}
            defaultValue={DEFAULT_SETTINGS.hotkeyCapture}
            onChange={(v) => onUpdate({ hotkeyCapture: v === '' ? DEFAULT_SETTINGS.hotkeyCapture : v })}
          />
        </Row>
        <Row label="拼接选中项" hint="按住 Ctrl 或 Shift 多选几条后按下">
          <kbd className={HOTKEY_CAP}>Ctrl+M</kbd>
          <span aria-hidden className="w-[52px] shrink-0" />
        </Row>
        <Row
          label="Enter 自动粘贴"
          hint="关闭后双击记录只复制到剪贴板，不自动贴回原窗口"
        >
          <Toggle label="Enter 自动粘贴" on={settings.autoPaste} onChange={(autoPaste) => onUpdate({ autoPaste })} />
        </Row>
        <Row label="开机自启动" hint="登录 Windows 后自动在托盘运行">
          <Toggle
            label="开机自启动"
            on={autoStartOn}
            onChange={() => {
              const step = autoStartClick({ on: autoStartOn });
              setAutoStartOn(step.state.on);
              void Promise.resolve(onSetAutoStart(step.requested))
                .then((ok) => (ok === false ? false : ok === true ? true : undefined))
                .then((ok) => {
                  setAutoStartOn(autoStartSettle(step.state, step.requested, ok).on);
                });
            }}
          />
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.appearance}>
        <Row label="主题">
          <Segmented
            value={settings.theme}
            options={THEME_OPTIONS}
            onChange={(theme) => onUpdate({ theme })}
          />
        </Row>
        <Row
          label="毛玻璃"
          hint={
            capabilities.frostedGlass
              ? '已启用：窗口使用系统真毛玻璃'
              : 'Win10 的系统模糊会铺满整个矩形、裁不出圆角（四边会发白），因此改为真圆角 + 88% 半透明'
          }
        >
          <span className={cn('text-[12px]', capabilities.frostedGlass ? 'text-primary' : 'text-ink-3')}>
            {capabilities.frostedGlass ? '已启用' : '半透明'}
          </span>
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.history}>
        <Row
          label="条数上限"
          hint={'当前上限 ' + settings.historyLimit + ' 条，超出后最旧的未收藏记录会被清理'}
        >
          <div className="flex shrink-0 items-center gap-tight">
            <input
              type="range"
              aria-label="历史条数上限滑块"
              min={HISTORY_SLIDER_MIN}
              max={HISTORY_SLIDER_MAX}
              step={HISTORY_SLIDER_STEP}
              value={historyValue}
              onChange={(event) => onUpdate({ historyLimit: Number(event.target.value) })}
              className="h-6 w-[150px] min-w-0 max-w-full accent-primary"
            />
            <input
              type="number"
              aria-label="历史条数上限"
              min={HISTORY_SLIDER_MIN}
              max={HISTORY_INPUT_MAX}
              value={settings.historyLimit}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next)) return;
                onUpdate({ historyLimit: Math.min(HISTORY_INPUT_MAX, Math.max(HISTORY_SLIDER_MIN, Math.round(next))) });
              }}
              className="min-h-8 w-[76px] rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[12px] text-ink outline-none focus:border-primary"
            />
          </div>
        </Row>
        <Row label="图片磁盘预算" hint={'当前占用 ' + settings.imageBudgetMB + ' MB 上限内的已用空间由主进程统计'}>
          <Segmented
            value={settings.imageBudgetMB}
            options={IMAGE_BUDGET_OPTIONS.map((mb) => ({ value: mb as number, label: mb + ' MB' }))}
            onChange={(imageBudgetMB) => onUpdate({ imageBudgetMB })}
          />
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.widget}>
        <Row label="小组件宽度" hint={settings.widgetSize + ' px（240–400）'}>
          <input
            type="range"
            aria-label="小组件宽度"
            min={WIDGET_SIZE_MIN}
            max={WIDGET_SIZE_MAX}
            step={1}
            value={settings.widgetSize}
            onChange={(event) => onUpdate({ widgetSize: Number(event.target.value) })}
            className="h-6 w-[150px] min-w-0 max-w-full accent-primary"
          />
        </Row>
        <Row label="出现位置">
          <Segmented
            value={settings.widgetCorner}
            options={[
              { value: 'remember' as const, label: '记住上次' },
              { value: 'bottom-right' as const, label: '右下角' },
            ]}
            onChange={(widgetCorner) => onUpdate({ widgetCorner })}
          />
        </Row>
        <Row label="失焦自动隐藏" hint="点走焦点后小组件自动收起">
          <Toggle label="失焦自动隐藏" on={settings.hideOnBlur} onChange={(hideOnBlur) => onUpdate({ hideOnBlur })} />
        </Row>
        <Row label="当前形态">
          <button
            type="button"
            onClick={onToggleMode}
            className={ACTION_BUTTON}
          >
            {mode === 'widget' ? '切回主面板' : '切换到小组件'}
          </button>
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.privacy}>
        <UrlPreviewSetting enabled={settings.urlPreviewEnabled === true} onUpdate={onUpdate} />
        <Row
          label="不记录这些来源"
          hint="填 exe 文件名（也可以直接粘完整路径），来自它们的复制不会被记录"
        >
          <input
            aria-label="不记录这些来源"
            value={excludeDraft}
            onChange={(event) => setExcludeDraft(event.target.value)}
            onKeyDown={(event) => {
              // 回车即添加：这类「输入 + 加一条」的框，用户按回车的概率远高于点按钮。
              if (event.key === 'Enter') {
                event.preventDefault();
                addExclude();
              }
            }}
            placeholder="例如 chrome.exe"
            className="min-h-8 w-[180px] min-w-0 max-w-full rounded-input border border-line bg-surface px-tight py-[4px] text-[12px] text-ink outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={excludeDraft.trim() === '' || settings.excludeApps.length >= EXCLUDE_APPS_MAX}
            onClick={addExclude}
            className={ACTION_BUTTON}
          >
            添加
          </button>
        </Row>

        {/* 常用项一键添加：只列出还没加过的，免得点出一堆重复。 */}
        {(() => {
          const pending = suggestExcludeApps().filter((name) => !settings.excludeApps.includes(name));
          if (pending.length === 0) return null;
          return (
            <div className="flex flex-wrap items-center gap-[4px]">
              <span className="text-[12px] text-ink-3">常用：</span>
              {pending.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onUpdate({ excludeApps: addExcludeApp(settings.excludeApps, name) })}
                  className="min-h-[24px] rounded-full border border-line px-snug py-[2px] text-[12px] text-ink-2 hover:bg-surface-2 hover:text-ink"
                >
                  + {name}
                </button>
              ))}
            </div>
          );
        })()}

        {settings.excludeApps.length > 0 ? (
          <ul className="flex flex-col gap-[2px]">
            {settings.excludeApps.map((name) => (
              <li
                key={name}
                className="flex items-center gap-snug rounded-button bg-surface-2 px-snug py-[3px]"
              >
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink">{name}</span>
                <button
                  type="button"
                  title={'不再排除 ' + name}
                  aria-label={'不再排除 ' + name}
                  onClick={() => onUpdate({ excludeApps: removeExcludeApp(settings.excludeApps, name) })}
                  className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors hover:text-danger"
                >
                  <X size={11} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="text-[12px] leading-[1.6] text-ink-3">{excludeAppsHint(settings.excludeApps)}</p>
      </Section>

      <Section section={SETTINGS_SECTIONS.models}>
        {aiProviders.length === 0 ? (
          <p className="text-[12px] leading-[1.6] text-ink-3">
            还没有配置模型。添加一个之后，就能在优化提示词时用它改写内容。
          </p>
        ) : null}

        {aiProviders.map((p) => (
          <div
            key={p.id}
            className="flex flex-wrap items-center gap-tight"
          >
            <div className="min-w-0 flex-[1_1_130px]">
              <p className="truncate text-[14px] font-medium text-ink">{p.name}</p>
              <p className="truncate text-[12px] text-ink-3">
                {protocolLabel(p.protocol)} · {p.model}
              </p>
              {aiTestText[p.id] ? (
                <p className="mt-[2px] text-[12px] leading-[1.6] text-ink-3">{aiTestText[p.id]}</p>
              ) : null}
            </div>
            <button
              type="button"
              disabled={aiTesting === p.id}
              onClick={() => void testProvider(p.id)}
              className={ACTION_BUTTON}
            >
              {aiTesting === p.id ? '测试中…' : '测试'}
            </button>
            <button
              type="button"
              onClick={() => setAiEditing(p.id)}
              className={ACTION_BUTTON}
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => void removeProvider(p.id)}
              className={REMOVE_BUTTON}
            >
              删除
            </button>
          </div>
        ))}

        {aiEditing === 'new' || aiEditingProvider ? (
          <div className="[&_button]:min-h-6 [&_input]:min-w-0 [&_.flex]:max-w-full [&_.flex.shrink-0]:flex-wrap">
            <AiProviderForm
              {...(aiEditingProvider ? { provider: aiEditingProvider } : {})}
              onSave={async (input) => {
                await onAiSave(input);
                setAiEditing(null);
              }}
              onRemove={async (id) => {
                await removeProvider(id);
              }}
              onTest={onAiTest}
              onListModels={onAiListModels}
              onCancel={() => setAiEditing(null)}
            />
          </div>
        ) : (
          <Row label="添加模型" hint="支持 OpenAI 兼容 / Anthropic / Gemini 三种协议">
            <button
              type="button"
              onClick={() => setAiEditing('new')}
              className={ACTION_BUTTON}
            >
              添加模型
            </button>
          </Row>
        )}
      </Section>

      <Section section={SETTINGS_SECTIONS.actions}>
        {aiCustomActions.length === 0 ? (
          <p className="text-[12px] leading-[1.6] text-ink-3">
            还没有自定义动作。把常用的提示词固化下来，AI 助手面板上就会多一个专属按钮。
          </p>
        ) : null}

        {aiCustomActions.map((custom) => (
          <div
            key={custom.id}
            className="flex flex-wrap items-center gap-tight"
          >
            <div className="min-w-0 flex-[1_1_130px]">
              <p className="truncate text-[14px] font-medium text-ink">{custom.name}</p>
              <p className="truncate text-[12px] text-ink-3">{customPromptSummary(custom.prompt)}</p>
            </div>
            <button
              type="button"
              onClick={() => setCustomEditing(custom.id)}
              className={ACTION_BUTTON}
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => void removeCustomAction(custom.id)}
              className={REMOVE_BUTTON}
            >
              删除
            </button>
          </div>
        ))}

        {customEditing === 'new' || customEditingAction ? (
          <div>
            <CustomActionForm
              {...(customEditingAction ? { action: customEditingAction } : {})}
              onSave={async (input) => {
                await onCustomActionSave(input);
                setCustomEditing(null);
              }}
              onCancel={() => setCustomEditing(null)}
            />
          </div>
        ) : (
          <Row
            label="添加自定义动作"
            hint={
              customActionsRemaining(aiCustomActions) === 0
                ? '已达上限 ' + CUSTOM_ACTIONS_MAX + ' 条，先删一条再添加'
                : '提示词会原样发给模型；面板上的自定义动作不附加「额外要求」'
            }
          >
            <button
              type="button"
              disabled={customActionsRemaining(aiCustomActions) === 0}
              onClick={() => setCustomEditing('new')}
              className={ACTION_BUTTON}
            >
              添加
            </button>
          </Row>
        )}
      </Section>

      <Section section={SETTINGS_SECTIONS.ocr}>
        {/*
          ★ 状态文案直接复用 ocrView 的纯函数：面板与设置页说的是同一句话，
            两处各写一份迟早会有一处忘了改（尤其是失败原因那一支）。
        */}
        <Row label="语言包" hint={ocrStatus !== null ? ocrStatusText(ocrStatus) : '正在读取状态…'}>
          <button
            type="button"
            // 已就绪没什么可下的；正在下载时再点一次只会并发两条下载。
            disabled={ocrStatus === null || ocrStatus.ready || ocrProgress?.phase === 'download'}
            onClick={onOcrDownload}
            className={ACTION_BUTTON}
          >
            {ocrProgress?.phase === 'download' ? '下载中…' : '下载语言包'}
          </button>
        </Row>
        {ocrProgress !== null ? (
          <p className="text-[12px] leading-[1.6] text-ink-3">{ocrProgressText(ocrProgress)}</p>
        ) : null}
      </Section>

      <Section section={SETTINGS_SECTIONS.merge}>
        <Row
          label="拼接分隔符"
          hint="多选几条按 Ctrl+M 拼接时的连接符；选「自定义」后在右边输入（最多 8 个字符）"
        >
          <div className="flex shrink-0 items-center gap-tight">
            <Segmented
              value={settings.mergeSeparator}
              options={[
                { value: '\r\n', label: '换行' },
                { value: ', ', label: '逗号' },
                { value: ' ', label: '空格' },
              ]}
              onChange={(sep) => onUpdate({ mergeSeparator: sep })}
            />
            <input
              type="text"
              maxLength={8}
              value={MERGE_SEPARATOR_PRESETS.includes(settings.mergeSeparator) ? '' : settings.mergeSeparator}
              aria-label="自定义拼接分隔符"
              placeholder="自定义"
              onChange={(event) => onUpdate({ mergeSeparator: event.target.value.slice(0, 8) })}
              className="min-h-8 w-[76px] shrink-0 rounded-input border border-line bg-surface px-tight py-[4px] text-[12px] text-ink outline-none focus:border-primary"
            />
          </div>
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.data}>
        <Row
          label="清空未收藏"
          hint={`清空全部历史中的未收藏记录，保留已收藏记录。超出回收站上限 ${settings.trashLimit} 条的部分将永久移除。`}
        >
          <button
            type="button"
            onClick={() => {
              if (pendingClear === 'unpinned') {
                setPendingClear(null);
                onClearUnpinned();
              } else {
                setPendingClear('unpinned');
              }
            }}
            className={cn(
              'min-h-8 shrink-0 rounded-button border px-snug text-[12px] font-medium',
              pendingClear === 'unpinned'
                ? 'border-accent bg-accent text-on-accent'
                : 'border-line text-danger hover:bg-accent-soft',
            )}
          >
            {pendingClear === 'unpinned' ? '再点一次确认' : '清空未收藏'}
          </button>
        </Row>
        <Row label="清空全部" hint="含已收藏记录，不可恢复">
          <button
            type="button"
            onClick={() => {
              if (pendingClear === 'all') {
                setPendingClear(null);
                onClearAll();
              } else {
                setPendingClear('all');
              }
            }}
            className={cn(
              'min-h-8 shrink-0 rounded-button border px-snug text-[12px] font-medium',
              pendingClear === 'all'
                ? 'border-accent bg-accent text-on-accent'
                : 'border-line text-danger hover:bg-accent-soft',
            )}
          >
            {pendingClear === 'all' ? '再点一次确认' : '清空全部'}
          </button>
        </Row>

        <Row
          label="回收站上限"
          hint={
            '当前 ' +
            settings.trashLimit +
            ' 条；超出后最旧的回收站记录会被真正删除（含图片文件），不可恢复'
          }
        >
          <Segmented
            value={settings.trashLimit}
            options={TRASH_LIMIT_OPTIONS.map((limit) => ({ value: limit as number, label: String(limit) }))}
            onChange={(trashLimit) => onUpdate({ trashLimit })}
          />
          <input
            type="number"
            aria-label="回收站上限"
            min={TRASH_LIMIT_MIN}
            max={TRASH_LIMIT_MAX}
            value={settings.trashLimit}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (!Number.isFinite(next)) return;
              // 主进程会再 clamp 一次，这里先夹住是为了让输入框里的数字与落库值一致。
              onUpdate({
                trashLimit: Math.min(TRASH_LIMIT_MAX, Math.max(TRASH_LIMIT_MIN, Math.round(next))),
              });
            }}
            className="min-h-8 w-[76px] shrink-0 rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[12px] text-ink outline-none focus:border-primary"
          />
        </Row>

        <div className="tabular-nums">
          <div className="flex flex-wrap items-center gap-tight">
            <Ghost size={14} className="text-danger" aria-hidden />
            <span className="text-[14px] font-medium text-ink">幽灵模式</span>
            <div className="flex-1" />
            {ghost.active ? (
              <span className="text-[12px] text-danger">
                剩余 {formatRemaining(ghost.remainingMs)}
                {ghost.until ? '（到 ' + formatClock(ghost.until) + '）' : ''}
              </span>
            ) : (
              <span className="text-[12px] text-ink-3">未启用</span>
            )}
            <button
              type="button"
              onClick={() => onGhost(0)}
              disabled={!ghost.active}
              className={ACTION_BUTTON}
            >
              关闭
            </button>
          </div>
          <div className="mt-tight flex flex-wrap items-center gap-tight">
            {GHOST_PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                onClick={() => onGhost(minutes)}
                className={ACTION_BUTTON}
              >
                {minutes} 分钟
              </button>
            ))}
            <input
              type="number"
              min={1}
              aria-label="幽灵模式时长（分钟）"
              max={GHOST_MAX_MINUTES}
              value={customMinutes}
              onChange={(event) => setCustomMinutes(event.target.value)}
              className="w-[64px] rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[12px] text-ink outline-none focus:border-primary"
            />
            <button
              type="button"
              disabled={!customValid}
              onClick={() => onGhost(custom)}
              className={ACTION_BUTTON}
            >
              自定义开启
            </button>
          </div>
          <p className="mt-tight text-[12px] leading-[1.7] text-danger">
            幽灵模式会彻底停止剪贴板监听：期间复制的内容不会记录，结束后也不会补录；重启后不保留。
          </p>
        </div>

        <Row label="导出备份" hint="把全部记录与图片打包成 zip，存到数据目录">
          <div className="flex shrink-0 items-center gap-[4px]">
            <button
              type="button"
              onClick={onExportAll}
              className={ACTION_BUTTON}
            >
              <Download size={12} aria-hidden />
              导出为 zip
            </button>
            {/* 导入是加法：重复 id / 哈希一律跳过，不会覆盖现有数据，所以不做二次确认。 */}
            <button
              type="button"
              onClick={onImportAll}
              className={ACTION_BUTTON}
            >
              <Upload size={12} aria-hidden />
              导入备份包
            </button>
          </div>
        </Row>

        {/* v1.2 E1 通用格式导出：文本包只带走文本与标签（图片条目落占位说明），要图请用上面的 zip。 */}
        <Row
          label="导出为文本"
          hint="全部记录导出为 Markdown / JSON / CSV；图片条目写占位说明，不带图片本体"
        >
          <div className="flex shrink-0 items-center gap-tight">
            <Segmented
              value={exportFormat}
              options={[
                { value: 'md' as const, label: 'Markdown' },
                { value: 'json' as const, label: 'JSON' },
                { value: 'csv' as const, label: 'CSV' },
              ]}
              onChange={setExportFormat}
            />
            <button
              type="button"
              onClick={() => onExportText(exportFormat)}
              className={ACTION_BUTTON}
            >
              <Download size={12} aria-hidden />
              导出为文本
            </button>
          </div>
        </Row>

        <Row label="存储位置" hint="数据库与图片缓存的存放目录">
          <button
            type="button"
            onClick={onOpenDataFolder}
            className={ACTION_BUTTON}
          >
            <FolderOpen size={12} aria-hidden />
            打开文件夹
          </button>
        </Row>
      </Section>

      <Section section={SETTINGS_SECTIONS.updates}>
        <Row label="自动更新" hint={updateStatusText(updateStatus, APP_VERSION)}>
          <button
            type="button"
            onClick={updateStatus?.state === 'downloaded' ? onApplyUpdate : onCheckUpdate}
            disabled={!canClickUpdate(updateStatus)}
            // 禁用态收口到全局 disabled: 习惯用法（与自定义动作「添加」等按钮一致）。
            className={ACTION_BUTTON}
          >
            {updateButtonLabel(updateStatus)}
          </button>
        </Row>
        <p className="text-[12px] leading-[1.6] text-ink-3">
          更新包从 GitHub Releases 下载，不上传任何本地数据；下载完成后重启应用生效。
        </p>
      </Section>

      <Section section={SETTINGS_SECTIONS.about}>
        <Row label="版本">
          <span className="shrink-0 text-[12px] text-ink-2">剪贴板酱 v{APP_VERSION}</span>
        </Row>
        <Row label="开源许可" hint="MIT 许可，全文见仓库根目录 LICENSE">
          <span className="shrink-0 text-[12px] text-ink-3">MIT</span>
        </Row>
        <Row
          label="隐私说明"
          hint="历史保存在本机 %APPDATA%\Clipchan。链接联网预览默认关闭。各项联网条件见仓库 docs/privacy.md。"
        >
          <button
            type="button"
            onClick={onOpenDataFolder}
            className={ACTION_BUTTON}
          >
            <FolderOpen size={12} aria-hidden />
            打开数据目录
          </button>
        </Row>
        <Row label="问题反馈" hint="遇到问题请在 GitHub 仓库提 issue，附上数据目录里 logs 文件夹下的日志。" />
      </Section>
    </SettingsLayout>
  );
}
