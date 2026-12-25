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
import { Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AiChatPanel, ChatConversation } from "./ai-chat";
import { aiPageRoute } from "./use-current-ai-page";

const service = vi.hoisted(() => ({
  options: { chat: true, canManage: false },
  history: vi.fn(),
  chat: vi.fn(),
  clear: vi.fn(),
  page: vi.fn(),
}));
vi.mock("./use-ai-options", () => ({
  useAiOptions: () => ({ data: service.options }),
}));
vi.mock("@/features/page/queries/page-query", () => ({
  usePageQuery: service.page,
}));
vi.mock("@/main.tsx", async () => ({
  queryClient: new (await import("@tanstack/react-query")).QueryClient(),
}));
vi.mock("./ai-service", async (original) => ({
  ...(await original<typeof import("./ai-service")>()),
  aiHistory: service.history,
  aiChat: service.chat,
  clearAiHistory: service.clear,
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
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  service.options.chat = true;
  service.page.mockReturnValue({
    data: undefined,
    isPending: false,
    isError: false,
  });
});

function renderChat(pageId?: string) {
  return render(
    <Provider>
      <MantineProvider>
        <QueryClientProvider client={new QueryClient()}>
          <ChatConversation pageId={pageId} />
        </QueryClientProvider>
      </MantineProvider>
    </Provider>,
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("native chat", () => {
  it("loads only current document history and sends its resolved ID", async () => {
    service.history.mockResolvedValue({ messages: [] });
    service.chat.mockResolvedValue({ content: "Answer", sources: [] });
    renderChat("resolved-page-id");
    await waitFor(() =>
      expect(service.history).toHaveBeenCalledWith("resolved-page-id"),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Question" },
    });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByText("Answer")).toBeTruthy());
    expect(service.chat).toHaveBeenCalledWith(
      "Question",
      "resolved-page-id",
      undefined,
    );
  });

  it("keeps history, clear and close available when chat is disabled", async () => {
    service.options.chat = false;
    service.history.mockResolvedValue({
      messages: [{ role: "assistant", content: "Past answer" }],
    });
    service.clear.mockResolvedValue({ cleared: true });
    renderChat();
    expect(screen.getByText(/disabled/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    await screen.findByText("Past answer");
    fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));
    await waitFor(() => expect(service.clear).toHaveBeenCalledWith(undefined));
    await waitFor(() => expect(screen.queryByText("Past answer")).toBeNull());
  });

  it("ignores history that finishes after clear and does not clear a newer scope", async () => {
    const first = deferred<{ messages: any[] }>();
    service.history.mockImplementation((id) =>
      id === "old" ? first.promise : Promise.resolve({ messages: [] }),
    );
    service.clear.mockResolvedValue({ cleared: true });
    const { unmount } = renderChat("old");
    fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));
    await waitFor(() => expect(service.clear).toHaveBeenCalledWith("old"));
    await act(async () =>
      first.resolve({
        messages: [{ role: "assistant", content: "stale history" }],
      }),
    );
    expect(screen.queryByText("stale history")).toBeNull();
    unmount();
    renderChat("new");
    await waitFor(() => expect(service.history).toHaveBeenCalledWith("new"));
    expect(service.clear).toHaveBeenCalledTimes(1);
  });

  it("preserves a newer unsent draft when a send fails or succeeds", async () => {
    const send = deferred<any>();
    service.history.mockResolvedValue({ messages: [] });
    service.chat.mockReturnValue(send.promise);
    renderChat();
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "first" },
    });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "newer draft" },
    });
    await act(async () => send.reject(new Error("failed")));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "newer draft",
    );
    expect(screen.queryByText("first")).toBeNull();
  });

  it("preserves drafts when the conversation is closed and reopened", async () => {
    service.history.mockResolvedValue({ messages: [] });
    const store = (await import("jotai")).createStore();
    const conversation = () => (
      <Provider store={store}>
        <MantineProvider>
          <ChatConversation />
        </MantineProvider>
      </Provider>
    );
    const view = render(conversation());
    await waitFor(() => expect(service.history).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByLabelText("Loading chat history")).toBeNull(),
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "unsent" },
    });
    view.unmount();
    render(conversation());
    await waitFor(() =>
      expect(screen.queryByLabelText("Loading chat history")).toBeNull(),
    );
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "unsent",
    );
  });

  it("matches page routes independently of nested route params", () => {
    expect(aiPageRoute("/s/space/p/title-slug")).toBe("slug");
    expect(aiPageRoute("/p/title-slug")).toBe("slug");
    expect(aiPageRoute("/home")).toBeUndefined();
    expect(aiPageRoute("/base/page-id")).toBe("page-id");
  });

  it("resolves the page from layout location when nested route params are absent", async () => {
    service.history.mockResolvedValue({ messages: [] });
    service.page.mockReturnValue({
      data: { id: "resolved", slugId: "slug", spaceId: "space" },
      isPending: false,
      isError: false,
    });
    render(
      <Provider>
        <MantineProvider>
          <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter initialEntries={["/s/space/p/title-slug"]}>
              <AiChatPanel document />
            </MemoryRouter>
          </QueryClientProvider>
        </MantineProvider>
      </Provider>,
    );
    await waitFor(() =>
      expect(service.history).toHaveBeenCalledWith("resolved"),
    );
    expect(service.page).toHaveBeenCalledWith({ pageId: "slug" });
  });
});
