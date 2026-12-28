/**
 * 链接预览抓取（v1.1.0）。
 *
 * ★ 铁律与 ocr.ts / qrcode.ts 完全一致：顶层**不 import electron、不 import fs**，
 *   网络能力从 `UrlMetaDeps.fetchImpl` 注入 —— 否则 url-meta.spec.ts 在没有 Electron
 *   运行时的环境里根本 import 不进来，而这个模块恰恰是最该被单测盯住的（它要发网络请求）。
 * ★ 任何失败都回 null，永不抛异常：抓预览是**后台附属任务**，用户复制一条链接这件事
 *   绝不该因为对方站点超时/证书错/返回 403 而失败。
 */
import { domainOf, extractMeta, normalizeUrl, shouldFetchUrl } from '@clipchan/core';
import type { UrlPreviewDTO } from '@clipchan/core';
import type { InsertResult, ItemRow } from './db';

/** 默认超时：6 秒。★ 比浏览器默认的 30s 短得多——预览是锦上添花，用户等不起。 */
const DEFAULT_TIMEOUT_MS = 6000;
/** 默认响应上限 512KB：正常页面的 <head> 远小于此，超了基本不是能预览的东西。 */
const DEFAULT_MAX_BYTES = 512 * 1024;

/** 日志前缀，与 ocr.ts / qrcode.ts / images.ts 的 '[ocr] ' '[qr] ' '[images] ' 保持一致。 */
const WARN = '[url-meta] ';

/**
 * 注入的网络能力（只用到这三个字段，不依赖 fetch 的完整类型）。
 * ★ 故意不 import lib.dom 的 Response：本模块跑在主进程，"能 read text、能看 ok/status"
 *   就够，接口窄一点，测试替身才好写。
 */
export interface UrlMetaDeps {
  fetchImpl: (
    url: string,
    init?: { signal?: AbortSignal; headers?: Record<string, string>; redirect?: 'manual' },
  ) => Promise<{
    ok: boolean;
    status: number;
    text: () => Promise<string>;
    headers?: { get(name: string): string | null };
  }>;
  /** 整体抓取预算（含读 body），默认 6000ms。 */
  timeoutMs?: number;
  /** 响应体长度上限，默认 512KB。 */
  maxBytes?: number;
  /** 时间来源注入（测试断言 fetchedAt 用），缺省 Date.now。 */
  now?: () => number;
}

export interface UrlMetaApi {
  /** 抓一次预览；任何失败都返回 null，永不抛异常（后台任务不该拖垮录制管线） */
  fetchPreview(url: string, controller?: AbortController): Promise<UrlPreviewDTO | null>;
}

