import { MantineProvider } from "@mantine/core";
import type { NodeViewProps } from "@tiptap/react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import AttachmentView from "./attachment-view";
import { HTML_PREVIEW_MAX_BYTES } from "./html-preview";
import { HTML_PREVIEW_WIDTH } from "./html-attachment-preview";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, options?: Record<string, unknown>) =>
    key.replace("{{limit}}", String(options?.limit ?? "")) }),
}));

const url = "/api/files/id/Technical.html";
const origin = window.location.origin;
const observers = new Map<Element, ResizeObserverCallback>();

class TestResizeObserver {
  targets = new Set<Element>();
  constructor(private callback: ResizeObserverCallback) {}
  observe(target: Element) {
    this.targets.add(target);
    observers.set(target, this.callback);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
    observers.delete(target);
  }
  disconnect() {
    this.targets.forEach((target) => observers.delete(target));
    this.targets.clear();
  }
}

function resize(target: Element, width: number, height: number) {
  const callback = observers.get(target);
  if (!callback) throw new Error("No ResizeObserver for preview");
  const entry = {
    target,
    contentRect: { x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height },
    contentBoxSize: [{ inlineSize: width, blockSize: height }],
  } as unknown as ResizeObserverEntry;
  act(() => callback([entry], {} as ResizeObserver));
}

function props(attrs: Record<string, unknown> = {}, editable = false) {
  return {
    editor: { isEditable: editable },
    node: { attrs: { url, name: "Technical.html", size: 637000, ...attrs }, nodeSize: 1 },
    getPos: () => 0,
    selected: false,
  } as unknown as NodeViewProps;
}

function view(attrs?: Record<string, unknown>, editable = false) {
  return <MantineProvider env="test"><AttachmentView {...props(attrs, editable)} /></MantineProvider>;
}

function response(text = "<p>safe</p>", length?: number) {
  return {
    ok: true,
    headers: { get: () => length === undefined ? null : String(length) },
    text: async () => text,
  } as unknown as Response;
}

