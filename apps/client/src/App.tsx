import { lazy, Suspense, useEffect } from "react";
import { usePrintColorScheme } from "@/hooks/use-print-color-scheme";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "@/components/layouts/global/layout.tsx";
import WorkspaceLocaleLayout from "@/features/workspace/components/workspace-locale-layout.tsx";
import { Error404 } from "@/components/ui/error-404.tsx";
import { PageRoute } from "@/pages/page/page-route";
import { MAIN_CONTENT_ID } from "@/components/ui/skip-to-main.tsx";
import { isBetaBaseForms, isCloud } from "@/lib/config.ts";
import { lazyWithPrefetch, prefetchLazyComponents } from "@/lib/lazy-prefetch.ts";
import { useTranslation } from "react-i18next";
import { useRedirectToCloudSelect } from "@/features/community/compat";
import { useTrackOrigin } from "@/hooks/use-track-origin";
import { AnnouncementBanners } from "@/features/community/compat";
import { IntegrationSettings } from "@/features/community/integration-settings";
import { useSearchParams } from "react-router-dom";
import { GoogleOnlyAuthGate } from "@/features/auth/components/google-only-auth";


const SetupWorkspace = lazyWithPrefetch(() => import("@/pages/auth/setup-workspace.tsx"));
const LoginPage = lazyWithPrefetch(() => import("@/pages/auth/login"));
const Home = lazyWithPrefetch(() => import("@/pages/dashboard/home"));
const AccountSettings = lazyWithPrefetch(
  () => import("@/pages/settings/account/account-settings"),
);
const WorkspaceMembers = lazyWithPrefetch(
  () => import("@/pages/settings/workspace/workspace-members"),
);
const WorkspaceSettings = lazyWithPrefetch(
  () => import("@/pages/settings/workspace/workspace-settings"),
);
const Groups = lazyWithPrefetch(() => import("@/pages/settings/group/groups"));
const GroupInfo = lazyWithPrefetch(() => import("./pages/settings/group/group-info"));
const Spaces = lazyWithPrefetch(() => import("@/pages/settings/space/spaces.tsx"));
const AccountPreferences = lazyWithPrefetch(
  () => import("@/pages/settings/account/account-preferences.tsx"),
);
const SpaceHome = lazyWithPrefetch(() => import("@/pages/space/space-home.tsx"));
const PageRedirect = lazyWithPrefetch(() => import("@/pages/page/page-redirect.tsx"));
const InviteSignup = lazyWithPrefetch(() => import("@/pages/auth/invite-signup.tsx"));
const ForgotPassword = lazyWithPrefetch(() => import("@/pages/auth/forgot-password.tsx"));
const PasswordReset = lazyWithPrefetch(() => import("./pages/auth/password-reset"));
const Billing = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const CloudLogin = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const CreateWorkspace = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const Security = lazyWithPrefetch(() => import("@/features/community/integration-settings").then((m) => ({ default: () => <m.IntegrationSettings tab="sso" /> })));
const License = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const SharedPage = lazyWithPrefetch(() => import("@/pages/share/shared-page.tsx"));
const PdfRenderPage = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const Shares = lazyWithPrefetch(() => import("@/pages/settings/shares/shares.tsx"));
const ShareLayout = lazyWithPrefetch(
  () => import("@/features/share/components/share-layout.tsx"),
);
const ShareRedirect = lazyWithPrefetch(() => import("@/pages/share/share-redirect.tsx"));
const PublicSpacePage = lazyWithPrefetch(
  () => import("@/pages/public-space/public-space-page.tsx"),
);
const PublicSpaceLayout = lazyWithPrefetch(
  () => import("@/features/public-space/components/public-space-layout.tsx"),
);
const PublicSpaceDirectoryPage = lazyWithPrefetch(
  () => import("@/pages/public-space/public-space-directory-page.tsx"),
);
const SpacesPage = lazyWithPrefetch(() => import("@/pages/spaces/spaces.tsx"));
const PublicFormPage = lazyWithPrefetch(
  () => import("@/features/community/unavailable"),
);
const MfaChallengePage = lazyWithPrefetch(() =>
  import("@/features/community/unavailable"),
);
const MfaSetupRequiredPage = lazyWithPrefetch(() =>
  import("@/features/community/unavailable"),
);
const SpaceTrash = lazyWithPrefetch(() => import("@/pages/space/space-trash.tsx"));
const UserApiKeys = lazyWithPrefetch(() => import("@/features/community/integration-settings").then((m) => ({ default: () => <m.IntegrationSettings tab="api" /> })));
const WorkspaceApiKeys = lazyWithPrefetch(
  () => import("@/features/community/integration-settings").then((m) => ({ default: () => <m.IntegrationSettings tab="api" /> })),
);
const AiSettings = lazyWithPrefetch(() => import("@/features/ai/ai-settings"));
const McpSettings = lazyWithPrefetch(() => import("@/features/community/integration-settings").then((m) => ({ default: () => <m.IntegrationSettings tab="mcp" /> })));
const BasePage = lazyWithPrefetch(() => import("@/pages/page/community-base-page"));
const AuditLogs = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const VerifiedPages = lazyWithPrefetch(
  () => import("@/features/community/unavailable"),
);
const Announcements = lazyWithPrefetch(
  () => import("@/features/community/unavailable"),
);
const TemplateList = lazyWithPrefetch(() => import("@/features/community/templates"));
const PersonalSpace = lazyWithPrefetch(() => import("@/features/community/personal-space"));
const FavoritesPage = lazyWithPrefetch(() => import("@/pages/favorites/favorites-page"));
const UserProfilePage = lazyWithPrefetch(() => import("@/pages/user/user-profile-page"));
const AiChat = lazyWithPrefetch(() => import("@/features/ai/ai-chat"));
const AiLegacyTools = lazyWithPrefetch(() => import("@/features/ai/ai-legacy-tools").then((m) => ({ default: m.AiLegacyTools })));
const VerifyEmail = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const SsoError = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const LabelPage = lazyWithPrefetch(() => import("@/pages/label/label-page"));
const OAuthConsent = lazyWithPrefetch(() => import("@/features/community/unavailable"));
const Integrations = lazyWithPrefetch(
  () => import("@/features/integration/pages/integrations.tsx"),
);
const Connections = lazyWithPrefetch(
  () => import("@/features/integration/pages/connections.tsx"),
);
// Dev-only component gallery; production builds drop it.
const UiKitPage = import.meta.env.DEV
  ? lazy(() => import("@/theme/ui-kit/ui-kit-page"))
  : null;

