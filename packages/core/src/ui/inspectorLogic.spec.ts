import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { SmartMeta } from '../index';
import type { ClipItemDTO } from '../types';
import { HIGHLIGHT_MAX_CHARS } from './codeHighlight';
import { InspectorPane, type InspectorPaneProps } from './InspectorPane';
import {
  canUseTransform,
  inspectorContent,
  inspectorHighlight,
  inspectorImageSource,
  inspectorJsonLabel,
  inspectorKey,
  inspectorMetrics,
  inspectorSource,
  inspectorSwatch,
  inspectorTime,
  inspectorTimestampLabel,
  inspectorUrl,
  type InspectorSmartMeta,
} from './inspectorLogic';

const item: ClipItemDTO = {
  kind: 'text', id: 'example', preview: '摘要', createdAt: new Date(2026, 0, 5, 7, 4, 9).getTime(),
  source: 'capture', sourceApp: 'Editor.EXE', pinned: false,
};
const color = { hex: '#2563EB', rgbLabel: 'rgb(37, 99, 235)', hslLabel: 'hsl(221, 83%, 53%)' };
const preview = { id: 'trim', label: '去空白', ok: true, output: '转换后的内容' };

describe('检查器头部', () => {
  it('来源仅保留短名，兼容路径、大小写和合并记录', () => {
    expect(inspectorSource(item)).toBe('Editor');
    expect(inspectorSource({ ...item, sourceApp: '  Tools\\Note.exe  ' })).toBe('Note');
    expect(inspectorSource({ ...item, sourceApp: 'tools/name.exe.editor' })).toBe('name.exe.editor');
    expect(inspectorSource({ source: 'capture' })).toBe('剪贴板');
    expect(inspectorSource({ source: 'merge', sourceApp: '  ' })).toBe('合并记录');
  });

  it('本地时间精确到秒并补零，非法时间有回退', () => {
    expect(inspectorTime(item.createdAt)).toBe('2026-01-05 07:04:09');
    expect(inspectorTime(NaN)).toBe('时间未知');
    expect(inspectorTime(0)).not.toBe('时间未知');
  });

  it('优先使用已识别统计，回退统计不拆代理对，兼容不同换行符', () => {
    expect(inspectorMetrics(item, '文本', { chars: 128, lines: 4, words: 16 })).toBe('128 字 · 4 行');
    expect(inspectorMetrics(item, '甲📎\r\n乙\r丙\n')).toBe('8 字 · 4 行');
    expect(inspectorMetrics(item, '')).toBe('0 字 · 0 行');
  });

  it('图片与文件按实际类型呈现尺寸、数量与大小', () => {
    expect(inspectorMetrics({ kind: 'image', width: 120, height: 72, sizeLabel: '4 KB' }, ''))
      .toBe('120 × 72 · 4 KB');
    expect(inspectorMetrics({ kind: 'image' }, '')).toBe('图片');
    expect(inspectorMetrics({ kind: 'files', fileCount: 3 }, '')).toBe('3 个文件');
    expect(inspectorMetrics({ kind: 'files', sizeLabel: '2 MB' }, '')).toBe('文件 · 2 MB');
  });
});

