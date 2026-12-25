import { UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TransformHttpResponseInterceptor } from '../../common/interceptors/http-response.interceptor';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { EnvironmentService } from '../environment/environment.service';
import {
  CommunityApiController,
  CommunityApiManagementController,
} from './community-api.controller';
import { CommunityApiKeys } from './community-api.keys';
import { CommunityApiMcp } from './community-api.mcp';
import { CommunityApiService } from './community-api.service';

describe('Community API native HTTP paths', () => {
  let app: NestFastifyApplication;
  const principal = {
    user: { id: 'owner' },
    workspace: { id: 'workspace' },
    scopes: ['read', 'write'],
  };
  const keys = {
    assertOwner: jest.fn(),
    list: jest.fn().mockResolvedValue([{ name: 'automation', scopes: 'read' }]),
    create: jest.fn().mockResolvedValue({ key: 'dm_test' }),
    revoke: jest.fn().mockResolvedValue({ revoked: true }),
    authenticate: jest.fn(async (token) => {
      if (token !== 'valid')
        throw new UnauthorizedException('A valid API key is required');
      return principal;
    }),
  };
  const api = {
    listSpaces: jest.fn().mockResolvedValue({ items: [] }),
    search: jest.fn().mockResolvedValue({ items: [] }),
    getPage: jest.fn().mockResolvedValue({ id: 'page', content: 'Hello' }),
    createPage: jest.fn().mockResolvedValue({ id: 'created' }),
    updatePage: jest.fn().mockResolvedValue({ id: 'updated' }),
  };
  const headers = {
    authorization: 'Bearer valid',
    origin: 'https://docs.example',
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CommunityApiController, CommunityApiManagementController],
      providers: [
        CommunityApiMcp,
        { provide: CommunityApiKeys, useValue: keys },
        { provide: CommunityApiService, useValue: api },
        {
          provide: EnvironmentService,
          useValue: { getAppUrl: () => 'https://docs.example' },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context) {
          const request = context.switchToHttp().getRequest();
          if (request.headers['x-test-owner'] !== 'true')
            throw new UnauthorizedException();
          const workspace = { id: 'workspace' };
          request.user = { user: { id: 'owner', role: 'owner' }, workspace };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDED_ROUTES });
    app.useGlobalInterceptors(
      new TransformHttpResponseInterceptor(app.get(Reflector)),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(async () => app.close());

  it('keeps management at bare integration paths and returns unwrapped key objects', async () => {
    const session = { 'x-test-owner': 'true', origin: 'https://docs.example' };
    const list = await app.inject({
      method: 'GET',
      url: '/integrations/keys',
      headers: session,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([{ name: 'automation', scopes: 'read' }]);
    const create = await app.inject({
      method: 'POST',
      url: '/integrations/keys',
      headers: session,
      payload: { name: 'automation', scopes: 'read' },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json()).toEqual({ key: 'dm_test' });
    const revoke = await app.inject({
      method: 'POST',
      url: '/integrations/keys/revoke',
      headers: session,
      payload: { name: 'automation' },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json()).toEqual({ revoked: true });
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/integrations/keys',
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.json()).toEqual({
      error: 'Sign in to Docmost as the owner',
    });
  });

  it('routes prefixed REST resources and stateless bare MCP without wrappers', async () => {
    const spaces = await app.inject({
      method: 'GET',
      url: '/api/gateway/spaces',
      headers,
    });
    expect(spaces.statusCode).toBe(200);
    expect(spaces.json()).toEqual({ items: [] });
    const search = await app.inject({
      method: 'GET',
      url: '/api/gateway/search?query=hello&limit=3&titleOnly=true',
      headers,
    });
    expect(search.statusCode).toBe(200);
    expect(api.search).toHaveBeenCalledWith(principal, {
      query: 'hello',
      limit: '3',
      titleOnly: 'true',
    });
    const page = await app.inject({
      method: 'GET',
      url: '/api/gateway/pages/page',
      headers,
    });
    expect(page.json()).toEqual({ id: 'page', content: 'Hello' });
    const create = await app.inject({
      method: 'POST',
      url: '/api/gateway/pages',
      headers,
      payload: { spaceId: 'space', title: 'Title' },
    });
    expect(create.statusCode).toBe(201);
    expect(create.json()).toEqual({ id: 'created' });
    for (const method of ['PATCH', 'PUT'] as const) {
      const update = await app.inject({
        method,
        url: '/api/gateway/pages/page',
        headers,
        payload: { content: 'new' },
      });
      expect(update.statusCode).toBe(200);
      expect(update.json()).toEqual({ id: 'updated' });
    }
    const initialize = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers,
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize' },
    });
    expect(initialize.json()).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'docmost-gateway', version: '1.0.0' },
      },
    });
    const notify = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers,
      payload: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(notify.statusCode).toBe(202);
    expect(notify.body).toBe('');
    expect(
      (await app.inject({ method: 'GET', url: '/mcp', headers })).statusCode,
    ).toBe(405);
    expect(
      (await app.inject({ method: 'DELETE', url: '/mcp', headers })).statusCode,
    ).toBe(204);
  });

  it('rejects bad origins, bad keys and unknown resources without wrappers', async () => {
    const origin = await app.inject({
      method: 'GET',
      url: '/api/gateway/spaces',
      headers: {
        ...headers,
        origin: 'https://evil.test',
        authorization: 'Bearer bad',
      },
    });
    expect(origin.statusCode).toBe(403);
    expect(origin.json()).toEqual({
      error: 'Cross-origin requests are not allowed',
    });
    const key = await app.inject({
      method: 'GET',
      url: '/api/gateway/spaces',
      headers: { authorization: 'Bearer bad' },
    });
    expect(key.statusCode).toBe(401);
    expect(key.json()).toEqual({ error: 'A valid API key is required' });
    const unknown = await app.inject({
      method: 'GET',
      url: '/api/gateway/unknown',
      headers,
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: 'Unknown API resource' });
    const invalid = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers,
      payload: {},
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: 'Invalid JSON-RPC request' });
  });
});
