import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GoogleSignIn } from "./google-sign-in";
import { IntegrationSettings } from "./integration-settings";
import PersonalSpace from "./personal-space";
import Templates from "./templates";
import { WorkspaceOptions } from "./workspace-options";
import { CommunitySourceLink } from "./source-link";
import { AiLegacyTools } from "@/features/ai/ai-legacy-tools";

vi.mock("@/hooks/use-user-role", () => ({
  default: () => ({ isOwner: true, isAdmin: true }),
}));
vi.mock("@/main.tsx", async () => ({
  queryClient: new (await import("@tanstack/react-query")).QueryClient(),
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
  vi.unstubAllGlobals();
});

function mockFetch(data: Record<string, unknown>) {
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    const path = String(url);
    return {
      ok: true,
      status: 200,
      json: async () => data[path] ?? (options?.method === "POST" ? {} : []),
    };
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function mount(component: React.ReactNode, path = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>{component}</MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

describe("native integrations", () => {
  it("shows Google sign-in only when health reports it configured", async () => {
    mockFetch({
      "/integrations/health": { status: "ok", googleConfigured: true },
    });
    mount(<GoogleSignIn />);
    const link = await screen.findByRole("link", {
      name: "Continue with Google",
    });
    expect(link.getAttribute("href")).toBe("/integrations/google/login");
  });

  it("hides Google sign-in when not configured and links the AGPL source", async () => {
    mockFetch({
      "/integrations/health": { status: "ok", googleConfigured: false },
    });
    mount(
      <>
        <GoogleSignIn />
        <CommunitySourceLink />
      </>,
    );
    const source = screen.getByRole("link", {
      name: "Community fork source (AGPL)",
    });
    expect(source.getAttribute("href")).toBe(
      "https://github.com/archangel1235/docmost/tree/community-v0.98.2",
    );
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();
  });

  it("renders MCP setup at the direct legacy integration URL", async () => {
    mount(<IntegrationSettings />, "/integrations/settings?tab=mcp");
    expect(screen.getByRole("heading", { name: "MCP setup" })).toBeTruthy();
    expect(screen.getByText(`${window.location.origin}/mcp`)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Manage API keys" })
        .getAttribute("href"),
    ).toBe("/settings/api-keys");
  });

  it("shows owner API keys and sends revocation in the unwrapped contract", async () => {
    const fetch = mockFetch({
      "/integrations/keys": [{ name: "automation", scopes: "read" }],
      "/integrations/keys/revoke": { revoked: true },
    });
    mount(<IntegrationSettings tab="api" />);
    await screen.findByText("automation");
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    fireEvent.click(screen.getByRole("button", { name: "Revoke key" }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/integrations/keys/revoke",
        expect.objectContaining({
          method: "POST",
          body: '{"name":"automation"}',
        }),
      ),
    );
  });

  it("offers personal space creation and reports the disabled workspace option", async () => {
    mockFetch({
      "/integrations/personal-space": {
        space: null,
        suggestedName: "My space",
        enabled: false,
      },
    });
    mount(<PersonalSpace />);
    await screen.findByText("Personal spaces are disabled for this workspace.");
    expect(
      (
        screen.getByRole("button", {
          name: "Create personal space",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("textbox", { name: "Space name" }) as HTMLInputElement)
        .value,
    ).toBe("My space");
  });

  it("updates native workspace options with a single boolean", async () => {
    const fetch = mockFetch({
      "/integrations/workspace-options": {
        personal: true,
        templates: true,
        canManage: true,
      },
    });
    mount(<WorkspaceOptions />);
    const toggle = await screen.findByRole("switch", {
      name: "Toggle allow members to create templates",
    });
    await waitFor(() =>
      expect((toggle as HTMLInputElement).checked).toBe(true),
    );
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/integrations/workspace-options",
        expect.objectContaining({
          method: "POST",
          body: '{"templates":false}',
        }),
      ),
    );
  });

  it("renders native templates and opens an editable template", async () => {
    const item = {
      id: "t1",
      space_id: "s1",
      title: "Template",
      content: "# Body",
      canEdit: true,
    };
    const fetch = mockFetch({
      "/integrations/template-data": {
        items: [item],
        spaces: [
          {
            id: "s1",
            slug: "space",
            name: "Space",
            membership: { role: "admin" },
          },
        ],
        enabled: true,
      },
      "/integrations/template-data/t1": item,
    });
    mount(<Templates />, "/templates");
    await screen.findByText("Template");
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        "/integrations/template-data/t1",
        expect.objectContaining({ method: "GET" }),
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "Edit template" }),
    ).toBeTruthy();
  });

  it("serves a native AI search at the legacy integration route", async () => {
    const fetch = mockFetch({
      "/integrations/ai-data/options": { search: true },
      "/integrations/ai-data/search": { answer: "Native answer" },
    });
    mount(<AiLegacyTools />, "/integrations/ai?tab=search&q=question");
    const button = screen.getByRole("button", { name: "Ask AI" });
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(button);
    expect(await screen.findByText("Native answer")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/integrations/ai-data/search",
      expect.objectContaining({ method: "POST", body: '{"query":"question"}' }),
    );
  });
});
