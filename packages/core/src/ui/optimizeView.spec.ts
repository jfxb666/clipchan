import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  COPIED_TOAST,
  DEFAULT_THINKING,
  OPTIMIZE_MODES,
  OPTIMIZE_THINKINGS,
  STOPPED_TOAST,
  beginStream,
  canRunOptimize,
  clearDraft,
  copyFailedToast,
  copiedToast,
  countPendingTokens,
  degradedHint,
  endStream,
  isValidRequestId,
  mergeDelta,
  newRequestId,
  providerEndpointHost,
  providerRecipient,
  saveDraft,
  shouldSubmitOptimizeHotkey,
  splitPendingTokens,
  stoppedToast,
  takeDraft,
  takeDraftForSource,
  tryBeginOptimize,
} from './optimizeView';
import type { OptimizeDraft, OptimizeRunContext } from './optimizeView';

describe('splitPendingTokens / countPendingTokens', () => {
  it('空结果与普通文本不产生占位符', () => {
    expect(splitPendingTokens('')).toEqual([]);
    expect(countPendingTokens('')).toBe(0);
    const text = '待确认的项目\n[其他标记]  ';
    expect(splitPendingTokens(text)).toEqual([{ text, pending: false }]);
    expect(countPendingTokens(text)).toBe(0);
  });

  it('相邻及重复出现的 [待确认] 分别计数，不插入空段', () => {
    const text = '[待确认][待确认]，再核对[待确认]';
    expect(splitPendingTokens(text)).toEqual([
      { text: '[待确认]', pending: true },
      { text: '[待确认]', pending: true },
      { text: '，再核对', pending: false },
      { text: '[待确认]', pending: true },
    ]);
    expect(countPendingTokens(text)).toBe(3);
  });

  it('识别中英文冒号，正文、标签与换行均可原样拼回', () => {
    const text = '  <角色>\r\n[待确认：基线耗时] / [待确认: P95]\t';
    const parts = splitPendingTokens(text);
    expect(parts).toEqual([
      { text: '  <角色>\r\n', pending: false },
      { text: '[待确认：基线耗时]', pending: true },
      { text: ' / ', pending: false },
      { text: '[待确认: P95]', pending: true },
      { text: '\t', pending: false },
    ]);
    expect(parts.map((part) => part.text).join('')).toBe(text);
    expect(countPendingTokens(text)).toBe(2);
  });

  it.each(['[待确', '数据[待确认', '[待确认：基线耗时', '[待确认：跨\n行]', '[待确认事项]'])(
    '未完整输出或普通方括号不误标 %s',
    (text) => {
      expect(splitPendingTokens(text)).toEqual([{ text, pending: false }]);
      expect(countPendingTokens(text)).toBe(0);
    },
  );

  it('未闭合的占位不吞掉后续完整占位', () => {
    const text = '[待确认：缺少右括号[待确认]';
    expect(splitPendingTokens(text)).toEqual([
      { text: '[待确认：缺少右括号', pending: false },
      { text: '[待确认]', pending: true },
    ]);
    expect(countPendingTokens(text)).toBe(1);
  });
});

describe('优化快捷键与执行条件', () => {
  const ready: OptimizeRunContext = {
    text: '当前原文',
    hasModel: true,
    hasScene: true,
    historyOpen: false,
    loading: false,
  };
  const shortcut = { key: 'Enter', ctrlKey: true };

  it('仅接受单次 Ctrl+Enter', () => {
    expect(canRunOptimize(ready)).toBe(true);
    expect(shouldSubmitOptimizeHotkey(shortcut, ready)).toBe(true);
  });

  it.each([
    { key: 'Enter' },
    { key: 'Enter', metaKey: true },
    { key: ' ', ctrlKey: true },
    { ...shortcut, metaKey: true },
    { ...shortcut, altKey: true },
    { ...shortcut, shiftKey: true },
    { ...shortcut, repeat: true },
    { ...shortcut, isComposing: true },
    { ...shortcut, keyCode: 229 },
  ])('不接管普通输入、重复键、组合输入和其他组合键 %o', (event) => {
    expect(shouldSubmitOptimizeHotkey(event, ready)).toBe(false);
  });

  it.each([
    { text: '' },
    { text: '  \n\t ' },
    { hasModel: false },
    { hasScene: false },
    { historyOpen: true },
    { loading: true },
  ])('按钮和快捷键都禁用 %o', (overrides) => {
    const ctx = { ...ready, ...overrides };
    expect(canRunOptimize(ctx)).toBe(false);
    expect(shouldSubmitOptimizeHotkey(shortcut, ctx)).toBe(false);
  });

  it('同一轮同步连按只启动一次，停止后允许重试且旧增量失效', () => {
    const activeRequest = { current: null as string | null };
    const optimize = vi.fn();
    const run = () => {
      const stream = tryBeginOptimize(activeRequest);
      if (stream) optimize(stream.requestId);
    };
    run();
    const first = activeRequest.current;
    run();
    expect(optimize).toHaveBeenCalledTimes(1);
    expect(activeRequest.current).toBe(first);
    activeRequest.current = endStream();
    run();
    expect(optimize).toHaveBeenCalledTimes(2);
    expect(activeRequest.current).not.toBe(first);
    expect(mergeDelta('新输出', { requestId: first ?? '', text: '旧输出' }, activeRequest.current)).toBe('新输出');
  });
});