describe("AttachmentView HTML preview", () => {
  beforeAll(() => {
    vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(),
      removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    vi.stubGlobal("ResizeObserver", TestResizeObserver);
  });
  afterEach(() => { cleanup(); observers.clear(); vi.clearAllMocks(); });
  afterAll(() => vi.unstubAllGlobals());

  it("shows a visible accessible toggle and original download in read-only views; loads only when opened", async () => {
    const fetch = vi.fn().mockResolvedValue(response("<h2>safe</h2>"));
    vi.stubGlobal("fetch", fetch);
    const { container } = render(view());
    const toggle = screen.getByRole("button", { name: "Preview HTML" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    const original = screen.getByRole("link", { name: "Download" });
    expect(original.getAttribute("href")).toBe(`${origin}${url}`);
    expect(original.getAttribute("download")).toBe("Technical.html");
    expect(container.querySelector("iframe")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("status")).toBeTruthy();
    await waitFor(() => expect(container.querySelector("iframe")).not.toBeNull());
    const iframe = container.querySelector("iframe")!;
    expect(iframe.title).toBe("Technical.html");
    expect(iframe.getAttribute("sandbox")).toBe("");
    expect(iframe.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(iframe.getAttribute("srcdoc")).toContain("<h2>safe</h2>");
    expect(iframe.getAttribute("src")).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();

    fireEvent.click(toggle);
    expect(container.querySelector("iframe")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("aborts in-flight requests when closed, replaced or unmounted and ignores late results", async () => {
    let resolve: (value: Response) => void = () => {};
    const fetch = vi.fn().mockImplementation(() => new Promise<Response>((done) => { resolve = done; }));
    vi.stubGlobal("fetch", fetch);
    const { container, rerender, unmount } = render(view());
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    const firstSignal = fetch.mock.calls[0][1].signal as AbortSignal;
    expect(firstSignal.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    expect(firstSignal.aborted).toBe(true);
    resolve(response("<p>stale</p>"));
    await waitFor(() => expect(container.querySelector("iframe")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    const secondSignal = fetch.mock.calls[1][1].signal as AbortSignal;
    rerender(view({ url: "/api/files/id/Next.htm", name: "Next.htm" }));
    expect(secondSignal.aborted).toBe(true);
    const thirdSignal = fetch.mock.calls[2][1].signal as AbortSignal;
    unmount();
    expect(thirdSignal.aborted).toBe(true);
  });

  it("shows known and streamed size errors, and network errors without losing download", async () => {
    const fetch = vi.fn().mockResolvedValue(response("", HTML_PREVIEW_MAX_BYTES + 1));
    vi.stubGlobal("fetch", fetch);
    const { rerender } = render(view({ size: HTML_PREVIEW_MAX_BYTES + 1 }));
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    expect(screen.getByRole("alert").textContent).toContain("2 MB");
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Download" })).toBeTruthy();

    rerender(view({ size: 1 }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("2 MB");

    fetch.mockRejectedValueOnce(new Error("failed"));
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Could not load");
    expect(screen.getByRole("link", { name: "Download" })).toBeTruthy();
  });

  it("never fetches arbitrary URLs and does not offer HTML preview to other files", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { rerender } = render(view({ url: "https://evil.test/index.html" }));
    expect(screen.queryByRole("button", { name: "Preview HTML" })).toBeNull();
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe("https://evil.test/index.html");
    expect(fetch).not.toHaveBeenCalled();
    rerender(view({ url: "javascript:alert(1)" }));
    expect(screen.queryByRole("link", { name: "Download" })).toBeNull();
    rerender(view({ url: "/api/files/id/report.pdf", name: "report.pdf" }));
    expect(screen.queryByRole("button", { name: "Preview HTML" })).toBeNull();
    fireEvent.mouseEnter(screen.getByText("report.pdf").closest("[data-drag-handle]")!);
    expect(screen.getByRole("link", { name: "Download" }).getAttribute("href")).toBe(`${origin}/api/files/id/report.pdf`);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fits the entire desktop document to narrow devices and resizes without reloading", async () => {
    const fetch = vi.fn().mockResolvedValue(response("<section>fixed A4</section>"));
    vi.stubGlobal("fetch", fetch);
    const { container } = render(view());
    fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
    await waitFor(() => expect(container.querySelector("iframe")).not.toBeNull());
    const iframe = container.querySelector("iframe")!;
    const viewport = container.querySelector("[data-html-preview-viewport]")!;

    resize(viewport, 375, 600);
    await waitFor(() => expect(iframe.style.transform).toBe(`scale(${375 / HTML_PREVIEW_WIDTH})`));
    expect(viewport.getAttribute("data-measured")).toBe("true");
    expect(iframe.style.width).toBe(`${HTML_PREVIEW_WIDTH}px`);
    expect(Number.parseFloat(iframe.style.height) * (375 / HTML_PREVIEW_WIDTH)).toBeCloseTo(600);

    resize(viewport, 700, 650);
    await waitFor(() => expect(iframe.style.transform).toBe(`scale(${700 / HTML_PREVIEW_WIDTH})`));
    expect(Number.parseFloat(iframe.style.height) * (700 / HTML_PREVIEW_WIDTH)).toBeCloseTo(650);

    resize(viewport, 1000, 700);
    await waitFor(() => expect(iframe.style.transform).toBe("scale(1)"));
    expect(iframe.style.width).toBe("1000px");
    expect(iframe.style.height).toBe("700px");
    expect(container.querySelector("iframe")).toBe(iframe);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("falls back to scrolling when ResizeObserver is unavailable", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response()));
    try {
      const { container } = render(view());
      fireEvent.click(screen.getByRole("button", { name: "Preview HTML" }));
      await waitFor(() => expect(container.querySelector("iframe")).not.toBeNull());
      const iframe = container.querySelector("iframe")!;
      expect(iframe.style.width).toBe(`${HTML_PREVIEW_WIDTH}px`);
      expect(iframe.style.transform).toBe("scale(1)");
      expect(iframe.parentElement?.parentElement?.hasAttribute("data-measured")).toBe(false);
    } finally {
      vi.stubGlobal("ResizeObserver", TestResizeObserver);
    }
  });
});
