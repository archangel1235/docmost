import { Test } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { parse, serialize } from 'cookie';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import { AuthService } from '../../core/auth/services/auth.service';
import { EnvironmentService } from '../environment/environment.service';
import { proxyFetch } from '../../common/proxy-fetch';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { CommunityGoogleController } from './community-google.controller';
import { CommunityGoogleService } from './community-google.service';

jest.mock('../../common/proxy-fetch', () => ({ proxyFetch: jest.fn() }));

describe('Community Google routes', () => {
  let app: NestFastifyApplication;
  let config: Record<string, string>;
  let store: Map<string, string>;
  const auth = { loginWithGoogleOwner: jest.fn() };
  const environment = {
    isHttps: () => true,
    getAppUrl: () => 'https://docs.example.com',
    getCookieExpiresIn: () => new Date('2030-01-01T00:00:00Z'),
    isCommunityGoogleOnly: jest.fn(),
  };
  const fetchMock = proxyFetch as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    store = new Map();
    environment.isCommunityGoogleOnly.mockReturnValue(false);
    config = {
      COMMUNITY_GOOGLE_CLIENT_ID: 'id',
      COMMUNITY_GOOGLE_CLIENT_SECRET: 'secret',
      COMMUNITY_GOOGLE_OWNER_EMAIL: 'owner@example.com',
    };
    auth.loginWithGoogleOwner.mockResolvedValue('native-token');
    const module = await Test.createTestingModule({
      controllers: [CommunityGoogleController],
      providers: [
        CommunityGoogleService,
        { provide: ConfigService, useValue: { get: (key: string) => config[key] } },
        { provide: AuthService, useValue: auth },
        { provide: EnvironmentService, useValue: environment },
        {
          provide: RedisService,
          useValue: {
            getOrThrow: () => ({
              set: async (key: string, value: string) => {
                store.set(key, value);
                return 'OK';
              },
              getdel: async (key: string) => {
                const value = store.get(key) ?? null;
                store.delete(key);
                return value;
              },
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    const fastify = app.getHttpAdapter().getInstance();
    fastify.decorateRequest('cookies', null);
    fastify.decorateReply('setCookie', function (name, value, options) {
      const current = this.getHeader('set-cookie');
      const headers = current ? (Array.isArray(current) ? current : [current]) : [];
      this.header('set-cookie', [...headers, serialize(name, value, options as any)]);
      return this;
    });
    fastify.decorateReply('clearCookie', function (name, options) {
      return this.setCookie(name, '', { ...options, expires: new Date(0) });
    });
    app.getHttpAdapter().getInstance().addHook('onRequest', (req, _res, done) => {
      req.raw['workspace'] = { id: 'workspace-1' };
      req['cookies'] = parse(req.headers.cookie ?? '');
      done();
    });
    app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDED_ROUTES });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('serves health as raw JSON at the gateway path and includes required static exclusions', async () => {
    const result = await app.inject({ method: 'GET', url: '/integrations/health' });
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ status: 'ok', googleConfigured: true, googleOnly: false });
    config.COMMUNITY_GOOGLE_CLIENT_SECRET = '';
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const disabled = await app.inject({ method: 'GET', url: '/integrations/health' });
    expect(disabled.json()).toEqual({ status: 'ok', googleConfigured: false, googleOnly: true });
    expect(API_PREFIX_EXCLUDED_ROUTES).toEqual(expect.arrayContaining([
      'integrations/google/login', 'integrations/google/callback', 'integrations/health',
      'integrations/personal-space', 'integrations/template-data', 'integrations/template-data/:id',
      'integrations/template-data/:id/:action', 'integrations/workspace-options',
      'integrations/keys', 'integrations/keys/revoke', 'mcp',
    ]));
    expect(API_PREFIX_EXCLUDED_ROUTES).not.toContain('gateway');
    expect(API_PREFIX_EXCLUDED_ROUTES).not.toContain('api/gateway');
  });

  it('redirects to Google, validates CSRF, and issues only native session cookies', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const login = await app.inject({ method: 'GET', url: '/integrations/google/login', headers: { 'x-forwarded-proto': 'https' } });
    expect(login.statusCode).toBe(302);
    const redirect = new URL(login.headers.location!);
    const state = redirect.searchParams.get('state')!;
    expect(redirect.searchParams.get('redirect_uri')).toBe('https://docs.example.com/integrations/google/callback');
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.headers['referrer-policy']).toBe('no-referrer');
    const flowCookie = login.cookies.find((cookie) => cookie.name === 'docmost_google_flow')!;
    expect(flowCookie).toMatchObject({ value: state, httpOnly: true, sameSite: 'Lax', secure: true, path: '/', maxAge: 600 });

    const denied = await app.inject({ method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`, headers: { 'x-forwarded-proto': 'https' } });
    expect(denied.statusCode).toBe(400);
    expect(denied.json()).toEqual({ error: 'Invalid Google sign-in state' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(auth.loginWithGoogleOwner).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'google-token' }));
    fetchMock.mockResolvedValueOnce(Response.json({ email: 'owner@example.com', email_verified: true }));
    const callback = await app.inject({
      method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`,
      headers: { 'x-forwarded-proto': 'https', cookie: `${flowCookie.name}=${flowCookie.value}` },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/');
    expect(callback.cookies.find((cookie) => cookie.name === 'authToken')).toMatchObject({
      value: 'native-token', httpOnly: true, sameSite: 'Lax', secure: true, path: '/',
    });
    expect(callback.cookies.find((cookie) => cookie.name === 'docmost_google_flow')).toMatchObject({
      value: '', path: '/',
    });
    expect(auth.loginWithGoogleOwner).toHaveBeenCalledWith('owner@example.com', { id: 'workspace-1' });

    const replay = await app.inject({
      method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`,
      headers: { 'x-forwarded-proto': 'https', cookie: `${flowCookie.name}=${flowCookie.value}` },
    });
    expect(replay.statusCode).toBe(400);
    expect(replay.cookies.some((cookie) => cookie.name === 'authToken')).toBe(false);
  });

  it('rejects insecure and unconfigured entry points', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const insecure = await app.inject({ method: 'GET', url: '/integrations/google/login' });
    expect(insecure.statusCode).toBe(400);
    expect(insecure.cookies).toEqual([]);
    config.COMMUNITY_GOOGLE_CLIENT_ID = '';
    const disabled = await app.inject({ method: 'GET', url: '/integrations/google/login', headers: { 'x-forwarded-proto': 'https' } });
    expect(disabled.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
