import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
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
import { autoStartClick, autoStartSettle, initialAutoStartToggle } from './autoStartToggle';
import { HotkeyRecorder } from './HotkeyRecorder';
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
 * 设置页（spec §6.7）：快捷键 / 外观 / 历史 / 小组件 / 数据 五个分区。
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
export const APP_VERSION = '2.0.0';

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'auto', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

interface SectionProps {
  title: string;
  keywords?: string;
  children: ReactNode;
}

/** 只索引设置名称、说明和预设选项，绝不检索输入框值或编辑草稿。 */
function sectionIndex({ title, keywords, children }: SectionProps) {
  const labels = [title, keywords];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ label: string; hint?: string; children?: ReactNode }>(child) || child.type !== Row) return;
    labels.push(child.props.label, child.props.hint);
    Children.forEach(child.props.children, (control) => {
      if (isValidElement<{ options: { label: string }[] }>(control) && control.type === Segmented) {
        labels.push(...control.props.options.map((option) => option.label));
      }
    });
  });
  return labels.join(' ').toLowerCase();
}

/** 隐藏而不卸载分区，搜索时保留正在编辑的草稿。 */
function SettingsResults({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  const results = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const sections = Children.toArray(children).map((child) => {
    const index = isValidElement<SectionProps>(child) ? sectionIndex(child.props) : '';
    return { child, matches: terms.every((term) => index.includes(term)) };
  });
  const count = sections.filter((section) => section.matches).length;
  useEffect(() => {
    if (results.current) results.current.scrollTop = 0;
  }, [query]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-tight border-b border-line bg-surface px-base py-tight">
        <label className="flex min-w-0 flex-1 items-center gap-tight rounded-input border border-line-strong px-tight focus-within:border-primary">
          <Search size={14} className="text-ink-2" aria-hidden />
          <input
            data-settings-search=""
            ref={input}
            value={query}
            placeholder="搜索设置项、快捷键或选项"
            aria-label="搜索设置项"
            onChange={(event) => setQuery(event.target.value)}
            className="h-[34px] min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
          />
          <kbd className="cc-keycap">Ctrl+F</kbd>
        </label>
        {query && (
          <button type="button" aria-label="清空设置搜索" className="cc-control bg-surface-2 text-ink" onClick={() => {
            setQuery('');
            input.current?.focus();
          }}>
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      <div ref={results} className="cc-scroll min-h-0 flex-1 overflow-y-auto pb-base">
        {query && <p role="status" className="px-comfortable pt-tight text-[12px] text-ink-2">
          {count ? '找到 ' + count + ' 个相关分区' : '没有匹配的设置项，请尝试其他关键词'}
        </p>}
        {sections.map(({ child, matches }, index) => <div key={index} hidden={!matches}>{child}</div>)}
      </div>
    </div>
  );
}

function Section({ title, children }: SectionProps) {
  return (
    <section className="border-b border-line px-comfortable py-base">
      <h3 className="mb-snug text-[12px] font-semibold text-ink">{title}</h3>
      <div className="flex flex-col gap-snug">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-snug">
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-ink">{label}</p>
        {hint ? <p className="mt-[2px] text-[11px] leading-[1.6] text-ink-3">{hint}</p> : null}
      </div>
      {children}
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
  return (
    <div className="flex shrink-0 items-center gap-[2px] rounded-button border border-line bg-surface-2 p-[2px]">
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-[9px] px-snug py-[3px] text-[11px] transition-colors',
            option.value === value
              ? 'bg-surface text-ink shadow-card'
              : 'text-ink-2 hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      onClick={() => onChange(!on)}
      // ★ 状态补齐（P2）：悬停/按压沿用主按钮的 opacity 语言（hover:opacity-90 同款），
      //   transition-colors → transition 才能把透明度也过渡进去；键盘焦点环走
      //   tokens.css 的全局 :focus-visible（rounded-full 上 outline 会自动跟圆角）。
      className={cn(
        'relative h-[20px] w-[36px] shrink-0 rounded-full transition active:opacity-80',
        on ? 'bg-primary hover:opacity-90' : 'bg-line-strong hover:opacity-80',
      )}
    >
      <span
        className={cn(
          'absolute top-[2px] h-4 w-4 rounded-full bg-on-primary transition-all',
          on ? 'left-[18px]' : 'left-[2px]',
        )}
      />
    </button>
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
const CUSTOM_GHOST_BUTTON_CLASS =
  'shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60';
/* 实心按钮的按压态：hover:opacity-90 之上再压一档（与 AiProviderForm 的主按钮同语言）。 */
const CUSTOM_PRIMARY_BUTTON_CLASS =
  'shrink-0 rounded-button bg-primary px-snug py-[4px] text-[11px] text-on-primary hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-60';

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

      {error !== null ? <p className="text-[11px] leading-[1.6] text-danger">{error}</p> : null}

      <div className="flex items-center gap-snug">
        <button type="button" className={CUSTOM_PRIMARY_BUTTON_CLASS} disabled={saving} onClick={() => void submit()}>
          {saving ? '保存中…' : '保存'}
        </button>
        <button type="button" className={CUSTOM_GHOST_BUTTON_CLASS} onClick={onCancel}>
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
  onUpdate: (patch: Partial<Settings>) => void;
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
    <SettingsResults>
      <Section title="快捷键">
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
          <HotkeyRecorder
            label="唤起面板"
            value={settings.hotkeyActivate}
            defaultValue={DEFAULT_SETTINGS.hotkeyActivate}
            onChange={(v) => onUpdate({ hotkeyActivate: v === '' ? DEFAULT_SETTINGS.hotkeyActivate : v })}
          />
        </Row>
        <Row label="切换小组件" hint={hotkeys.widget ? '已生效' : '注册失败'}>
          <HotkeyRecorder
            label="切换小组件"
            value={settings.hotkeyWidget}
            defaultValue={DEFAULT_SETTINGS.hotkeyWidget}
            onChange={(v) => onUpdate({ hotkeyWidget: v === '' ? DEFAULT_SETTINGS.hotkeyWidget : v })}
          />
        </Row>
        <Row label="截图标注" hint={hotkeys.capture ? '已生效' : '注册失败'}>
          <HotkeyRecorder
            label="截图标注"
            value={settings.hotkeyCapture}
            defaultValue={DEFAULT_SETTINGS.hotkeyCapture}
            onChange={(v) => onUpdate({ hotkeyCapture: v === '' ? DEFAULT_SETTINGS.hotkeyCapture : v })}
          />
        </Row>
        <Row label="拼接选中项" hint="按住 Ctrl 或 Shift 多选几条后按下">
          <kbd className="rounded-input border border-line bg-surface-2 px-snug py-[3px] font-mono text-[11px] text-ink-2">
            Ctrl+M
          </kbd>
        </Row>
        <Row
          label="Enter 自动粘贴"
          hint="关闭后回车或双击仅复制。目标窗口以管理员权限运行时，请手动按 Ctrl+V 粘贴。"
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

      <Section title="外观">
        <Row label="主题">
          <Segmented
            value={settings.theme}
            options={THEME_OPTIONS}
            onChange={(theme) => onUpdate({ theme })}
          />
        </Row>
        <Row label="主题风格">
          <Segmented
            value={settings.themePreset ?? 'slate'}
            options={[
              { value: 'slate' as const, label: 'Slate 现代冷灰' },
              { value: 'paper' as const, label: 'Paper 温润纸感' },
            ]}
            onChange={(themePreset) => onUpdate({ themePreset })}
          />
        </Row>
        <Row label="列表密度">
          <Segmented
            value={settings.uiDensity ?? 'compact'}
            options={[
              { value: 'compact' as const, label: '紧凑' },
              { value: 'comfortable' as const, label: '舒适' },
            ]}
            onChange={(uiDensity) => onUpdate({ uiDensity })}
          />
        </Row>
        <Row label="默认开启右侧预览栏" hint="列表按空格可切换预览，窄窗口下自动收起。">
          <Toggle label="默认开启右侧预览栏" on={settings.inspectorOpen !== false} onChange={(inspectorOpen) => onUpdate({ inspectorOpen })} />
        </Row>
        <Row
          label="毛玻璃"
          hint={
            capabilities.frostedGlass
              ? '已启用：窗口使用系统真毛玻璃'
              : 'Win10 的系统模糊会铺满整个矩形、裁不出圆角（四边会发白），因此改为真圆角 + 88% 半透明'
          }
        >
          <span className={cn('text-[11px]', capabilities.frostedGlass ? 'text-primary' : 'text-ink-3')}>
            {capabilities.frostedGlass ? '已启用' : '半透明'}
          </span>
        </Row>
      </Section>

      <Section title="历史">
        <Row
          label="条数上限"
          hint={'当前上限 ' + settings.historyLimit + ' 条，超出后最旧的未收藏记录会被清理'}
        >
          <div className="flex shrink-0 items-center gap-tight">
            <input
              type="range"
              min={HISTORY_SLIDER_MIN}
              max={HISTORY_SLIDER_MAX}
              step={HISTORY_SLIDER_STEP}
              value={historyValue}
              onChange={(event) => onUpdate({ historyLimit: Number(event.target.value) })}
              className="w-[150px] accent-primary"
            />
            <input
              type="number"
              min={HISTORY_SLIDER_MIN}
              max={HISTORY_INPUT_MAX}
              value={settings.historyLimit}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (!Number.isFinite(next)) return;
                onUpdate({ historyLimit: Math.min(HISTORY_INPUT_MAX, Math.max(HISTORY_SLIDER_MIN, Math.round(next))) });
              }}
              className="w-[70px] rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[12px] text-ink outline-none focus:border-primary"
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

      <Section title="小组件">
        <Row label="小组件宽度" hint={settings.widgetSize + ' px（240–400）'}>
          <input
            type="range"
            min={WIDGET_SIZE_MIN}
            max={WIDGET_SIZE_MAX}
            step={1}
            value={settings.widgetSize}
            onChange={(event) => onUpdate({ widgetSize: Number(event.target.value) })}
            className="w-[150px] accent-primary"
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
            className="rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
          >
            {mode === 'widget' ? '切回主面板' : '切换到小组件'}
          </button>
        </Row>
      </Section>

      <Section title="链接隐私" keywords="URL 预览 联网 标题">
        <Row label="允许为新复制公网链接联网抓取标题" hint="默认关闭。开启后会访问链接所在网站以获取标题和图标，本地网址解析始终可用。">
          <Toggle
            label="允许为新复制公网链接联网抓取标题"
            on={settings.urlPreviewEnabled === true}
            onChange={(urlPreviewEnabled) => onUpdate({ urlPreviewEnabled })}
          />
        </Row>
      </Section>

      <Section title="排除的应用" keywords="隐私 来源 过滤 白名单">
        <Row
          label="不记录这些来源"
          hint="填 exe 文件名（也可以直接粘完整路径），来自它们的复制不会被记录"
        >
          <input
            value={excludeDraft}
            onChange={(event) => setExcludeDraft(event.target.value)}
            onKeyDown={(event) => {
              // 回车即添加：这类「输入 + 加一条」的框，用户按回车的概率远高于点按钮。
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                addExclude();
              }
            }}
            placeholder="例如 chrome.exe"
            className="w-[180px] shrink-0 rounded-input border border-line bg-surface px-tight py-[4px] text-[12px] text-ink outline-none focus:border-primary"
          />
          <button
            type="button"
            disabled={excludeDraft.trim() === '' || settings.excludeApps.length >= EXCLUDE_APPS_MAX}
            onClick={addExclude}
            className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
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
              <span className="text-[11px] text-ink-3">常用：</span>
              {pending.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => onUpdate({ excludeApps: addExcludeApp(settings.excludeApps, name) })}
                  className="rounded-full border border-line px-snug py-[2px] text-[11px] text-ink-2 hover:bg-surface-2 hover:text-ink"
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
                <span className="min-w-0 flex-1 truncate text-[11px] text-ink">{name}</span>
                <button
                  type="button"
                  title={'不再排除 ' + name}
                  onClick={() => onUpdate({ excludeApps: removeExcludeApp(settings.excludeApps, name) })}
                  className="shrink-0 rounded-full p-[2px] text-ink-3 transition-colors hover:text-accent"
                >
                  <X size={11} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <p className="text-[11px] leading-[1.6] text-ink-3">{excludeAppsHint(settings.excludeApps)}</p>
      </Section>

      <Section title="AI 模型" keywords="添加 编辑 测试 协议">
        {aiProviders.length === 0 ? (
          <p className="text-[11px] leading-[1.6] text-ink-3">
            还没有配置模型。添加一个之后，就能在优化提示词时用它改写内容。
          </p>
        ) : null}

        {aiProviders.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-snug rounded-card border border-line bg-surface-2 px-snug py-tight"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-ink">{p.name}</p>
              <p className="truncate text-[11px] text-ink-3">
                {protocolLabel(p.protocol)} · {p.model}
              </p>
              {aiTestText[p.id] ? (
                <p className="mt-[2px] text-[11px] leading-[1.6] text-ink-3">{aiTestText[p.id]}</p>
              ) : null}
            </div>
            <button
              type="button"
              disabled={aiTesting === p.id}
              onClick={() => void testProvider(p.id)}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {aiTesting === p.id ? '测试中…' : '测试'}
            </button>
            <button
              type="button"
              onClick={() => setAiEditing(p.id)}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => void removeProvider(p.id)}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-danger hover:bg-surface-2"
            >
              删除
            </button>
          </div>
        ))}

        {aiEditing === 'new' || aiEditingProvider ? (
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
        ) : (
          <Row label="添加模型" hint="支持 OpenAI 兼容 / Anthropic / Gemini 三种协议">
            <button
              type="button"
              onClick={() => setAiEditing('new')}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
            >
              添加模型
            </button>
          </Row>
        )}
      </Section>

      <Section title="AI 自定义动作">
        {aiCustomActions.length === 0 ? (
          <p className="text-[11px] leading-[1.6] text-ink-3">
            还没有自定义动作。把常用的提示词固化下来，AI 助手面板上就会多一个专属按钮。
          </p>
        ) : null}

        {aiCustomActions.map((custom) => (
          <div
            key={custom.id}
            className="flex items-center gap-snug rounded-card border border-line bg-surface-2 px-snug py-tight"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-ink">{custom.name}</p>
              <p className="truncate text-[11px] text-ink-3">{customPromptSummary(custom.prompt)}</p>
            </div>
            <button
              type="button"
              onClick={() => setCustomEditing(custom.id)}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
            >
              编辑
            </button>
            <button
              type="button"
              onClick={() => void removeCustomAction(custom.id)}
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-danger hover:bg-surface-2"
            >
              删除
            </button>
          </div>
        ))}

        {customEditing === 'new' || customEditingAction ? (
          <CustomActionForm
            {...(customEditingAction ? { action: customEditingAction } : {})}
            onSave={async (input) => {
              await onCustomActionSave(input);
              setCustomEditing(null);
            }}
            onCancel={() => setCustomEditing(null)}
          />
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
              className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              添加
            </button>
          </Row>
        )}
      </Section>

      <Section title="文字识别" keywords="OCR 下载">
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
            className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {ocrProgress?.phase === 'download' ? '下载中…' : '下载语言包'}
          </button>
        </Row>
        {ocrProgress !== null ? (
          <p className="text-[11px] leading-[1.6] text-ink-3">{ocrProgressText(ocrProgress)}</p>
        ) : null}
      </Section>

      <Section title="拼接">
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
              placeholder="自定义"
              onChange={(event) => onUpdate({ mergeSeparator: event.target.value.slice(0, 8) })}
              className="w-[70px] shrink-0 rounded-input border border-line bg-surface px-tight py-[4px] text-[12px] text-ink outline-none focus:border-primary"
            />
          </div>
        </Row>
      </Section>

      <Section title="数据" keywords="幽灵模式 暂停监听 导入备份包">
        <Row label="清空未收藏" hint="保留已收藏的记录">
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
              'shrink-0 rounded-button border px-snug py-[4px] text-[11px]',
              pendingClear === 'unpinned'
                ? 'border-accent bg-accent text-on-accent'
                : 'border-line text-ink-2 hover:bg-surface-2',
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
              'shrink-0 rounded-button border px-snug py-[4px] text-[11px]',
              pendingClear === 'all'
                ? 'border-accent bg-accent text-on-accent'
                : 'border-line text-ink-2 hover:bg-surface-2',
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
          <div className="flex shrink-0 items-center gap-[2px] rounded-button border border-line bg-surface-2 p-[2px]">
            {TRASH_LIMIT_OPTIONS.map((limit) => (
              <button
                key={limit}
                type="button"
                onClick={() => onUpdate({ trashLimit: limit })}
                className={cn(
                  'rounded-[9px] px-snug py-[3px] text-[11px] transition-colors',
                  settings.trashLimit === limit
                    ? 'bg-surface text-ink shadow-card'
                    : 'text-ink-2 hover:text-ink',
                )}
              >
                {limit}
              </button>
            ))}
          </div>
          <input
            type="number"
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
            className="w-[70px] shrink-0 rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[12px] text-ink outline-none focus:border-primary"
          />
        </Row>

        <div className="rounded-card border border-line bg-surface-2 px-snug py-tight">
          <div className="flex items-center gap-tight">
            <Ghost size={14} className="text-accent" aria-hidden />
            <span className="text-[12px] text-ink">幽灵模式</span>
            <div className="flex-1" />
            {ghost.active ? (
              <span className="text-[11px] text-accent">
                剩余 {formatRemaining(ghost.remainingMs)}
                {ghost.until ? '（到 ' + formatClock(ghost.until) + '）' : ''}
              </span>
            ) : (
              <span className="text-[11px] text-ink-3">未启用</span>
            )}
            <button
              type="button"
              onClick={() => onGhost(0)}
              disabled={!ghost.active}
              // ★ 禁用态收口到全局 disabled: 习惯用法（cursor-not-allowed + opacity-60），
              //   不再各写一套条件类；悬停底色用 bg-surface——本卡是 bg-surface-2，
              //   hover:bg-surface-2 会跟卡片底融在一起（等于没有悬停反馈）。
              className="rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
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
                className="rounded-button border border-line bg-surface px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
              >
                {minutes} 分钟
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={GHOST_MAX_MINUTES}
              value={customMinutes}
              onChange={(event) => setCustomMinutes(event.target.value)}
              className="w-[64px] rounded-input border border-line bg-surface px-tight py-[4px] text-right text-[11px] text-ink outline-none focus:border-primary"
            />
            <button
              type="button"
              disabled={!customValid}
              onClick={() => onGhost(custom)}
              // ★ hover:bg-surface-2 在 bg-surface-2 卡上是隐形悬停（底色相同），
              //   与同卡的「关闭」按钮统一为 hover:bg-surface；禁用态同上收口。
              className="rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface disabled:cursor-not-allowed disabled:opacity-60"
            >
              自定义开启
            </button>
          </div>
          <p className="mt-tight text-[11px] leading-[1.7] text-accent">
            幽灵模式会彻底停止剪贴板监听：期间复制的内容不会记录，结束后也不会补录；重启后不保留。
          </p>
        </div>

        <Row label="导出备份" hint="把全部记录与图片打包成 zip，存到数据目录">
          <div className="flex shrink-0 items-center gap-[4px]">
            <button
              type="button"
              onClick={onExportAll}
              className="flex shrink-0 items-center gap-[4px] rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
            >
              <Download size={12} aria-hidden />
              导出为 zip
            </button>
            {/* 导入是加法：重复 id / 哈希一律跳过，不会覆盖现有数据，所以不做二次确认。 */}
            <button
              type="button"
              onClick={onImportAll}
              className="flex shrink-0 items-center gap-[4px] rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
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
              className="flex shrink-0 items-center gap-[4px] rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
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
            className="flex shrink-0 items-center gap-[4px] rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
          >
            <FolderOpen size={12} aria-hidden />
            打开文件夹
          </button>
        </Row>
      </Section>

      <Section title="版本与更新">
        <Row label="自动更新" hint={updateStatusText(updateStatus, APP_VERSION)}>
          <button
            type="button"
            onClick={updateStatus?.state === 'downloaded' ? onApplyUpdate : onCheckUpdate}
            disabled={!canClickUpdate(updateStatus)}
            // 禁用态收口到全局 disabled: 习惯用法（与自定义动作「添加」等按钮一致）。
            className="shrink-0 rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {updateButtonLabel(updateStatus)}
          </button>
        </Row>
        <p className="text-[11px] leading-[1.6] text-ink-3">
          更新包从 GitHub Releases 下载，不上传任何本地数据；下载完成后重启应用生效。
        </p>
      </Section>

      <Section title="关于">
        <Row label="版本">
          <span className="shrink-0 text-[11px] text-ink-2">剪贴板酱 v{APP_VERSION}</span>
        </Row>
        <Row label="开源许可" hint="MIT 许可，全文见仓库根目录 LICENSE">
          <span className="shrink-0 text-[11px] text-ink-3">MIT</span>
        </Row>
        <Row
          label="隐私说明"
          hint="数据只在本机 %APPDATA%\Clipchan，没有账号也没有遥测；全部联网行为见仓库 docs/privacy.md。"
        >
          <button
            type="button"
            onClick={onOpenDataFolder}
            className="flex shrink-0 items-center gap-[4px] rounded-button border border-line px-snug py-[4px] text-[11px] text-ink-2 hover:bg-surface-2"
          >
            <FolderOpen size={12} aria-hidden />
            打开数据目录
          </button>
        </Row>
        <Row label="问题反馈" hint="遇到问题请在 GitHub 仓库提 issue，附上数据目录里 logs 文件夹下的日志。" />
      </Section>
    </SettingsResults>
  );
}
