import {
  ArgumentsHost,
  Body,
  Catch,
  Controller,
  ExceptionFilter,
  Get,
  HttpCode,
  HttpException,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { FastifyReply, FastifyRequest } from 'fastify';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { EnvironmentService } from '../environment/environment.service';
import {
  ALL_NAMED_THROTTLERS_SKIPPED,
  OAUTH_AUTHORIZE_THROTTLER,
  OAUTH_REGISTER_THROTTLER,
  OAUTH_TOKEN_THROTTLER,
} from '../throttle/throttler-names';
import {
  CommunityMcpOAuthService,
  McpOAuthError,
} from './community-mcp-oauth.service';

type Request = FastifyRequest & {
  raw: FastifyRequest['raw'] & { workspaceId?: string };
};

function escape(value: string): string {
  return value.replace(/\p{Cc}/gu, '').replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character],
  );
}

function headers(response: FastifyReply) {
  response.header('Cache-Control', 'no-store');
  response.header('Pragma', 'no-cache');
  response.header('Referrer-Policy', 'no-referrer');
  response.header('X-Content-Type-Options', 'nosniff');
}

function security(response: FastifyReply, consentRedirect?: string) {
  headers(response);
  // no-referrer makes browsers send Origin: null on the consent form POST.
  if (consentRedirect) response.header('Referrer-Policy', 'strict-origin');
  // Chromium also checks form-action on the redirect to the registered client.
  const callback = consentRedirect ? ` ${new URL(consentRedirect).origin}` : '';
  response.header('X-Frame-Options', 'DENY');
  response.header(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${callback}; base-uri 'none'; frame-ancestors 'none'`,
  );
}

@Catch()
class CommunityMcpOAuthFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<FastifyReply>();
    headers(response);
    if (exception instanceof McpOAuthError) {
      return response
        .status(exception.getStatus())
        .send(exception.getResponse());
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return response.status(status).send({
        error: status === 429 ? 'temporarily_unavailable' : 'server_error',
        error_description:
          status === 429
            ? 'Too many requests'
            : 'MCP OAuth is temporarily unavailable',
      });
    }
    return response.status(500).send({
      error: 'server_error',
      error_description: 'MCP OAuth is temporarily unavailable',
    });
  }
}

@UseFilters(CommunityMcpOAuthFilter)
@Controller()
export class CommunityMcpOAuthController {
  constructor(
    private readonly oauth: CommunityMcpOAuthService,
    private readonly environment: EnvironmentService,
  ) {}

  @Get([
    '.well-known/oauth-authorization-server',
    '.well-known/oauth-authorization-server/mcp',
  ])
  @SkipTransform()
  discovery(
    @Req() request: Request,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    headers(response);
    this.oauth.requireEnabled();
    const path = request.url?.split('?')[0].replace(/\/+$/, '');
    return this.oauth.metadata(
      path === '/.well-known/oauth-authorization-server/mcp',
    );
  }

  @Get([
    '.well-known/oauth-protected-resource',
    '.well-known/oauth-protected-resource/mcp',
  ])
  @SkipTransform()
  protectedResource(@Res({ passthrough: true }) response: FastifyReply) {
    headers(response);
    this.oauth.requireEnabled();
    return this.oauth.protectedResource();
  }

  @Post('oauth/register')
  @SkipTransform()
  @HttpCode(201)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({
    ...ALL_NAMED_THROTTLERS_SKIPPED,
    [OAUTH_REGISTER_THROTTLER]: false,
  })
  register(
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    headers(response);
    this.oauth.assertOrigin(request.headers.origin);
    if (request.headers.authorization)
      throw new McpOAuthError(
        'invalid_client',
        'Public clients must not send credentials',
        401,
      );
    return this.oauth.register(body, this.workspace(request));
  }

  @Get('oauth/authorize')
  @SkipTransform()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({
    ...ALL_NAMED_THROTTLERS_SKIPPED,
    [OAUTH_AUTHORIZE_THROTTLER]: false,
  })
  async authorize(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
    @Res() response: FastifyReply,
  ) {
    security(response);
    this.oauth.assertOrigin(request.headers.origin);
    const { flow } = await this.oauth.authorize(query, this.workspace(request));
    response.setCookie(this.oauth.cookieName(flow.id), flow.csrf, {
      path: '/oauth',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.environment.isHttps(),
      maxAge: 600,
    });
    return response.redirect(`/oauth/consent?flow=${flow.id}`, 302);
  }

  @Get('oauth/consent')
  @SkipTransform()
  async consentPage(
    @Req() request: Request,
    @Query() query: Record<string, unknown>,
    @Res() response: FastifyReply,
  ) {
    this.oauth.assertOrigin(request.headers.origin);
    const flow = await this.oauth.flow(query.flow);
    if (this.workspace(request) !== flow.workspaceId)
      throw new McpOAuthError('invalid_request', 'Workspace does not match');
    const clientCookie = request.cookies?.[this.oauth.cookieName(flow.id)];
    if (clientCookie !== flow.csrf) {
      throw new McpOAuthError(
        'invalid_request',
        'Invalid consent browser binding',
        400,
      );
    }
    const session = await this.oauth.session(
      request.cookies?.authToken,
      flow.workspaceId,
    );
    security(response, session ? flow.redirect : undefined);
    if (!session) {
      const target = `/oauth/consent?flow=${flow.id}`;
      return response.redirect(
        `/login?redirect=${encodeURIComponent(target)}`,
        302,
      );
    }
    const name = escape(
      (await this.oauth.authorizeClient(flow.clientId))?.name ||
        'Native MCP client',
    );
    const write = flow.requested.includes('write');
    return response
      .type('text/html')
      .send(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Authorize MCP access</title><style>body{font:16px system-ui;max-width:34rem;margin:4rem auto;padding:0 1rem}button{margin:.5rem .5rem 0 0;padding:.5rem 1rem}</style></head><body><h1>Authorize MCP access</h1><p><strong>${name}</strong> requests access to your Docmost workspace as ${escape(session.user.email || session.user.name || 'your account')}.</p><p>Read access lets this client list available spaces and search or read documents you can access.</p><form method="post" action="/oauth/consent"><input type="hidden" name="flow" value="${escape(flow.id)}"><input type="hidden" name="csrf" value="${escape(flow.csrf)}">${write ? '<p><label><input type="checkbox" name="write"> Also allow creating and editing documents (write access)</label></p>' : ''}<button type="submit" name="decision" value="approve">Authorize read${write ? ' (and selected write)' : ''}</button><button type="submit" name="decision" value="deny">Deny</button></form></body></html>`,
      );
  }

  @Post('oauth/consent')
  @SkipTransform()
  @HttpCode(302)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({
    ...ALL_NAMED_THROTTLERS_SKIPPED,
    [OAUTH_AUTHORIZE_THROTTLER]: false,
  })
  async consent(
    @Req() request: Request,
    @Body() body: unknown,
    @Res() response: FastifyReply,
  ) {
    security(response);
    this.oauth.assertOrigin(request.headers.origin);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new McpOAuthError('invalid_request', 'Invalid consent request');
    const data = body as Record<string, unknown>;
    const flow = await this.oauth.flow(data.flow);
    if (this.workspace(request) !== flow.workspaceId)
      throw new McpOAuthError('invalid_request', 'Workspace does not match');
    const session = await this.oauth.session(
      request.cookies?.authToken,
      flow.workspaceId,
    );
    const location = await this.oauth.consent(
      flow,
      request.cookies?.[this.oauth.cookieName(flow.id)],
      data,
      session,
    );
    response.clearCookie(this.oauth.cookieName(flow.id), { path: '/oauth' });
    return response.redirect(location, 302);
  }

  @Post('oauth/token')
  @SkipTransform()
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({
    ...ALL_NAMED_THROTTLERS_SKIPPED,
    [OAUTH_TOKEN_THROTTLER]: false,
  })
  token(
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: FastifyReply,
  ) {
    headers(response);
    this.oauth.assertOrigin(request.headers.origin);
    if (request.headers.authorization)
      throw new McpOAuthError(
        'invalid_client',
        'Public clients must not send credentials',
        401,
      );
    return this.oauth.exchange(body, this.workspace(request));
  }

  private workspace(request: Request): string {
    const workspaceId = request.raw.workspaceId;
    if (!workspaceId)
      throw new McpOAuthError('invalid_request', 'Workspace not found');
    return workspaceId;
  }
}
