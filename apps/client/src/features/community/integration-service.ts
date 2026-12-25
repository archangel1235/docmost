export const COMMUNITY_SOURCE =
  "https://github.com/archangel1235/docmost/tree/community-v0.98.2";
const root = "/integrations";

export type WorkspaceOptions = {
  personal: boolean;
  templates: boolean;
  canManage: boolean;
};
export type IntegrationHealth = {
  status: string;
  googleConfigured: boolean;
  googleOnly?: boolean;
  googleSignup?: boolean;
};
export type GoogleAccessRequest = {
  id: string;
  email: string;
  name: string;
  createdAt: string | number;
};
export type IntegrationSpace = {
  id: string;
  name: string;
  slug: string;
  membership?: { role?: string };
};
export type PersonalSpace = {
  space: IntegrationSpace | null;
  suggestedName?: string;
  enabled?: boolean;
};
export type Template = {
  id: string;
  workspace_id?: string;
  space_id: string;
  title: string;
  content: string;
  created_by?: string;
  created?: number;
  updated?: number;
  canEdit?: boolean;
};
export type TemplateList = {
  items: Template[];
  spaces: IntegrationSpace[];
  enabled: boolean;
};
export type ApiKey = { name: string; scopes: string };

export async function integrationRequest<T>(
  path: string,
  method = "GET",
  body?: object,
): Promise<T> {
  const response = await fetch(`${root}/${path}`, {
    method,
    credentials: "same-origin",
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data.error === "string") message = data.error;
      else if (typeof data.message === "string") message = data.message;
    } catch {
      /* use HTTP status */
    }
    throw new Error(message);
  }
  return response.json();
}

export const getHealth = () => integrationRequest<IntegrationHealth>("health");
export const getGoogleAccessRequests = () =>
  integrationRequest<{ items: GoogleAccessRequest[] }>("google/requests");
export const decideGoogleAccessRequest = (
  id: string,
  decision: "approve" | "reject",
) =>
  integrationRequest<{ ok: boolean }>(
    `google/requests/${encodeURIComponent(id)}/${decision}`,
    "POST",
    {},
  );
export const getWorkspaceOptions = () =>
  integrationRequest<WorkspaceOptions>("workspace-options");
export const setWorkspaceOption = (
  key: "personal" | "templates",
  enabled: boolean,
) =>
  integrationRequest<WorkspaceOptions>("workspace-options", "POST", {
    [key]: enabled,
  });
export const getPersonalSpace = () =>
  integrationRequest<PersonalSpace>("personal-space");
export const createPersonalSpace = (name: string) =>
  integrationRequest<PersonalSpace>("personal-space", "POST", { name });
export const getTemplates = () =>
  integrationRequest<TemplateList>("template-data");
export const getTemplate = (id: string) =>
  integrationRequest<Template>(`template-data/${encodeURIComponent(id)}`);
export const saveTemplate = (
  data: { spaceId: string; title: string; content: string },
  id?: string,
) =>
  integrationRequest<Template>(
    `template-data${id ? `/${encodeURIComponent(id)}` : ""}`,
    id ? "PUT" : "POST",
    data,
  );
export const deleteTemplate = (id: string) =>
  integrationRequest<{ deleted: boolean }>(
    `template-data/${encodeURIComponent(id)}`,
    "DELETE",
  );
export const useTemplate = (
  id: string,
  data: { title?: string; parentPageId?: string } = {},
) =>
  integrationRequest<{
    page?: { id: string; slugId?: string; title?: string };
    space: IntegrationSpace;
  }>(`template-data/${encodeURIComponent(id)}/use`, "POST", data);
export const getApiKeys = () => integrationRequest<ApiKey[]>("keys");
export const createApiKey = (name: string, scopes: string) =>
  integrationRequest<{ key: string }>("keys", "POST", { name, scopes });
export const revokeApiKey = (name: string) =>
  integrationRequest<{ revoked: boolean }>("keys/revoke", "POST", { name });
export const integrationError = (error: unknown) =>
  error instanceof Error ? error.message : "Request failed. Please try again.";
