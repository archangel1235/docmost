import { queryClient } from "@/main.tsx";
import { getBilling, getBillingPlans } from "@/features/community/compat";
import { getSpaces, type SpaceListParams } from "@/features/space/services/space-service.ts";
import { getGroups } from "@/features/group/services/group-service.ts";
import { QueryParams } from "@/lib/types.ts";
import { getWorkspaceMembers } from "@/features/workspace/services/workspace-service.ts";
import { getLicenseInfo } from "@/features/community/compat";
import { getShares } from "@/features/share/services/share-service.ts";
import { getApiKeys, getHealth } from "@/features/community/integration-service";
import { healthKey } from "@/features/community/use-integrations";
import { getAuditLogs } from "@/features/community/compat";
import { getVerificationList } from "@/features/community/compat";
import { getScimTokens } from "@/features/community/compat";

export const prefetchWorkspaceMembers = () => {
  const params: QueryParams = { limit: 100, query: "", status: "active" };
  queryClient.prefetchQuery({
    queryKey: ["workspaceMembers", params],
    queryFn: () => getWorkspaceMembers(params),
  });
};

export const prefetchSpaces = () => {
  const params: SpaceListParams = {
    query: "",
    status: "active",
    includeMemberCount: true,
  };
  queryClient.prefetchQuery({
    queryKey: ["spaces", params],
    queryFn: () => getSpaces(params),
  });
};

export const prefetchGroups = () => {
  queryClient.prefetchQuery({
    queryKey: ["groups", {}],
    queryFn: () => getGroups({}),
  });
};

export const prefetchBilling = () => {
  queryClient.prefetchQuery({
    queryKey: ["billing"],
    queryFn: () => getBilling(),
  });

  queryClient.prefetchQuery({
    queryKey: ["billing-plans"],
    queryFn: () => getBillingPlans(),
  });
};

export const prefetchLicense = () => {
  queryClient.prefetchQuery({
    queryKey: ["license"],
    queryFn: () => getLicenseInfo(),
  });
};

export const prefetchSsoProviders = () => {
  queryClient.prefetchQuery({
    queryKey: healthKey,
    queryFn: getHealth,
  });
};

export const prefetchShares = () => {
  queryClient.prefetchQuery({
    queryKey: ["share-list", {}],
    queryFn: () => getShares({}),
  });
};

export const prefetchApiKeys = () => {
  queryClient.prefetchQuery({
    queryKey: ["community-api-keys"],
    queryFn: getApiKeys,
  });
};

export const prefetchApiKeyManagement = () => {
  prefetchApiKeys();
};

export const prefetchAuditLogs = () => {
  const params = { limit: 50 };
  queryClient.prefetchQuery({
    queryKey: ["audit-logs", params],
    queryFn: () => getAuditLogs(params),
  });
};

export const prefetchVerifiedPages = () => {
  const params = { limit: 50 };
  queryClient.prefetchQuery({
    queryKey: ["verification-list", params],
    queryFn: () => getVerificationList(params),
  });
};

export const prefetchScimTokens = () => {
  queryClient.prefetchQuery({
    queryKey: ["scim-token-list", { cursor: undefined }],
    queryFn: () => getScimTokens({}),
  });
};
