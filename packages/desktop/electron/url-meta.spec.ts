/**
 * 链接预览抓取的用例（url-meta.ts 验收）。
 *
 * ★ 全程不发真实网络请求：fetchImpl 从 UrlMetaDeps 注入替身。
 *   本模块最该被盯住的恰恰是**失败路径**（超时、非 2xx、超大响应、内网地址），
 *   这些都只有靠替身才测得出来。
 */
import { describe, expect, it, vi } from 'vitest';
import type { UrlPreviewDTO } from '@clipchan/core';
import { createUrlMeta, createUrlPreviewPrefetcher } from './url-meta';
import type { UrlMetaDeps, UrlPreviewPrefetchDeps } from './url-meta';

/** 假响应：只实现 createUrlMeta 真正读的三个成员。 */
interface FakeResponse {
  ok: boolean;
  status: number;
  text: () => Promise<string>;
  headers?: { get(name: string): string | null };
}

function resp(html: string, ok = true, status = 200): FakeResponse {
  return { ok, status, text: () => Promise.resolve(html) };
}

/** 记下每次被请求的地址；behavior 决定返回什么。 */
function spyFetch(behavior: (url: string) => Promise<FakeResponse>) {
  const calls: string[] = [];
  const fn = (url: string): Promise<FakeResponse> => {
    calls.push(url);
    return behavior(url);
  };
  return { fn, calls };
}

/** 造一个只换了 fetchImpl 的 deps，其余保持默认。 */
function depsOf(fetchImpl: UrlMetaDeps['fetchImpl'], extra: Partial<UrlMetaDeps> = {}): UrlMetaDeps {
  return { fetchImpl, ...extra };
}

const HTML_WITH_TITLE =
  '<html><head><meta property="og:title" content="示例标题"><title>标签标题</title></head><body>x</body></html>';

describe('createUrlMeta.fetchPreview 正常路径', () => {
  it('抓取成功时返回 url/title/domain/iconUrl/fetchedAt 五个字段', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn, { now: () => 1_700_000_000_000 }));

    const pv = await api.fetchPreview('https://www.example.com/a/b?x=1');
    expect(pv).not.toBeNull();
    // og:title 优先于 <title>（规则在 core 的 extractMeta 里）
    expect(pv?.title).toBe('示例标题');
    // domain 去掉 www. 前缀
    expect(pv?.domain).toBe('example.com');
    // ★ 图标只用链接自身主机，绝不含第三方
    expect(pv?.iconUrl).toBe('https://www.example.com/favicon.ico');
    expect(pv?.fetchedAt).toBe(1_700_000_000_000);
    // url 是归一化后的字符串（缓存主键）
    expect(pv?.url).toBe('https://www.example.com/a/b?x=1');
  });

  it('标题缺失时用域名兜底，绝不返回空标题', async () => {
    const spy = spyFetch(() => Promise.resolve(resp('<html><head></head><body>无标题</body></html>')));
    const api = createUrlMeta(depsOf(spy.fn));

    const pv = await api.fetchPreview('https://blog.example.org/post');
    expect(pv?.title).toBe('blog.example.org');
    expect(pv?.domain).toBe('blog.example.org');
  });

  it('只对显式 HTTP(S) 地址发请求，不自动补协议', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn));

    expect(await api.fetchPreview('example.com/x')).toBeNull();
    expect(await api.fetchPreview('www.example.com/x')).toBeNull();
    expect(spy.calls).toEqual([]);
  });

  it('fetchedAt 用注入的 now，而不是系统时钟', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn, { now: () => 42 }));

    expect((await api.fetchPreview('https://example.com/'))?.fetchedAt).toBe(42);
  });

  it('两个不同 url 各自独立，互不串味', async () => {
    const spy = spyFetch((url) =>
      Promise.resolve(resp('<title>' + url + '</title>')),
    );
    const api = createUrlMeta(depsOf(spy.fn));

    const a = await api.fetchPreview('https://a.example.com/');
    const b = await api.fetchPreview('https://b.example.com/');
    expect(a?.title).toBe('https://a.example.com/');
    expect(b?.title).toBe('https://b.example.com/');
    expect(a?.url).not.toBe(b?.url);
    expect(spy.calls.length).toBe(2);
  });
});