describe('providerEndpointHost', () => {
  it.each([
    ['https://user:pass@AI.example:9443/private?secret=value#fragment', 'ai.example'],
    ['http://localhost:11434/v1', 'localhost'],
    ['https://[::1]:8443/path', '[::1]'],
    ['  HTTPS://api.example/route  ', 'api.example'],
  ])('仅显示主机 %s', (address, expected) => {
    expect(providerEndpointHost(address)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    '',
    'bad address?secret=value',
    'file:///private',
    'ftp://user:pass@private',
    'https:///',
    'https:///private',
    'https://user:pass@',
    'https://user\\name@private',
  ])(
    '无效地址给出固定提示且不回显原文 %s',
    (address) => {
      expect(providerEndpointHost(address)).toBe('服务地址无效，请检查配置');
    },
  );

  it('服务名与模型和主机一起展示', () => {
    expect(providerRecipient({ name: '测试服务', model: '模型 A', baseUrl: 'https://ai.example/v1?secret' }))
      .toBe('测试服务 · 模型 A · ai.example');
  });
});

describe('degradedHint', () => {
  it('模型没按格式输出时给出黄色提示文案', () => {
    const hint = degradedHint(true);
    expect(hint).not.toBeNull();
    expect(hint).toContain('未按格式输出');
  });

  it('正常解析时没有提示', () => {
    expect(degradedHint(false)).toBeNull();
  });
});

describe('OPTIMIZE_MODES', () => {
  it('两条模式的 key 顺序为 user、system', () => {
    expect(OPTIMIZE_MODES.map((m) => m.key)).toEqual(['user', 'system']);
  });

  it('两条模式的 label 互不相同且非空', () => {
    const labels = OPTIMIZE_MODES.map((m) => m.label);
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(label.trim().length).toBeGreaterThan(0);
    }
    expect(labels[0]).not.toBe(labels[1]);
  });
});

describe('OPTIMIZE_THINKINGS', () => {
  it('默认思维为 poteto，顺序为 poteto、standard 且 label 互异非空', () => {
    expect(DEFAULT_THINKING).toBe('poteto');
    expect(OPTIMIZE_THINKINGS.map((t) => t.key)).toEqual(['poteto', 'standard']);
    const labels = OPTIMIZE_THINKINGS.map((t) => t.label);
    expect(labels[0]?.trim().length).toBeGreaterThan(0);
    expect(labels[1]?.trim().length).toBeGreaterThan(0);
    expect(labels[0]).not.toBe(labels[1]);
  });
});

describe('newRequestId', () => {
  it('优先使用 crypto.randomUUID()', () => {
    expect(newRequestId({ randomUUID: () => 'a1b2c3-uuid' })).toBe('a1b2c3-uuid');
  });

  it('没有 crypto 时退回时间戳 + 随机串', () => {
    const id = newRequestId(null);
    expect(id.startsWith('req-')).toBe(true);
    expect(id.length).toBeGreaterThan('req-'.length);
  });

  it('randomUUID 抛错或返回空串时仍要给出可用 id', () => {
    const boom = newRequestId({
      randomUUID: () => {
        throw new Error('boom');
      },
    });
    expect(boom.startsWith('req-')).toBe(true);
    expect(newRequestId({ randomUUID: () => '' }).startsWith('req-')).toBe(true);
  });

  it('连续生成的 id 不重复且不含空白字符', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      const id = newRequestId(null);
      expect(id).not.toMatch(/\s/);
      ids.add(id);
    }
    expect(ids.size).toBe(500);
  });
});

