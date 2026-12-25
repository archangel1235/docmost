import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_FILTER, Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TransformHttpResponseInterceptor } from '../../common/interceptors/http-response.interceptor';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { SearchService } from '../../core/search/search.service';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { NativeAiController } from './native-ai.controller';
import { NativeAiLegacyController } from './native-ai-legacy.controller';
import { NativeAiLegacyBodyFilter } from './native-ai-exception.filter';
import { NativeAiHistory } from './native-ai.history';
import { NativeAiOriginGuard } from './native-ai-origin';
import { NativeAiProvider } from './native-ai.provider';
import { NativeAiService } from './native-ai.service';

describe('native AI prefix and gateway JSON contract (Nest/Fastify)', () => {
  let app: NestFastifyApplication;
  let settings: Record<string, boolean>;
  const provider = {
    status: jest.fn(() => ({
      configured: true,
      deployment: 'test-model',
      embeddingDeployment: '',
    })),
    complete: jest.fn().mockResolvedValue('generated'),
    embeddings: jest.fn().mockResolvedValue(null),
  };
  const history = {
    get: jest.fn().mockResolvedValue([]),
    clear: jest.fn(),
    save: jest.fn(),
  };
  const search = { searchPage: jest.fn().mockResolvedValue({ items: [] }) };
  const page = {
    id: 'page-1',
    slugId: 'page-1',
    title: 'Private',
    workspaceId: 'w1',
    space: { slug: 'private' },
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Private text' }],
        },
      ],
    },
  };
  const pages = { findById: jest.fn().mockResolvedValue(page) };
  const access = { validateCanView: jest.fn() };
  const workspaces = {
    updateAiSettings: jest.fn(async (workspaceId, key, value) => {
      expect(workspaceId).toBe('w1');
      settings[key] = value;
      return { id: workspaceId, settings: { ai: { ...settings } } };
    }),
  };
  const headers = (role: string, origin = 'https://docs.example') => ({
    'x-test-role': role,
    origin,
    host: 'docs.example',
    'x-forwarded-proto': 'https',
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [NativeAiController, NativeAiLegacyController],
      providers: [
        NativeAiService,
        NativeAiOriginGuard,
        { provide: APP_FILTER, useClass: NativeAiLegacyBodyFilter },
        { provide: NativeAiProvider, useValue: provider },
        { provide: NativeAiHistory, useValue: history },
        { provide: PageRepo, useValue: pages },
        { provide: PageAccessService, useValue: access },
        { provide: SearchService, useValue: search },
        { provide: SpaceAbilityFactory, useValue: {} },
        { provide: WorkspaceRepo, useValue: workspaces },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context) {
          const request = context.switchToHttp().getRequest();
          const role = request.headers['x-test-role'];
          if (!role) throw new UnauthorizedException();
          if (request.headers['x-test-auth'] === 'api-key')
            throw new ForbiddenException(
              'This action requires an interactive user session',
            );
          const workspace = { id: 'w1', settings: { ai: { ...settings } } };
          request.raw.workspace = workspace;
          request.user = { user: { id: 'u1', role }, workspace };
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

  beforeEach(() => {
    settings = {};
    jest.clearAllMocks();
    search.searchPage.mockResolvedValue({ items: [] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns exact unwrapped status and options on the gateway path, not under /api', async () => {
    const status = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/status',
      headers: headers('member'),
    });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({
      configured: true,
      deployment: 'test-model',
      embeddingDeployment: '',
    });
    const options = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/options',
      headers: headers('member'),
    });
    expect(options.statusCode).toBe(200);
    expect(options.json()).toEqual({
      search: true,
      editor: true,
      chat: true,
      canManage: false,
    });
    const prefixed = await app.inject({
      method: 'GET',
      url: '/api/integrations/ai-data/status',
      headers: headers('member'),
    });
    expect(prefixed.statusCode).toBe(404);
  });

  it('persists admin settings and returns the exact gateway settings object on subsequent requests', async () => {
    const update = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/options',
      headers: headers('admin'),
      payload: { editor: false },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toEqual({
      search: true,
      editor: false,
      chat: true,
      canManage: true,
    });
    expect(workspaces.updateAiSettings).toHaveBeenCalledWith(
      'w1',
      'generative',
      false,
    );
    const options = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/options',
      headers: headers('owner'),
    });
    expect(options.json()).toEqual({
      search: true,
      editor: false,
      chat: true,
      canManage: true,
    });
    const disabled = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/editor',
      headers: headers('admin'),
      payload: { action: 'improve_writing', content: 'text' },
    });
    expect(disabled.statusCode).toBe(403);
    expect(disabled.json()).toEqual({
      error: 'This AI feature is disabled for your workspace',
    });
    expect(provider.complete).not.toHaveBeenCalled();
  });

  it('uses raw gateway errors for invalid input, cross-origin, missing auth and member settings', async () => {
    const invalid = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/options',
      headers: headers('owner'),
      payload: { editor: 'false' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: 'Supply search, editor or chat as a boolean',
    });
    const member = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/options',
      headers: headers('member'),
      payload: { chat: false },
    });
    expect(member.statusCode).toBe(403);
    expect(member.json()).toEqual({
      error: 'Only workspace owners and admins can change AI settings',
    });
    const origin = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/status',
      headers: headers('member', 'https://other.example'),
    });
    expect(origin.statusCode).toBe(403);
    expect(origin.json()).toEqual({
      error: 'Cross-origin requests are not allowed',
    });
    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/status',
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns unwrapped editor and chat data on POST and GET', async () => {
    const editor = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/editor',
      headers: headers('member'),
      payload: { action: 'improve_writing', content: 'text' },
    });
    expect(editor.statusCode).toBe(200);
    expect(editor.json()).toEqual({ content: 'generated' });
    const chat = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/chat',
      headers: headers('member'),
    });
    expect(chat.statusCode).toBe(200);
    expect(chat.json()).toEqual({ messages: [] });
    expect(history.get).toHaveBeenCalledWith('w1', 'u1', undefined);
  });

  it('returns unwrapped search, chat POST and chat DELETE data', async () => {
    const chat = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/chat',
      headers: headers('member'),
      payload: { message: 'hello' },
    });
    expect(chat.statusCode).toBe(200);
    expect(chat.json()).toEqual({ content: 'generated', sources: [] });
    expect(history.save).toHaveBeenCalledWith('w1', 'u1', undefined, [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'generated' },
    ]);
    const search = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/search',
      headers: headers('member'),
      payload: { query: 'hello' },
    });
    expect(search.statusCode).toBe(200);
    expect(search.json()).toEqual({ answer: 'generated', sources: [] });
    const clear = await app.inject({
      method: 'DELETE',
      url: '/integrations/ai-data/chat',
      headers: headers('member'),
    });
    expect(clear.statusCode).toBe(200);
    expect(clear.json()).toEqual({ cleared: true });
    expect(history.clear).toHaveBeenCalledWith('w1', 'u1', undefined);
  });

  it('returns raw 404 and 503 errors without leaking failures', async () => {
    const unknown = await app.inject({
      method: 'GET',
      url: '/integrations/ai-data/unknown',
      headers: headers('member'),
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toEqual({ error: 'Unknown AI action' });
    provider.complete.mockRejectedValueOnce(
      new ServiceUnavailableException('Provider unavailable'),
    );
    const unavailable = await app.inject({
      method: 'POST',
      url: '/integrations/ai-data/editor',
      headers: headers('member'),
      payload: { action: 'improve_writing', content: 'text' },
    });
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).toEqual({ error: 'Provider unavailable' });
  });

  it('streams legacy answers with optional sources and exact SSE framing', async () => {
    search.searchPage.mockResolvedValue({ items: [page] });
    const response = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      headers: headers('member'),
      payload: { query: 'private', contentType: 'page', ignored: true },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/event-stream');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['x-accel-buffering']).toBe('no');
    const events = response.body.split('\n\n');
    expect(events).toEqual([
      `data: ${JSON.stringify({ sources: [{ pageId: 'page-1', slugId: 'page-1', title: 'Private', spaceSlug: 'private', similarity: 1 }] })}`,
      'data: {"content":"generated"}',
      'data: [DONE]',
      '',
    ]);
    expect(access.validateCanView).toHaveBeenCalledWith(
      page,
      expect.objectContaining({ id: 'u1' }),
    );
  });

  it('streams legacy editor content without sources and returns 204 for the cache hint', async () => {
    const editor = await app.inject({
      method: 'POST',
      url: '/api/ai/generate/stream',
      headers: headers('member'),
      payload: { action: 'improve_writing', content: 'text' },
    });
    expect(editor.statusCode).toBe(200);
    expect(editor.headers['content-type']).toBe('text/event-stream');
    expect(editor.body).toBe(
      'data: {"content":"generated"}\n\ndata: [DONE]\n\n',
    );
    const hint = await app.inject({
      method: 'POST',
      url: '/api/ai/vector-cache-hint',
      headers: headers('member'),
      payload: { anything: true },
    });
    expect(hint.statusCode).toBe(204);
    expect(hint.body).toBe('');
    expect(provider.complete).toHaveBeenCalledTimes(1);
  });

  it('applies workspace flags, auth and origin to the legacy routes without wrapping errors', async () => {
    settings = { search: false, generative: false };
    for (const [url, payload] of [
      ['/api/ai/answers', { query: 'text' }],
      [
        '/api/ai/generate/stream',
        { action: 'improve_writing', content: 'text' },
      ],
    ] as const) {
      const disabled = await app.inject({
        method: 'POST',
        url,
        headers: headers('member'),
        payload,
      });
      expect(disabled.statusCode).toBe(403);
      expect(disabled.json()).toEqual({
        error: 'This AI feature is disabled for your workspace',
      });
    }
    const hint = await app.inject({
      method: 'POST',
      url: '/api/ai/vector-cache-hint',
      headers: headers('member'),
    });
    expect(hint.statusCode).toBe(204);
    expect(provider.complete).not.toHaveBeenCalled();
    const unauthenticated = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      payload: { query: 'text' },
    });
    expect(unauthenticated.statusCode).toBe(401);
    expect(unauthenticated.json()).toEqual({
      error: 'Sign in to Docmost to use AI',
    });
    const apiKey = await app.inject({
      method: 'POST',
      url: '/api/ai/vector-cache-hint',
      headers: { ...headers('member'), 'x-test-auth': 'api-key' },
    });
    expect(apiKey.statusCode).toBe(403);
    expect(apiKey.json()).toEqual({
      error: 'This action requires an interactive user session',
    });
    const origin = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      headers: headers('member', 'https://other.example'),
      payload: { query: 'text' },
    });
    expect(origin.statusCode).toBe(403);
    expect(origin.json()).toEqual({
      error: 'Cross-origin requests are not allowed',
    });
  });

  it('returns raw legacy validation and provider errors before streaming', async () => {
    const unsupported = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      headers: headers('member'),
      payload: { query: 'text', contentType: 'attachment' },
    });
    expect(unsupported.statusCode).toBe(400);
    expect(unsupported.json()).toEqual({
      error: 'AI Answers currently supports pages only',
    });
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      headers: headers('member'),
      payload: { query: '' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: 'Supply a search query and optionally a space ID',
    });
    const editor = await app.inject({
      method: 'POST',
      url: '/api/ai/generate/stream',
      headers: headers('member'),
      payload: { action: 'custom', content: 'text' },
    });
    expect(editor.statusCode).toBe(400);
    expect(editor.json()).toEqual({
      error: 'Instructions are required for this action',
    });
    provider.complete.mockRejectedValueOnce(
      new ServiceUnavailableException('Provider unavailable'),
    );
    const failure = await app.inject({
      method: 'POST',
      url: '/api/ai/generate/stream',
      headers: headers('member'),
      payload: { action: 'improve_writing', content: 'text' },
    });
    expect(failure.statusCode).toBe(503);
    expect(failure.json()).toEqual({ error: 'Provider unavailable' });
  });

  it('returns gateway Invalid JSON for malformed legacy request bodies', async () => {
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/ai/answers',
      headers: { ...headers('member'), 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: 'Invalid JSON' });
  });
});