describe('createUrlMeta.fetchPreview 拒绝路径（不发请求）', () => {
  it('shouldFetchUrl 拒绝的内网地址根本不调用 fetchImpl', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn));

    const pv = await api.fetchPreview('http://192.168.1.1/admin');
    expect(pv).toBeNull();
    // ★ 关键断言：不是"抓了但丢掉"，而是一个请求都没发出去
    expect(spy.calls.length).toBe(0);
  });

  it('本机地址同样一个请求都不发', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn));

    expect(await api.fetchPreview('http://localhost:3000/x')).toBeNull();
    expect(await api.fetchPreview('http://127.0.0.1/')).toBeNull();
    expect(spy.calls.length).toBe(0);
  });

  it('非法 URL 返回 null 且不调用 fetchImpl', async () => {
    const spy = spyFetch(() => Promise.resolve(resp(HTML_WITH_TITLE)));
    const api = createUrlMeta(depsOf(spy.fn));

    // 带空格的"URL"多半是误判的正文；javascript: 这种协议一律不认
    expect(await api.fetchPreview('这不是 一个链接')).toBeNull();
    expect(await api.fetchPreview('javascript:alert(1)')).toBeNull();
    expect(await api.fetchPreview('')).toBeNull();
    expect(spy.calls.length).toBe(0);
  });
});

