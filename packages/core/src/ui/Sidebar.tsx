import {
  Bookmark,
  Code2,
  Files,
  FileText,
  FolderTree,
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
import type { KindFilter } from '../types';
import type { View } from '../state/store';
import { QUICK_FILTER_KINDS, activeQuickKind, quickFilterOptions, type FilterChip } from './organizeView';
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

const COMPACT_NAV_ITEMS = NAV_ITEMS
  .filter(({ key }) => key === 'all' || key === 'favorite')
  .map((item) => item.key === 'all' ? { ...item, label: '历史' } : item);

function NavButton({
  icon: Icon,
  label,
  title = label,
  active,
  onClick,
}: {
  icon: NavItem['icon'];
  label: string;
  title?: string;
  active: boolean;
  onClick?: () => void;
}) {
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
      <span className="text-[12px] leading-none">{label}</span>
    </button>
  );
}

/** 64px 图标导航。 */
export function Sidebar({
  kind,
  view,
  compactNav = false,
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
  onSelectKind: (kind: KindFilter) => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
  onOpenOptimize?: () => void;
  onOpenSnippets?: () => void;
  onOpenOrganize?: () => void;
}) {
  const navItems = compactNav ? COMPACT_NAV_ITEMS : NAV_ITEMS;
  const activeKind = compactNav && kind !== 'favorite' ? 'all' : activeQuickKind(kind);
  const optimizeButton = (
    <NavButton icon={Sparkles} label="优化" title="提示词优化" active={view === 'optimize'} onClick={onOpenOptimize} />
  );

  return (
    <nav
      aria-label="主导航"
      className="cc-no-drag flex min-h-0 w-16 shrink-0 flex-col items-center gap-[2px] border-r border-line bg-surface pb-snug pt-tight"
    >
      <div className="cc-scroll flex min-h-0 w-full flex-1 scroll-py-micro flex-col items-center gap-[2px] overflow-y-auto p-micro">
        {navItems.map((nav) => (
          <NavButton
            key={nav.key}
            icon={nav.icon}
            label={nav.label}
            active={view === 'list' && activeKind === nav.key}
            onClick={() => onSelectKind(nav.key)}
          />
        ))}
        {!compactNav ? optimizeButton : null}
        <NavButton icon={Bookmark} label="片段" title="片段库" active={view === 'snippets'} onClick={onOpenSnippets} />
        <NavButton icon={FolderTree} label="整理" title="智能整理" active={view === 'organize'} onClick={onOpenOrganize} />
        {compactNav ? optimizeButton : null}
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
    <div className="cc-no-drag mx-base flex min-w-0 shrink-0 items-center gap-tight whitespace-nowrap rounded-button bg-surface px-micro text-[12px]">
      <div role="group" aria-label="记录类型" className="flex shrink-0 items-center gap-micro">
        {quickFilterOptions(kind).map(({ key, label, active }) => (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onKind(key)}
            className={cn(
              'h-[26px] shrink-0 rounded-button border px-tight transition-colors',
              active
                ? 'border-primary bg-primary-soft font-medium text-ink'
                : 'border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {/* 24px 点击区加 6px 滚动条，长标签和深层文件夹不挤走右侧清除按钮。 */}
      <div className="cc-scroll flex h-[30px] min-w-0 flex-1 items-center gap-micro overflow-x-auto overflow-y-hidden px-micro [&::-webkit-scrollbar-thumb]:border [&::-webkit-scrollbar]:h-[6px]">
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
              className="flex h-[24px] shrink-0 items-center gap-micro rounded-button border border-line bg-surface-2 px-tight text-ink-2 hover:border-primary hover:text-ink focus-visible:outline-offset-[-2px]"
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
        className="h-[26px] shrink-0 rounded-button px-tight text-primary enabled:hover:bg-surface-2 disabled:cursor-not-allowed disabled:text-ink-3"
      >
        清除条件
      </button>
    </div>
  );
}
