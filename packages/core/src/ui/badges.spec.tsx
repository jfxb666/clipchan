import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Kind, KindFilter } from '../types';
import { badgeOf, emptyHintOf, filterKindOf } from './badges';
import { TypeBadge } from './TypeBadge';

const BADGE_CASES = [
  ['text', '文本', 'type'],
  ['link', '链接', 'link'],
  ['code', '代码', 'code'],
  ['path', '路径', 'folder'],
  ['number', '数字', 'hash'],
  ['image', '图片', 'image'],
  ['files', '文件', 'files'],
] as const;
const ALL_KINDS: Kind[] = BADGE_CASES.map(([kind]) => kind);
const ALL_FILTERS: KindFilter[] = ['all', 'text-group', 'image', 'files', 'link', 'code', 'favorite'];

describe('类型徽章', () => {
  it.each(BADGE_CASES)('%s 固定尺寸，只显示图标，保留中文类别名', (kind, label, icon) => {
    expect(badgeOf(kind)).toMatchObject({ label, icon });
    const html = renderToStaticMarkup(<TypeBadge kind={kind} />);
    const classes = html.match(/class="([^"]+)"/)?.[1]?.split(' ');
    expect(classes).toEqual(expect.arrayContaining(['h-7', 'w-7', 'shrink-0']));
    expect(html).toContain('role="img"');
    expect(html).toContain(`aria-label="${label}"`);
    expect(html).toContain(`title="${label}"`);
    expect(html).toMatch(/<svg [^>]*aria-hidden="true"/);
    expect(html.replace(/<[^>]+>/g, '')).toBe('');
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
    Array.from(block.matchAll(/(?:--cc-)?([\w-]+)\s*:\s*([^;]+);/g), ([, key, value]) => [key, value!.trim()]),
  );
}

const light = tokensIn(/:root\s*\{([^}]+)\}/);
const dark = tokensIn(/:root\[data-theme="dark"\]\s*\{([^}]+)\}/);
const auto = tokensIn(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\[data-theme="auto"\]\s*\{([^}]+)\}/);

// 读取桌面端实际使用的工具类映射，避免把 text-ink、pending-soft 等名称手工翻译一遍。
const { colors, textColor }: Record<'colors' | 'textColor', Record<string, string>> =
  createRequire(import.meta.url)('../../../desktop/tailwind.config.js').theme.extend;

function tokenName(value: string | undefined): string {
  const name = value?.trim().match(/^var\(--cc-([\w-]+)\)$/)?.[1];
  if (!name) throw new Error('缺少主题变量引用 ' + value);
  return name;
}

function ink(name: string): string {
  return tokenName(textColor[name] ?? colors[name]);
}

