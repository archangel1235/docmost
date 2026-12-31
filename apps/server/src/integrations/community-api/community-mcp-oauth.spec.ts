import { createHash } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { ThrottlerGuard } from '@nestjs/throttler';
import { parse, serialize } from 'cookie';
import { Reflector } from '@nestjs/core';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { UserSessionRepo } from '@docmost/db/repos/session/user-session.repo';
import { TokenService } from '../../core/auth/services/token.service';
import { DomainMiddleware } from '../../common/middlewares/domain.middleware';
import { TransformHttpResponseInterceptor } from '../../common/interceptors/http-response.interceptor';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { EnvironmentService } from '../environment/environment.service';
import { CommunityApiController } from './community-api.controller';
import { CommunityApiKeys } from './community-api.keys';
import { CommunityApiMcp } from './community-api.mcp';
import { CommunityApiService } from './community-api.service';
import { CommunityMcpOAuthController } from './community-mcp-oauth.controller';
import { CommunityMcpOAuthService } from './community-mcp-oauth.service';

describe('Community MCP OAuth', () => {
  let app: NestFastifyApplication;
  let store: Map<string, { value: string; ttl: number }>;
  let enabled: boolean;
  const origin = 'https://docs.example';
  const redirect = 'http://127.0.0.1:54321/callback';
  const verifier = 'v'.repeat(64);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const user = {
    id: 'member',
    workspaceId: 'workspace',
    email: 'member@example.test',
    role: 'member',
  };
  const workspace = { id: 'workspace' };
  const users = { findById: jest.fn() };
  const workspaces = { findById: jest.fn(), findFirst: jest.fn() };
  const sessions = { findActiveById: jest.fn() };
  const tokens = { verifyJwt: jest.fn() };
  const keys = { authenticate: jest.fn() };
  const api = { listSpaces: jest.fn(), createPage: jest.fn() };
  const redis = {
    set: jest.fn(async (key, value, mode, ttl, nx) => {
      if (store.has(key)) return null;
      store.set(key, { value, ttl });
      return 'OK';
    }),
    get: jest.fn(async (key) => store.get(key)?.value ?? null),
    getdel: jest.fn(async (key) => {
      const value = store.get(key)?.value ?? null;
      store.delete(key);
      return value;
    }),
  };
  const environment = {
    getAppUrl: () => origin,
    isHttps: () => true,
    isDevelopment: () => false,
    isCommunityMcpOAuth: () => enabled,
    isSelfHosted: () => true,
    isCloud: () => false,
    isCommunityGoogleOnly: () => false,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    enabled = true;
    store = new Map();
    users.findById.mockResolvedValue(user);
    workspaces.findById.mockResolvedValue(workspace);
    workspaces.findFirst.mockResolvedValue(workspace);
    sessions.findActiveById.mockResolvedValue({
      userId: 'member',
      workspaceId: 'workspace',
    });
    tokens.verifyJwt.mockImplementation(async (token) => {
      if (token !== 'real-session') throw new Error('invalid');
      return { sub: 'member', workspaceId: 'workspace', sessionId: 'session' };
    });
    keys.authenticate.mockImplementation(async (token) => {
      if (token !== 'dm_key')
        throw new UnauthorizedException('A valid API key is required');
      return { user, workspace, scopes: ['read', 'write'] };
    });
    api.listSpaces.mockResolvedValue({ items: [] });
    api.createPage.mockResolvedValue({ id: 'created' });
    const module = await Test.createTestingModule({
      controllers: [CommunityMcpOAuthController, CommunityApiController],
      providers: [
        CommunityMcpOAuthService,
        CommunityApiMcp,
        { provide: RedisService, useValue: { getOrThrow: () => redis } },
        { provide: EnvironmentService, useValue: environment },
        { provide: TokenService, useValue: tokens },
        { provide: UserRepo, useValue: users },
        { provide: WorkspaceRepo, useValue: workspaces },
        { provide: UserSessionRepo, useValue: sessions },
        { provide: CommunityApiKeys, useValue: keys },
        { provide: CommunityApiService, useValue: api },
      ],
    })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({
        routerOptions: {
          ignoreTrailingSlash: true,
          ignoreDuplicateSlashes: true,
        },
      }),
    );
    const domain = new DomainMiddleware(workspaces as any, environment as any);
    app.use((request, response, next) => domain.use(request, response, next));
    const fastify = app.getHttpAdapter().getInstance();
    fastify.decorateRequest('cookies', null);
    fastify.decorateReply('setCookie', function (name, value, options) {
      const current = this.getHeader('set-cookie');
      const values = current
        ? Array.isArray(current)
          ? current
          : [current]
        : [];
      this.header('set-cookie', [
        ...values,
        serialize(name, value, options as any),
      ]);
      return this;
    });
    fastify.decorateReply('clearCookie', function (name, options) {
      return this.setCookie(name, '', { ...options, expires: new Date(0) });
    });
    fastify.addHook('onRequest', (request, _reply, done) => {
      request['cookies'] = parse(request.headers.cookie ?? '');
      done();
    });
    app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDED_ROUTES });
    app.useGlobalInterceptors(
      new TransformHttpResponseInterceptor(app.get(Reflector)),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => app.close());

  async function register(extra = {}) {
    const result = await app.inject({
      method: 'POST',
      url: '/oauth/register',
      payload: {
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
        client_name: '<script>unsafe</script>',
        ...extra,
      },
    });
    expect(result.statusCode).toBe(201);
    return result.json().client_id;
  }

  function authorizeUrl(client: string, extra: Record<string, string> = {}) {
    return `/oauth/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: client,
      redirect_uri: redirect,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'client-state',
      resource: `${origin}/mcp`,
      ...extra,
    })}`;
  }

  async function flow(client: string, extra: Record<string, string> = {}) {
    const start = await app.inject({
      method: 'GET',
      url: authorizeUrl(client, extra),
    });
    expect(start.statusCode).toBe(302);
    const id = new URL(start.headers.location!, origin).searchParams.get(
      'flow',
    )!;
    const cookie = start.cookies.find(
      (entry) => entry.name === `docmost_mcp_${id}`,
    )!;
    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/oauth',
      maxAge: 600,
    });
    return { id, cookie: `${cookie.name}=${cookie.value}`, csrf: cookie.value };
  }

  async function approve(
    id: string,
    cookie: string,
    csrf: string,
    write?: boolean,
    formOrigin = origin,
  ) {
    return app.inject({
      method: 'POST',
      url: '/oauth/consent',
      headers: {
        cookie: `${cookie}; authToken=real-session`,
        origin: formOrigin,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: new URLSearchParams({
        flow: id,
        csrf,
        decision: 'approve',
        ...(write ? { write: 'on' } : {}),
      }).toString(),
    });
  }

  async function exchange(
    client: string,
    code: string,
    extra: Record<string, string> = {},
  ) {
    return app.inject({
      method: 'POST',
      url: '/oauth/token',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client,
        code,
        redirect_uri: redirect,
        code_verifier: verifier,
        resource: `${origin}/mcp`,
        ...extra,
      }).toString(),
    });
  }

  it('exposes root and path-specific JSON metadata and challenges unauthenticated MCP without SPA', async () => {
    for (const path of [
      '/.well-known/oauth-authorization-server',
      '/.well-known/oauth-authorization-server/mcp',
    ]) {
      const result = await app.inject({ method: 'GET', url: path });
      expect(result.statusCode).toBe(200);
      expect(result.headers['content-type']).toContain('application/json');
      expect(result.json()).toMatchObject({
        issuer: path.endsWith('/mcp') ? `${origin}/mcp` : origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      });
    }
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const result = await app.inject({ method: 'GET', url: path });
      expect(result.json()).toEqual({
        resource: `${origin}/mcp`,
        authorization_servers: [`${origin}/mcp`],
        scopes_supported: ['read', 'write'],
        bearer_methods_supported: ['header'],
      });
    }
    for (const path of ['/mcp', '/mcp/']) {
      for (const method of ['GET', 'POST', 'DELETE'] as const) {
        const result = await app.inject({
          method,
          url: path,
          ...(method === 'POST' ? { payload: {} } : {}),
        });
        expect(result.statusCode).toBe(401);
        expect(result.headers['www-authenticate']).toBe(
          `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        );
      }
    }
    expect(
      (await app.inject({ method: 'GET', url: '/api/gateway/spaces' })).headers[
        'www-authenticate'
      ],
    ).toBeUndefined();
  });

  it('is opt-in and preserves existing bearer key behavior', async () => {
    enabled = false;
    for (const path of [
      '/.well-known/oauth-authorization-server/mcp',
      '/.well-known/oauth-protected-resource/mcp',
    ]) {
      const result = await app.inject({ method: 'GET', url: path });
      expect(result.statusCode).toBe(404);
      expect(result.json().error).toBe('not_found');
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/oauth/register',
          payload: { redirect_uris: [redirect] },
        })
      ).statusCode,
    ).toBe(404);
    for (const path of ['/mcp', '/mcp/']) {
      const unauthenticated = await app.inject({ method: 'GET', url: path });
      expect(unauthenticated.statusCode).toBe(401);
      expect(unauthenticated.headers['www-authenticate']).toBeUndefined();
      const invalid = await app.inject({
        method: 'GET',
        url: path,
        headers: { authorization: 'Bearer invalid' },
      });
      expect(invalid.statusCode).toBe(401);
      expect(invalid.headers['www-authenticate']).toBeUndefined();
    }
    const key = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: 'Bearer dm_key' },
      payload: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    expect(key.json().result).toEqual({});
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/gateway/spaces',
          headers: { authorization: 'Bearer dm_key' },
        })
      ).statusCode,
    ).toBe(200);
    const config = new EnvironmentService(
      new ConfigService({
        COMMUNITY_MCP_OAUTH_ENABLED: 'false',
      }),
    );
    expect(config.isCommunityMcpOAuth()).toBe(false);
    expect(
      new EnvironmentService(
        new ConfigService({ COMMUNITY_MCP_OAUTH_ENABLED: 'true' }),
      ).isCommunityMcpOAuth(),
    ).toBe(true);
    expect(new EnvironmentService(new ConfigService({})).isCommunityMcpOAuth()).toBe(false);
  });

  it('negotiates DCR grant subsets without enabling refresh tokens or other grants', async () => {
    for (const grant_types of [
      ['authorization_code', 'refresh_token'],
      ['refresh_token', 'authorization_code'],
      ['authorization_code'],
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/oauth/register',
        payload: { redirect_uris: [redirect], grant_types },
      });
      expect(response.statusCode).toBe(201);
      expect(response.json().grant_types).toEqual(['authorization_code']);
      expect(response.json()).not.toHaveProperty('client_secret');
    }
    for (const grant_types of [
      ['refresh_token'],
      ['client_credentials'],
      ['authorization_code', 'client_credentials'],
      ['authorization_code', 'authorization_code'],
      [],
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/oauth/register',
        payload: { redirect_uris: [redirect], grant_types },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe('invalid_request');
    }
    const unsupported = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: { grant_type: 'refresh_token' },
    });
    expect(unsupported.statusCode).toBe(400);
    expect(unsupported.json().error).toBe('unsupported_grant_type');
  });

  it('resolves workspace on bare OAuth routes through real domain middleware and rejects missing workspaces', async () => {
    const client = await register();
    expect(workspaces.findFirst).toHaveBeenCalled();
    expect(JSON.parse([...store.values()][0].value).workspaceId).toBe(
      'workspace',
    );
    const f = await flow(client);
    workspaces.findFirst.mockResolvedValue(undefined);
    for (const request of [
      {
        method: 'POST',
        url: '/oauth/register',
        payload: { redirect_uris: [redirect] },
      },
      { method: 'GET', url: authorizeUrl(client) },
      {
        method: 'GET',
        url: `/oauth/consent?flow=${f.id}`,
        headers: { cookie: f.cookie },
      },
      { method: 'POST', url: '/oauth/consent', payload: { flow: f.id } },
      {
        method: 'POST',
        url: '/oauth/token',
        payload: { grant_type: 'authorization_code' },
      },
    ] as const) {
      const response = await app.inject(request);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: 'invalid_request',
        error_description: 'Workspace not found',
      });
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/.well-known/oauth-authorization-server/mcp',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('requires exact loopback registration and S256, and rejects foreign origins/resources', async () => {
    for (const uri of [
      'https://evil.test/callback',
      'http://127.0.0.2/callback',
      'http://127.0.0.1:123/cb#fragment',
      'http://user@localhost/cb',
      'http://127.0.0.1/cb?code=bad',
    ]) {
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/oauth/register',
            payload: { redirect_uris: [uri] },
          })
        ).statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/oauth/register',
          payload: {
            redirect_uris: [redirect],
            token_endpoint_auth_method: 'client_secret_basic',
          },
        })
      ).statusCode,
    ).toBe(400);
    const client = await register();
    expect([...store.values()][0].ttl).toBe(7 * 24 * 60 * 60);
    for (const extra of [
      { redirect_uri: 'http://127.0.0.1:54322/callback' },
      { code_challenge_method: 'plain' },
      { code_challenge: 'short' },
      { resource: `${origin}/api/gateway` },
      { scope: 'admin' },
    ]) {
      const result = await app.inject({
        method: 'GET',
        url: authorizeUrl(client, extra),
      });
      expect(result.statusCode).toBe(400);
      expect(result.json().error).toBe('invalid_request');
    }
    expect(
      (
        await app.inject({
          method: 'GET',
          url: authorizeUrl(client),
          headers: { origin: 'https://evil.test' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('requires real active session, binds browser/CSRF, escapes client name, and defaults to read', async () => {
    const client = await register();
    const { id, cookie, csrf } = await flow(client, { scope: 'read write' });
    const anon = await app.inject({
      method: 'GET',
      url: `/oauth/consent?flow=${id}`,
      headers: { cookie },
    });
    expect(anon.statusCode).toBe(302);
    expect(anon.headers.location).toBe(
      `/login?redirect=${encodeURIComponent(`/oauth/consent?flow=${id}`)}`,
    );
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/oauth/consent?flow=${id}`,
          headers: { cookie: `authToken=real-session` },
        })
      ).statusCode,
    ).toBe(400);
    const page = await app.inject({
      method: 'GET',
      url: `/oauth/consent?flow=${id}`,
      headers: { cookie: `${cookie}; authToken=real-session` },
    });
    expect(page.headers['x-frame-options']).toBe('DENY');
    expect(page.headers['referrer-policy']).toBe('strict-origin');
    expect(page.headers['content-security-policy']).toContain(
      `form-action 'self' ${new URL(redirect).origin};`,
    );
    expect(page.headers['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    );
    expect(page.body).toContain('&lt;script&gt;unsafe&lt;/script&gt;');
    expect(page.body).toContain('name="write"');
    for (const rejectedOrigin of ['null', 'https://other.example']) {
      const rejected = await approve(id, cookie, csrf, false, rejectedOrigin);
      expect(rejected.statusCode).toBe(403);
    }
    expect((await approve(id, cookie, 'wrong')).statusCode).toBe(400);
    const approved = await approve(id, cookie, csrf);
    expect(approved.statusCode).toBe(302);
    expect(approved.headers['referrer-policy']).toBe('no-referrer');
    expect(approved.headers.location).toMatch(`${redirect}?`);
    const record = [...store.values()].find(
      (entry) => JSON.parse(entry.value).scopes,
    )?.value;
    expect(JSON.parse(record!).scopes).toEqual(['read']);
    expect((await approve(id, cookie, csrf)).statusCode).toBe(400);
  });

  it('exchanges single-use codes with exact PKCE/resource/client and enforces MCP-only member-scoped tokens', async () => {
    const client = await register();
    const { id, cookie, csrf } = await flow(client, { scope: 'read write' });
    const approved = await approve(id, cookie, csrf, true);
    const location = new URL(approved.headers.location!);
    expect(location.searchParams.get('state')).toBe('client-state');
    const code = location.searchParams.get('code')!;
    expect(
      [...store.entries()].find(([key]) => key.includes(':code:'))?.[1].ttl,
    ).toBe(60);
    const token = await exchange(client, code);
    expect(token.statusCode).toBe(200);
    expect(token.headers['cache-control']).toBe('no-store');
    expect(token.json()).toMatchObject({
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'read write',
    });
    const bearer = token.json().access_token;
    expect(bearer).toMatch(/^mcp_[A-Za-z0-9_-]{43}$/);
    expect(
      [...store.entries()].find(([key]) => key.includes(':token:'))?.[1].ttl,
    ).toBe(3600);
    expect(
      [...store.entries()].some(
        ([key, entry]) => key.includes(bearer) || entry.value.includes(bearer),
      ),
    ).toBe(false);
    expect((await exchange(client, code)).statusCode).toBe(400);
    const call = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${bearer}` },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_page',
          arguments: { spaceId: 's', title: 'T' },
        },
      },
    });
    expect(call.json().result).toBeDefined();
    expect(api.createPage).toHaveBeenCalledWith(
      { user, workspace, scopes: ['read', 'write'] },
      { spaceId: 's', title: 'T' },
    );
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/gateway/spaces',
          headers: { authorization: `Bearer ${bearer}` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/integrations/keys',
          headers: { authorization: `Bearer ${bearer}` },
        })
      ).statusCode,
    ).not.toBe(200);
    users.findById.mockResolvedValue({ ...user, deactivatedAt: new Date() });
    const inactive = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${bearer}` },
      payload: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    expect(inactive.statusCode).toBe(401);
    expect(inactive.headers['www-authenticate']).toContain('invalid_token');
  });

  it('accepts a JSON token request as well as standard form-encoded requests', async () => {
    const client = await register();
    const f = await flow(client);
    const approved = await approve(f.id, f.cookie, f.csrf);
    const code = new URL(approved.headers.location!).searchParams.get('code')!;
    const token = await app.inject({
      method: 'POST',
      url: '/oauth/token',
      payload: {
        grant_type: 'authorization_code',
        client_id: client,
        code,
        redirect_uri: redirect,
        code_verifier: verifier,
        resource: `${origin}/mcp`,
      },
    });
    expect(token.statusCode).toBe(200);
    expect(token.json().scope).toBe('read');
  });

  it('enforces read-only tools and rejects wrong verifier, redirect, resource, and client', async () => {
    const client = await register();
    const other = await register();
    const f = await flow(client);
    const approved = await approve(f.id, f.cookie, f.csrf);
    const code = new URL(approved.headers.location!).searchParams.get('code')!;
    expect((await exchange(other, code)).json().error).toBe('invalid_grant');
    for (const bad of [
      { code_verifier: 'x'.repeat(64) },
      { redirect_uri: 'http://127.0.0.1:9999/callback' },
      { resource: `${origin}/wrong` },
    ]) {
      const next = await flow(client);
      const granted = await approve(next.id, next.cookie, next.csrf);
      const nextCode = new URL(granted.headers.location!).searchParams.get(
        'code',
      )!;
      expect((await exchange(client, nextCode, bad)).statusCode).toBe(400);
    }
    const next = await flow(client);
    const granted = await approve(next.id, next.cookie, next.csrf);
    const token = (
      await exchange(
        client,
        new URL(granted.headers.location!).searchParams.get('code')!,
      )
    ).json().access_token;
    const call = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'create_page', arguments: {} },
      },
    });
    expect(call.json().error).toMatchObject({ code: -32601 });
    expect(api.createPage).not.toHaveBeenCalled();
  });

  it('denies consent without a code and does not authorize with an inactive or mismatched session', async () => {
    const client = await register();
    const f = await flow(client);
    sessions.findActiveById.mockResolvedValue({
      userId: 'other',
      workspaceId: 'workspace',
    });
    expect((await approve(f.id, f.cookie, f.csrf)).statusCode).toBe(401);
    sessions.findActiveById.mockResolvedValue({
      userId: 'member',
      workspaceId: 'workspace',
    });
    const denied = await app.inject({
      method: 'POST',
      url: '/oauth/consent',
      headers: { cookie: `${f.cookie}; authToken=real-session` },
      payload: { flow: f.id, csrf: f.csrf, decision: 'deny' },
    });
    const result = new URL(denied.headers.location!);
    expect(result.searchParams.get('error')).toBe('access_denied');
    expect(result.searchParams.has('code')).toBe(false);
  });
});