describe('createUrlMeta.fetchPreview 失败路径（永不抛）', () => {
  it('非 2xx 返回 null', async () => {
    const spy = spyFetch(() => Promise.resolve(resp('<title>x</title>', false, 404)));
    const api = createUrlMeta(depsOf(spy.fn));

    expect(await api.fetchPreview('https://example.com/404')).toBeNull();
    expect(spy.calls.length).toBe(1);
  });

  it('响应体超过 maxBytes 返回 null（不截断解析）', async () => {
    const big = '<title>x</title>' + 'a'.repeat(64);
    const spy = spyFetch(() => Promise.resolve(resp(big)));
    const api = createUrlMeta(depsOf(spy.fn, { maxBytes: 16 }));

    expect(await api.fetchPreview('https://example.com/big')).toBeNull();
  });

  it('fetch 永不 resolve 时按超时返回 null，且耗时远小于默认预算', async () => {
    const spy = spyFetch(() => new Promise<FakeResponse>(() => {}));
    const api = createUrlMeta(depsOf(spy.fn, { timeoutMs: 20 }));

    const started = Date.now();
    const pv = await api.fetchPreview('https://example.com/hang');
    const elapsed = Date.now() - started;
    expect(pv).toBeNull();
    // 20ms 的超时预算，2s 是极宽松的上界：只证明"确实超时退出"而不是挂死
    expect(elapsed).toBeLessThan(2000);
    expect(spy.calls).toHaveLength(1);
  });

  it('读 body 卡住也走同一条超时预算', async () => {
    const spy = spyFetch(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        text: () => new Promise<string>(() => {}),
      }),
    );
    const api = createUrlMeta(depsOf(spy.fn, { timeoutMs: 20 }));

    const started = Date.now();
    expect(await api.fetchPreview('https://example.com/slow-body')).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);
    expect(spy.calls).toHaveLength(1);
  });

  it('fetchImpl 抛异常时返回 null，日志只记录错误类别', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spy = spyFetch((url) => Promise.reject(new Error('ECONNREFUSED ' + url)));
    const api = createUrlMeta(depsOf(spy.fn));

    try {
      await expect(api.fetchPreview('https://example.com/?param=private')).resolves.toBeNull();
      expect(warn.mock.calls).toEqual([['[url-meta] 抓取失败']]);
    } finally {
      warn.mockRestore();
    }
  });

  it('超时后 abort 会被发出去（让配合的 fetch 释放 socket）', async () => {
    let aborted = false;
    const api = createUrlMeta({
      timeoutMs: 20,
      fetchImpl: (_url, init) =>
        new Promise<FakeResponse>(() => {
          init?.signal?.addEventListener('abort', () => {
            aborted = true;
          });
        }),
    });

    expect(await api.fetchPreview('https://example.com/abort')).toBeNull();
    expect(aborted).toBe(true);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const NEW = { id: 'new', touched: false };
const URL_TEXT = 'https://example.com/post?x=1';
const NOW = 10_000;
const TTL = 1000;
const active = (content = URL_TEXT) => ({ kind: 'link', deleted_at: null, content });

function prefetchFixture() {
  const isEnabled = vi.fn(() => true);
  const getRow = vi.fn<UrlPreviewPrefetchDeps['getRow']>(() => active());
  const cache = new Map<string, UrlPreviewDTO>();
  const getUrlPreviews = vi.fn((urls: string[]) => urls.flatMap((url) => cache.get(url) ?? []));
  const upsertUrlPreview = vi.fn((pv: UrlPreviewDTO) => { cache.set(pv.url, pv); });
  const onPreview = vi.fn();
  const fetchImpl = vi.fn<UrlMetaDeps['fetchImpl']>().mockResolvedValue(resp(HTML_WITH_TITLE));
  const now = vi.fn(() => NOW);
  const api = createUrlPreviewPrefetcher({
    isEnabled, getRow, getUrlPreviews, upsertUrlPreview, onPreview, fetchImpl, now, cacheTtlMs: TTL,
  });
  return { ...api, isEnabled, getRow, getUrlPreviews, cache, upsertUrlPreview, onPreview, fetchImpl, now };
}

describe('链接预取仅处理用户开启后的新增记录', () => {
  it('关闭时不读行、不查缓存、不请求，随后开启也不回扫', async () => {
    const f = prefetchFixture();
    f.isEnabled.mockReturnValue(false);
    await f.prefetch(NEW);
    f.isEnabled.mockReturnValue(true);
    expect(f.getRow).not.toHaveBeenCalled();
    expect(f.getUrlPreviews).not.toHaveBeenCalled();
    expect(f.fetchImpl).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });

  it('重复复制已存在的记录，即使没有缓存也不请求', async () => {
    const f = prefetchFixture();
    await f.prefetch({ id: NEW.id, touched: true });
    expect(f.getRow).not.toHaveBeenCalled();
    expect(f.fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['  HTTPS://EXAMPLE.COM/post?x=1  ', URL_TEXT],
    ['http://Example.COM/@user', 'http://example.com/@user'],
  ])('新增合格链接 %s 只请求页面一次，按归一化键写入并广播', async (content, url) => {
    const f = prefetchFixture();
    f.getRow.mockReturnValue(active(content));
    await f.prefetch(NEW);
    expect(f.getRow.mock.calls).toEqual([[NEW.id], [NEW.id]]);
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.fetchImpl).toHaveBeenCalledWith(url, expect.objectContaining({ redirect: 'manual' }));
    expect(f.upsertUrlPreview).toHaveBeenCalledTimes(1);
    expect(f.cache.get(url)).toMatchObject({ url, title: '示例标题', fetchedAt: NOW });
    expect(f.onPreview).toHaveBeenCalledTimes(1);
    await f.prefetch({ id: 'another', touched: false });
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.onPreview).toHaveBeenCalledTimes(1);
  });

  it('新鲜原文键兼容命中，达到缓存期限才允许新记录重新获取', async () => {
    const f = prefetchFixture();
    const raw = 'HTTPS://EXAMPLE.COM/post?x=1';
    f.getRow.mockReturnValue(active(raw));
    f.cache.set(raw, { url: raw, title: '旧标题', domain: 'example.com', iconUrl: '', fetchedAt: NOW - TTL + 1 });
    await f.prefetch(NEW);
    expect(f.fetchImpl).not.toHaveBeenCalled();
    f.now.mockReturnValue(NOW + 1);
    await f.prefetch({ id: 'later', touched: false });
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.cache.get(URL_TEXT)?.title).toBe('示例标题');
  });

  it.each([
    'www.example.com', 'example.com/path', '//example.com', 'ftp://example.com/',
    'https://', 'https://example.com/ two', 'http://localhost:8000', 'http://127.0.0.1',
    'https://192.168.1.1', 'http://172.16.0.1', 'http://10.0.0.1', 'http://[::1]/',
    'http://169.254.1.1/', 'http://localhost./', 'http://dev.localhost/', 'http://printer.local./',
    'http://printer.local/', 'https://user@example.com', 'http://user:pass@example.com/',
    'https://@example.com/', 'https://:pass@example.com/',
  ])('跳过 %s', async (content) => {
    const f = prefetchFixture();
    f.getRow.mockReturnValue(active(content));
    await f.prefetch(NEW);
    expect(f.fetchImpl).not.toHaveBeenCalled();
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });

  it('行缺失、非链接、无内容或已软删都不请求', async () => {
    const f = prefetchFixture();
    for (const row of [null, { ...active(), kind: 'text' }, { ...active(), content: null }, { ...active(), deleted_at: 0 }]) {
      f.getRow.mockReturnValue(row);
      await f.prefetch(NEW);
    }
    expect(f.fetchImpl).not.toHaveBeenCalled();
  });

  it('重定向不追加请求、不读响应体、不缓存', async () => {
    const f = prefetchFixture();
    const text = vi.fn(async () => HTML_WITH_TITLE);
    f.fetchImpl.mockResolvedValue({ ok: false, status: 302, text, headers: { get: () => 'https://other.example.com' } });
    await f.prefetch(NEW);
    expect(f.fetchImpl).toHaveBeenCalledTimes(1);
    expect(f.fetchImpl.mock.calls[0]?.[1]?.redirect).toBe('manual');
    expect(text).not.toHaveBeenCalled();
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });
});