describe('beginStream', () => {
  it('新一轮优化清空上一次的预览文本', () => {
    expect(beginStream('req-1')).toEqual({ requestId: 'req-1', text: '' });
  });
});

describe('mergeDelta', () => {
  it('同一请求的增量按到达顺序追加', () => {
    const first = mergeDelta('', { requestId: 'req-1', text: '你好' }, 'req-1');
    const second = mergeDelta(first, { requestId: 'req-1', text: '，世界' }, 'req-1');
    expect(second).toBe('你好，世界');
  });

  it('过期请求的增量被丢弃，预览文本一动不动', () => {
    expect(mergeDelta('当前请求的内容', { requestId: 'req-old', text: '旧数据' }, 'req-new')).toBe(
      '当前请求的内容',
    );
  });

  it('没有在途请求时任何增量都不写入', () => {
    expect(mergeDelta('已结束的结果', { requestId: 'req-1', text: '追加' }, null)).toBe('已结束的结果');
  });

  it('请求收尾后（endStream）迟到的增量不会再追加到可编辑的最终文本上', () => {
    const active = endStream();
    expect(active).toBeNull();
    expect(mergeDelta('最终结果', { requestId: 'req-1', text: '迟到的尾巴' }, active)).toBe('最终结果');
  });

  it('增量本身形状不对（空 requestId）时丢弃，不把脏数据写进预览', () => {
    expect(mergeDelta('已有内容', { requestId: '', text: '脏数据' }, 'req-1')).toBe('已有内容');
  });
});

describe('isValidRequestId', () => {
  it('非空且不含空白的字符串是合法 requestId', () => {
    expect(isValidRequestId('a1b2c3-uuid')).toBe(true);
    expect(isValidRequestId('req-mfx1-1-abc')).toBe(true);
  });

  it('空串、含空白、非字符串一律判为不合法', () => {
    expect(isValidRequestId('')).toBe(false);
    expect(isValidRequestId('req 1')).toBe(false);
    expect(isValidRequestId('req\n1')).toBe(false);
    expect(isValidRequestId(undefined)).toBe(false);
    expect(isValidRequestId(null)).toBe(false);
    expect(isValidRequestId(42)).toBe(false);
  });

  it('newRequestId 生成的 id 全部通过形状校验', () => {
    expect(isValidRequestId(newRequestId(null))).toBe(true);
    expect(isValidRequestId(newRequestId({ randomUUID: () => 'uuid-ok' }))).toBe(true);
  });
});

describe('复制结果提示', () => {
  it('成功文案固定为「已复制到剪贴板」，色调为 ok', () => {
    expect(COPIED_TOAST).toBe('已复制到剪贴板');
    expect(copiedToast()).toEqual({ text: COPIED_TOAST, tone: 'ok' });
  });

  it('失败文案带中文前缀并附上原因', () => {
    const toast = copyFailedToast(new Error('写剪贴板失败'));
    expect(toast.tone).toBe('error');
    expect(toast.text).toContain('复制失败，请重试');
    expect(toast.text).toContain('写剪贴板失败');
  });

  it('抛出的不是 Error 时也要给出中文提示，不把 undefined 摊给用户', () => {
    const toast = copyFailedToast(undefined);
    expect(toast.tone).toBe('error');
    expect(toast.text).toContain('复制失败，请重试');
    expect(toast.text).not.toContain('undefined');
  });
});

function draftOf(overrides: Partial<OptimizeDraft> = {}): OptimizeDraft {
  return {
    source: '原始提示词',
    sceneId: 'scene-1',
    mode: 'user',
    providerId: 'provider-1',
    input: '改过的原文',
    output: '优化后的结果',
    notes: ['提示一'],
    ...overrides,
  };
}

