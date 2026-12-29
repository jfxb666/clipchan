import {
  Bookmark,
  Code2,
  FileText,
  FolderTree,
  Image as ImageIcon,
  Layers,
  History, Moon, Sun, Palette, type LucideIcon,
  Link2,
  Settings,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { KindFilter, Settings as Preferences } from '../types';
import type { View } from '../state/store';
import { cn } from './util';

/** 侧栏导航项（spec §6.3）：数组里只有 6 个分类，底部设置按钮单独渲染。 */
export interface NavItem {
  key: KindFilter;
  label: string;
  icon: typeof Layers;
}

/** 保留历史版本导出的分类元数据。工作台将类型筛选移至搜索栏下方。 */
export const NAV_ITEMS: NavItem[] = [
  { key: 'all', label: '全部', icon: Layers },
  { key: 'text-group', label: '文本', icon: FileText },
  { key: 'image', label: '图片', icon: ImageIcon },
  { key: 'link', label: '链接', icon: Link2 },
  { key: 'code', label: '代码', icon: Code2 },
  { key: 'favorite', label: '收藏', icon: Star },
];

interface SidebarProps {
  kind: KindFilter;
  view: View;
  onSelectKind: (kind: KindFilter) => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
  onOpenOptimize?: () => void;
  onOpenSnippets?: () => void;
  onOpenOrganize?: () => void;
  settings?: Preferences;
  onUpdate?: (patch: Partial<Preferences>) => void;
}

function Destination({ icon: Icon, label, active, onClick }: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onClick?: () => void;
}) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      title={label}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'flex h-[48px] w-[56px] shrink-0 flex-col items-center justify-center gap-[4px] rounded-button',
        active ? 'bg-primary-soft font-semibold text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
      )}
    >
      <Icon size={17} className={active ? 'text-primary' : undefined} aria-hidden />
      <span className="text-[11px] leading-none">{label}</span>
    </button>
  );
}

export function Sidebar({
  kind, view, onSelectKind, onOpenTrash, onOpenSettings, onOpenOptimize, onOpenSnippets,
  onOpenOrganize, settings, onUpdate,
}: SidebarProps) {
  const paper = settings?.themePreset === 'paper';
  const dark = settings?.theme === 'dark' || (settings?.theme === 'auto'
    && typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const favorite = view === 'list' && kind === 'favorite';
  const toggle = 'cc-control w-[56px] bg-surface-2 px-[4px] text-ink-2 hover:text-ink';
  return (
    <nav aria-label="工作区" className="cc-no-drag cc-scroll flex w-[72px] shrink-0 flex-col items-center gap-[2px] overflow-y-auto border-r border-line bg-surface py-tight">
      <Destination icon={History} label="历史" active={view === 'list' && !favorite} onClick={() => onSelectKind('all')} />
      <Destination icon={Star} label="收藏" active={favorite} onClick={() => onSelectKind('favorite')} />
      <Destination icon={Bookmark} label="片段" active={view === 'snippets'} onClick={onOpenSnippets} />
      <Destination icon={Sparkles} label="AI 工坊" active={view === 'optimize' || view === 'assist'} onClick={onOpenOptimize} />
      <div className="flex-1" />
      <Destination icon={FolderTree} label="整理" active={view === 'organize' || view === 'wordcloud'} onClick={onOpenOrganize} />
      <Destination icon={Trash2} label="回收站" active={view === 'trash'} onClick={onOpenTrash} />
      <Destination icon={Settings} label="设置" active={view === 'settings'} onClick={onOpenSettings} />
      {settings && onUpdate && (
        <div className="flex shrink-0 flex-col gap-[4px] border-t border-line pt-tight text-[11px]">
          <button
            type="button"
            title={dark ? '切换到浅色' : '切换到深色'}
            className={toggle}
            onClick={() => onUpdate({ theme: dark ? 'light' : 'dark' })}
          >
            {dark ? <Sun size={13} aria-hidden /> : <Moon size={13} aria-hidden />}
            {dark ? '浅色' : '深色'}
          </button>
          <button
            type="button"
            title={paper ? '切换到 Slate 现代冷灰' : '切换到 Paper 温润纸感'}
            className={toggle}
            onClick={() => onUpdate({ themePreset: paper ? 'slate' : 'paper' })}
          >
            <Palette size={12} aria-hidden />{paper ? 'Slate' : 'Paper'}
          </button>
        </div>
      )}
    </nav>
  );
}
