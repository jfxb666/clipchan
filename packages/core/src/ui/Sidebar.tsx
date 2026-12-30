import { motion } from 'framer-motion';
import {
  Bookmark,
  Code2,
  Files,
  FileText,
  FolderTree,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Settings,
  Sparkles,
  Star,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import type { KindFilter, ThemeMode } from '../types';
import type { View } from '../state/store';
import { APP_ICON_URL } from './assets';
import { useRespectReducedMotion } from './motion';
import {
  QUICK_FILTER_KINDS,
  activeCompactKind,
  activeQuickKind,
  quickFilterOptions,
  type FilterChip,
} from './organizeView';
import { cn } from './util';

/** 独立视图（片段、整理、回收站等）不参与分类筛选。 */
export interface NavItem {
  key: KindFilter;
  label: string;
  icon: typeof Layers;
}

const NAV_ICONS = {
  all: Layers,
  favorite: Star,
  'text-group': FileText,
  link: Link2,
  code: Code2,
  image: ImageIcon,
  files: Files,
};

export const NAV_ITEMS: NavItem[] = QUICK_FILTER_KINDS.map(({ key, label }) => ({
  key, label, icon: NAV_ICONS[key],
}));

const THEME_MODES = [
  { mode: 'light', label: '浅色' },
  { mode: 'dark', label: '深色' },
  { mode: 'auto', label: '自动' },
] as const satisfies readonly { mode: ThemeMode; label: string }[];

/** 只让底托滑到新的按钮下方，文字和焦点留在原位。减弱动效时跳过布局动画。 */
function SelectionPill({ layoutId }: {
  layoutId: 'cc-cplus-nav-pill' | 'cc-cplus-theme-pill' | 'cc-cplus-filter-pill';
}) {
  const reduced = useRespectReducedMotion();
  const className = cn(
    'pointer-events-none absolute inset-0 -z-10 rounded-[inherit]',
    layoutId === 'cc-cplus-nav-pill'
      ? 'bg-primary-soft [box-shadow:var(--cc-edge,inset_0_1px_0_var(--cc-surface)),0_1px_2px_var(--cc-border)]'
      : 'bg-surface shadow-card',
  );
  if (reduced) return <span aria-hidden className={className} />;
  return (
    <motion.span
      aria-hidden
      className={className}
      layoutId={layoutId}
      initial={false}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
    />
  );
}

const segmentClass =
  'isolate flex rounded-full bg-surface-2 p-[3px] shadow-[inset_0_1px_2px_var(--cc-border)]';
const optionClass =
  'relative rounded-full font-medium text-ink-2 hover:text-ink focus-visible:outline-offset-[-2px] aria-pressed:font-semibold aria-pressed:text-ink motion-safe:transition-colors';

interface NavButtonProps {
  icon: NavItem['icon'];
  label: string;
  title?: string;
  active: boolean;
  onClick?: () => void;
}

function RailButton({ icon: Icon, label, title = label, active, onClick }: NavButtonProps) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      title={title}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'relative flex h-[36px] w-full items-center gap-[10px] rounded-button px-snug text-[13px] motion-safe:transition-colors',
        active ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:bg-surface hover:text-ink',
      )}
    >
      {active ? <SelectionPill layoutId="cc-cplus-nav-pill" /> : null}
      <Icon size={16} strokeWidth={1.8} className={active || Icon === Sparkles ? 'text-primary' : undefined} aria-hidden />
      {label}
    </button>
  );
}

/** 矮窗只保留弹性留白，避免枝叶缩成一小截。 */
function RailSprig() {
  return (
    <div aria-hidden className="pointer-events-none relative min-h-0 flex-1">
      <svg
        aria-hidden
        viewBox="0 0 116 112"
        preserveAspectRatio="xMinYMax meet"
        className="absolute -left-snug bottom-0 h-[112px] max-h-full w-[116px] text-primary opacity-[0.18] [@media(max-height:540px)]:hidden"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M-3 109C25 103 43 84 55 63S77 33 88 23M34 89Q25 73 26 55M47 76Q65 76 79 66M60 55Q53 39 56 25" />
        <path d="M28 70C12 64 11 49 15 37Q31 47 28 70ZM54 39Q39 26 49 10C57 18 60 28 54 39Z" />
        <path d="M76 35Q78 13 106 7Q100 27 76 35ZM69 44Q89 33 103 46Q85 55 69 44Z" />
        <path d="M68 72Q81 53 104 59Q95 74 68 72ZM36 88Q60 82 70 99Q48 101 36 88Z" />
      </svg>
    </div>
  );
}

