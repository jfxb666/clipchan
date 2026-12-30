import { describe, expect, it } from 'vitest';
import type { ClipItemDTO } from '../types';
import {
  inspectorMetaLabel,
  isCurrentViewerRequest,
  localImageUrl,
  previewTargetId,
  splitCodeLines,
  viewerContentState,
  viewerKindOf,
  viewerTitleOf,
} from './viewer';

describe('splitCodeLines', () => {
  it('空串不生成虚假的行号，单行保留缩进和尾部空格', () => {
    expect(splitCodeLines('')).toEqual({ lines: [], totalLines: 0, truncated: false });
    expect(splitCodeLines('  x ')).toEqual({ lines: ['  x '], totalLines: 1, truncated: false });
  });

  it('CRLF 只算一次换行，保留行间空白和末尾空行', () => {
    expect(splitCodeLines('a\r\n\r\nb\rc\n', 5)).toEqual({
      lines: ['a', '', 'b', 'c', ''],
      totalLines: 5,
      truncated: false,
    });
  });

  it('超长代码限制可见行但返回实际行数，截断标记不污染原文', () => {
    const source = 'a\r\nb\n' + 'x\n'.repeat(10_000);
    expect(splitCodeLines(source, 2)).toEqual({ lines: ['a', 'b'], totalLines: 10_003, truncated: true });
    const result = splitCodeLines(source);
    expect(result.truncated).toBe(true);
    expect(result.lines.length).toBeLessThan(result.totalLines);
    expect(result.totalLines).toBe(10_003);
  });

  it('限制值向下取整、最低为 0，无效数值使用默认上限', () => {
    expect(splitCodeLines('a\nb', 1.9)).toEqual({ lines: ['a'], totalLines: 2, truncated: true });
    expect(splitCodeLines('a', -1)).toEqual({ lines: [], totalLines: 1, truncated: true });
    expect(splitCodeLines('', 0).truncated).toBe(false);
    expect(splitCodeLines('a', NaN)).toEqual(splitCodeLines('a'));
  });
});

describe('inspectorMetaLabel', () => {
  const item: ClipItemDTO = { id: '1', source: 'capture', createdAt: 1, pinned: false, kind: 'text', preview: '' };

  it('空选与空文本有区别，摘要和全文按实际内容计数', () => {
    expect(inspectorMetaLabel(null)).toBe('');
    expect(inspectorMetaLabel(undefined)).toBe('');
    expect(inspectorMetaLabel(item)).toBe('0 字');
    const summary = { ...item, preview: '甲…', truncated: true };
    expect(inspectorMetaLabel(summary)).toBe('摘要 2 字');
    expect(inspectorMetaLabel(summary, '甲乙🍂')).toBe('3 字');
    expect(inspectorMetaLabel(summary, '')).toBe('0 字');
  });

  it('图片只拼接有效的尺寸和体积，缺失或异常值不产生多余分隔符', () => {
    const image = { ...item, kind: 'image', width: 1024, height: 768 } as const;
    expect(inspectorMetaLabel({ ...image, sizeLabel: ' 42 KB ' })).toBe('1024 × 768 · 42 KB');
    expect(inspectorMetaLabel({ ...image, sizeLabel: ' ' })).toBe('1024 × 768');
    expect(inspectorMetaLabel({ ...image, height: 0, sizeLabel: '1 KB' })).toBe('1 KB');
    expect(inspectorMetaLabel({ ...image, width: undefined })).toBe('图片');
    expect(inspectorMetaLabel({ ...image, width: Infinity })).toBe('图片');
    expect(inspectorMetaLabel({ ...image, height: 2.5 })).toBe('图片');
  });

  it('文件计数不把摘要当作正文，未知数量不猜测', () => {
    const files = { ...item, kind: 'files', preview: '文件 计划.pdf 等 3 个文件' } as const;
    expect(inspectorMetaLabel({ ...files, fileCount: 3 })).toBe('3 个文件');
    expect(inspectorMetaLabel({ ...files, fileCount: 0 })).toBe('0 个文件');
    expect(inspectorMetaLabel({ ...files, fileCount: -1 })).toBe('文件');
    expect(inspectorMetaLabel(files)).toBe('文件');
  });
});

describe('localImageUrl', () => {
  it.each(['clipchan-img://image/images/id.jpg', 'clipchan-img://thumb/thumbs/id.png', 'data:image/png;base64,AA==', 'blob:local'])(
    '接受本地图片 %s',
    (url) => expect(localImageUrl(url)).toBe(url),
  );

  it.each([undefined, ' ', 'https://example.org/a.jpg', '//example.org/a.jpg', 'data:text/html,hi'])(
    '拒绝外部图片或无效地址 %o',
    (url) => expect(localImageUrl(url)).toBeUndefined(),
  );
});