// 逐条读取语法高亮，直接写死色值或丢失行号颜色也应报错。
const highlights = new Set(Array.from(css.matchAll(/\.cc-hljs[^{]*\{([^}]+)\}/g), ([, rule]) =>
  tokenName(rule?.match(/\bcolor:\s*([^;]+)/)?.[1]),
));
const codeBackground = tokenName(css.match(/\.cc-code-frame\s*\{[^}]*background-color:\s*([^;]+)/)?.[1]);
const lineNumber = tokenName(css.match(/\.cc-code-frame [^{]*\.cc-line-number[^{]*\{[^}]*color:\s*([^;]+)/)?.[1]);
const keycap = css.match(/\.cc-keycap\s*\{([^}]+)\}/)?.[1];
const keycapBackground = tokenName(keycap?.match(/background-color:\s*([^;]+)/)?.[1]);
const keycapInk = tokenName(keycap?.match(/(?:^|;)\s*color:\s*([^;]+)/)?.[1]);

function luminance(hex: string | undefined): number {
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) throw new Error('缺少实色令牌或色值格式错误 ' + hex);
  const channel = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

// 取玻璃下方最暗或最亮的像素，覆盖半透明窗口和浮在图片上的提示。
function glassOver(rgba: string | undefined, backdrop: number): string {
  const parts = rgba?.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (!parts) throw new Error('缺少玻璃底色 ' + rgba);
  const alpha = Number(parts[4]);
  return '#' + parts.slice(1, 4).map((channel) =>
    Math.round(Number(channel) * alpha + backdrop * (1 - alpha)).toString(16).padStart(2, '0'),
  ).join('');
}

it('浅色与深色覆盖相同的主题项，系统深色与手动深色完全同步', () => {
  expect(light['color-scheme']).toBe('light');
  expect(dark['color-scheme']).toBe('dark');
  const themed = Object.keys(light).filter((key) => !/^(hud-|radius-|font\b)/.test(key));
  expect(Object.keys(dark).sort()).toEqual(themed.sort());
  expect(auto).toStrictEqual(dark);
});

it('头像在浅色保留原色，深色同步降低亮度和饱和度并切换描边', () => {
  expect(light['icon-filter']).toBe('none');
  expect(light['icon-ring']).toBe('rgba(60, 40, 20, 0.10)');
  expect(dark['icon-filter']).toBe('brightness(0.88) saturate(0.95)');
  expect(dark['icon-ring']).toBe('rgba(255, 240, 220, 0.12)');
});

it('侧栏和待确认工具类绑定正确，代码有关键字、函数、字符串和注释墨色', () => {
  expect(tokenName(colors.rail)).toBe('rail');
  expect(tokenName(colors['pending-soft'])).toBe('pending-bg');
  expect(ink('pending')).toBe('pending-fg');
  expect([...highlights]).toEqual(expect.arrayContaining(['code-keyword', 'code-function', 'code-string', 'text-3']));
});

describe.each(Object.entries({ light, dark, auto }))('%s 主题对比度', (theme, tokens) => {
  function check(foreground: string, background: string, color = tokens[background]) {
    const a = luminance(tokens[foreground]);
    const b = luminance(color);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, foreground + ' / ' + background).toBeGreaterThanOrEqual(4.5);
  }

  const backgrounds = ['rail', 'bg', 'surface', 'surface-2', 'primary-soft', 'accent-soft'];
  const inks = ['ink', 'ink-2', 'ink-3', 'primary', 'danger', 'accent', 'pending'].map(ink);
  it.each([...backgrounds.map((bg) => tokenName(colors[bg])), codeBackground])('%s 上各级文字、代码与行号均达标', (bg) => {
    for (const fg of new Set([...inks, ...highlights, lineNumber])) check(fg, bg);
  });

  it('待确认标签与提示文字达标', () => {
    for (const fg of ['pending', 'ink', 'ink-2', 'ink-3']) check(ink(fg), tokenName(colors['pending-soft']));
  });

  it('快捷键的实际键帽字色与底色达标', () => {
    check(keycapInk, keycapBackground);
  });

  it('半透明窗口在最不利的桌面底色上仍能读清正文、操作和警示', () => {
    const background = glassOver(tokens['glass-fallback'], theme === 'light' ? 0 : 255);
    for (const fg of inks) check(fg, 'glass-fallback', background);
  });

  it('玻璃提示压在最不利的背景上时，普通与警示文案均达标', () => {
    const glass = tokenName(colors.glass);
    const background = glassOver(tokens[glass], theme === 'light' ? 0 : 255);
    for (const fg of ['ink', 'danger']) check(ink(fg), glass, background);
  });

  it('旧警示框在 accent-soft 上使用可读的前景色', () => {
    const fg = css.match(/\.bg-accent-soft\.text-accent\s*\{\s*color:\s*var\(--cc-([\w-]+)\)/)?.[1];
    check(fg ?? 'accent', 'accent-soft');
  });

  it('主按钮及危险实底上的文字均达标', () => {
    check(ink('on-primary'), tokenName(colors.primary));
    check(ink('on-accent'), tokenName(colors.accent));
  });

  it.each(ALL_KINDS)('%s 徽章实际使用的前景与底色达标', (kind) => {
    const { className } = badgeOf(kind);
    const fg = className.match(/\btext-([\w-]+)/)?.[1];
    const bg = className.match(/\bbg-(badge-[\w-]+)/)?.[1];
    expect(fg).toBeDefined();
    expect(bg).toBeDefined();
    check(ink(fg!), tokenName(colors[bg!]));
  });
});