describe('链接预取取消和写回校验', () => {
  it('关闭立即中止全部请求，忽略不响应信号的迟到结果', async () => {
    const f = prefetchFixture();
    const pending = deferred<FakeResponse>();
    const onAbort = vi.fn();
    f.fetchImpl.mockImplementation((_url, init) => {
      init?.signal?.addEventListener('abort', onAbort);
      return pending.promise;
    });
    f.getRow.mockImplementation((id) => active('https://example.com/' + id));
    const first = f.prefetch(NEW);
    const second = f.prefetch({ id: 'second', touched: false });
    f.isEnabled.mockReturnValue(false);
    f.cancelAll();
    expect(onAbort).toHaveBeenCalledTimes(2);
    await Promise.all([first, second]);
    pending.resolve(resp(HTML_WITH_TITLE));
    await f.prefetch(NEW);
    expect(f.fetchImpl).toHaveBeenCalledTimes(2);
    expect(f.getRow).toHaveBeenCalledTimes(2);
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });

  it('开 → 关 → 开后同一地址可以重新请求，旧批次不会覆盖新批次或解除去重', async () => {
    const f = prefetchFixture();
    const oldBody = deferred<string>();
    const reading = deferred<void>();
    const fresh = deferred<FakeResponse>();
    f.fetchImpl
      .mockResolvedValueOnce({
        ok: true, status: 200,
        text: () => {
          reading.resolve();
          return oldBody.promise;
        },
      })
      .mockReturnValueOnce(fresh.promise);
    const previous = f.prefetch(NEW);
    await reading.promise;
    f.isEnabled.mockReturnValue(false);
    f.cancelAll();
    f.isEnabled.mockReturnValue(true);
    const next = f.prefetch({ id: 'next', touched: false });
    oldBody.resolve('<title>旧批次</title>');
    await previous;
    expect(f.fetchImpl.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(f.fetchImpl.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
    await f.prefetch({ id: 'same-url', touched: false });
    expect(f.fetchImpl).toHaveBeenCalledTimes(2);
    fresh.resolve(resp('<title>新批次</title>'));
    await next;
    expect(f.cache.get(URL_TEXT)?.title).toBe('新批次');
    expect(f.upsertUrlPreview).toHaveBeenCalledTimes(1);
    expect(f.onPreview).toHaveBeenCalledTimes(1);
  });

  it('页面已解析、结果尚未写入时取消，开关再次为真也丢弃上一批', async () => {
    const f = prefetchFixture();
    // fetchedAt 是抓取器返回完整结果前的最后一步，此时中止信号无法撤销解析。
    f.now.mockImplementationOnce(() => {
      f.cancelAll();
      return NOW;
    });
    await f.prefetch(NEW);
    expect(f.now).toHaveBeenCalledOnce();
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });

  it('请求完成时再次检查开关，即使没有调用 cancelAll 也不写入', async () => {
    const f = prefetchFixture();
    const pending = f.prefetch(NEW);
    f.isEnabled.mockReturnValue(false);
    await pending;
    expect(f.fetchImpl).toHaveBeenCalledOnce();
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });

  it.each([
    { change: '软删', row: { ...active(), deleted_at: NOW } },
    { change: '硬删', row: null },
    { change: '改为文本', row: { ...active(), kind: 'text' } },
    { change: '替换链接', row: active('https://example.com/changed') },
  ])('请求中记录被$change 后不写库也不广播', async ({ row }) => {
    const f = prefetchFixture();
    const pending = f.prefetch(NEW);
    f.getRow.mockReturnValue(row);
    await pending;
    expect(f.fetchImpl).toHaveBeenCalledOnce();
    expect(f.getRow).toHaveBeenCalledTimes(2);
    expect(f.upsertUrlPreview).not.toHaveBeenCalled();
    expect(f.onPreview).not.toHaveBeenCalled();
  });
});
