import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { CommunityGoogleService } from './community-google.service';
import { proxyFetch } from '../../common/proxy-fetch';

jest.mock('../../common/proxy-fetch', () => ({ proxyFetch: jest.fn() }));

const workspace = { id: 'workspace-1' } as any;
const ownerEmail = 'owner@example.com';
const callbackUrl = 'https://docs.example.com/integrations/google/callback';
const fetchMock = proxyFetch as jest.Mock;

describe('CommunityGoogleService', () => {
  let service: CommunityGoogleService;
  let store: Map<string, string>;
  let redis: { set: jest.Mock; getdel: jest.Mock };
  let auth: { loginWithGoogleOwner: jest.Mock };
  let config: Record<string, string>;

  function google(email = ownerEmail, verified: unknown = true) {
    fetchMock.mockResolvedValueOnce(Response.json({ access_token: 'google-token' }));
    fetchMock.mockResolvedValueOnce(Response.json({ email, email_verified: verified === null ? undefined : verified }));
  }

  async function start() {
    return service.start(workspace, callbackUrl);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    store = new Map();
    redis = {
      set: jest.fn(async (key, value) => {
        if (store.has(key)) return null;
        store.set(key, value);
        return 'OK';
      }),
      getdel: jest.fn(async (key) => {
        const value = store.get(key) ?? null;
        store.delete(key);
        return value;
      }),
    };
    config = {
      COMMUNITY_GOOGLE_CLIENT_ID: 'client-id',
      COMMUNITY_GOOGLE_CLIENT_SECRET: 'client-secret',
      COMMUNITY_GOOGLE_OWNER_EMAIL: ownerEmail,
    };
    auth = { loginWithGoogleOwner: jest.fn().mockResolvedValue('native-session') };
    service = new CommunityGoogleService(
      { get: (key: string) => config[key] } as any,
      auth as any,
      { getOrThrow: () => redis } as any,
    );
  });

  it('reports configured only when all three server-only settings are present', () => {
    expect(service.isConfigured()).toBe(true);
    for (const key of Object.keys(config)) {
      const value = config[key];
      config[key] = '';
      expect(service.isConfigured()).toBe(false);
      config[key] = value;
    }
    config.COMMUNITY_GOOGLE_OWNER_EMAIL = ' ';
    expect(service.isConfigured()).toBe(false);
  });

  it('creates an expiring single-use flow with PKCE and does not expose secrets', async () => {
    const { state, location } = await start();
    const url = new URL(location);
    const params = url.searchParams;
    expect(url.origin).toBe('https://accounts.google.com');
    expect(params.get('client_id')).toBe('client-id');
    expect(params.get('redirect_uri')).toBe(callbackUrl);
    expect(params.get('state')).toBe(state);
    expect(params.get('nonce')).toEqual(expect.any(String));
    expect(params.get('scope')).toBe('openid email profile');
    expect(params.get('prompt')).toBe('select_account');
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(location).not.toContain('client-secret');
    expect(redis.set).toHaveBeenCalledWith(
      `community:google:flow:${state}`, expect.any(String), 'EX', 600, 'NX',
    );
    const flow = JSON.parse(store.get(`community:google:flow:${state}`)!);
    expect(flow.workspaceId).toBe(workspace.id);
    expect(createHash('sha256').update(flow.verifier).digest('base64url'))
      .toBe(params.get('code_challenge'));

    google();
    expect(await service.callback(workspace, callbackUrl, { state, code: 'code' }, state))
      .toBe('native-session');
    expect(auth.loginWithGoogleOwner).toHaveBeenCalledWith(ownerEmail, workspace);
    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://oauth2.googleapis.com/token', expect.objectContaining({
      method: 'POST',
      redirect: 'manual',
      body: expect.any(URLSearchParams),
    }));
    const request = fetchMock.mock.calls[0][1];
    expect(Object.fromEntries(request.body)).toEqual({
      client_id: 'client-id', client_secret: 'client-secret', code: 'code',
      code_verifier: flow.verifier, grant_type: 'authorization_code', redirect_uri: callbackUrl,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://openidconnect.googleapis.com/v1/userinfo', expect.objectContaining({
      headers: { Authorization: 'Bearer google-token' },
      redirect: 'manual',
    }));
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, state))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects absent, mismatched and duplicated state without consuming an unrelated flow', async () => {
    const { state } = await start();
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, undefined))
      .rejects.toThrow('Invalid Google sign-in state');
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, 'wrong'))
      .rejects.toThrow('Invalid Google sign-in state');
    await expect(service.callback(workspace, callbackUrl, { state: [state], code: 'code' }, state))
      .rejects.toThrow('Invalid Google sign-in state');
    expect(redis.getdel).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.size).toBe(1);
  });

  it('rejects expired flows, including flows whose recorded expiry has passed', async () => {
    const { state } = await start();
    const key = `community:google:flow:${state}`;
    const flow = JSON.parse(store.get(key)!);
    flow.expiresAt = Date.now() - 1;
    store.set(key, JSON.stringify(flow));
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, state))
      .rejects.toThrow('Expired Google sign-in');
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, state))
      .rejects.toThrow('Expired Google sign-in');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('binds state to the initiating workspace and consumes denied flows', async () => {
    const { state } = await start();
    await expect(service.callback({ id: 'other' } as any, callbackUrl, { state, code: 'code' }, state))
      .rejects.toThrow('Invalid Google sign-in state');
    expect(fetchMock).not.toHaveBeenCalled();
    const second = await start();
    await expect(service.callback(workspace, callbackUrl, { state: second.state, error: 'access_denied' }, second.state))
      .rejects.toThrow('Google sign-in was cancelled or denied');
    expect(store.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([false, 'false', null])('rejects unverified Google email: %s', async (verified) => {
    const { state } = await start();
    google(ownerEmail, verified);
    await expect(service.callback(workspace, callbackUrl, { state, code: 'code' }, state))
      .rejects.toThrow('Google email is not verified');
    expect(auth.loginWithGoogleOwner).not.toHaveBeenCalled();
  });

  it('rejects another email, even if verified, and accepts case-insensitive verified owner email', async () => {
    const first = await start();
    google('other@example.com');
    await expect(service.callback(workspace, callbackUrl, { state: first.state, code: 'code' }, first.state))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(auth.loginWithGoogleOwner).not.toHaveBeenCalled();
    const second = await start();
    google('OWNER@EXAMPLE.COM', 'true');
    await service.callback(workspace, callbackUrl, { state: second.state, code: 'code' }, second.state);
    expect(auth.loginWithGoogleOwner).toHaveBeenCalledWith(ownerEmail, workspace);
  });

  it('fails closed when Google or Redis is unavailable', async () => {
    const first = await start();
    fetchMock.mockResolvedValueOnce(new Response('denied', { status: 400 }));
    await expect(service.callback(workspace, callbackUrl, { state: first.state, code: 'code' }, first.state))
      .rejects.toBeInstanceOf(BadGatewayException);
    expect(auth.loginWithGoogleOwner).not.toHaveBeenCalled();
    redis.set.mockRejectedValueOnce(new Error('offline'));
    await expect(start()).rejects.toBeInstanceOf(ServiceUnavailableException);
    const second = await start();
    redis.getdel.mockRejectedValueOnce(new Error('offline'));
    await expect(service.callback(workspace, callbackUrl, { state: second.state, code: 'code' }, second.state))
      .rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(auth.loginWithGoogleOwner).not.toHaveBeenCalled();
  });
});
