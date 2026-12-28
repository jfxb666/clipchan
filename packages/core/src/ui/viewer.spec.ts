import { describe, expect, it } from 'vitest';
import type { ClipItemDTO } from '../types';
import { isCurrentViewerRequest, previewTargetId, viewerContentState, viewerKindOf, viewerTitleOf } from './viewer';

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