describe('智能摘要与高亮', () => {
  it('接受长短 HEX，透明度限幅且不会二次叠加', () => {
    expect(inspectorSwatch(color)).toBe(color.hex);
    expect(inspectorSwatch({ ...color, hex: '#abc', alpha: 0.5 })).toBe('#aabbcc80');
    expect(inspectorSwatch({ ...color, hex: '#abc4', alpha: 0.9 })).toBe('#abc4');
    expect(inspectorSwatch({ ...color, hex: '#2468AB7A', alpha: 0 })).toBe('#2468AB7A');
    expect(inspectorSwatch({ ...color, alpha: -1 })).toBe(color.hex + '00');
    expect(inspectorSwatch({ ...color, alpha: 2 })).toBe(color.hex + 'ff');
  });

  it('拒绝畸形颜色和其他样式函数', () => {
    for (const hex of ['', 'blue', '#12345', 'var(--cc-bg)', 'url(example)']) {
      expect(inspectorSwatch({ ...color, hex })).toBeNull();
    }
  });

  it('逐项保留重名、空值、顺序与参数中的标点', () => {
    const url = inspectorUrl({
      protocol: 'https:', host: 'example.invalid', pathname: '/search',
      params: [['q', '第一项'], { key: 'q', value: '' }, ['query', 'a=b']],
    });
    expect(url.address).toBe('https://example.invalid/search');
    expect(url.params).toEqual([
      { key: 'q', value: '第一项' }, { key: 'q', value: '' }, { key: 'query', value: 'a=b' },
    ]);
    expect(inspectorUrl({ protocol: 'https', host: 'example.invalid', pathname: '/', params: [] }).params).toEqual([]);
  });

  it('JSON 区分对象字段和数组元素', () => {
    expect(inspectorJsonLabel({ rootType: 'object', itemCount: 0 })).toBe('对象 · 0 个字段');
    expect(inspectorJsonLabel({ rootType: 'array', itemCount: 3 })).toBe('数组 · 3 个元素');
  });

  it('秒与毫秒时间戳有明确单位', () => {
    expect(inspectorTimestampLabel('seconds')).toBe('时间戳 · 秒');
    expect(inspectorTimestampLabel('ms')).toBe('时间戳 · 毫秒');
  });

  it('大图失败回退缩略图，两张都失败时停止加载', () => {
    expect(inspectorImageSource('full', 'small', [])).toBe('full');
    expect(inspectorImageSource('full', 'small', ['full'])).toBe('small');
    expect(inspectorImageSource('full', 'small', ['full', 'small'])).toBeUndefined();
    expect(inspectorImageSource(undefined, 'small', [])).toBe('small');
  });

  it('仅高亮 JSON 和限长代码，交给高亮器转义原始标记', () => {
    expect(inspectorHighlight('code', 'const n = 42')).toContain('hljs-number');
    expect(inspectorHighlight('text', '{"n":2}', true)).toContain('hljs-attr');
    expect(inspectorHighlight('code', 'const x = "<b>内容</b>"')).not.toContain('<b>');
    expect(inspectorHighlight('text', 'const n = 42')).toBeNull();
    expect(inspectorHighlight('code', 'x'.repeat(HIGHLIGHT_MAX_CHARS + 1))).toBeNull();
    expect(inspectorHighlight('code', '')).toBeNull();
  });
});

describe('检查器状态与键盘', () => {
  it('加载态优先，文件和图片不能进入编辑态', () => {
    expect(inspectorContent('code', true, true)).toBe('loading');
    expect(inspectorContent('image', false, true)).toBe('image');
    expect(inspectorContent('files', false, true)).toBe('files');
    expect(inspectorContent('code', false, true)).toBe('editing');
    expect(inspectorContent('link', false, false)).toBe('text');
  });

  it('转换失败或无结果时不可执行结果操作', () => {
    expect(canUseTransform(preview)).toBe(true);
    expect(canUseTransform({ ...preview, ok: false })).toBe(false);
    expect(canUseTransform({ ...preview, output: '' })).toBe(false);
  });

  it('普通模式处理贴回、纯文本、贴图与关闭，按钮保留原生激活语义', () => {
    expect(inspectorKey({ key: 'Enter' }, 'pane', null)).toBe('paste');
    expect(inspectorKey({ key: 'Enter', ctrlKey: true, shiftKey: true }, 'pane', null)).toBe('plain');
    expect(inspectorKey({ key: 'T', ctrlKey: true }, 'pane', null)).toBe('pin');
    expect(inspectorKey({ key: ' ' }, 'pane', null)).toBe('close');
    expect(inspectorKey({ key: ' ' }, 'button', null)).toBe('none');
    expect(inspectorKey({ key: 'Enter' }, 'button', null)).toBe('none');
    expect(inspectorKey({ key: 'Enter', repeat: true }, 'pane', null)).toBe('none');
  });

  it('编辑时仅 Ctrl+Enter 直贴，空白草稿、输入法与换行均不触发', () => {
    const action = { key: 'Enter', ctrlKey: true };
    expect(inspectorKey(action, 'editor', '改写')).toBe('pasteEdited');
    expect(inspectorKey({ ...action, shiftKey: true }, 'editor', '改写')).toBe('none');
    expect(inspectorKey(action, 'editor', ' \r\n')).toBe('none');
    expect(inspectorKey({ ...action, isComposing: true }, 'editor', '改写')).toBe('none');
    expect(inspectorKey({ ...action, keyCode: 229 }, 'editor', '改写')).toBe('none');
    expect(inspectorKey({ key: 'Enter' }, 'editor', '改写')).toBe('none');
    expect(inspectorKey({ key: ' ' }, 'editor', '改写')).toBe('none');
    expect(inspectorKey({ key: 'Escape' }, 'editor', '')).toBe('cancel');
  });
});

