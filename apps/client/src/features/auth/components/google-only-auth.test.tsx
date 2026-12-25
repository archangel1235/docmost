import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { LoginForm } from "./login-form";
import { GoogleOnlyAuthGate } from "./google-only-auth";
import AccountSettings from "@/pages/settings/account/account-settings";
import { IntegrationSettings } from "@/features/community/integration-settings";
import { InviteSignUpForm } from "./invite-sign-up-form";

const state = vi.hoisted(() => ({
  workspace: {
    data: undefined as any,
    isPending: false,
    isLoading: false,
    isError: false,
    error: undefined as any,
    refetch: vi.fn(),
  },
  health: {
    data: undefined as any,
    isPending: false,
    isLoading: false,
    isError: false,
    error: undefined as any,
    refetch: vi.fn(),
  },
  invitation: {
    data: undefined as any,
    isError: false,
  },
}));

vi.mock("@/features/workspace/queries/workspace-query", () => ({
  useWorkspacePublicDataQuery: () => state.workspace,
  useGetInvitationQuery: () => state.invitation,
}));
vi.mock("@/features/community/use-integrations", () => ({
  useIntegrationHealth: () => state.health,
}));
vi.mock("@/features/auth/hooks/use-auth", () => ({
  default: () => ({
    signIn: vi.fn(),
    invitationSignup: vi.fn(),
    isLoading: false,
  }),
}));
vi.mock("@/features/auth/hooks/use-redirect-if-authenticated.ts", () => ({
  useRedirectIfAuthenticated: () => {},
}));
vi.mock("@/hooks/use-user-role", () => ({
  default: () => ({ isOwner: true }),
}));
vi.mock("@/features/user/components/account-avatar", () => ({
  default: () => null,
}));
vi.mock("@/features/user/components/account-name-form", () => ({
  default: () => null,
}));
vi.mock("@/features/user/components/change-email", () => ({
  default: () => null,
}));
vi.mock("@/features/user/components/account-mfa-section", () => ({
  AccountMfaSection: () => null,
}));
vi.mock("@/features/session/components/session-list", () => ({
  default: () => null,
}));
vi.mock("@/components/ui/document-title.tsx", () => ({
  DocumentTitle: () => null,
}));
vi.mock("@/components/settings/settings-title.tsx", () => ({
  default: () => null,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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

beforeEach(() => {
  Object.assign(state.workspace, {
    data: undefined,
    isPending: false,
    isLoading: false,
    isError: false,
    error: undefined,
  });
  Object.assign(state.health, {
    data: undefined,
    isPending: false,
    isLoading: false,
    isError: false,
    error: undefined,
  });
  Object.assign(state.invitation, { data: undefined, isError: false });
});
afterEach(cleanup);

function mount(component: React.ReactNode, path = "/login") {
  return render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[path]}>{component}</MemoryRouter>
    </MantineProvider>,
  );
}

function workspace(enforceSso: boolean) {
  state.workspace.data = { enforceSso };
}

function health(
  googleConfigured: boolean,
  googleOnly = false,
  googleSignup = false,
) {
  state.health.data = {
    status: "ok",
    googleConfigured,
    googleOnly,
    googleSignup,
  };
}

function expectNoPassword() {
  expect(screen.queryByLabelText("Email")).toBeNull();
  expect(screen.queryByLabelText("Password")).toBeNull();
  expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
  expect(
    screen.queryByRole("link", { name: "Forgot your password?" }),
  ).toBeNull();
  expect(screen.queryByText("or")).toBeNull();
}

describe("Google-only authentication", () => {
  it("shows only Google when the effective public workspace enforces SSO", () => {
    workspace(true);
    health(true, true);
    mount(<LoginForm />);
    expect(
      screen
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href"),
    ).toBe("/integrations/google/login");
    expectNoPassword();
  });

  it("honors health enforcement while public data is loading", () => {
    state.workspace.isPending = true;
    health(true, true);
    mount(<LoginForm />);
    expect(
      screen.getByRole("link", { name: "Continue with Google" }),
    ).toBeTruthy();
    expectNoPassword();
  });

  it("keeps password UI hidden while loading or when the public workspace fails", () => {
    state.workspace.isPending = true;
    state.health.isPending = true;
    const view = mount(<LoginForm />);
    expect(screen.getByLabelText("Loading sign-in options")).toBeTruthy();
    expectNoPassword();
    view.unmount();
    state.workspace.isPending = false;
    state.workspace.isError = true;
    state.workspace.error = { response: { status: 503 } };
    state.health.isPending = false;
    state.health.isError = true;
    mount(<LoginForm />);
    expect(screen.getByText("Sign-in is unavailable")).toBeTruthy();
    expectNoPassword();
  });

  it("does not render direct password forms during an initial public request", () => {
    state.workspace.isLoading = true;
    mount(
      <GoogleOnlyAuthGate>
        <div>Alternate form</div>
      </GoogleOnlyAuthGate>,
      "/forgot-password",
    );
    expect(screen.getByLabelText("Loading sign-in options")).toBeTruthy();
    expect(screen.queryByText("Alternate form")).toBeNull();
  });

  it("shows a useful unavailable state without password fallback when Google is unavailable", () => {
    workspace(true);
    state.health.isError = true;
    mount(<LoginForm />);
    expect(
      (
        screen.getByRole("button", {
          name: "Continue with Google",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        "Google sign-in is unavailable. Please try again later or contact your workspace administrator.",
      ),
    ).toBeTruthy();
    expectNoPassword();
  });

  it("preserves optional Google and password sign-in when disabled", () => {
    workspace(false);
    health(true);
    mount(<LoginForm />);
    expect(
      screen.getByRole("link", { name: "Continue with Google" }),
    ).toBeTruthy();
    expect(screen.getByText("or")).toBeTruthy();
    expect(screen.getByLabelText("Email")).toBeTruthy();
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Forgot your password?" }),
    ).toBeTruthy();
  });

  it("preserves native-only login when Google is not configured", () => {
    workspace(false);
    health(false);
    mount(<LoginForm />);
    expect(
      screen.queryByRole("link", { name: "Continue with Google" }),
    ).toBeNull();
    expect(screen.queryByText("or")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeTruthy();
  });

  it("shows explicit signup and approval information when enabled", () => {
    workspace(true);
    health(true, true, true);
    mount(<LoginForm />);
    expect(
      screen
        .getByRole("link", { name: "Continue with Google" })
        .getAttribute("href"),
    ).toBe("/integrations/google/login");
    expect(
      screen
        .getByRole("link", { name: "Sign up with Google" })
        .getAttribute("href"),
    ).toBe("/integrations/google/login?signup=1");
    expect(
      screen.getByText(/Matching invited users can join directly/),
    ).toBeTruthy();
    expectNoPassword();
  });

  it("shows no access yet and sign-in after approval on the pending callback", () => {
    workspace(true);
    health(true, true, true);
    mount(<LoginForm />, "/login?google=pending");
    expect(screen.getByText("Access is not available yet")).toBeTruthy();
    expect(screen.getByText(/sign in with Google after approval/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Continue with Google" }),
    ).toBeTruthy();
    expectNoPassword();
  });

  it("explains signup-required callbacks and preserves explicit signup", () => {
    workspace(true);
    health(true, true, true);
    mount(<LoginForm />, "/login?google=signup-required");
    expect(screen.getByText("Google signup is required")).toBeTruthy();
    expect(
      screen.getByText(/Use Sign up with Google to request access/),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Sign up with Google" }),
    ).toBeTruthy();
    expectNoPassword();
  });

  it("keeps signup hidden when disabled", () => {
    workspace(false);
    health(true);
    mount(<LoginForm />);
    expect(
      screen.queryByRole("link", { name: "Sign up with Google" }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeTruthy();
  });

  it("allows an invitation to use matching Google email without passwords", () => {
    workspace(true);
    health(true, true, true);
    state.invitation.data = {
      id: "invite-1",
      email: "invited@example.com",
      enforceSso: false,
    };
    mount(
      <Routes>
        <Route
          path="/invites/:invitationId"
          element={
            <GoogleOnlyAuthGate allowInvitation>
              <InviteSignUpForm />
            </GoogleOnlyAuthGate>
          }
        />
      </Routes>,
      "/invites/invite-1?token=test",
    );
    expect(
      screen.getByText(
        /Sign in with the Google email that matches this invitation: invited@example.com/,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Continue with Google" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Sign up with Google" }),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign Up" })).toBeNull();
  });

  it("preserves invitation password signup when Google signup is disabled", () => {
    workspace(false);
    health(false);
    state.invitation.data = {
      id: "invite-1",
      email: "invited@example.com",
      enforceSso: false,
    };
    mount(
      <Routes>
        <Route path="/invites/:invitationId" element={<InviteSignUpForm />} />
      </Routes>,
      "/invites/invite-1",
    );
    expect(screen.getByLabelText("Password")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign Up" })).toBeTruthy();
  });

  it.each([
    "/forgot-password",
    "/password-reset",
    "/invites/example",
    "/signup",
  ])("redirects direct alternative route %s to Google-only login", (path) => {
    workspace(true);
    health(true, true);
    mount(
      <Routes>
        <Route path="/login" element={<div>Google-only login</div>} />
        <Route
          path={path}
          element={
            <GoogleOnlyAuthGate>
              <div>Alternate form</div>
            </GoogleOnlyAuthGate>
          }
        />
      </Routes>,
      path,
    );
    expect(screen.getByText("Google-only login")).toBeTruthy();
    expect(screen.queryByText("Alternate form")).toBeNull();
  });

  it("leaves alternative routes and account password controls available by default", () => {
    workspace(false);
    health(false);
    const view = mount(
      <GoogleOnlyAuthGate>
        <div>Alternate form</div>
      </GoogleOnlyAuthGate>,
      "/forgot-password",
    );
    expect(screen.getByText("Alternate form")).toBeTruthy();
    view.unmount();
    mount(<AccountSettings />);
    expect(
      screen.getByRole("button", { name: "Change password" }),
    ).toBeTruthy();
  });

  it("hides account password controls when Google-only is enforced", () => {
    workspace(true);
    health(true, true);
    mount(<AccountSettings />);
    expect(
      screen.queryByRole("button", { name: "Change password" }),
    ).toBeNull();
    expect(
      screen.getByText(
        "Password sign-in is disabled. Use Google to manage your account password.",
      ),
    ).toBeTruthy();
  });

  it("reflects Google-only status and configuration in Security settings", () => {
    workspace(true);
    health(false, true);
    mount(<IntegrationSettings tab="sso" />);
    expect(
      screen.getByText(
        "Google-only sign-in is enabled for this workspace. Password sign-in and recovery are unavailable.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Google-only sign-in is enabled, but Google SSO is not configured. Password sign-in is unavailable.",
      ),
    ).toBeTruthy();
  });
});
