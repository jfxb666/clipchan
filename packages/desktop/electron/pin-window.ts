import { createHash } from 'node:crypto';
import type { PinPayload } from '@clipchan/core';

export const PIN_MAX_WINDOWS = 12;
export const PIN_OPACITIES = [1, 0.75, 0.5] as const;
export const PIN_MIN = { width: 200, height: 140 } as const;
const PIN_MAX = { width: 560, height: 480 } as const;
const TITLE_HEIGHT = 32;
// 只传固定动作，主进程拒绝创建新窗口并复制该窗创建时的快照。
export const PIN_COPY_URL = 'about:blank?clipchan-copy';

/** 转换或编辑后的显式文本优先。仅用 trim 判空，保留代码缩进；超限不能偷偷换回原文。 */
export function resolvePinSource(
  { text, itemId }: PinPayload,
  textLimit: number,
): { text: string } | { itemId: string } | null {
  if (text !== undefined && typeof text !== 'string') return null;
  if (text?.trim()) return text.length <= textLimit ? { text } : null;
  return typeof itemId === 'string' && itemId.trim() ? { itemId } : null;
}

interface PinSize {
  kind: 'image' | 'text';
  width?: number;
  height?: number;
  offsetIndex?: number;
}

interface WorkArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 不传工作区时返回相对偏移；传入工作区后按剩余空间压缩阶梯，避免末尾几窗都挤在右下角。 */
export function computePinBounds({ kind, width, height, offsetIndex = 0 }: PinSize, workArea?: WorkArea) {
  const index = Number.isFinite(offsetIndex) ? Math.max(0, Math.trunc(offsetIndex)) % PIN_MAX_WINDOWS : 0;
  const step = 22;
  const place = (available: number) => {
    const free = Math.max(0, available);
    const spacing = Math.min(step, free / (PIN_MAX_WINDOWS - 1));
    return Math.round((free - spacing * (PIN_MAX_WINDOWS - 1)) / 2 + index * spacing);
  };
  const size = kind === 'text' ? { width: 360, height: 240 } : imageWindowSize(width, height);
  return {
    ...size,
    x: workArea ? workArea.x + place(workArea.width - size.width) : index * step,
    y: workArea ? workArea.y + place(workArea.height - size.height) : index * step,
  };
}

/** 极端长宽比用留白满足最小窗体尺寸，图片始终等比显示。 */
function imageWindowSize(width?: number, height?: number) {
  const w = width && width > 0 && Number.isFinite(width) ? width : 360;
  const h = height && height > 0 && Number.isFinite(height) ? height : 240;
  const scale = Math.min(1, PIN_MAX.width / w, (PIN_MAX.height - TITLE_HEIGHT) / h);
  return {
    width: Math.max(PIN_MIN.width, Math.round(w * scale)),
    height: Math.max(PIN_MIN.height, Math.round(h * scale) + TITLE_HEIGHT),
  };
}

export function escapePinHtml(raw: string): string {
  return raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export interface PinDocument extends PinSize {
  title: string;
  text?: string;
  imageDataUrl?: string;
  opacity?: number;
}

// 沙箱页面不加载主面板的 preload。脚本不拼入标题、正文、图片或任何调用方输入。
const controls = `
  const levels = ${JSON.stringify(PIN_OPACITIES)};
  const opacity = document.getElementById('opacity');
  const copy = document.getElementById('copy');
  let index = Number(opacity.dataset.index);
  opacity.onclick = () => {
    index = (index + 1) % levels.length;
    document.body.style.opacity = levels[index];
    opacity.textContent = Math.round(levels[index] * 100) + '%';
  };
  copy.onclick = () => { window.open('${PIN_COPY_URL}'); };
  let timer;
  window.addEventListener('pin-copy-result', event => {
    copy.textContent = event.detail ? '已复制' : '失败';
    clearTimeout(timer);
    timer = setTimeout(() => { copy.textContent = '复制'; }, 1400);
  });
  document.getElementById('close').onclick = () => window.close();
  document.querySelector('header').ondblclick = event => {
    if (!event.target.closest('button')) window.close();
  };
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') window.close();
  });
`;
const scriptHash = createHash('sha256').update(controls).digest('base64');

export function buildPinDocumentHtml(doc: PinDocument): string {
  const index = Math.max(0, PIN_OPACITIES.findIndex(value => value === doc.opacity));
  const opacity = PIN_OPACITIES[index] ?? 1;
  const title = escapePinHtml(doc.title);
  const image = doc.imageDataUrl ?? '';
  const body = doc.kind === 'text'
    ? `<div class="text" tabindex="0">${escapePinHtml(doc.text ?? '')}</div>`
    : /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)
      ? `<img draggable="false" alt="贴图" src="${image}">`
      : '<div class="text">图片不可用</div>';

  return `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'">
<title>${title}</title>
<style>
  * { box-sizing: border-box }
  html, body { height: 100%; margin: 0; overflow: hidden; color-scheme: dark }
  body { display: grid; grid-template-rows: ${TITLE_HEIGHT}px 1fr; opacity: ${opacity};
    border-radius: 10px; color: #e6edf6; font: 12px "Segoe UI","Microsoft YaHei",sans-serif;
    background: #10141d; box-shadow: inset 0 0 0 1px #415067 }
  header { display: flex; align-items: center; gap: 3px; padding: 0 5px 0 9px;
    background: #1d2737; border: 1px solid #415067; border-radius: 10px 10px 0 0;
    user-select: none; -webkit-app-region: drag }
  .grip { width: 16px; height: 14px; flex: none;
    background: radial-gradient(circle, #79cfff 1px, transparent 1.4px) 0 0 / 5px 5px }
  .caption { min-width: 0; max-width: 55%; overflow: hidden; white-space: nowrap;
    text-overflow: ellipsis; cursor: default; -webkit-app-region: no-drag }
  button { -webkit-app-region: no-drag; border: 0; border-radius: 5px; cursor: pointer;
    font: inherit; color: inherit; background: transparent; height: 24px; flex: none; padding: 0 4px }
  #opacity { margin-left: auto; color: #82d7ff; width: 42px; font-variant-numeric: tabular-nums }
  #copy { width: 45px }
  #close { width: 24px; font-size: 18px }
  button:hover { background: #34455e }
  #close:hover { background: #a3344e }
  :focus-visible { outline: 2px solid #38bdf8; outline-offset: -2px }
  main { min-height: 0; min-width: 0; overflow: hidden }
  img { display: block; width: 100%; height: 100%; object-fit: contain }
  .text { padding: 12px 14px; height: 100%; overflow: auto; white-space: pre-wrap;
    overflow-wrap: anywhere; tab-size: 4; font: 14px/1.55 Consolas,"Microsoft YaHei",monospace;
    scrollbar-width: thin; scrollbar-color: #40526b transparent }
  ::selection { background: #125c85; color: white }
</style></head>
<body>
<header title="拖动顶栏移动 · 双击标题关闭">
  <span class="grip"></span><span class="caption">${title}</span>
  <button id="opacity" data-index="${index}" title="切换透明度 100% / 75% / 50%">${opacity * 100}%</button>
  <button id="copy" aria-live="polite">复制</button>
  <button id="close" aria-label="关闭贴图" title="关闭 (Esc)">×</button>
</header>
<main>${body}</main>
<script>${controls}</script>
</body></html>`;
}
