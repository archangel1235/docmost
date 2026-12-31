import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Redis } from 'ioredis';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthService } from '../../core/auth/services/auth.service';
import { proxyFetch } from '../../common/proxy-fetch';
import { EnvironmentService } from '../environment/environment.service';
import { CommunityEnrollmentService } from './community-enrollment.service';

export const COMMUNITY_GOOGLE_FLOW_COOKIE = 'docmost_google_flow';
const FLOW_SECONDS = 600;
const FLOW_PREFIX = 'community:google:flow:';
const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const MAX_RESPONSE_BYTES = 32 * 1024;
const STATE_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

type GoogleConfig = { clientId: string; clientSecret: string; ownerEmail: string };
type GoogleFlow = {
  workspaceId: string;
  verifier: string;
  expiresAt: number;
  signup?: boolean;
  continuation?: string;
};

function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function single(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  if (Number(response.headers?.get?.('content-length')) > MAX_RESPONSE_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('Google response too large');
  }
  const reader = response.body?.getReader();
  if (!reader) {
    if (typeof response.json === 'function') {
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Invalid Google response');
      }
      return data;
    }
    throw new Error('Empty Google response');
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new Error('Google response too large');
    }
    chunks.push(value);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Invalid Google response');
  }
  return data;
}

@Injectable()
export class CommunityGoogleService {
  private readonly logger = new Logger(CommunityGoogleService.name);
  private readonly redis: Redis;

  constructor(
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    redisService: RedisService,
    @Optional() private readonly enrollment?: CommunityEnrollmentService,
    @Optional() private readonly environment?: EnvironmentService,
  ) {
    this.redis = redisService.getOrThrow();
  }

  isConfigured(): boolean {
    return Boolean(this.googleConfig());
  }

  private signupEnabled(): boolean {
    const environmentValue = this.environment?.isCommunityGoogleSignup?.();
    if (typeof environmentValue === 'boolean') return environmentValue;
    const enabled = (key: string) => String(this.config.get<string>(key) ?? '')
      .trim().toLowerCase() === 'true';
    return enabled('COMMUNITY_GOOGLE_ONLY') && enabled('COMMUNITY_GOOGLE_SIGNUP');
  }

  private googleConfig(): GoogleConfig | undefined {
    const clientId = this.config.get<string>('COMMUNITY_GOOGLE_CLIENT_ID')?.trim();
    const clientSecret = this.config
      .get<string>('COMMUNITY_GOOGLE_CLIENT_SECRET')
      ?.trim();
    const ownerEmail = this.config
      .get<string>('COMMUNITY_GOOGLE_OWNER_EMAIL')
      ?.trim();
    if (!clientId || !clientSecret || !ownerEmail) return undefined;
    return { clientId, clientSecret, ownerEmail: normalizeEmail(ownerEmail) };
  }

  private requireConfig(): GoogleConfig {
    const config = this.googleConfig();
    if (!config) {
      throw new ServiceUnavailableException('Google SSO is not configured');
    }
    return config;
  }

  async start(workspace: Workspace, callbackUrl: string, signup = false, continuation?: string) {
    const config = this.requireConfig();
    const state = randomToken();
    const verifier = randomToken(48);
    const nonce = randomToken(24);
    const flow: GoogleFlow = {
      workspaceId: workspace.id,
      verifier,
      expiresAt: Date.now() + FLOW_SECONDS * 1000,
      signup: signup === true && this.signupEnabled(),
      ...(continuation ? { continuation } : {}),
    };
    try {
      const saved = await this.redis.set(
        FLOW_PREFIX + state,
        JSON.stringify(flow),
        'EX',
        FLOW_SECONDS,
        'NX',
      );
      if (saved !== 'OK') throw new Error('Google flow state collision');
    } catch (err) {
      this.logger.warn(`Google sign-in state unavailable: ${(err as Error).message}`);
      throw new ServiceUnavailableException('Google sign-in is temporarily unavailable');
    }

    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { state, location: `${GOOGLE_AUTHORIZE}?${params}` };
  }

  async callback(
    workspace: Workspace,
    callbackUrl: string,
    query: { state?: unknown; code?: unknown; error?: unknown },
    cookie: unknown,
  ): Promise<string | null> {
    return (await this.callbackWithContinuation(workspace, callbackUrl, query, cookie)).token;
  }