function NavButton({ icon: Icon, label, title = label, active, onClick }: NavButtonProps) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      title={title}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'flex h-[52px] min-h-[42px] w-full max-w-[52px] flex-col items-center justify-center gap-[3px] rounded-button transition-colors',
        active ? 'bg-primary-soft text-primary' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      <Icon size={17} aria-hidden />
      <span className={cn('leading-none', label.length > 4 ? 'text-[10px]' : 'text-[12px]')}>{label}</span>
    </button>
  );
}

/** 主列表使用带文字的宽侧栏，未开启 compactNav 的调用保留 64px 图标导航。 */
export function Sidebar({
  kind,
  view,
  compactNav = false,
  themeMode,
  onThemeChange,
  onSelectKind,
  onOpenTrash,
  onOpenSettings,
  onOpenOptimize,
  onOpenSnippets,
  onOpenOrganize,
}: {
  kind: KindFilter;
  view: View;
  /** 与 QuickFilterBar 同用时，分类只保留历史与收藏两个跨页入口。 */
  compactNav?: boolean;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onSelectKind: (kind: KindFilter) => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
  onOpenOptimize?: () => void;
  onOpenSnippets?: () => void;
  onOpenOrganize?: () => void;
}) {
  if (compactNav) {
    const active = view === 'list' ? activeCompactKind(kind) : undefined;
    return (
      <nav
        aria-label="主导航"
        className="cc-no-drag cc-scroll relative isolate flex min-h-0 w-[158px] shrink-0 flex-col overflow-y-auto border-r border-line bg-[var(--cc-rail,var(--cc-surface-2))] px-snug pb-snug pt-base backdrop-blur-xl"
        style={{ backgroundColor: 'color-mix(in srgb, var(--cc-rail, var(--cc-surface-2)) 96%, transparent)' }}
      >
        <div className="mb-base flex shrink-0 items-center gap-[9px] px-micro">
          <div
            className="shrink-0 overflow-hidden rounded-[11px]"
            style={{ border: '1px solid var(--cc-icon-ring, var(--cc-border))' }}
          >
            <img
              src={APP_ICON_URL}
              alt=""
              width={32}
              height={32}
              draggable={false}
              style={{ filter: 'var(--cc-icon-filter, none)' }}
            />
          </div>
          <span className="text-[14px] font-semibold tracking-[0.02em] text-ink">剪贴板酱</span>
        </div>
        <div className="flex shrink-0 flex-col gap-micro">
          <RailButton icon={History} label="全部历史" active={active === 'all'} onClick={() => onSelectKind('all')} />
          <RailButton icon={Star} label="收藏" active={active === 'favorite'} onClick={() => onSelectKind('favorite')} />
          <RailButton icon={Bookmark} label="片段库" active={view === 'snippets'} onClick={onOpenSnippets} />
          <RailButton icon={FolderTree} label="整理" title="智能整理" active={view === 'organize'} onClick={onOpenOrganize} />
        </div>
        <RailSprig />
        {themeMode && onThemeChange ? (
          <div role="group" aria-label="主题" className={cn(segmentClass, 'my-base shrink-0 text-[12px]')}>
            {THEME_MODES.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                aria-pressed={themeMode === mode}
                title={mode === 'auto' ? '跟随系统' : label}
                onClick={() => onThemeChange(mode)}
                className={cn(optionClass, 'h-[26px] flex-1')}
              >
                {themeMode === mode ? <SelectionPill layoutId="cc-cplus-theme-pill" /> : null}
                {label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex shrink-0 flex-col gap-micro border-t border-line pt-snug">
          <RailButton icon={Sparkles} label="提示词优化" active={view === 'optimize'} onClick={onOpenOptimize} />
          <RailButton icon={Trash2} label="回收站" active={view === 'trash'} onClick={onOpenTrash} />
          <RailButton icon={Settings} label="设置" active={view === 'settings'} onClick={onOpenSettings} />
        </div>
      </nav>
    );
  }

  const activeKind = activeQuickKind(kind);
  return (
    <nav
      aria-label="主导航"
      className="cc-no-drag flex min-h-0 w-16 shrink-0 flex-col items-center gap-[2px] border-r border-line bg-surface pb-snug pt-tight"
    >
      <div className="cc-scroll flex min-h-0 w-full flex-1 scroll-py-micro flex-col items-center gap-[2px] overflow-y-auto p-micro">
        {NAV_ITEMS.map((nav) => (
          <NavButton
            key={nav.key}
            icon={nav.icon}
            label={nav.label}
            active={view === 'list' && activeKind === nav.key}
            onClick={() => onSelectKind(nav.key)}
          />
        ))}
        <NavButton icon={Sparkles} label="提示词优化" active={view === 'optimize'} onClick={onOpenOptimize} />
        <NavButton icon={Bookmark} label="片段" title="片段库" active={view === 'snippets'} onClick={onOpenSnippets} />
        <NavButton icon={FolderTree} label="整理" title="智能整理" active={view === 'organize'} onClick={onOpenOrganize} />
      </div>
      <NavButton icon={Trash2} label="回收站" active={view === 'trash'} onClick={onOpenTrash} />
      <NavButton icon={Settings} label="设置" active={view === 'settings'} onClick={onOpenSettings} />
    </nav>
  );
}

/** 只用于主列表。选择「全部」只撤销类型，清除条件才同时撤销搜索和组织筛选。 */
export function QuickFilterBar({
  kind,
  chips,
  canClear,
  onKind,
  onRemove,
  onClear,
}: {
  kind: KindFilter;
  chips: readonly FilterChip[];
  canClear: boolean;
  onKind: (kind: KindFilter) => void;
  onRemove: (chip: FilterChip) => void;
  onClear: () => void;
}) {
  return (
    <div className="cc-no-drag mx-base flex min-w-0 shrink-0 items-center gap-tight whitespace-nowrap text-[12px] max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto]">
      <div
        role="group"
        aria-label="记录类型"
        className={cn(segmentClass, 'min-w-0 overflow-x-auto [scrollbar-width:none]')}
      >
        {quickFilterOptions(kind).map(({ key, label, active }) => (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onKind(key)}
            className={cn(optionClass, 'h-[28px] w-[clamp(42px,6vw,56px)] shrink-0 max-sm:grow')}
          >
            {active ? <SelectionPill layoutId="cc-cplus-filter-pill" /> : null}
            {label}
          </button>
        ))}
      </div>
      {/* 条件独立滚动，窄窗口时换到下一行，清除按钮始终留在类型栏右侧。 */}
      <div className="cc-scroll flex h-[34px] min-w-0 flex-1 items-center gap-micro overflow-x-auto overflow-y-hidden empty:hidden max-sm:col-span-2 max-sm:row-start-2 [&::-webkit-scrollbar-thumb]:border [&::-webkit-scrollbar]:h-[6px]">
        {chips.map((chip) => {
          const name = (chip.kind === 'tag' ? '移除标签「' : '移除文件夹筛选「') + chip.label + '」';
          const Icon = chip.kind === 'tag' ? Tags : FolderTree;
          return (
            <button
              key={chip.kind + ':' + chip.value}
              type="button"
              title={name}
              aria-label={name}
              onClick={() => onRemove(chip)}
              className="flex h-[24px] shrink-0 items-center gap-micro rounded-full border border-line bg-surface px-tight text-ink-2 hover:border-primary hover:text-ink focus-visible:outline-offset-[-2px] motion-safe:transition-colors"
            >
              <Icon size={12} aria-hidden />
              <span className="max-w-[140px] truncate">{chip.label}</span>
              <X size={12} aria-hidden />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        disabled={!canClear}
        onClick={onClear}
        className="ml-auto h-[28px] shrink-0 rounded-full px-tight font-medium text-primary enabled:bg-surface enabled:hover:bg-primary-soft disabled:cursor-not-allowed disabled:text-ink-3 motion-safe:transition-colors"
      >
        清除条件
      </button>
    </div>
  );
}
