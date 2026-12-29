import { CodeXml, Files, Folder, Hash, Image, Link2, Text, type LucideIcon } from 'lucide-react';
import type { Kind } from '../types';
import { badgeOf } from './badges';
import { cn } from './util';

const visuals: Record<Kind, [LucideIcon, string]> = {
  text: [Text, '文本'],
  link: [Link2, '链接'],
  code: [CodeXml, '代码'],
  image: [Image, '图片'],
  path: [Folder, '路径'],
  number: [Hash, '数字'],
  files: [Files, '文件'],
};

export function TypeBadge({ kind, className }: { kind: Kind; className?: string }) {
  const badge = badgeOf(kind);
  const [Icon, name] = visuals[kind];
  return (
    <span
      className={cn(
        'inline-flex h-[20px] shrink-0 items-center justify-center gap-[3px] rounded-full px-[6px] text-[11px] font-semibold leading-none',
        badge.className,
        className,
      )}
      title={name}
      role="img"
      aria-label={name}
    >
      <Icon size={12} strokeWidth={2} aria-hidden />
      <span>{badge.label}</span>
    </span>
  );
}