  async callbackWithContinuation(
    workspace: Workspace,
    callbackUrl: string,
    query: { state?: unknown; code?: unknown; error?: unknown },
    cookie: unknown,
  ): Promise<{ token: string | null; continuation?: string }> {
    const config = this.requireConfig();
    const state = single(query.state);
    const browserState = single(cookie);
    if (
      !state ||
      !browserState ||
      !STATE_PATTERN.test(state) ||
      !STATE_PATTERN.test(browserState) ||
      !safeEqual(state, browserState)
    ) {
      throw new BadRequestException('Invalid Google sign-in state');
    }

    let raw: string | null;
    try {
      // Atomic single use across all Nest workers; Redis also expires abandoned flows.
      raw = await this.redis.getdel(FLOW_PREFIX + state);
    } catch (err) {
      this.logger.warn(`Google sign-in state unavailable: ${(err as Error).message}`);
      throw new ServiceUnavailableException('Google sign-in is temporarily unavailable');
    }

    if (!raw) throw new BadRequestException('Expired Google sign-in');
    let flow: GoogleFlow;
    try {
      flow = JSON.parse(raw);
      if (
        !flow ||
        typeof flow.workspaceId !== 'string' ||
        typeof flow.verifier !== 'string' ||
        typeof flow.expiresAt !== 'number' ||
        (flow.signup !== undefined && typeof flow.signup !== 'boolean') ||
        (flow.continuation !== undefined && (typeof flow.continuation !== 'string' ||
          !/^\/oauth\/consent\?flow=[A-Za-z0-9_-]{43}$/.test(flow.continuation)))
      ) {
        throw new Error('Invalid Google flow');
      }
    } catch {
      throw new BadRequestException('Invalid Google sign-in state');
    }
    if (flow.expiresAt <= Date.now()) {
      throw new BadRequestException('Expired Google sign-in');
    }
    if (flow.workspaceId !== workspace.id) {
      throw new BadRequestException('Invalid Google sign-in state');
    }

    const code = single(query.code);
    if (single(query.error) || !code) {
      throw new BadRequestException('Google sign-in was cancelled or denied');
    }

    const token = await this.request(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        code_verifier: flow.verifier,
        grant_type: 'authorization_code',
        redirect_uri: callbackUrl,
      }),
    });
    if (typeof token.access_token !== 'string' || !token.access_token) {
      throw new BadGatewayException('Google could not verify this sign-in; check the OAuth redirect URI');
    }
    const identity = await this.request(GOOGLE_USERINFO, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (identity.email_verified !== true && identity.email_verified !== 'true') {
      throw new ForbiddenException('Google email is not verified');
    }
    const email = single(identity.email);
    if (!email) {
      throw new ForbiddenException('Google email is not verified');
    }
    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail === config.ownerEmail) {
      return { token: await this.auth.loginWithGoogleOwner(normalizedEmail, workspace), continuation: flow.continuation };
    }

    if (!this.signupEnabled()) {
      this.logger.warn('Google sign-in denied for an unlinked email');
      throw new ForbiddenException(
        'This Google account is not linked to this Docmost owner',
      );
    }

    const sub = single(identity.sub)?.trim();
    if (!sub || sub.length > 255) {
      throw new ForbiddenException('Google account identity is unavailable');
    }
    const name = single(identity.name)?.trim() || undefined;
    if (!this.enrollment) {
      throw new ServiceUnavailableException('Google signup is temporarily unavailable');
    }
    const user: User | null = await this.enrollment.resolve(
      workspace,
      { email: normalizedEmail, sub, name },
      flow.signup === true,
    );
    if (!user) return { token: null };
    return { token: await this.auth.loginWithGoogleUser(user, workspace), continuation: flow.continuation };
  }

  private async request(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    try {
      const response = await proxyFetch(url, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        this.logger.warn(`Google sign-in endpoint returned ${response.status}`);
        throw new BadGatewayException('Google could not verify this sign-in; check the OAuth redirect URI');
      }
      return await readJson(response);
    } catch (err) {
      if (err instanceof BadGatewayException) throw err;
      this.logger.warn(`Google sign-in endpoint failed: ${(err as Error).message}`);
      throw new BadGatewayException('Google could not verify this sign-in; check the OAuth redirect URI');
    }
  }
}
