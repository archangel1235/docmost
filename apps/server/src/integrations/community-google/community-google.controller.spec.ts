import { Test } from '@nestjs/testing';
import { MODULE_METADATA } from '@nestjs/common/constants';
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
import { CommunityEnrollmentService } from './community-enrollment.service';
import { CommunityEnrollmentController } from './community-enrollment.controller';
import { CommunityGoogleModule } from './community-google.module';

jest.mock('../../common/proxy-fetch', () => ({ proxyFetch: jest.fn() }));

describe('Community Google routes', () => {
  let app: NestFastifyApplication;
  let config: Record<string, string>;
  let store: Map<string, string>;
  const auth = { loginWithGoogleOwner: jest.fn(), loginWithGoogleUser: jest.fn() };
  const enrollment = { resolve: jest.fn() };
  const environment = {
    isHttps: () => true,
    getAppUrl: () => 'https://docs.example.com',
    getCookieExpiresIn: () => new Date('2030-01-01T00:00:00Z'),
    isCommunityGoogleOnly: jest.fn(),
    isCommunityGoogleSignup: jest.fn(),
  };
  const fetchMock = proxyFetch as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    store = new Map();
    environment.isCommunityGoogleOnly.mockReturnValue(false);
    environment.isCommunityGoogleSignup.mockReturnValue(false);
    enrollment.resolve.mockReset();
    auth.loginWithGoogleUser.mockResolvedValue('enrolled-token');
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
        { provide: CommunityEnrollmentService, useValue: enrollment },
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
    expect(result.json()).toEqual({ status: 'ok', googleConfigured: true, googleOnly: false, googleSignup: false });
    config.COMMUNITY_GOOGLE_CLIENT_SECRET = '';
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    environment.isCommunityGoogleSignup.mockReturnValue(true);
    const disabled = await app.inject({ method: 'GET', url: '/integrations/health' });
    expect(disabled.json()).toEqual({ status: 'ok', googleConfigured: false, googleOnly: true, googleSignup: true });
    expect(API_PREFIX_EXCLUDED_ROUTES).toEqual(expect.arrayContaining([
      'integrations/google/login', 'integrations/google/callback', 'integrations/health',
      'integrations/google/requests', 'integrations/google/requests/:id/:action',
      'integrations/personal-space', 'integrations/template-data', 'integrations/template-data/:id',
      'integrations/template-data/:id/:action', 'integrations/workspace-options',
      'integrations/keys', 'integrations/keys/revoke', 'mcp',
    ]));
    expect(API_PREFIX_EXCLUDED_ROUTES).not.toContain('gateway');
    expect(API_PREFIX_EXCLUDED_ROUTES).not.toContain('api/gateway');
  });

  it('registers enrollment controller and exports its service from the Google module', () => {
    expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, CommunityGoogleModule))
      .toEqual(expect.arrayContaining([CommunityGoogleController, CommunityEnrollmentController]));
    expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, CommunityGoogleModule))
      .toEqual(expect.arrayContaining([CommunityGoogleService, CommunityEnrollmentService]));
    expect(Reflect.getMetadata(MODULE_METADATA.EXPORTS, CommunityGoogleModule))
      .toContain(CommunityEnrollmentService);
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

  it('preserves only a fixed MCP consent continuation through Google sign-in', async () => {
    const flow = 'f'.repeat(43);
    const login = await app.inject({ method: 'GET', url: `/integrations/google/login?mcp=${flow}`, headers: { 'x-forwarded-proto': 'https' } });
    const state = new URL(login.headers.location!).searchParams.get('state')!;
    const cookie = login.cookies.find((entry) => entry.name === 'docmost_google_flow')!;
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'google-token' }));
    fetchMock.mockResolvedValueOnce(Response.json({ email: 'owner@example.com', email_verified: true }));
    const callback = await app.inject({ method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`, headers: { 'x-forwarded-proto': 'https', cookie: `${cookie.name}=${cookie.value}` } });
    expect(callback.headers.location).toBe(`/oauth/consent?flow=${flow}`);
    expect(callback.cookies.find((entry) => entry.name === 'authToken')?.value).toBe('native-token');
    for (const value of ['https://evil.test', '/oauth/consent?flow=bad', '//evil.test']) {
      const invalid = await app.inject({ method: 'GET', url: `/integrations/google/login?mcp=${encodeURIComponent(value)}`, headers: { 'x-forwarded-proto': 'https' } });
      expect(invalid.statusCode).toBe(400);
    }
  });

  it('redirects pending signup without an auth cookie and never consumes it twice', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    environment.isCommunityGoogleSignup.mockReturnValue(true);
    enrollment.resolve.mockResolvedValue(null);
    const start = await app.inject({ method: 'GET', url: '/integrations/google/login?signup=1', headers: { 'x-forwarded-proto': 'https' } });
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    const cookie = start.cookies.find((entry) => entry.name === 'docmost_google_flow')!;
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'google-token' }));
    fetchMock.mockResolvedValueOnce(Response.json({ email: 'member@example.com', email_verified: true, sub: 'subject', name: 'Member' }));
    const callback = await app.inject({
      method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`,
      headers: { 'x-forwarded-proto': 'https', cookie: `${cookie.name}=${cookie.value}` },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/login?google=pending');
    expect(callback.cookies.some((entry) => entry.name === 'authToken')).toBe(false);
    expect(callback.cookies.find((entry) => entry.name === 'docmost_google_flow')).toMatchObject({ value: '' });
    expect(enrollment.resolve).toHaveBeenCalledWith({ id: 'workspace-1' }, {
      email: 'member@example.com', sub: 'subject', name: 'Member',
    }, true);
    expect(auth.loginWithGoogleUser).not.toHaveBeenCalled();
    const replay = await app.inject({
      method: 'GET', url: `/integrations/google/callback?state=${state}&code=code`,
      headers: { 'x-forwarded-proto': 'https', cookie: `${cookie.name}=${cookie.value}` },
    });
    expect(replay.statusCode).toBe(400);
    expect(enrollment.resolve).toHaveBeenCalledTimes(1);
  });

  it('does not accept a signup flag from the callback and issues a native cookie for linked login', async () => {
    environment.isCommunityGoogleSignup.mockReturnValue(true);
    const member = { id: 'member', workspaceId: 'workspace-1' };
    enrollment.resolve.mockResolvedValue(member);
    const start = await app.inject({ method: 'GET', url: '/integrations/google/login?signup=0', headers: { 'x-forwarded-proto': 'https' } });
    const state = new URL(start.headers.location!).searchParams.get('state')!;
    const cookie = start.cookies.find((entry) => entry.name === 'docmost_google_flow')!;
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'google-token' }));
    fetchMock.mockResolvedValueOnce(Response.json({ email: 'member@example.com', email_verified: true, sub: 'subject' }));
    const callback = await app.inject({
      method: 'GET', url: `/integrations/google/callback?state=${state}&code=code&signup=1`,
      headers: { 'x-forwarded-proto': 'https', cookie: `${cookie.name}=${cookie.value}` },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/');
    expect(callback.cookies.find((entry) => entry.name === 'authToken')).toMatchObject({ value: 'enrolled-token', httpOnly: true });
    expect(enrollment.resolve).toHaveBeenCalledWith({ id: 'workspace-1' }, {
      email: 'member@example.com', sub: 'subject', name: undefined,
    }, false);
    expect(auth.loginWithGoogleUser).toHaveBeenCalledWith(member, { id: 'workspace-1' });
  });
});
