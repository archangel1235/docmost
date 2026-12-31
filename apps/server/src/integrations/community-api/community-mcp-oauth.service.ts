import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RedisService } from '@nestjs-labs/nestjs-ioredis';
import type { Redis } from 'ioredis';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { UserSessionRepo } from '@docmost/db/repos/session/user-session.repo';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { isUserDisabled } from '../../common/helpers';
import { JwtType } from '../../core/auth/dto/jwt-payload';
import { TokenService } from '../../core/auth/services/token.service';
import { EnvironmentService } from '../environment/environment.service';
import { CommunityPrincipal, CommunityScope } from './community-api.keys';

const PREFIX = 'community:mcp:oauth:';
const CLIENT_TTL = 7 * 24 * 60 * 60;
const FLOW_TTL = 10 * 60;
const CODE_TTL = 60;
const TOKEN_TTL = 60 * 60;
const ID = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

type Client = {
  id: string;
  name: string;
  redirects: string[];
  workspaceId: string;
  scopes?: CommunityScope[];
};
type Flow = {
  id: string;
  clientId: string;
  redirect: string;
  state?: string;
  challenge: string;
  resource: string;
  requested: CommunityScope[];
  workspaceId: string;
  csrf: string;
  expires: number;
};
type Code = {
  clientId: string;
  redirect: string;
  challenge: string;
  resource: string;
  userId: string;
  workspaceId: string;
  scopes: CommunityScope[];
};
type Token = Pick<Code, 'resource' | 'userId' | 'workspaceId' | 'scopes'>;

export class McpOAuthError extends HttpException {
  constructor(
    public readonly oauthError: string,
    description: string,
    status = 400,
  ) {
    super({ error: oauthError, error_description: description }, status);
  }
}

function invalid(description = 'Invalid request'): never {
  throw new McpOAuthError('invalid_request', description);
}

function text(value: unknown, max = 2048): string | undefined {
  return typeof value === 'string' && value.length <= max ? value : undefined;
}

function required(value: unknown, max = 2048): string {
  const result = text(value, max);
  if (!result) return invalid();
  return result;
}

