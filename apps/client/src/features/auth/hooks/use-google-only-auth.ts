import { useWorkspacePublicDataQuery } from "@/features/workspace/queries/workspace-query";
import { useIntegrationHealth } from "@/features/community/use-integrations";

export function useGoogleOnlyAuth() {
  const workspace = useWorkspacePublicDataQuery();
  const health = useIntegrationHealth();
  const googleOnly =
    workspace.data?.enforceSso === true || health.data?.googleOnly === true;
  const passwordAllowed =
    !!workspace.data && workspace.data.enforceSso !== true && !googleOnly;
  const status = workspace.error?.["response"]?.status;
  return {
    googleOnly,
    passwordAllowed,
    workspace,
    health,
    notFound:
      workspace.isError &&
      status === 404 &&
      !googleOnly &&
      health.data?.googleSignup !== true,
    unavailable: workspace.isError && status !== 404 && !googleOnly,
  };
}
