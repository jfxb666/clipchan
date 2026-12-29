import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Kind, KindFilter } from '../types';
import { badgeOf, emptyHintOf, filterKindOf } from './badges';
import { TypeBadge } from './TypeBadge';

const ALL_KINDS: Kind[] = ['text', 'link', 'code', 'path', 'number', 'image'];
const KINDS: Kind[] = [...ALL_KINDS, 'files'];
const ALL_FILTERS: KindFilter[] = ['all', 'text-group', 'image', 'link', 'code', 'favorite'];

describe('badgeOf 逐字对齐 spec §6.4', () => {
  it('六类徽章字面量分别是 T / Link / </> / T / T / Img', () => {
    expect(badgeOf('text').label).toBe('T');
    expect(badgeOf('link').label).toBe('Link');
    expect(badgeOf('code').label).toBe('</>');
    expect(badgeOf('path').label).toBe('T');
    expect(badgeOf('number').label).toBe('T');
    expect(badgeOf('image').label).toBe('Img');
  });

  it('path 挂路径图标、number 挂数字图标，其余不挂图标', () => {
    expect(badgeOf('path').icon).toBe('folder');
    expect(badgeOf('number').icon).toBe('hash');
    expect(badgeOf('text').icon).toBeNull();
    expect(badgeOf('link').icon).toBeNull();
    expect(badgeOf('code').icon).toBeNull();
    expect(badgeOf('image').icon).toBeNull();
  });

  it('六类都有底色与前景色类名，且互不重复', () => {
    const classes = ALL_KINDS.map((kind) => badgeOf(kind).className);
    classes.forEach((cls) => expect(cls.length).toBeGreaterThan(0));
    expect(new Set(classes).size).toBe(6);
  });

  it('path / number 归入文本页（filterKind === text-group）', () => {
    expect(filterKindOf('path')).toBe('text-group');
    expect(filterKindOf('number')).toBe('text-group');
    expect(filterKindOf('text')).toBe('text');
    expect(filterKindOf('image')).toBe('image');
    expect(filterKindOf('link')).toBe('link');
    expect(filterKindOf('code')).toBe('code');
  });
});

describe('emptyHintOf 六条文案互不相同', () => {
  it('无搜索词时 6 个分组各一句，且互不相同', () => {
    const hints = ALL_FILTERS.map((kind) => emptyHintOf(kind));
    hints.forEach((hint) => expect(hint.length).toBeGreaterThan(0));
    expect(new Set(hints).size).toBe(6);
  });

  it('有搜索词时 6 个分组各一句，且互不相同', () => {
    const hints = ALL_FILTERS.map((kind) => emptyHintOf(kind, '会议纪要'));
    hints.forEach((hint) => expect(hint).toContain('会议纪要'));
    expect(new Set(hints).size).toBe(6);
  });

  it('同一分组下有无搜索词的文案也不相同（共 12 句互不相同）', () => {
    const all = [
      ...ALL_FILTERS.map((kind) => emptyHintOf(kind)),
      ...ALL_FILTERS.map((kind) => emptyHintOf(kind, '会议纪要')),
    ];
    expect(new Set(all).size).toBe(12);
  });

  it('搜索词只有空白时按无搜索词处理', () => {
    expect(emptyHintOf('all', '   ')).toBe(emptyHintOf('all'));
  });

  it('未知分组回退到全部页的文案', () => {
    expect(emptyHintOf('unknown' as KindFilter)).toBe(emptyHintOf('all'));
  });
});

describe('七类微胶囊', () => {
  it('文件保留原始描述与独立分组，路径和文件使用不同底色', () => {
    expect(badgeOf('files')).toMatchObject({ label: 'File', icon: 'folder' });
    expect(filterKindOf('files')).toBe('files');
    expect(emptyHintOf('files')).toContain('文件');
    expect(emptyHintOf('files', '清单')).toContain('清单');
    expect(new Set(KINDS.map((kind) => badgeOf(kind).className)).size).toBe(7);
  });

  it.each(KINDS)('%s 有独立底色、可访问名称和一枚装饰图标', (kind) => {
    const html = renderToStaticMarkup(<TypeBadge kind={kind} className="custom" />);
    expect(html).toContain('bg-badge-' + kind);
    expect(html).toContain('custom');
    expect(html).toMatch(/role="img" aria-label="[^"]+"/);
    expect(html.match(/<svg /g)).toHaveLength(1);
    expect(html).toContain('aria-hidden="true"');
  });
});

