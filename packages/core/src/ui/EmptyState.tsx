import { motion } from 'framer-motion';
import type { KindFilter } from '../types';
import { APP_ICON_URL } from './assets';
import { emptyHintOf } from './badges';
import { firstRunTips } from './firstRun';
import { enterMotion, useRespectReducedMotion } from './motion';

/**
 * 空状态（spec §6.1 / §6.3）：用应用图标本身 96px 降饱和（saturate(.35) opacity(.7)）
 * 放在圆角底衬上，不画线稿插画。
 *
 * 首次使用由调用方通过 showFirstRun 指定。筛空时优先显示清除入口。
 */
export function EmptyState({
  kind = 'all',
  q = '',
  className,
  showFirstRun = false,
  hasOrgFilter = false,
  onClearFilters,
}: {
  kind?: KindFilter;
  q?: string;
  className?: string;
  /** 为真时在文案下方补三条上手提示（仅在「全部」页且一条记录都没有时由调用方置真）。 */
  showFirstRun?: boolean;
  hasOrgFilter?: boolean;
  onClearFilters?: () => void;
}) {
  // P3 动效层（f 项）：空状态首次挂载 fade + 上移 8px（150ms）。动机：空状态替换骨架 /
  //   列表出现，是一次状态过渡，轻轻「落座」比硬切温和；只进不出（卸载不退场）。
  //   reduced-motion 时 enterMotion 退化为直接落位。
  const reduced = useRespectReducedMotion();
  const filtered = hasOrgFilter || kind !== 'all' || q.trim() !== '';
  // 未接入清除入口的旧调用保留分类专属提示。组织筛空时必须说明筛选条件。
  const showFilterHint = hasOrgFilter || (filtered && onClearFilters !== undefined);
  return (
    <motion.div
      className={
        'flex h-full flex-col items-center justify-center gap-base px-comfortable text-center ' +
        (className ?? '')
      }
      {...enterMotion(reduced)}
    >
      <div className="flex h-[128px] w-[128px] items-center justify-center rounded-card bg-surface-2">
        <img
          src={APP_ICON_URL}
          alt="剪贴板酱"
          width={96}
          height={96}
          className="h-24 w-24 object-contain"
          style={{ filter: 'saturate(.35) opacity(.7)' }}
        />
      </div>
      <p className="max-w-[360px] text-[13px] leading-[1.7] text-ink-2">
        {showFilterHint ? '当前筛选条件下没有匹配记录' : emptyHintOf(kind, q)}
      </p>
      {filtered && onClearFilters ? (
        <button
          type="button"
          onClick={onClearFilters}
          className="cc-no-drag min-h-[32px] rounded-button border border-primary bg-primary-soft px-snug text-[12px] text-ink hover:bg-surface"
        >
          清除条件
        </button>
      ) : null}
      {showFirstRun && !filtered ? (
        // 左侧一条竖线做归组：三条提示是并列的，用圆点会跟侧栏的图标抢注意力。
        <ul className="mt-tight flex max-w-[360px] flex-col gap-snug border-l border-line pl-base text-left">
          {firstRunTips().map((tip) => (
            <li key={tip.text}>
              <p className="text-[12px] leading-[1.6] text-ink-2">{tip.text}</p>
              <p className="text-[11px] leading-[1.6] text-ink-3">{tip.hint}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </motion.div>
  );
}
