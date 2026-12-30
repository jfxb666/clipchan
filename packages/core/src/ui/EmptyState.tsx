import { motion } from 'framer-motion';
import type { KindFilter } from '../types';
import { APP_ICON_URL } from './assets';
import { emptyHintOf } from './badges';
import { firstRunTips } from './firstRun';
import { enterMotion, useRespectReducedMotion } from './motion';
import { cn } from './util';

/**
 * 空状态（spec §6.1 / §6.3）：将降饱和的 96px 应用图标放在圆角底衬上。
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
      className={cn(
        'flex min-h-full flex-col items-center justify-center gap-base px-comfortable py-snug text-center',
        className,
      )}
      {...enterMotion(reduced)}
    >
      <div className="rounded-[26px] border border-line bg-gradient-to-b from-surface to-surface-2 p-tight shadow-card">
        <img
          src={APP_ICON_URL}
          alt="剪贴板酱"
          width={96}
          height={96}
          draggable={false}
          className="h-24 w-24 rounded-[19px] object-contain opacity-75 saturate-[0.55]"
        />
      </div>
      <h2 className="max-w-[360px] text-[14px] font-semibold leading-relaxed text-ink [overflow-wrap:anywhere]">
        {showFilterHint ? '当前筛选条件下没有匹配记录' : emptyHintOf(kind, q)}
      </h2>
      {filtered && onClearFilters ? (
        <button
          type="button"
          onClick={onClearFilters}
          className="cc-no-drag min-h-[34px] rounded-button bg-primary px-base text-[13px] font-medium text-on-primary shadow-card hover:shadow-panel motion-safe:transition-shadow"
        >
          清除条件
        </button>
      ) : null}
      {showFirstRun && !filtered ? (
        <ul className="flex max-w-[400px] flex-col gap-tight border-t border-line pt-snug text-left">
          {firstRunTips().map((tip) => (
            <li key={tip.text}>
              <p className="text-[12px] font-semibold leading-[1.6] text-ink">{tip.text}</p>
              <p className="text-[11px] leading-[1.6] text-ink-2">{tip.hint}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </motion.div>
  );
}