const css = readFileSync(new URL('../theme/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// 仅匹配包含一层普通选择器的系统深色媒体块，避免把移到媒体查询外的 auto 误判为通过。
const darkQuery = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g;
const systemDark = css.match(darkQuery)?.join('\n') ?? '';
const explicit = css.replace(darkQuery, '');

function declarations(selector: string, source = explicit): Record<string, string> {
  const block = source.split(selector + ' {')[1]?.split('}')[0];
  if (!block) throw new Error('缺少主题 ' + selector);
  const values: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--cc-([\w-]+)\s*:\s*([^;]+);/g)) {
    if (!name || !value || Object.hasOwn(values, name)) throw new Error('无效或重复的主题声明 ' + name);
    values[name] = value.trim();
  }
  return values;
}

/** sRGB 线性化后按相对亮度计算。这里的文本组合均为不透明色。 */
function contrast(colors: Record<string, string>, fg: string, bg: string) {
  const luminance = (key: string) => {
    const value = colors[key] ?? '';
    const alias = value.match(/^var\(--cc-(.+)\)$/)?.[1];
    const hex = alias ? colors[alias] : value;
    if (!hex || !/^#[\da-f]{6}$/i.test(hex)) throw new Error('缺少实色 ' + key);
    const channel = (i: number) => {
      const x = parseInt(hex.slice(i, i + 2), 16) / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  };
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe('深色主题一致性', () => {
  it.each([':root', ':root[data-preset="paper"]'])('%s 自动深色与显式深色完整一致', (root) => {
    const dark = declarations(root + '[data-theme="dark"]');
    const auto = root + '[data-theme="auto"]';
    expect(explicit).not.toContain(auto);
    expect(declarations(auto, systemDark)).toStrictEqual(dark);
    expect(Object.keys(dark).sort()).toEqual(Object.keys(declarations(':root[data-preset="paper"]')).sort());
  });
});

describe.each([
  ':root',
  ':root[data-theme="dark"]',
  ':root[data-preset="paper"]',
  ':root[data-preset="paper"][data-theme="dark"]',
])('WCAG AA %s', (root) => {
  const colors = declarations(root);

  it.each(['surface', 'bg'])('%s 上三级文字的未舍入对比度均至少为 4.5', (bg) => {
    for (const fg of ['text', 'text-2', 'text-3']) {
      expect(contrast(colors, fg, bg), fg + ' / ' + bg).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('卡片弱提示至少为 4.6，次级面正文和语义文字至少为 4.5', () => {
    expect(contrast(colors, 'text-3', 'surface')).toBeGreaterThanOrEqual(4.6);
    for (const fg of ['text', 'text-2']) {
      expect(contrast(colors, fg, 'surface-2'), fg).toBeGreaterThanOrEqual(4.5);
    }
    if (root === ':root') expect(contrast(colors, 'text-3', 'surface-2')).toBeGreaterThanOrEqual(4.5);
    for (const bg of ['surface', 'surface-2', 'bg']) {
      for (const fg of ['primary', 'danger-ink', 'accent-ink', 'warm-ink', 'pink']) {
        expect(contrast(colors, fg, bg), fg + ' / ' + bg).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('主按钮和强调按钮的文字与对应实心底色均至少为 4.5', () => {
    expect(contrast(colors, 'on-primary', 'primary')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors, 'on-accent', 'accent-fill')).toBeGreaterThanOrEqual(4.5);
  });

  it('七种徽章的文字与对应底色均至少为 4.5', () => {
    for (const kind of KINDS) {
      const ink = badgeOf(kind).className.split(' ').find((name) => name.startsWith('text-'))!;
      const fg = ink.slice('text-'.length).replace(/^ink/, 'text');
      expect(contrast(colors, fg, 'badge-' + kind + '-bg'), kind).toBeGreaterThanOrEqual(4.5);
    }
  });
});
