import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Kind, KindFilter } from '../types';
import { badgeOf, emptyHintOf, filterKindOf } from './badges';

/**
 * 徽章与空状态文案的单测（Task 7 硬要求）。
 * 只测纯函数，不渲染组件——仓库里没有 jsdom / testing-library，
 * 组件行为改由 store 单测与人工验收覆盖。
 */

const ALL_KINDS: Kind[] = ['text', 'link', 'code', 'path', 'number', 'image', 'files'];
const ALL_FILTERS: KindFilter[] = ['all', 'text-group', 'image', 'files', 'link', 'code', 'favorite'];

describe('badgeOf 逐字对齐 spec §6.4', () => {
  it('七类徽章标明内容类型，文件与路径用不同文字区分', () => {
    expect(badgeOf('text').label).toBe('T');
    expect(badgeOf('link').label).toBe('Link');
    expect(badgeOf('code').label).toBe('</>');
    expect(badgeOf('path').label).toBe('T');
    expect(badgeOf('number').label).toBe('T');
    expect(badgeOf('image').label).toBe('Img');
    expect(badgeOf('files').label).toBe('File');
  });

  it('path 和 files 挂文件夹图标、number 挂数字图标，其余不挂图标', () => {
    expect(badgeOf('path').icon).toBe('folder');
    expect(badgeOf('files').icon).toBe('folder');
    expect(badgeOf('number').icon).toBe('hash');
    expect(badgeOf('text').icon).toBeNull();
    expect(badgeOf('link').icon).toBeNull();
    expect(badgeOf('code').icon).toBeNull();
    expect(badgeOf('image').icon).toBeNull();
  });

  it.each(ALL_KINDS)('%s 保留原徽章底色，文件沿用路径底色', (kind) => {
    const background = kind === 'files' ? 'path' : kind;
    expect(badgeOf(kind).className.split(' ')).toContain('bg-badge-' + background);
  });

  it('path / number 归入文本页（filterKind === text-group）', () => {
    expect(filterKindOf('path')).toBe('text-group');
    expect(filterKindOf('number')).toBe('text-group');
    expect(filterKindOf('text')).toBe('text');
    expect(filterKindOf('image')).toBe('image');
    expect(filterKindOf('link')).toBe('link');
    expect(filterKindOf('code')).toBe('code');
    expect(filterKindOf('files')).toBe('files');
  });
});

describe('emptyHintOf 七组文案互不相同', () => {
  it('文件空态区分尚未复制与查询无结果', () => {
    expect(emptyHintOf('files')).toBe('还没有文件记录，复制一个文件试试');
    expect(emptyHintOf('files', '  ')).toBe(emptyHintOf('files'));
    expect(emptyHintOf('files', '  合同  ')).toBe('没有找到匹配「合同」的文件');
  });

  it('无搜索词时 7 个分组各一句，且互不相同', () => {
    const hints = ALL_FILTERS.map((kind) => emptyHintOf(kind));
    hints.forEach((hint) => expect(hint.length).toBeGreaterThan(0));
    expect(new Set(hints).size).toBe(ALL_FILTERS.length);
  });

  it('有搜索词时 7 个分组各一句，且互不相同', () => {
    const hints = ALL_FILTERS.map((kind) => emptyHintOf(kind, '会议纪要'));
    hints.forEach((hint) => expect(hint).toContain('会议纪要'));
    expect(new Set(hints).size).toBe(ALL_FILTERS.length);
  });

  it('同一分组下有无搜索词的文案也不相同（共 14 句互不相同）', () => {
    const all = [
      ...ALL_FILTERS.map((kind) => emptyHintOf(kind)),
      ...ALL_FILTERS.map((kind) => emptyHintOf(kind, '会议纪要')),
    ];
    expect(new Set(all).size).toBe(ALL_FILTERS.length * 2);
  });

  it('搜索词只有空白时按无搜索词处理', () => {
    expect(emptyHintOf('all', '   ')).toBe(emptyHintOf('all'));
  });

  it('未知分组回退到全部页的文案', () => {
    expect(emptyHintOf('unknown' as KindFilter)).toBe(emptyHintOf('all'));
  });
});

// 直接读取发给渲染进程的 CSS。深色两块比对所有声明，包括阴影、透明色等非 hex 值。
const css = readFileSync(new URL('../theme/tokens.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

function tokensIn(selector: RegExp): Record<string, string> {
  const block = css.match(selector)?.[1];
  if (!block) throw new Error('未找到主题声明 ' + selector);
  return Object.fromEntries(
    Array.from(block.matchAll(/--cc-([\w-]+)\s*:\s*([^;]+);/g), ([, key, value]) => [key, value!.trim()]),
  );
}

const light = tokensIn(/:root\s*\{([^}]+)\}/);
const dark = tokensIn(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/);
const auto = tokensIn(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\[data-theme="auto"\]\s*\{([^}]+)\}/);
const highlights = Array.from(css.matchAll(/\.cc-hljs[^{]+\{[^}]*?color:\s*var\(--cc-([\w-]+)\)/g));

function luminance(hex: string | undefined): number {
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) throw new Error('缺少实色令牌或色值格式错误 ' + hex);
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

it('跟随系统的深色主题与手动深色主题令牌完全一致', () => {
  expect(auto).toEqual(dark);
});

describe.each(Object.entries({ light, dark, auto }))('%s 主题实色对比度', (_, tokens) => {
  function check(foreground: string, background: string) {
    const a = luminance(tokens[foreground]);
    const b = luminance(tokens[background]);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, foreground + ' / ' + background).toBeGreaterThanOrEqual(4.5);
  }

  it.each(['surface', 'surface-2', 'primary-soft', 'accent-soft'])('%s 上正文、辅助信息、警示与代码均达标', (bg) => {
    for (const fg of ['text', 'text-2', 'text-3', 'primary', 'danger']) check(fg, bg);
    expect(highlights.length).toBeGreaterThan(0);
    for (const match of highlights) check(match[1]!, bg);
  });

  it('旧警示框在 accent-soft 上使用可读的前景色', () => {
    const fg = css.match(/\.bg-accent-soft\.text-accent\s*\{\s*color:\s*var\(--cc-([\w-]+)\)/)?.[1];
    check(fg ?? 'accent', 'accent-soft');
  });

  it('主按钮及危险实底上的文字均达标', () => {
    check('on-primary', 'primary');
    check('on-accent', 'accent');
  });

  it.each(ALL_KINDS)('%s 徽章实际使用的前景与底色达标', (kind) => {
    const { className } = badgeOf(kind);
    const fg = className.match(/\btext-([\w-]+)/)?.[1];
    const bg = className.match(/\bbg-(badge-[\w-]+)/)?.[1];
    expect(fg).toBeDefined();
    expect(bg).toBeDefined();
    check(fg!.replace(/^ink/, 'text'), bg + '-bg');
  });
});
