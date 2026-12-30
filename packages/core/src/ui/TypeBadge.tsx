import { Code2, Files, Folder, Hash, ImageIcon, Link2, Type, type LucideIcon } from 'lucide-react';
import type { Kind } from '../types';
import { badgeOf, type BadgeIcon } from './badges';
import { cn } from './util';

const ICONS: Record<BadgeIcon, LucideIcon> = {
  type: Type,
  link: Link2,
  code: Code2,
  folder: Folder,
  hash: Hash,
  image: ImageIcon,
  files: Files,
};

/** 七类徽章共用固定宽度，正文和缩略图从同一列开始。 */
export function TypeBadge({ kind, className }: { kind: Kind; className?: string }) {
  const badge = badgeOf(kind);
  const Icon = ICONS[badge.icon];
  return (
    <span
      role="img"
      aria-label={badge.label}
      title={badge.label}
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px]',
        badge.className,
        className,
      )}
    >
      <Icon size={16} aria-hidden />
    </span>
  );
}
