import type { ListBodyProps } from './listBody';
import { groupBySource } from './sourceGroups';
import { GroupedClipList } from './TimelineList';

/** 来源名只在吸顶标题里显示，给卡片的时间和尺寸留出空间。 */
export function SourceGroupList({ items, ...props }: ListBodyProps) {
  return <GroupedClipList groups={groupBySource(items)} showSource={false} {...props} />;
}
