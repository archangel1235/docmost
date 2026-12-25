import { afterEach, describe, expect, it, vi } from "vitest";
import { integrationProxyPattern } from "./integration-proxy";
import {
  createApiKey,
  createPersonalSpace,
  deleteTemplate,
  decideGoogleAccessRequest,
  getApiKeys,
  getGoogleAccessRequests,
  getHealth,
  getPersonalSpace,
  getTemplates,
  getWorkspaceOptions,
  revokeApiKey,
  saveTemplate,
  setWorkspaceOption,
  useTemplate,
} from "./integration-service";

afterEach(() => vi.unstubAllGlobals());

function response(data: unknown, status = 200) {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: status < 400, status, json: async () => data });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("native integration contracts", () => {
  it("proxies API endpoints without shadowing native SPA integration routes", () => {
    const pattern = new RegExp(integrationProxyPattern);
    for (const path of [
      "/integrations/health",
      "/integrations/google/login",
      "/integrations/google/callback",
      "/integrations/google/requests",
      "/integrations/google/requests/request-1/approve",
      "/integrations/google/requests/request-1/reject",
      "/integrations/workspace-options",
      "/integrations/personal-space",
      "/integrations/template-data/t1/use",
      "/integrations/keys/revoke",
      "/integrations/ai-data/chat",
    ])
      expect(pattern.test(path), path).toBe(true);
    for (const path of [
      "/integrations/settings",
      "/integrations/templates",
      "/integrations/personal",
      "/integrations/ai",
      "/integrations/slack/link",
      "/integrations/google/requests/request-1/invalid",
    ])
      expect(pattern.test(path), path).toBe(false);
  });
  it("uses unwrapped health, workspace options, and personal-space shapes", async () => {
    const fetch = response({
      status: "ok",
      googleConfigured: true,
      googleOnly: true,
      googleSignup: true,
    });
    expect(await getHealth()).toEqual({
      status: "ok",
      googleConfigured: true,
      googleOnly: true,
      googleSignup: true,
    });
    await getWorkspaceOptions();
    await setWorkspaceOption("templates", false);
    await getPersonalSpace();
    await createPersonalSpace("My space");
    expect(fetch.mock.calls[0]).toEqual([
      "/integrations/health",
      { method: "GET", credentials: "same-origin" },
    ]);
    expect(fetch.mock.calls[2][1]).toMatchObject({
      method: "POST",
      body: '{"templates":false}',
    });
    expect(fetch.mock.calls[4][1]).toMatchObject({
      method: "POST",
      body: '{"name":"My space"}',
    });
  });

  it("lists unwrapped Google access requests and posts empty decision JSON", async () => {
    const items = [
      {
        id: "request-1",
        email: "person@example.com",
        name: "Person",
        createdAt: "2026-12-25T12:00:00Z",
      },
    ];
    const fetch = response({ items });
    expect(await getGoogleAccessRequests()).toEqual({ items });
    await decideGoogleAccessRequest("request-1", "approve");
    await decideGoogleAccessRequest("request-1", "reject");
    expect(fetch.mock.calls[0]).toEqual([
      "/integrations/google/requests",
      { method: "GET", credentials: "same-origin" },
    ]);
    for (const [index, decision] of ["approve", "reject"].entries()) {
      expect(fetch.mock.calls[index + 1]).toEqual([
        `/integrations/google/requests/request-1/${decision}`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        },
      ]);
    }
  });

  it("uses raw key arrays and exact owner key requests", async () => {
    const fetch = response([{ name: "automation", scopes: "read,write" }]);
    expect(await getApiKeys()).toEqual([
      { name: "automation", scopes: "read,write" },
    ]);
    await createApiKey("automation", "read,write");
    await revokeApiKey("automation");
    expect(fetch.mock.calls[1]).toEqual([
      "/integrations/keys",
      {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: '{"name":"automation","scopes":"read,write"}',
      },
    ]);
    expect(fetch.mock.calls[2][0]).toBe("/integrations/keys/revoke");
    expect(fetch.mock.calls[2][1].body).toBe('{"name":"automation"}');
  });

  it("uses template data, edit/delete and page creation contracts", async () => {
    const fetch = response({ items: [], spaces: [], enabled: true });
    expect(await getTemplates()).toEqual({
      items: [],
      spaces: [],
      enabled: true,
    });
    await saveTemplate({ spaceId: "space", title: "Title", content: "# Body" });
    await saveTemplate(
      { spaceId: "space", title: "Changed", content: "" },
      "template-1",
    );
    await deleteTemplate("template-1");
    await useTemplate("template-1", { title: "Page", parentPageId: "parent" });
    expect(fetch.mock.calls[2][0]).toBe(
      "/integrations/template-data/template-1",
    );
    expect(fetch.mock.calls[2][1].method).toBe("PUT");
    expect(fetch.mock.calls[3][1].method).toBe("DELETE");
    expect(fetch.mock.calls[4][0]).toBe(
      "/integrations/template-data/template-1/use",
    );
    expect(fetch.mock.calls[4][1].body).toBe(
      '{"title":"Page","parentPageId":"parent"}',
    );
  });

  it("reports unwrapped integration errors", async () => {
    response({ error: "Forbidden" }, 403);
    await expect(getApiKeys()).rejects.toThrow("Forbidden");
  });
});