describe('草稿缓存', () => {
  beforeEach(() => {
    clearDraft();
  });

  it('saveDraft 与 takeDraft 往返一致', () => {
    const draft = draftOf();
    saveDraft(draft);
    expect(takeDraft()).toEqual(draft);
  });

  it('打开另一条记录只保留手动恢复机会，新原文不受旧草稿覆盖', () => {
    const oldDraft = draftOf({ thinking: 'standard' });
    saveDraft(oldDraft);
    const { restored, previous } = takeDraftForSource('新原文');
    expect(restored).toBeNull();
    expect(previous).toEqual(oldDraft);
    expect(takeDraft()).toBeNull();
  });

  it.each(['原始提示词', ''])('同一来源或侧栏入口 %o 自动续写旧版草稿', (source) => {
    const legacy = draftOf();
    saveDraft(legacy);
    const { restored, previous } = takeDraftForSource(source);
    expect(previous).toBeNull();
    expect(restored).toEqual(legacy);
    expect(restored?.thinking ?? DEFAULT_THINKING).toBe('poteto');
  });

  it('从空白面板写下的草稿不能覆盖新记录', () => {
    const typed = draftOf({ source: '', input: '手动输入' });
    saveDraft(typed);
    expect(takeDraftForSource('新原文')).toEqual({ restored: null, previous: typed });
  });

  it('临时切页再回来，仍能主动恢复上一份草稿', () => {
    const earlier = draftOf({ source: '甲', input: '甲的修改' });
    const current = draftOf({ source: '乙', input: '乙的修改' });
    saveDraft(current, earlier);
    expect(takeDraftForSource('乙')).toEqual({ restored: current, previous: earlier });
    expect(takeDraftForSource('乙')).toEqual({ restored: null, previous: null });
  });

  it('只从同一来源恢复，清空后两份草稿一起消失', () => {
    const earlier = draftOf({ source: '甲', input: '甲的修改' });
    const current = draftOf({ source: '乙', input: '乙的修改' });
    saveDraft(current, earlier);
    expect(takeDraftForSource('甲')).toEqual({ restored: earlier, previous: current });
    saveDraft(current, earlier);
    expect(takeDraftForSource('丙')).toEqual({ restored: null, previous: current });
    saveDraft(current, earlier);
    clearDraft();
    expect(takeDraftForSource('甲')).toEqual({ restored: null, previous: null });
  });

  it('saveDraft 与 takeDraft 往返一致（含 thinking，且兼容缺省 thinking 的旧草稿）', () => {
    const withPoteto = draftOf({ thinking: 'poteto' });
    saveDraft(withPoteto);
    expect(takeDraft()).toEqual(withPoteto);

    const withStandard = draftOf({ thinking: 'standard' });
    saveDraft(withStandard);
    expect(takeDraft()).toEqual(withStandard);

    const legacy = draftOf();
    saveDraft(legacy);
    expect(takeDraft()).toEqual(legacy);
  });

  it('takeDraft 取过一次后就变 null', () => {
    saveDraft(draftOf());
    expect(takeDraft()).not.toBeNull();
    expect(takeDraft()).toBeNull();
  });

  it('clearDraft 之后取不到草稿', () => {
    saveDraft(draftOf());
    clearDraft();
    expect(takeDraft()).toBeNull();
  });

  it('没有存过草稿时 takeDraft 为 null', () => {
    expect(takeDraft()).toBeNull();
  });

  it('脏入参被忽略：不抛错，也不会污染已有草稿', () => {
    const good = draftOf();
    saveDraft(good);
    const dirty: unknown[] = [
      null,
      undefined,
      42,
      'draft',
      [],
      {},
      { ...good, mode: 'other' },
      { ...good, thinking: 'other' },
      { ...good, thinking: 123 },
      { ...good, thinking: null },
      { ...good, notes: 'not-an-array' },
      { ...good, notes: [1, 2] },
      { ...good, input: 1 },
      { ...good, source: null },
      { ...good, sceneId: undefined },
      { ...good, providerId: 5 },
      { ...good, output: {} },
    ];
    for (const value of dirty) {
      expect(() => saveDraft(value as OptimizeDraft)).not.toThrow();
    }
    expect(takeDraft()).toEqual(good);
  });

  it('再次 saveDraft 覆盖旧值', () => {
    saveDraft(draftOf());
    const next = draftOf({ sceneId: 'scene-2', mode: 'system', input: '第二次输入', output: '', notes: [] });
    saveDraft(next);
    expect(takeDraft()).toEqual(next);
  });

  it('取出的草稿是副本：改它不会影响缓存里的下一次取值', () => {
    const draft = draftOf({ notes: ['原提示'] });
    saveDraft(draft);
    const first = takeDraft();
    expect(first).not.toBeNull();
    first?.notes.push('外部追加');
    expect(draft.notes).toEqual(['原提示']);
    expect(takeDraft()).toBeNull();
  });
});

describe('停止提示', () => {
  it('文案固定为「已停止」，色调为 ok', () => {
    expect(STOPPED_TOAST).toBe('已停止');
    expect(stoppedToast()).toEqual({ text: STOPPED_TOAST, tone: 'ok' });
  });
});

