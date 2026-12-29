import type { HighlightSegment } from './highlight';

export interface PaletteAction {
  id: string;
  label: string;
  subtitle?: string;
  category: string;
  shortcut?: string;
  keywords?: readonly string[] | string;
  disabled?: boolean;
  danger?: boolean;
}

function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase();
}

function queryWords(query: string): string[] {
  return fold(query).trim().split(/\s+/).filter(Boolean);
}

const graphemes = new Intl.Segmenter('zh', { granularity: 'grapheme' });

/** 较小的分值更优。优先连续命中，只有连续匹配失败才按字符顺序查找。 */
function match(field: string, word: string, hits?: Set<number>): number {
  const at = field.indexOf(word);
  if (at >= 0) {
    if (hits) for (let i = at; i < at + word.length; i++) hits.add(i);
    if (field === word) return 0;
    return at === 0 ? 1 : 2;
  }
  const positions: number[] = [];
  let cursor = 0;
  for (const char of word) {
    const index = field.indexOf(char, cursor);
    if (index === -1) return Infinity;
    if (hits) positions.push(index);
    cursor = index + char.length;
  }
  for (const index of positions) hits?.add(index);
  return 3;
}

/** 空白分词取交集，每个词可在不同字段命中。同分时保留宿主的顺序。 */
export function filterPaletteActions(actions: readonly PaletteAction[], query: string): PaletteAction[] {
  const words = queryWords(query);
  if (!words.length) return [...actions];
  return actions.map((action) => {
    const keywords = typeof action.keywords === 'string' ? [action.keywords] : action.keywords ?? [];
    const fields = [action.label, action.category, action.shortcut ?? '', action.subtitle ?? '', ...keywords].map(fold);
    let score = 0;
    for (const word of words) {
      let best = Infinity;
      fields.forEach((field, i) => {
        best = Math.min(best, match(field, word) * 2 + (i === 0 ? 0 : 1));
      });
      score += best;
      if (!Number.isFinite(score)) break;
    }
    return { action, score };
  }).filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => a.score - b.score)
    .map(({ action }) => action);
}

/** 命中位置按折叠后的偏移计算，但始终输出原始字符，交给 React 转义。 */
export function highlightPaletteLabel(label: string, query: string): HighlightSegment[] {
  const hits = new Set<number>();
  const normalized = fold(label);
  for (const word of queryWords(query)) match(normalized, word, hits);
  if (!hits.size) return label ? [{ text: label, hit: false }] : [];
  const result: HighlightSegment[] = [];
  let offset = 0;
  // 组合附标经 NFKC 可能收缩为一个码点，以完整字素映射回原始标签。
  for (const { segment: char } of graphemes.segment(label)) {
    const end = offset + fold(char).length;
    let hit = false;
    for (; offset < end; offset++) hit ||= hits.has(offset);
    const last = result.at(-1);
    if (last && last.hit === hit) last.text += char;
    else result.push({ text: char, hit });
  }
  return result;
}

/** 分类按首个命中出现的次序排列，导航与屏幕上的选项顺序共享这份结果。 */
export function groupPaletteActions(actions: readonly PaletteAction[]) {
  const groups = new Map<string, PaletteAction[]>();
  for (const action of actions) {
    const group = groups.get(action.category);
    if (group) group.push(action);
    else groups.set(action.category, [action]);
  }
  return Array.from(groups, ([category, entries]) => ({ category, entries }));
}

/** -1 表示没有活动项。首次向上从末尾开始，首次向下从首项开始。 */
export function nextActiveIndex(current: number, delta: number, total: number): number {
  if (!Number.isInteger(total) || total <= 0) return -1;
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  if (!Number.isInteger(current) || current < 0 || current >= total) {
    if (!step) return -1;
    current = step > 0 ? -1 : 0;
  }
  return ((current + step) % total + total) % total;
}

export function paletteSelection(actions: readonly PaletteAction[], activeId: string | null, delta = 0) {
  const enabled = actions.filter((action) => !action.disabled);
  const index = enabled.findIndex((action) => action.id === activeId);
  const current = index === -1 && !delta ? 0 : index;
  return enabled[nextActiveIndex(current, delta, enabled.length)] ?? null;
}

export function paletteKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}) {
  if (event.isComposing || event.keyCode === 229) return 'none';
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') return 'close';
  switch (event.key) {
    case 'Escape': return 'close';
    case 'ArrowUp': return 'previous';
    case 'ArrowDown': return 'next';
    case 'Enter': return 'execute';
    case 'Tab': return 'cycleFocus';
    default: return 'none';
  }
}

export function shortcutKeys(shortcut?: string): string[] {
  return shortcut?.trim().split(/\s*\+(?!$)\s*/).filter(Boolean) ?? [];
}
