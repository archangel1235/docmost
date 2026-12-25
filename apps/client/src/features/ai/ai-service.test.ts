import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aiChat,
  aiEditor,
  aiHistory,
  aiSearch,
  aiSourceUrl,
  canReplaceAiSelection,
  clearAiHistory,
  getAiOptions,
  setAiOption,
} from "./ai-service";

afterEach(() => vi.unstubAllGlobals());

function mockResponse(data: unknown, status = 200) {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: status < 400, status, json: async () => data });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("gateway AI client", () => {
  it("uses same-origin credentials and the exact options and editor contracts", async () => {
    const fetch = mockResponse({ editor: true });
    expect(await getAiOptions()).toEqual({ editor: true });
    await setAiOption("editor", false);
    await aiEditor("translate", "Hello", "Spanish");
    expect(fetch.mock.calls[0]).toEqual([
      "/integrations/ai-data/options",
      { method: "GET", credentials: "same-origin" },
    ]);
    expect(fetch.mock.calls[1][1]).toMatchObject({
      method: "POST",
      body: '{"editor":false}',
    });
    expect(fetch.mock.calls[2][1]).toMatchObject({
      method: "POST",
      body: '{"action":"translate","content":"Hello","prompt":"Spanish"}',
    });
  });

  it("scopes chat and history to the current document and preserves workspace search", async () => {
    const fetch = mockResponse({});
    await aiChat("question", "page-1", "space-2");
    await aiHistory("page-1");
    await clearAiHistory("page-1");
    await aiSearch("question", "space-2");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      message: "question",
      pageId: "page-1",
      spaceId: "space-2",
    });
    expect(fetch.mock.calls[1]).toEqual([
      "/integrations/ai-data/chat?pageId=page-1",
      { method: "GET", credentials: "same-origin" },
    ]);
    expect(fetch.mock.calls[2][1].method).toBe("DELETE");
    expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({
      query: "question",
      spaceId: "space-2",
    });
  });

  it("reports gateway access errors without redirecting", async () => {
    mockResponse({ error: "Forbidden" }, 403);
    await expect(aiChat("question", "page-1")).rejects.toThrow("Forbidden");
  });

  it("builds native links and refuses replacement when selection or access changes", () => {
    expect(
      aiSourceUrl({
        pageId: "id",
        slugId: "slug",
        title: "Title",
        spaceSlug: "space",
      }),
    ).toBe("/s/space/p/slug");
    expect(aiSourceUrl({ pageId: "id", title: "Title" })).toBeUndefined();
    let text = "original";
    const editor = {
      isEditable: true,
      isDestroyed: false,
      state: {
        selection: { from: 1, to: 9 },
        doc: { textBetween: () => text },
      },
    };
    const selection = { from: 1, to: 9, text: "original" };
    expect(canReplaceAiSelection(editor, selection)).toBe(true);
    text = "modified";
    expect(canReplaceAiSelection(editor, selection)).toBe(false);
    text = "original";
    editor.state.selection.from = 2;
    expect(canReplaceAiSelection(editor, selection)).toBe(false);
    editor.state.selection.from = 1;
    editor.isEditable = false;
    expect(canReplaceAiSelection(editor, selection)).toBe(false);
  });
});