describe('检查器静态渲染', () => {
  const render = (props: Partial<InspectorPaneProps>) => renderToStaticMarkup(createElement(InspectorPane, {
    item, fullText: '原始文本', onClose() {}, onPaste() {}, onCopy() {}, onPasteEdited() {},
    onPasteTransformed() {}, onSaveTransformed() {}, onClearTransformPreview() {}, ...props,
  }));

  it('公共 SmartMeta 类型可直接传给检查器，允许部分识别结果缺省', () => {
    expectTypeOf<SmartMeta>().toMatchTypeOf<InspectorSmartMeta>();
    expectTypeOf<SmartMeta>().toMatchTypeOf<NonNullable<InspectorPaneProps['smartMeta']>>();
  });

  it.each([
    {
      rootType: 'object', value: { title: '中文 Clip', note: 'Slate 示例' },
      jsonLabel: '对象 · 2 个字段', stats: { chars: 46, lines: 4, words: 8 },
      unit: 'seconds', ms: 1000, timeLabel: '时间戳 · 秒',
      iso: '1970-01-01T00:00:01.000Z', local: '1970-01-01 08:00:01',
    },
    {
      rootType: 'array', value: ['中文 Clip', 'Slate 示例'],
      jsonLabel: '数组 · 2 个元素', stats: { chars: 29, lines: 4, words: 6 },
      unit: 'ms', ms: 1234, timeLabel: '时间戳 · 毫秒',
      iso: '1970-01-01T00:00:01.234Z', local: '1970-01-01 08:00:01.234',
    },
  ] as const)('完整 SmartMeta 载荷可渲染 $rootType 和 $unit，保留所有识别字段', (sample) => {
    const fullText = JSON.stringify(sample.value, null, 2);
    const smartMeta = {
      color: {
        hex: '#2563EB', alpha: 0.5,
        rgbLabel: 'rgba(37, 99, 235, 0.5)', hslLabel: 'hsla(221, 83%, 53%, 0.5)',
      },
      json: { rootType: sample.rootType, itemCount: 2 },
      timestamp: { unit: sample.unit, ms: sample.ms, iso: sample.iso, local: sample.local },
      url: {
        protocol: 'https:', host: 'example.invalid', pathname: '/items',
        params: [{ key: 'tag', value: '中文' }, { key: 'tag', value: 'A&B' }, { key: 'page', value: '2' }],
      },
      base64: { decoded: '预览 <Clip>…' },
      stats: sample.stats,
    } satisfies Required<SmartMeta>;

    expect(inspectorSwatch(smartMeta.color)).toBe('#2563EB80');
    expect(inspectorJsonLabel(smartMeta.json)).toBe(sample.jsonLabel);
    expect(inspectorTimestampLabel(smartMeta.timestamp.unit)).toBe(sample.timeLabel);
    expect(inspectorUrl(smartMeta.url)).toEqual({
      address: 'https://example.invalid/items',
      params: [{ key: 'tag', value: '中文' }, { key: 'tag', value: 'A&B' }, { key: 'page', value: '2' }],
    });
    const metrics = sample.stats.chars + ' 字 · 4 行';
    expect(inspectorMetrics(item, fullText, smartMeta.stats)).toBe(metrics);
    expect(inspectorMetrics(item, fullText)).toBe(metrics);
    const html = render({ fullText, smartMeta });
    for (const value of [
      'background-color:#2563EB80', smartMeta.color.hex, smartMeta.color.rgbLabel, smartMeta.color.hslLabel,
      sample.jsonLabel, sample.timeLabel, sample.local, sample.iso, '>' + sample.ms + '</span>',
      'https://example.invalid/items', '3 个参数', 'A&amp;B', '复制 page',
      'Base64 解码预览', '预览 &lt;Clip&gt;…', metrics, 'title="' + sample.stats.words + ' 词"',
    ]) expect(html).toContain(value);
    expect(html.match(/title="复制 tag"/g)).toHaveLength(2);
    expect(html).not.toContain('href=');
    expect(html).not.toContain('<Clip>');
  });

  it('无选中或正在读取时不泄漏上一条正文、识别或转换结果', () => {
    expect(render({ item: null })).toContain('选择一条记录');
    const html = render({ loading: true, smartMeta: { color }, transformPreview: preview });
    expect(html).toContain('正在读取内容');
    expect(html).not.toContain('原始文本');
    expect(html).not.toContain(preview.output);
    expect(html).not.toContain(color.hex);
    expect(html).toContain('disabled=""');
  });

  it('五种卡片可共存，原文、链接和解码内容都不会成为可执行标记', () => {
    const smartMeta: InspectorSmartMeta = {
      color,
      json: { rootType: 'array', itemCount: 2 },
      timestamp: { unit: 'ms', ms: 0, iso: '1970-01-01T00:00:00Z', local: '1970-01-01' },
      url: { protocol: 'https:', host: 'example.invalid', pathname: '/', params: [['test', '1']] },
      base64: { decoded: '<b>数据</b>' },
    };
    const html = render({ smartMeta, fullText: '<b>文本</b>' });
    for (const text of ['复制 HEX', '复制 RGB', '复制 HSL', '2 个元素', '本地', 'ISO', '1 个参数', 'Base64 解码']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('&lt;b&gt;数据&lt;/b&gt;');
    expect(html).toContain('Base64 解码预览');
    expect(html).not.toContain('复制解码结果');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('href=');
  });

  it('图像操作和文件摘要独立于全文编辑与转换', () => {
    const html = render({
      item: { ...item, kind: 'image', thumbUrl: 'thumb' }, imageUrl: 'full',
      onOpenOcr() {}, onOpenQr() {}, onPinToScreen() {}, transformPreview: preview,
    });
    for (const text of ['src="full"', 'OCR 识别', '识别二维码', '贴图置顶']) expect(html).toContain(text);
    expect(html).not.toContain('临时编辑');
    expect(html).not.toContain(preview.output);
    expect(render({ item: { ...item, kind: 'image' } })).toContain('图片预览不可用');
    const files = render({ item: { ...item, kind: 'files' } });
    expect(files).toContain('摘要');
    expect(files).not.toContain('原始文本');
  });

  it('成功结果提供贴回、复制、存档、收起，失败只显示错误与收起', () => {
    const html = render({ quickTransforms: [{ id: 'trim', label: '去空白' }], onApplyTransform() {}, transformPreview: preview });
    for (const text of ['本地转换', '直接贴回', '复制', '存为新记录', '收起', '临时编辑后直贴']) expect(html).toContain(text);
    const failed = render({ transformPreview: { ...preview, ok: false, error: '格式不匹配' } });
    expect(failed).toContain('格式不匹配');
    expect(failed).toContain('收起');
    expect(failed).not.toContain('直接贴回');
    expect(failed).not.toContain(preview.output);
  });
});