function LegacyAi() {
  const [params] = useSearchParams();
  const tab = params.get("tab");
  return tab === "settings" ? <AiSettings /> : tab === "chat" ? <AiChat /> : <AiLegacyTools editor={tab === "editor"} />;
}

export default function App() {
  const { t } = useTranslation();
  useRedirectToCloudSelect();
  useTrackOrigin();
  usePrintColorScheme();

  useEffect(() => {
    // the dev server would transform every route module on each reload
    if (import.meta.env.DEV) {
      return;
    }
    const timer = setTimeout(prefetchLazyComponents, 3000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Suspense fallback={null}>
      <Routes>
        <Route index element={<Navigate to="/home" />} />

        <Route element={<WorkspaceLocaleLayout />}>
          <Route path={"/login"} element={<LoginPage />} />
          <Route path={"/sso/error"} element={<SsoError />} />
          <Route path={"/signup"} element={<GoogleOnlyAuthGate><Error404 /></GoogleOnlyAuthGate>} />
          <Route path={"/invites/:invitationId"} element={<GoogleOnlyAuthGate allowInvitation><InviteSignup /></GoogleOnlyAuthGate>} />
          <Route path={"/forgot-password"} element={<GoogleOnlyAuthGate><ForgotPassword /></GoogleOnlyAuthGate>} />
          <Route path={"/password-reset"} element={<GoogleOnlyAuthGate><PasswordReset /></GoogleOnlyAuthGate>} />
          <Route path={"/login/mfa"} element={<MfaChallengePage />} />
          <Route
            path={"/login/mfa/setup"}
            element={<MfaSetupRequiredPage />}
          />
          <Route path={"/oauth/consent"} element={<OAuthConsent />} />

          <Route element={<ShareLayout />}>
            <Route
              path={"/share/:shareId/p/:pageSlug"}
              element={<SharedPage />}
            />
            <Route path={"/share/p/:pageSlug"} element={<SharedPage />} />
          </Route>
          <Route path={"/share/:shareId"} element={<ShareRedirect />} />

          <Route path={"/docs"} element={<PublicSpaceDirectoryPage />} />
          <Route element={<PublicSpaceLayout />}>
            <Route path={"/docs/:spaceSlug"} element={<PublicSpacePage />} />
            <Route
              path={"/docs/:spaceSlug/:pageSlug"}
              element={<PublicSpacePage />}
            />
          </Route>

          {isBetaBaseForms() && (
            <Route path={"/forms/:formKey"} element={<PublicFormPage />} />
          )}

          <Route
            path="*"
            element={
              <>
                <AnnouncementBanners surface="public" />
                <main id={MAIN_CONTENT_ID} tabIndex={-1}>
                  <Error404 />
                </main>
              </>
            }
          />
        </Route>

        {!isCloud() && (
          <Route path={"/setup/register"} element={<SetupWorkspace />} />
        )}

        {isCloud() && (
          <>
            <Route path={"/create"} element={<CreateWorkspace />} />
            <Route path={"/select"} element={<CloudLogin />} />
            <Route path={"/verify-email"} element={<VerifyEmail />} />
          </>
        )}

        <Route path={"/pdf-render/:pageId"} element={<PdfRenderPage />} />
        {UiKitPage && <Route path={"/dev/ui-kit"} element={<UiKitPage />} />}
        <Route path={"/p/:pageSlug"} element={<PageRedirect />} />
        <Route
          path={"/integrations/slack/link"}
          element={
            <Navigate to="/settings/account/connections?connect=slack" replace />
          }
        />

        <Route element={<Layout />}>
          <Route path={"/home"} element={<Home />} />
          <Route path={"/ai"} element={<AiChat />} />
          <Route path={"/ai/chat/:chatId"} element={<AiChat />} />
          <Route path={"/integrations/settings"} element={<IntegrationSettings />} />
          <Route path={"/integrations/personal"} element={<PersonalSpace />} />
          <Route path={"/integrations/templates"} element={<TemplateList />} />
          <Route path={"/integrations/ai"} element={<LegacyAi />} />
          <Route path={"/spaces"} element={<SpacesPage />} />
          <Route path={"/favorites"} element={<FavoritesPage />} />
          <Route path={"/people/:userId"} element={<UserProfilePage />} />
          <Route path={"/labels/:labelName"} element={<LabelPage />} />
          <Route path={"/templates"} element={<TemplateList />} />
          <Route
            path={"/templates/:templateId"}
            element={<TemplateList />}
          />
          <Route path={"/s/:spaceSlug"} element={<SpaceHome />} />
          <Route path={"/s/:spaceSlug/trash"} element={<SpaceTrash />} />
          <Route
            path={"/s/:spaceSlug/p/:pageSlug"}
            element={<PageRoute />}
          />

          <Route path={"/base/:pageId"} element={<BasePage />} />

          <Route path={"/settings"}>
            <Route path={"account/profile"} element={<AccountSettings />} />
            <Route
              path={"account/preferences"}
              element={<AccountPreferences />}
            />
            <Route path={"account/api-keys"} element={<UserApiKeys />} />
            <Route
              path={"account/api-keys/authorized-apps"}
              element={<UserApiKeys />}
            />
            <Route path={"account/connections"} element={<Connections />} />
            <Route path={"workspace"} element={<WorkspaceSettings />} />
            <Route path={"members"} element={<WorkspaceMembers />} />
            <Route path={"api-keys"} element={<WorkspaceApiKeys />} />
            <Route path={"groups"} element={<Groups />} />
            <Route path={"groups/:groupId"} element={<GroupInfo />} />
            <Route path={"spaces"} element={<Spaces />} />
            <Route path={"sharing"} element={<Shares />} />
            <Route path={"security"} element={<Security />} />
            <Route path={"ai"} element={<AiSettings />} />
            <Route path={"ai/mcp"} element={<McpSettings />} />
            <Route path={"audit"} element={<AuditLogs />} />
            <Route path={"audit/siem"} element={<AuditLogs />} />
            <Route
              path={"siem"}
              element={<Navigate to="/settings/audit/siem" replace />}
            />
            <Route path={"verifications"} element={<VerifiedPages />} />
            <Route path={"integrations"} element={<Integrations />} />
            <Route path={"announcements"} element={<Announcements />} />
            {!isCloud() && <Route path={"license"} element={<License />} />}
            {isCloud() && <Route path={"billing"} element={<Billing />} />}
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