describe('viewerKindOf', () => {
  it('null / undefined → none', () => {
    expect(viewerKindOf(null)).toBe('none');
    expect(viewerKindOf(undefined)).toBe('none');
  });

  it('图片 → image（即便没有缩略图）', () => {
    expect(viewerKindOf({ kind: 'image' })).toBe('image');
    expect(viewerKindOf({ kind: 'image', thumbUrl: 'file:///a.png' })).toBe('image');
  });

  it('文本有内容 → text', () => {
    expect(viewerKindOf({ kind: 'text', preview: '一段文本' })).toBe('text');
    expect(viewerKindOf({ kind: 'code', preview: 'const a = 1' })).toBe('text');
  });

  it('空 preview / 纯空白 → none', () => {
    expect(viewerKindOf({ kind: 'text', preview: '' })).toBe('none');
    expect(viewerKindOf({ kind: 'text', preview: '   ' })).toBe('none');
    expect(viewerKindOf({ kind: 'text' })).toBe('none');
  });

  it('图片带 preview 仍是 image（不被文本分支抢走）', () => {
    expect(viewerKindOf({ kind: 'image', preview: 'screenshot.png' })).toBe('image');
  });
});

describe('viewerTitleOf', () => {
  it('image → 图片，其余 → 全文', () => {
    expect(viewerTitleOf({ kind: 'image', preview: '' })).toBe('图片');
    expect(viewerTitleOf({ kind: 'text', preview: 'x' })).toBe('全文');
    expect(viewerTitleOf({ kind: 'code', preview: 'x' })).toBe('全文');
  });

  it('null / undefined → 空串', () => {
    expect(viewerTitleOf(null)).toBe('');
    expect(viewerTitleOf(undefined)).toBe('');
  });
});

describe('previewTargetId', () => {
  const base = { createdAt: 1, pinned: false, source: 'capture' } as const;
  const items: ClipItemDTO[] = [
    { ...base, id: 'text', kind: 'text', preview: '一段文字', truncated: true },
    { ...base, id: 'code', kind: 'code', preview: 'const n = 1' },
    { ...base, id: 'image', kind: 'image', preview: '' },
    { ...base, id: 'files', kind: 'files', preview: '两个文件' },
    { ...base, id: 'empty', kind: 'text', preview: '  ' },
  ];

  it.each(['text', 'code', 'image'])('单选当前结果里的 %s，返回选中 ID', (id) => {
    expect(previewTargetId(items, [id])).toBe(id);
  });

  it.each([
    { ids: [] },
    { ids: ['text', 'image'] },
    { ids: ['text', 'text'] },
    { ids: ['missing'] },
    { ids: ['files'] },
    { ids: ['empty'] },
  ])('拒绝无效选择 $ids', ({ ids }) => {
    expect(previewTargetId(items, ids)).toBeNull();
  });

  it('选择还在但已不在当前结果中', () => {
    expect(previewTargetId([], ['text'])).toBeNull();
  });
});

describe('viewerContentState', () => {
  const imageUrl = 'clipchan://image/sample';

  it('读取期间不提前显示缺图、摘要或全文操作', () => {
    expect(viewerContentState({ kind: 'image', loading: true })).toBe('loading');
    expect(viewerContentState({ kind: 'text', loading: true, partial: true })).toBe('loading');
  });

  it.each([undefined, '', '   '])('原图异常或空 URL %o 不进入文本态', (url) => {
    expect(viewerContentState({ kind: 'image', imageUrl: url })).toBe('unavailable');
  });

  it('原图破损与原图缺失同态，旧图片的失败不影响新图片', () => {
    expect(viewerContentState({ kind: 'image', imageUrl, failedUrl: imageUrl })).toBe('unavailable');
    expect(viewerContentState({ kind: 'image', imageUrl, failedUrl: 'old' })).toBe('image');
  });

  it('显式文本模式优先，摘要与可操作全文分开', () => {
    expect(viewerContentState({ kind: 'text', imageUrl, partial: true })).toBe('partial');
    expect(viewerContentState({ kind: 'text', partial: false })).toBe('full');
  });

  it('兼容省略 kind 的旧调用方', () => {
    expect(viewerContentState({ imageUrl })).toBe('image');
    expect(viewerContentState({})).toBe('full');
    expect(viewerContentState({ partial: true })).toBe('partial');
  });
});

describe('isCurrentViewerRequest', () => {
  it('关闭、换条、同 ID 重开都丢弃旧响应', () => {
    expect(isCurrentViewerRequest(null, 'a', 1)).toBe(false);
    expect(isCurrentViewerRequest({ id: 'b', requestId: 1 }, 'a', 1)).toBe(false);
    expect(isCurrentViewerRequest({ id: 'a', requestId: 2 }, 'a', 1)).toBe(false);
    expect(isCurrentViewerRequest({ id: 'a', requestId: 2 }, 'a', 2)).toBe(true);
  });
});
