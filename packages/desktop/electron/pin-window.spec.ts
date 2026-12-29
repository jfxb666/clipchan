import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { TEXT_LIMIT } from './db';
import {
  PIN_COPY_URL,
  PIN_MAX_WINDOWS,
  PIN_OPACITIES,
  buildPinDocumentHtml,
  computePinBounds,
  escapePinHtml,
  resolvePinSource,
} from './pin-window';

describe('resolvePinSource', () => {
  it('同时传入历史 id 和转换后的正文时只取转换结果，保留首尾空白和代码缩进', () => {
    const text = '\n  const count = 3;\n';
    expect(resolvePinSource({ itemId: 'row-1', text, title: '转换结果' }, TEXT_LIMIT)).toEqual({ text });
    expect(resolvePinSource({ text }, TEXT_LIMIT)).toEqual({ text });
  });

  it.each([undefined, '', ' \r\n\t '])('正文为 %j 时回退到历史 id，缺失有效 id 时拒绝', text => {
    expect(resolvePinSource({ itemId: 'row-1', text }, TEXT_LIMIT)).toEqual({ itemId: 'row-1' });
    expect(resolvePinSource({ text }, TEXT_LIMIT)).toBeNull();
    expect(resolvePinSource({ itemId: '  ', text }, TEXT_LIMIT)).toBeNull();
  });

  it('达到 TEXT_LIMIT 仍保留全文，超出时即使有历史 id 也不能改贴原文', () => {
    const text = 'a'.repeat(TEXT_LIMIT);
    expect(resolvePinSource({ itemId: 'row-1', text }, TEXT_LIMIT)).toEqual({ text });
    expect(resolvePinSource({ itemId: 'row-1', text: text + ' ' }, TEXT_LIMIT)).toBeNull();
    expect(resolvePinSource({ text: text + 'b' }, TEXT_LIMIT)).toBeNull();
  });
});

describe('computePinBounds', () => {
  it('文本默认 360×240，12 个位置各不相同', () => {
    expect(PIN_MAX_WINDOWS).toBe(12);
    const pins = Array.from({ length: PIN_MAX_WINDOWS }, (_, offsetIndex) =>
      computePinBounds({ kind: 'text', offsetIndex }));
    expect(pins[0]).toEqual({ x: 0, y: 0, width: 360, height: 240 });
    expect(new Set(pins.map(p => p.x)).size).toBe(12);
    expect(new Set(pins.map(p => p.y)).size).toBe(12);
    expect(computePinBounds({ kind: 'text', offsetIndex: -1 })).toEqual(pins[0]);
    expect(computePinBounds({ kind: 'text', offsetIndex: NaN })).toEqual(pins[0]);
  });

  it('小工作区与负坐标副屏也能容纳 12 个各自错开的窗口', () => {
    const area = { x: -640, y: -120, width: 640, height: 520 };
    const pins = Array.from({ length: PIN_MAX_WINDOWS }, (_, offsetIndex) =>
      computePinBounds({ kind: 'image', width: 560, height: 448, offsetIndex }, area));
    expect(new Set(pins.map(p => p.x)).size).toBe(12);
    expect(new Set(pins.map(p => p.y)).size).toBe(12);
    for (const pin of pins) {
      expect(pin.x).toBeGreaterThanOrEqual(area.x);
      expect(pin.y).toBeGreaterThanOrEqual(area.y);
      expect(pin.x + pin.width).toBeLessThanOrEqual(area.x + area.width);
      expect(pin.y + pin.height).toBeLessThanOrEqual(area.y + area.height);
    }
  });

  it.each([
    [400, 300, 400, 332],
    [1600, 800, 560, 312],
    [800, 1600, 224, 480],
    [1, 1, 200, 140],
    [5000, 2, 560, 140],
    [2, 5000, 200, 480],
  ])('图片 %i×%i 等比适配并留出 32px 标题栏', (width, height, w, h) => {
    expect(computePinBounds({ kind: 'image', width, height })).toMatchObject({ width: w, height: h });
  });

  it('缺失、负数、无穷或非法尺寸仍能生成可见窗口', () => {
    for (const value of [undefined, -10, 0, Infinity, NaN]) {
      const rect = computePinBounds({ kind: 'image', width: value, height: value });
      expect(rect.width).toBeGreaterThanOrEqual(200);
      expect(rect.width).toBeLessThanOrEqual(560);
      expect(rect.height).toBeGreaterThanOrEqual(140);
      expect(rect.height).toBeLessThanOrEqual(480);
    }
  });
});