function random(): string {
  return randomBytes(32).toString('base64url');
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function equal(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function scopes(value: unknown): CommunityScope[] {
  if (value === undefined) return ['read'];
  if (typeof value !== 'string' || value.length > 100)
    return invalid('Invalid scope');
  const requested = value.split(' ');
  if (requested.some((item) => item !== 'read' && item !== 'write')) {
    return invalid('Unsupported scope');
  }
  return requested.includes('write') ? ['read', 'write'] : ['read'];
}

function loopback(value: unknown): string {
  const uri = text(value);
  if (
    !uri ||
    /[\s\\#]/.test(uri) ||
    !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?(?:[/?]|$)/i.test(
      uri,
    )
  ) {
    return invalid('Redirect URIs must be exact HTTP loopback URLs');
  }
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return invalid('Invalid loopback redirect URI');
  }
  if (
    url.username ||
    url.password ||
    (url.port && (Number(url.port) < 1 || Number(url.port) > 65535))
  ) {
    return invalid('Invalid loopback redirect URI');
  }
  if (
    ['code', 'state', 'error', 'error_description'].some((key) =>
      url.searchParams.has(key),
    )
  ) {
    return invalid('Redirect URIs must not contain OAuth response parameters');
  }
  return uri;
}

function localOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

@Injectable()
export class CommunityMcpOAuthService {
  private readonly logger = new Logger(CommunityMcpOAuthService.name);
  private readonly redis: Redis;

  constructor(
    redisService: RedisService,
    private readonly environment: EnvironmentService,
    private readonly tokens: TokenService,
    private readonly users: UserRepo,
    private readonly workspaces: WorkspaceRepo,
    private readonly sessions: UserSessionRepo,
  ) {
    this.redis = redisService.getOrThrow();
  }

  enabled(): boolean {
    return this.environment.isCommunityMcpOAuth?.() === true;
  }

  requireEnabled() {
    if (!this.enabled())
      throw new McpOAuthError('not_found', 'MCP OAuth is disabled', 404);
  }

  assertOrigin(origin?: string) {
    if (origin && origin !== this.environment.getAppUrl()) {
      throw new McpOAuthError(
        'invalid_request',
        'Cross-origin requests are not allowed',
        403,
      );
    }
  }

  private secure() {
    const origin = this.environment.getAppUrl();
    if (origin.startsWith('https://')) return;
    if (this.environment.isDevelopment?.() && localOrigin(origin)) return;
    throw new McpOAuthError(
      'invalid_request',
      'HTTPS is required for MCP OAuth',
      400,
    );
  }

  resource(): string {
    return `${this.environment.getAppUrl()}/mcp`;
  }

  metadata(pathSpecific = false) {
    const origin = this.environment.getAppUrl();
    return {
      issuer: pathSpecific ? this.resource() : origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      token_endpoint_auth_methods_supported: ['none'],
      code_challenge_methods_supported: ['S256'],
      scopes_supported: ['read', 'write'],
    };
  }

  protectedResource() {
    return {
      resource: this.resource(),
      authorization_servers: [this.resource()],
      scopes_supported: ['read', 'write'],
      bearer_methods_supported: ['header'],
    };
  }

  async register(body: unknown, workspaceId: string) {
    this.requireEnabled();
    this.secure();
    if (!workspaceId) return invalid('Workspace not found');
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return invalid();
    const data = body as Record<string, unknown>;
    if (
      !Array.isArray(data.redirect_uris) ||
      data.redirect_uris.length < 1 ||
      data.redirect_uris.length > 10
    ) {
      return invalid('Supply between one and ten loopback redirect URIs');
    }
    const redirects = data.redirect_uris.map(loopback);
    if (new Set(redirects).size !== redirects.length)
      return invalid('Duplicate redirect URI');
    if (
      data.token_endpoint_auth_method !== undefined &&
      data.token_endpoint_auth_method !== 'none'
    ) {
      return invalid('Only public native clients are supported');
    }
    if (
      data.client_secret !== undefined ||
      data.client_secret_expires_at !== undefined
    ) {
      return invalid('Client secrets are not supported');
    }
    if (data.grant_types !== undefined) {
      const grants = data.grant_types;
      if (
        !Array.isArray(grants) ||
        !grants.includes('authorization_code') ||
        grants.some(
          (grant) =>
            grant !== 'authorization_code' && grant !== 'refresh_token',
        ) ||
        new Set(grants).size !== grants.length
      ) {
        return invalid('Unsupported grant_types');
      }
    }
    if (
      data.response_types !== undefined &&
      (!Array.isArray(data.response_types) ||
        data.response_types.length !== 1 ||
        data.response_types[0] !== 'code')
    ) {
      return invalid('Unsupported response_types');
    }
    const allowed = data.scope !== undefined ? scopes(data.scope) : undefined;
    const name = text(data.client_name, 100) || 'Native MCP client';
    const id = random();
    const client: Client = {
      id,
      name,
      redirects,
      ...(allowed ? { scopes: allowed } : {}),
      workspaceId,
    };
    await this.put('client', id, client, CLIENT_TTL);
    return {
      client_id: id,
      client_name: name,
      redirect_uris: redirects,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
      ...(data.scope !== undefined ? { scope: data.scope } : {}),
    };
  }

  async authorize(query: Record<string, unknown>, workspaceId: string) {
    this.requireEnabled();
    this.secure();
    if (!workspaceId) return invalid('Workspace not found');
    if (query.response_type !== 'code')
      return invalid('response_type must be code');
    const clientId = required(query.client_id, 128);
    if (!ID.test(clientId)) return invalid('Unknown client');
    const client = await this.get<Client>('client', clientId);
    if (
      !client ||
      client.id !== clientId ||
      client.workspaceId !== workspaceId
    ) {
      return invalid('Unknown client');
    }
    const redirect = loopback(query.redirect_uri);
    if (!client.redirects.includes(redirect))
      return invalid('Redirect URI does not match the registered client');
    if (query.code_challenge_method !== 'S256')
      return invalid('S256 PKCE is required');
    const challenge = required(query.code_challenge, 43);
    if (!ID.test(challenge)) return invalid('Invalid S256 code challenge');
    if (query.resource !== undefined && query.resource !== this.resource())
      return invalid('Invalid resource');
    if (query.state !== undefined && (!text(query.state, 512) || !query.state))
      return invalid('Invalid state');
    const requested = scopes(query.scope);
    if (
      requested.includes('write') &&
      client.scopes &&
      !client.scopes.includes('write')
    )
      return invalid('Client is not registered for write');
    const flow: Flow = {
      id: random(),
      clientId,
      redirect,
      state: text(query.state, 512),
      challenge,
      resource: this.resource(),
      requested,
      workspaceId,
      csrf: random(),
      expires: Date.now() + FLOW_TTL * 1000,
    };
    await this.put('flow', flow.id, flow, FLOW_TTL);
    return { flow, client };
  }

  async flow(id: unknown): Promise<Flow> {
    this.requireEnabled();
    this.secure();
    const key = text(id, 43);
    if (!key || !ID.test(key)) return invalid('Invalid consent flow');
    const flow = await this.get<Flow>('flow', key);
    if (!flow || flow.expires <= Date.now())
      return invalid('Expired consent flow');
    return flow;
  }

  async authorizeClient(id: string): Promise<Client | null> {
    return this.get<Client>('client', id);
  }

  cookieName(flow: string): string {
    return `docmost_mcp_${flow}`;
  }

  async session(
    cookie: unknown,
    workspaceId: string,
  ): Promise<{ user: User; workspace: Workspace } | null> {
    if (typeof cookie !== 'string' || !cookie || cookie.length > 8192)
      return null;
    let payload: { sub?: string; workspaceId?: string; sessionId?: string };
    try {
      payload = await this.tokens.verifyJwt(cookie, JwtType.ACCESS);
    } catch {
      return null;
    }
    if (
      !payload?.sub ||
      payload.workspaceId !== workspaceId ||
      !payload.sessionId
    )
      return null;
    const session = await this.sessions.findActiveById(payload.sessionId);
    if (
      !session ||
      session.userId !== payload.sub ||
      session.workspaceId !== workspaceId
    )
      return null;
    return this.member(payload.sub, workspaceId);
  }

  private async member(
    userId: string,
    workspaceId: string,
  ): Promise<{ user: User; workspace: Workspace } | null> {
    const [user, workspace] = await Promise.all([
      this.users.findById(userId, workspaceId),
      this.workspaces.findById(workspaceId),
    ]);
    if (
      !user ||
      !workspace ||
      workspace.deletedAt ||
      isUserDisabled(user) ||
      user.workspaceId !== workspaceId
    )
      return null;
    return { user, workspace };
  }

  async consent(
    flow: Flow,
    clientCookie: unknown,
    body: Record<string, unknown>,
    session: { user: User; workspace: Workspace } | null,
  ) {
    this.requireEnabled();
    this.secure();
    if (!session || session.workspace.id !== flow.workspaceId) {
      throw new McpOAuthError(
        'access_denied',
        'Sign in to Docmost to continue',
        401,
      );
    }
    if (
      typeof clientCookie !== 'string' ||
      !equal(clientCookie, flow.csrf) ||
      typeof body.csrf !== 'string' ||
      !equal(body.csrf, flow.csrf)
    ) {
      return invalid('Invalid consent CSRF token');
    }
    if (body.decision !== 'approve' && body.decision !== 'deny')
      return invalid('Invalid consent decision');
    if (body.write !== undefined && body.write !== 'on')
      return invalid('Invalid write consent');
    const consumed = await this.take<Flow>('flow', flow.id);
    if (!consumed || consumed.expires <= Date.now())
      return invalid('Expired consent flow');
    if (body.decision === 'deny')
      return this.redirect(flow.redirect, flow.state, 'access_denied');
    const allowed: CommunityScope[] =
      flow.requested.includes('write') && body.write === 'on'
        ? ['read', 'write']
        : ['read'];
    const code = random();
    const record: Code = {
      clientId: flow.clientId,
      redirect: flow.redirect,
      challenge: flow.challenge,
      resource: flow.resource,
      userId: session.user.id,
      workspaceId: flow.workspaceId,
      scopes: allowed,
    };
    await this.put('code', code, record, CODE_TTL);
    return this.redirect(flow.redirect, flow.state, undefined, code);
  }

  redirect(uri: string, state?: string, error?: string, code?: string): string {
    const url = new URL(uri);
    if (state !== undefined) url.searchParams.set('state', state);
    if (error) url.searchParams.set('error', error);
    if (code) url.searchParams.set('code', code);
    return url.href;
  }

  async exchange(body: unknown, workspaceId: string) {
    this.requireEnabled();
    this.secure();
    if (!workspaceId) return invalid('Workspace not found');
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return invalid();
    const data = body as Record<string, unknown>;
    if (data.grant_type !== 'authorization_code')
      throw new McpOAuthError(
        'unsupported_grant_type',
        'Only authorization_code is supported',
      );
    const clientId = required(data.client_id, 128);
    if (!ID.test(clientId))
      throw new McpOAuthError('invalid_grant', 'Unknown client');
    if (data.client_secret !== undefined)
      return invalid('Public clients must not send a secret');
    const code = required(data.code, 43);
    if (!ID.test(code))
      throw new McpOAuthError('invalid_grant', 'Invalid authorization code');
    const verifier = required(data.code_verifier, 128);
    if (!VERIFIER.test(verifier)) return invalid('Invalid PKCE verifier');
    const redirect = loopback(data.redirect_uri);
    const record = await this.take<Code>('code', code);
    if (
      !record ||
      record.clientId !== clientId ||
      record.redirect !== redirect ||
      record.workspaceId !== workspaceId ||
      (data.resource !== undefined && data.resource !== record.resource) ||
      !equal(
        createHash('sha256').update(verifier).digest('base64url'),
        record.challenge,
      )
    ) {
      throw new McpOAuthError(
        'invalid_grant',
        'Invalid authorization code, redirect URI or PKCE verifier',
      );
    }
    return this.issue(record);
  }

  private async issue(record: Code) {
    if (!(await this.member(record.userId, record.workspaceId))) {
      throw new McpOAuthError(
        'invalid_grant',
        'Docmost membership is no longer active',
      );
    }
    const token = `mcp_${random()}`;
    const value: Token = {
      resource: record.resource,
      userId: record.userId,
      workspaceId: record.workspaceId,
      scopes: record.scopes,
    };
    await this.put('token', hash(token), value, TOKEN_TTL);
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_in: TOKEN_TTL,
      scope: record.scopes.join(' '),
    };
  }

  async authenticate(
    token: string,
    workspaceId?: string,
  ): Promise<CommunityPrincipal> {
    if (!this.enabled())
      throw new McpOAuthError('invalid_token', 'MCP OAuth is disabled', 401);
    if (!/^mcp_[A-Za-z0-9_-]{43}$/.test(token))
      throw new McpOAuthError('invalid_token', 'Invalid MCP token', 401);
    const record = await this.get<Token>('token', hash(token));
    if (
      !record ||
      record.resource !== this.resource() ||
      (workspaceId && record.workspaceId !== workspaceId)
    ) {
      throw new McpOAuthError('invalid_token', 'Invalid MCP token', 401);
    }
    const member = await this.member(record.userId, record.workspaceId);
    if (!member)
      throw new McpOAuthError(
        'invalid_token',
        'Docmost membership is no longer active',
        401,
      );
    return { ...member, scopes: record.scopes };
  }

  private async put(kind: string, key: string, value: unknown, ttl: number) {
    try {
      const saved = await this.redis.set(
        PREFIX + kind + ':' + key,
        JSON.stringify(value),
        'EX',
        ttl,
        'NX',
      );
      if (saved !== 'OK') throw new Error('OAuth state collision');
    } catch (error) {
      this.logger.warn(
        `MCP OAuth state unavailable: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'MCP OAuth is temporarily unavailable',
      );
    }
  }

  private async get<T>(kind: string, key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(PREFIX + kind + ':' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      this.logger.warn(
        `MCP OAuth state unavailable: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'MCP OAuth is temporarily unavailable',
      );
    }
  }

  private async take<T>(kind: string, key: string): Promise<T | null> {
    try {
      const raw = await this.redis.getdel(PREFIX + kind + ':' + key);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      this.logger.warn(
        `MCP OAuth state unavailable: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'MCP OAuth is temporarily unavailable',
      );
    }
  }
}
