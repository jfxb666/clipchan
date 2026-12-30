import { ClipCard } from './ClipCard';
import type { ListBodyProps } from './listBody';
import { groupByDay, type TimelineGroup } from './timeline';

/** 时间轴和来源分组只在分组规则、卡片是否重复标注来源上不同。 */
export function GroupedClipList({
  groups,
  showSource,
  selectedIds,
  ...cardProps
}: Omit<ListBodyProps, 'items'> & { groups: TimelineGroup[]; showSource: boolean }) {
  return (
    <div className="flex flex-col gap-[10px]">
      {groups.map((group) => (
        <section key={group.key} className="min-w-0">
          <h3
            className="sticky top-0 z-[1] flex h-8 items-center gap-tight rounded-[10px] bg-bg px-tight text-[12px] font-semibold text-ink-2 backdrop-blur-md"
            style={{ backgroundColor: 'color-mix(in srgb, var(--cc-bg) 86%, transparent)' }}
          >
            <span className="truncate" title={group.label}>{group.label}</span>
            <span className="shrink-0 rounded-full bg-surface-2 px-tight text-[11px] font-medium leading-[18px] tabular-nums text-ink-3">
              {group.items.length} 条
            </span>
            <span aria-hidden className="h-px flex-1 bg-line" />
          </h3>
          <div className="flex flex-col gap-[10px] pt-tight">
            {group.items.map((item) => (
              <ClipCard
                key={item.id}
                item={item}
                showSource={showSource}
                selected={selectedIds.includes(item.id)}
                {...cardProps}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function TimelineList({ items, ...props }: ListBodyProps) {
  return <GroupedClipList groups={groupByDay(items)} showSource {...props} />;
}
