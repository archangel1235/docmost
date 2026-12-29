import { describe, expect, it, vi } from "vitest";
import {
  fetchHtmlAttachment,
  HTML_PREVIEW_CSP,
  HTML_PREVIEW_MAX_BYTES,
  HtmlPreviewTooLargeError,
  isHtmlAttachment,
  sanitizeHtmlPreview,
  trustedHtmlAttachmentUrl,
} from "./html-preview";

const origin = window.location.origin;

function read(html: string) {
  return new DOMParser().parseFromString(html, "text/html");
}

function response({ length, body, ok = true }: { length?: string; body?: unknown; ok?: boolean }) {
  return {
    ok,
    headers: { get: () => length ?? null },
    body,
    text: async () => "fallback",
  } as unknown as Response;
}

describe("HTML attachment preview", () => {
  it("recognizes HTML filenames and trusts only local Docmost attachment routes", () => {
    expect(isHtmlAttachment("Technical.HTML")).toBe(true);
    expect(isHtmlAttachment("index.htm")).toBe(true);
    expect(isHtmlAttachment("other.txt", "/api/files/id/index.html")).toBe(false);
    expect(isHtmlAttachment(undefined, "/api/files/id/index.html")).toBe(true);
    expect(isHtmlAttachment("index.html.txt")).toBe(false);
    expect(trustedHtmlAttachmentUrl("/api/files/019a-1/Technical.html")).toBe(`${origin}/api/files/019a-1/Technical.html`);
    expect(trustedHtmlAttachmentUrl("/files/id/with%20space.htm")).toBe(`${origin}/api/files/id/with%20space.htm`);
    expect(trustedHtmlAttachmentUrl(`${origin}/api/files/id/index.html`)).toBe(`${origin}/api/files/id/index.html`);
    expect(trustedHtmlAttachmentUrl("/files/public/id/index.html?jwt=abc.def-123")).toBe(`${origin}/api/files/public/id/index.html?jwt=abc.def-123`);
    for (const url of [
      "https://evil.test/api/files/id/index.html",
      "//evil.test/api/files/id/index.html",
      "/api/files/id/../index.html",
      "/api/files/id/%2e%2e%2findex.html",
      "/api/files/id/%252findex.html",
      "/api/files/id\\index.html",
      "/api/files/upload",
      "/api/files/id/index.html?other=1",
      "/files/public/id/index.html?jwt=bad%2Ftoken",
      "/files/public/id/index.html?jwt=a&jwt=b",
      "javascript:alert(1)",
      "data:text/html,hello",
    ]) expect(trustedHtmlAttachmentUrl(url), url).toBeNull();
  });

  it("preserves styled sections and data SVG while removing active content and external resources", () => {
    const external = "https://external.test/asset";
    const svg = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E";
    const source = `<!doctype html><html lang="en"><head>
      <title>Technical</title><base href="${external}"><meta http-equiv="refresh" content="0;url=${external}">
      <link rel="stylesheet" href="${external}"><style>
        @import url("${external}/font.css");
        body { font-family: 'Google font', Arial, sans-serif; color: navy; }
        .page { width: 210mm; } @media (max-width: 820px) { .page { width: 100%; } }
        .remote { background: url('${external}/image'); }
        .local { background: url('${svg}'); }
      </style></head><body class="report" style="color: navy">
      <script>window.alert('bad')</script><iframe src="${external}"></iframe>
      <form action="${external}"><button>text</button></form>
      <a href="${external}" onclick="alert(1)">link</a><a href="#section">anchor</a>
      <img src="${svg}" onerror="alert(1)"><img src="${external}" srcset="${external} 2x">
      <img src="${svg}" srcset="${external} 1x, ${svg} 2x">
      <div style="background: url(${external}); color: red">styled</div>
      ${Array.from({ length: 8 }, (_, i) => `<section id="section-${i}"><h2>Section ${i}</h2></section>`).join("")}
      </body></html>`;
    const parser = vi.spyOn(DOMParser.prototype, "parseFromString");
    const safe = sanitizeHtmlPreview(source);
    expect(parser).not.toHaveBeenCalled();
    parser.mockRestore();
    const parsed = read(safe);
    expect(safe).toContain(HTML_PREVIEW_CSP);
    expect(parsed.querySelector("title")?.textContent).toBe("Technical");
    expect(parsed.querySelector("body")?.getAttribute("class")).toBe("report");
    expect(parsed.querySelectorAll("section")).toHaveLength(8);
    expect(parsed.querySelector("style")?.textContent).toContain("width: 210mm");
    expect(parsed.querySelector("style")?.textContent).toContain("@media (max-width: 820px)");
    expect(parsed.querySelector("style")?.textContent).toContain("font-family: 'Google font', Arial");
    expect(parsed.querySelector("style")?.textContent).toContain(svg);
    expect(parsed.querySelector("style")?.textContent).not.toContain("@import");
    expect(parsed.querySelector("style")?.textContent).not.toContain(external);
    expect(parsed.querySelector("div")?.getAttribute("style")).not.toContain(external);
    expect(parsed.querySelectorAll('script, iframe, form, button, meta[http-equiv="refresh"], link, base')).toHaveLength(0);
    expect(parsed.querySelectorAll("a[href], [onclick], [onerror]")).toHaveLength(0);
    expect(parsed.querySelectorAll("img[src]")).toHaveLength(2);
    expect(parsed.querySelectorAll("img")[1].hasAttribute("srcset")).toBe(false);
    expect(parsed.querySelectorAll("img")[2].getAttribute("srcset")).toContain(svg);
    expect(safe).not.toContain(external);
  });

  it("does not mistake wrapper-looking text for actual HTML wrappers", () => {
    const safe = sanitizeHtmlPreview(`<html><head><style>.x::after { content: "<body class='fake'>"; }</style></head><body class="real"><p>ok</p></body></html>`);
    expect(read(safe).querySelector("body")?.getAttribute("class")).toBe("real");
    expect(read(safe).querySelector("style")?.textContent).toContain("fake");
    expect(read(safe).querySelector("body")?.textContent).toContain("ok");
  });

  it("strips escaped remote CSS and disallows non-image data, navigation and nested templates", () => {
    const safe = sanitizeHtmlPreview(`<style>
      @\\69mport "https://evil.test";
      .x { background: u\\72l(https://evil.test/x); width: expression(alert(1)); }
      .y { background: url(data:text/html,evil); }
    </style><template><img src="https://evil.test"></template>
    <svg><a href="https://evil.test"><text>link</text></a><foreignObject><img src="https://evil.test"></foreignObject></svg>
    <img src="data:text/html,evil"><a href="javascript:alert(1)">text</a>`);
    expect(safe).not.toContain("evil");
    expect(safe).not.toContain("template");
    expect(safe).not.toContain("expression");
    expect(safe).not.toContain("foreignObject");
  });

  it("keeps safe raw or base64 SVG data but rejects SVG with active content", () => {
    const raw = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>';
    const encoded = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>')}`;
    const active = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')}`;
    const safe = sanitizeHtmlPreview(`<img src='${raw}'><img src="${encoded}"><img src="${active}">`);
    expect(read(safe).querySelectorAll("img[src]")).toHaveLength(2);
    expect(safe).not.toContain(active);
  });

  it("checks response headers and streamed bytes, and stops the reader on overflow", async () => {
    const cancel = vi.fn().mockResolvedValue(undefined);
    const fetch = vi.fn().mockResolvedValueOnce(response({ length: String(HTML_PREVIEW_MAX_BYTES + 1), body: { cancel } }));
    vi.stubGlobal("fetch", fetch);
    try {
      await expect(fetchHtmlAttachment(`${origin}/api/files/id/index.html`, new AbortController().signal)).rejects.toBeInstanceOf(HtmlPreviewTooLargeError);
      expect(cancel).toHaveBeenCalledOnce();

      const cancelReader = vi.fn().mockResolvedValue(undefined);
      const releaseLock = vi.fn();
      fetch.mockResolvedValueOnce(response({ body: { getReader: () => ({
        read: vi.fn().mockResolvedValue({ value: new Uint8Array(HTML_PREVIEW_MAX_BYTES + 1), done: false }),
        cancel: cancelReader, releaseLock,
      }) } }));
      await expect(fetchHtmlAttachment(`${origin}/api/files/id/index.html`, new AbortController().signal)).rejects.toBeInstanceOf(HtmlPreviewTooLargeError);
      expect(cancelReader).toHaveBeenCalledOnce();
      expect(releaseLock).toHaveBeenCalledOnce();
      expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: "same-origin", redirect: "error", referrerPolicy: "no-referrer" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rejects non-success responses and decodes bounded multi-chunk UTF-8", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ ok: false }));
    const bytes = new TextEncoder().encode("<p>café</p>");
    const body = new ReadableStream({ start(controller) {
      controller.enqueue(bytes.slice(0, 5));
      controller.enqueue(bytes.slice(5));
      controller.close();
    } });
    fetch.mockResolvedValueOnce(response({ body }));
    vi.stubGlobal("fetch", fetch);
    try {
      await expect(fetchHtmlAttachment(`${origin}/api/files/id/index.html`, new AbortController().signal)).rejects.toThrow("Could not load");
      await expect(fetchHtmlAttachment(`${origin}/api/files/id/index.html`, new AbortController().signal)).resolves.toBe("<p>café</p>");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
