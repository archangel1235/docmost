import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Provider, useAtomValue } from "jotai";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import GlobalSidebar from "@/components/layouts/global/global-sidebar";
import {
  aiChatDraftsAtom,
  asideStateAtom,
} from "@/components/layouts/global/hooks/atoms/sidebar-atom";
import HomeAiPrompt from "@/features/home/components/home-ai-prompt";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/features/ai/use-ai-options", () => ({
  useAiOptions: () => ({ data: { chat: true } }),
}));
vi.mock("@/features/favorite/queries/favorite-query", () => ({
  prefetchFavorites: vi.fn(),
  useFavoritesQuery: () => ({ data: undefined, isPending: false }),
}));
vi.mock(
  "@/features/workspace/components/members/components/workspace-invite-form",
  () => ({ WorkspaceInviteForm: () => null }),
);
vi.mock("@/features/space/queries/space-query", () => ({
  prefetchSpace: vi.fn(),
  prefetchSpacesPage: vi.fn(),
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
afterEach(cleanup);

function State() {
  const aside = useAtomValue(asideStateAtom);
  const drafts = useAtomValue(aiChatDraftsAtom);
  const location = useLocation();
  return (
    <>
      <output aria-label="route">{location.pathname}</output>
      <output aria-label="pane">{JSON.stringify(aside)}</output>
      <output aria-label="draft">{drafts.workspace}</output>
    </>
  );
}

function renderActions(component: React.ReactNode) {
  return render(
    <Provider>
      <MantineProvider>
        <MemoryRouter initialEntries={["/home"]}>
          {component}
          <State />
        </MemoryRouter>
      </MantineProvider>
    </Provider>,
  );
}

describe("AI pane entry points", () => {
  it("opens the home prompt in the pane without leaving the current route", () => {
    renderActions(<HomeAiPrompt />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "A draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByLabelText("route").textContent).toBe("/home");
    expect(screen.getByLabelText("pane").textContent).toBe(
      '{"tab":"chat","isAsideOpen":true}',
    );
    expect(screen.getByLabelText("draft").textContent).toBe("A draft");
  });

  it("opens the global sidebar action in place and exposes native templates", () => {
    renderActions(<GlobalSidebar />);
    expect(screen.getByRole("link", { name: "Templates" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI Chat" }));
    expect(screen.getByLabelText("route").textContent).toBe("/home");
    expect(screen.getByLabelText("pane").textContent).toBe(
      '{"tab":"chat","isAsideOpen":true}',
    );
  });
});
