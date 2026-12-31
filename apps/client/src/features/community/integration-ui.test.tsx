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
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { GoogleSignIn } from "./google-sign-in";
import { IntegrationSettings } from "./integration-settings";
import PersonalSpace from "./personal-space";
import Templates from "./templates";
import { WorkspaceOptions } from "./workspace-options";
import { CommunitySourceLink } from "./source-link";
import { AiLegacyTools } from "@/features/ai/ai-legacy-tools";

const role = vi.hoisted(() => ({ isOwner: true, isAdmin: true }));
vi.mock("@/hooks/use-user-role", () => ({
  default: () => role,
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
  beforeEach(() => {
    role.isOwner = true;
    role.isAdmin = true;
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

  it("preserves only a fixed MCP consent continuation in Google sign-in", async () => {
    mockFetch({
      "/integrations/health": { status: "ok", googleConfigured: true, googleSignup: true },
    });
    const flow = "f".repeat(43);
    mount(<GoogleSignIn />, `/login?redirect=${encodeURIComponent(`/oauth/consent?flow=${flow}`)}`);
    const link = await screen.findByRole("link", { name: "Continue with Google" });
    expect(link.getAttribute("href")).toBe(`/integrations/google/login?mcp=${flow}`);
    expect(screen.getByRole("link", { name: "Sign up with Google" }).getAttribute("href")).toBe(`/integrations/google/login?mcp=${flow}&signup=1`);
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

  it("shows Google signup requests to owners and refetches after approve and reject", async () => {
    const items = [
      {
        id: "r1",
        email: "first@example.com",
        name: "First",
        createdAt: "2026-12-25T12:00:00Z",
      },
      {
        id: "r2",
        email: "second@example.com",
        name: "Second",
        createdAt: "2026-12-25T12:00:00Z",
      },
    ];
    const data = {
      "/integrations/health": {
        status: "ok",
        googleConfigured: true,
        googleSignup: true,
      },
      "/integrations/google/requests": { items },
      "/integrations/google/requests/r1/approve": { ok: true },
      "/integrations/google/requests/r2/reject": { ok: true },
    };
    const fetch = mockFetch(data);
    mount(<IntegrationSettings tab="sso" />);
    expect(await screen.findByText("first@example.com")).toBeTruthy();
    expect(
      screen.getByText(
        "Google sign-in is available to workspace members. New users can request access with Google.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/configured for the Docmost owner/)).toBeNull();
    expect(
      screen.getByText(
        /ordinary member access through the workspace’s default group/,
      ),
    ).toBeTruthy();
    data["/integrations/google/requests"] = { items: [items[1]] };
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]);
    await waitFor(() =>
      expect(screen.queryByText("first@example.com")).toBeNull(),
    );
    expect(fetch).toHaveBeenCalledWith(
      "/integrations/google/requests/r1/approve",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
    data["/integrations/google/requests"] = { items: [] };
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(
      await screen.findByText("No pending Google access requests."),
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/integrations/google/requests/r2/reject",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
    expect(
      fetch.mock.calls.filter(
        ([path]) => path === "/integrations/google/requests",
      ),
    ).toHaveLength(3);
  });

  it("does not request Google access management for non-owners or when signup is off", async () => {
    const fetch = mockFetch({
      "/integrations/health": {
        status: "ok",
        googleConfigured: true,
        googleSignup: true,
      },
    });
    role.isOwner = false;
    mount(<IntegrationSettings tab="sso" />);
    expect(
      screen.getByText(
        "Only the workspace owner can manage these integrations.",
      ),
    ).toBeTruthy();
    expect(
      fetch.mock.calls.some(
        ([path]) => path === "/integrations/google/requests",
      ),
    ).toBe(false);
    cleanup();
    role.isOwner = true;
    fetch.mockClear();
    const disabledFetch = mockFetch({
      "/integrations/health": {
        status: "ok",
        googleConfigured: true,
        googleSignup: false,
      },
    });
    mount(<IntegrationSettings tab="sso" />);
    await screen.findByRole("link", { name: "Continue with Google" });
    expect(
      screen.queryByRole("heading", { name: "Google access requests" }),
    ).toBeNull();
    expect(
      disabledFetch.mock.calls.some(
        ([path]) => path === "/integrations/google/requests",
      ),
    ).toBe(false);
  });

  it("reports Google access request failures without hiding the list", async () => {
    const fetch = mockFetch({
      "/integrations/health": {
        status: "ok",
        googleConfigured: true,
        googleSignup: true,
      },
      "/integrations/google/requests": {
        items: [
          {
            id: "r1",
            email: "first@example.com",
            name: "First",
            createdAt: "2026-12-25T12:00:00Z",
          },
        ],
      },
    });
    fetch.mockImplementation(async (url) => ({
      ok: String(url) !== "/integrations/google/requests/r1/approve",
      status:
        String(url) === "/integrations/google/requests/r1/approve" ? 403 : 200,
      json: async () =>
        String(url) === "/integrations/google/requests/r1/approve"
          ? { error: "Forbidden" }
          : String(url) === "/integrations/health"
            ? { status: "ok", googleConfigured: true, googleSignup: true }
            : {
                items: [
                  {
                    id: "r1",
                    email: "first@example.com",
                    name: "First",
                    createdAt: "2026-12-25T12:00:00Z",
                  },
                ],
              },
    }));
    mount(<IntegrationSettings tab="sso" />);
    await screen.findByText("first@example.com");
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("Forbidden")).toBeTruthy();
    expect(screen.getByText("first@example.com")).toBeTruthy();
  });

  it("shows a loading state while owner Google access requests are fetched", async () => {
    const fetch = mockFetch({
      "/integrations/health": {
        status: "ok",
        googleConfigured: true,
        googleSignup: true,
      },
    });
    let release!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    fetch.mockImplementation(async (url) => {
      if (url === "/integrations/google/requests")
        return { ok: true, status: 200, json: async () => pending };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "ok",
          googleConfigured: true,
          googleSignup: true,
        }),
      };
    });
    mount(<IntegrationSettings tab="sso" />);
    expect(
      await screen.findByLabelText("Loading Google access requests"),
    ).toBeTruthy();
    release({ items: [] });
    expect(
      await screen.findByText("No pending Google access requests."),
    ).toBeTruthy();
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