function scriptOf(html: string): string {
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!script) throw new Error('缺少控件脚本');
  return script;
}

describe('贴图页面安全边界', () => {
  it('转义标题、正文及引号，保留首行空白，脚本只由静态控件决定', () => {
    expect(escapePinHtml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&#39;');
    const title = '</title><img src=x onerror="demo()">';
    const text = '\n  </div><script>demo()</script>';
    const html = buildPinDocumentHtml({ kind: 'text', title, text });
    expect(html).toContain(escapePinHtml(title));
    expect(html).toContain(escapePinHtml(text));
    expect(html).not.toContain('<img');
    expect(html.match(/<script>/g)).toHaveLength(1);
    const controls = scriptOf(html);
    expect(controls).toBe(scriptOf(buildPinDocumentHtml({ kind: 'image', title: '' })));
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("script-src 'sha256-" + createHash('sha256').update(controls).digest('base64') + "'");
    expect(html).not.toMatch(/ipcRenderer|require\(|innerHTML/);
  });

  it('图片仅允许嵌入 PNG，拒绝跨站、文件、SVG 与属性注入', () => {
    const render = (imageDataUrl: string) => buildPinDocumentHtml({ title: '图片', kind: 'image', imageDataUrl });
    const png = 'data:image/png;base64,' + Buffer.from('demo').toString('base64');
    expect(render(png)).toContain('src="' + png + '"');
    expect(render(png)).toContain('object-fit: contain');
    for (const source of ['https://example.invalid/demo', 'file:///demo', 'data:image/svg+xml,<svg/>', png + '" onload="demo()']) {
      expect(render(source)).not.toContain('<img');
      expect(render(source)).not.toContain(source);
    }
  });

  it('初始透明度只接受三档，非法值回到 100%', () => {
    expect(PIN_OPACITIES).toEqual([1, 0.75, 0.5]);
    for (const opacity of [1, 0.75, 0.5, -1, NaN]) {
      const html = buildPinDocumentHtml({ title: '演示', kind: 'text', text: 'demo', opacity });
      const expected = opacity === 0.5 || opacity === 0.75 ? opacity : 1;
      expect(html).toContain('opacity: ' + expected + ';');
      expect(html).toContain('>' + expected * 100 + '%</button>');
    }
  });
});

describe('贴图控件脚本', () => {
  it('三档循环、固定复制动作、反馈复位、Esc / 标题双击 / 关闭按钮', () => {
    const html = buildPinDocumentHtml({ kind: 'text', title: '参考', text: 'demo' });
    const nodes: Record<string, { textContent?: string; dataset?: { index: string }; onclick?: () => void }> = {
      opacity: { dataset: { index: '0' } }, copy: {}, close: {},
    };
    const header: { ondblclick?: (event: { target: { closest: () => boolean } }) => void } = {};
    const style = { opacity: 1 };
    const listeners: Record<string, (event: { key?: string; detail?: boolean }) => void> = {};
    const open = vi.fn();
    const close = vi.fn();
    const schedule = vi.fn((_fn: () => void, _ms: number) => 1);
    runInNewContext(scriptOf(html), {
      document: {
        body: { style },
        getElementById: (id: string) => nodes[id],
        querySelector: () => header,
      },
      window: {
        open, close,
        addEventListener: (name: string, fn: (typeof listeners)[string]) => { listeners[name] = fn; },
      },
      setTimeout: schedule, clearTimeout: vi.fn(),
    });
    for (const value of [0.75, 0.5, 1]) {
      nodes.opacity!.onclick!();
      expect(style.opacity).toBe(value);
      expect(nodes.opacity!.textContent).toBe(value * 100 + '%');
    }
    nodes.copy!.onclick!();
    expect(open).toHaveBeenCalledWith(PIN_COPY_URL);
    listeners['pin-copy-result']!({ detail: true });
    expect(nodes.copy!.textContent).toBe('已复制');
    schedule.mock.calls[0]![0]();
    expect(nodes.copy!.textContent).toBe('复制');
    listeners['pin-copy-result']!({ detail: false });
    expect(nodes.copy!.textContent).toBe('失败');
    header.ondblclick!({ target: { closest: () => true } });
    listeners.keydown!({ key: 'Enter' });
    expect(close).not.toHaveBeenCalled();
    header.ondblclick!({ target: { closest: () => false } });
    listeners.keydown!({ key: 'Escape' });
    nodes.close!.onclick!();
    expect(close).toHaveBeenCalledTimes(3);
  });
});
