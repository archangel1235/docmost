import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/core";
import { EditorAiMenu } from "./ai-editor-menu";

const service = vi.hoisted(() => ({
  options: { editor: true },
  editor: vi.fn(),
  markdown: vi.fn(),
}));
vi.mock("./use-ai-options", () => ({
  useAiOptions: () => ({ data: service.options }),
}));
vi.mock("./ai-service", async (original) => ({
  ...(await original<typeof import("./ai-service")>()),
  aiEditor: service.editor,
}));
vi.mock("@docmost/editor-ext", () => ({ markdownToHtml: service.markdown }));
vi.mock("@tiptap/pm/model", () => ({
  DOMParser: { fromSchema: () => ({ parseSlice: () => ({}) }) },
}));

beforeAll(() => {
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as any;
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  if (!document.fonts)
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {} },
    });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((ok) => {
    resolve = ok;
  });
  return { promise, resolve };
}

function mockEditor() {
  const listeners = new Map<string, Set<() => void>>();
  const editor = {
    isDestroyed: false,
    isEditable: true,
    schema: {},
    state: {
      selection: { from: 1, to: 4 },
      doc: { textBetween: (from: number, to: number) => `${from}:${to}` },
    },
    on: (event: string, cb: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(cb);
    },
    off: (event: string, cb: () => void) => {
      listeners.get(event)?.delete(cb);
    },
    chain: vi.fn(),
  };
  return {
    editor,
    select(from: number, to: number) {
      editor.state.selection = { from, to };
      act(() =>
        listeners.get("selectionUpdate")?.forEach((listener) => listener()),
      );
    },
  };
}

function renderEditor(editor: ReturnType<typeof mockEditor>["editor"]) {
  return render(
    <MantineProvider>
      <QueryClientProvider client={new QueryClient()}>
        <EditorAiMenu editor={editor as unknown as Editor} />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("native AI editor pane", () => {
  it("discards an in-flight result when the selection changes", async () => {
    const request = deferred<{ content: string }>();
    service.editor.mockReturnValue(request.promise);
    const { editor, select } = mockEditor();
    renderEditor(editor);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    select(5, 8);
    await act(async () => request.resolve({ content: "stale" }));
    expect(screen.queryByDisplayValue("stale")).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Replace selection" }),
    ).toBeNull();
  });

  it("discards in-flight results after closing", async () => {
    const request = deferred<{ content: string }>();
    service.editor.mockReturnValue(request.promise);
    const { editor } = mockEditor();
    const { unmount } = renderEditor(editor);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    unmount();
    await act(async () => request.resolve({ content: "stale" }));
    expect(screen.queryByDisplayValue("stale")).toBeNull();
  });

  it("rechecks selection after asynchronous Markdown conversion", async () => {
    const conversion = deferred<string>();
    service.editor.mockResolvedValue({ content: "preview" });
    service.markdown.mockReturnValue(conversion.promise);
    const { editor, select } = mockEditor();
    renderEditor(editor);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await screen.findByDisplayValue("preview");
    fireEvent.click(screen.getByRole("button", { name: "Replace selection" }));
    select(5, 8);
    await act(async () => conversion.resolve("<p>preview</p>"));
    expect(editor.chain).not.toHaveBeenCalled();
  });
});