/** 必须先看原文。normalizeUrl 会补协议，URL 解析还会丢掉空的用户信息。 */
function previewUrl(raw: string): string | null {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(raw.trim())?.[1];
  if (!authority || authority.includes('@') || authority.includes('\\')) return null;
  const url = normalizeUrl(raw);
  if (!url || !shouldFetchUrl(url)) return null;
  // DNS 绝对名可能带末尾的点。补齐本机域和 IPv4 链路本地地址，仍只做文本检查。
  const host = new URL(url).hostname.replace(/\.+$/, '');
  if (!host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local')) return null;
  if (/^169\.254\.\d+\.\d+$/.test(host)) return null;
  return url;
}

/** 正数校验：非法/缺省一律落到 fallback，绝不让 0 或 NaN 变成"立刻超时"。 */
function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * 造预览抓取面。
 * @param deps 依赖注入；main.ts 传 { fetchImpl: (u, init) => fetch(u, init) }。
 */
export function createUrlMeta(deps: UrlMetaDeps): UrlMetaApi {
  const timeoutMs = positiveOr(deps.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxBytes = positiveOr(deps.maxBytes, DEFAULT_MAX_BYTES);
  const now = deps.now ?? (() => Date.now());

  return {
    fetchPreview: async (url, controller = new AbortController()) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let onAbort: (() => void) | undefined;
      const { signal } = controller;
      try {
        const normalized = previewUrl(url);
        if (!normalized || signal.aborted) return null;

        // 超时与关闭开关共用同一信号。即使网络实现不响应 abort，也立即结束等待。
        const aborted = new Promise<null>((resolve) => {
          onAbort = () => resolve(null);
          signal.addEventListener('abort', onAbort, { once: true });
        });
        timer = setTimeout(() => {
          controller.abort();
          console.warn(WARN + '请求超时');
        }, timeoutMs);

        // 拒绝自动跟随重定向，避免请求用户没有复制的地址。
        const res = await Promise.race([
          deps.fetchImpl(normalized, {
            signal,
            redirect: 'manual',
            headers: { accept: 'text/html,application/xhtml+xml' },
          }),
          aborted,
        ]);
        if (!res || signal.aborted) return null;
        if (!res.ok) {
          controller.abort(); // 不继续接收重定向或错误页面的响应体。
          return null;
        }

        // ★ body 也进同一条超时预算：大页面读到一半卡住和连不上是一回事。
        const html = await Promise.race([res.text(), aborted]);
        if (html === null || signal.aborted) return null;
        // ★ 超限**直接放弃**，不截断后再解析：截断的 HTML 会解析出半截 <title（甚至把
        //   内联的 JSON/JS 当正文），显示给用户的是一串乱码——不如什么都不显示。
        //   而 512KB 以上的 HTML 本来也不是"一张能预览的卡片"该有的体积。
        if (html.length > maxBytes) return null;

        const meta = extractMeta(html);

        // 只推导图标地址以兼容旧缓存格式，不请求图标。
        const parsed = new URL(normalized);
        const host = parsed.hostname.toLowerCase();
        const domain = domainOf(normalized) || host;
        const iconUrl = host.length > 0 ? 'https://' + host + '/favicon.ico' : '';
        // ★ 标题为空时用域名兜底：卡片上写一行空白比写 "example.com" 更让人以为程序坏了。
        const title = meta.title.length > 0 ? meta.title : domain;

        return { url: normalized, title, domain, iconUrl, fetchedAt: now() };
      } catch {
        // 网络异常可能带完整 URL 和查询参数，只记录固定类别。
        if (!signal.aborted) console.warn(WARN + '抓取失败');
        return null;
      } finally {
        // ★ finally 里 clearTimeout：成功/失败/超时三条路都必须清掉，否则定时器会一直
        //   挂在事件循环上（每条链接一个），进程退出都被拖慢。
        if (timer !== undefined) clearTimeout(timer);
        if (onAbort) signal.removeEventListener('abort', onAbort);
      }
    },
  };
}

export interface UrlPreviewPrefetchDeps extends UrlMetaDeps {
  isEnabled(): boolean;
  getRow(id: string): Pick<ItemRow, 'kind' | 'content' | 'deleted_at'> | null;
  getUrlPreviews(urls: string[]): UrlPreviewDTO[];
  cacheTtlMs: number;
  upsertUrlPreview(preview: UrlPreviewDTO): void;
  onPreview(): void;
}

/** 只接受本次复制的写入结果。开关变化本身不触发任何历史查询或网络请求。 */
export function createUrlPreviewPrefetcher(deps: UrlPreviewPrefetchDeps) {
  const meta = createUrlMeta(deps);
  const now = deps.now ?? Date.now;
  let generation = 0;
  const inFlight = new Map<string, AbortController>();

  async function prefetch({ id, touched }: InsertResult): Promise<void> {
    try {
      if (deps.isEnabled() !== true || touched) return;
      const row = deps.getRow(id);
      if (row?.kind !== 'link' || row.deleted_at !== null || !row.content) return;
      const url = previewUrl(row.content);
      if (!url || inFlight.has(url)) return;
      const keys = url === row.content ? [url] : [url, row.content];
      const cached = deps.getUrlPreviews(keys);
      if (cached.some((pv) => now() - pv.fetchedAt < deps.cacheTtlMs)) return;

      const batch = generation;
      const controller = new AbortController();
      inFlight.set(url, controller);
      try {
        const preview = await meta.fetchPreview(url, controller);
        if (!preview || batch !== generation || deps.isEnabled() !== true) return;
        const current = deps.getRow(id);
        if (current?.kind !== 'link' || current.deleted_at !== null || current.content !== row.content) return;
        deps.upsertUrlPreview(preview);
        deps.onPreview();
      } finally {
        // 同一地址可能已被新一批请求占用。
        if (inFlight.get(url) === controller) inFlight.delete(url);
      }
    } catch {
      console.warn(WARN + '预取失败');
    }
  }

  function cancelAll(): void {
    generation += 1;
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
  }

  return { prefetch, cancelAll };
}
