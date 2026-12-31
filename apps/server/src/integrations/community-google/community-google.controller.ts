import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { Workspace } from '@docmost/db/types/entity.types';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { EnvironmentService } from '../environment/environment.service';
import { CommunityGoogleExceptionFilter } from './community-google-exception.filter';
import {
  COMMUNITY_GOOGLE_FLOW_COOKIE,
  CommunityGoogleService,
} from './community-google.service';

const CALLBACK_PATH = '/integrations/google/callback';

@Controller('integrations')
@UseFilters(CommunityGoogleExceptionFilter)
export class CommunityGoogleController {
  constructor(
    private readonly google: CommunityGoogleService,
    private readonly environment: EnvironmentService,
  ) {}

  @Get('health')
  @SkipTransform()
  health() {
    return {
      status: 'ok',
      googleConfigured: this.google.isConfigured(),
      googleOnly: this.environment.isCommunityGoogleOnly?.() === true,
      googleSignup: this.environment.isCommunityGoogleSignup?.() === true,
    };
  }

  @Get('google/login')
  @SkipTransform()
  async login(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Query() query: Record<string, unknown>,
  ) {
    this.requireHttps(req);
    const mcp = query.mcp;
    if (mcp !== undefined && (typeof mcp !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(mcp))) {
      throw new BadRequestException('Invalid MCP sign-in continuation');
    }
    const { state, location } = await this.google.start(
      workspace, this.callbackUrl(), query.signup === '1',
      typeof mcp === 'string' ? `/oauth/consent?flow=${mcp}` : undefined,
    );
    res.header('Cache-Control', 'no-store');
    res.header('Referrer-Policy', 'no-referrer');
    res.setCookie(COMMUNITY_GOOGLE_FLOW_COOKIE, state, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      maxAge: 600,
    });
    return res.redirect(location, 302);
  }

  @Get('google/callback')
  @SkipTransform()
  async callback(
    @Req() req: FastifyRequest,
    @Res() res: FastifyReply,
    @AuthWorkspace() workspace: Workspace,
    @Query() query: Record<string, unknown>,
  ) {
    this.requireHttps(req);
    const browserState = req.cookies?.[COMMUNITY_GOOGLE_FLOW_COOKIE];
    let token: string | null;
    let continuation: string | undefined;
    try {
      res.header('Cache-Control', 'no-store');
      res.header('Referrer-Policy', 'no-referrer');
      ({ token, continuation } = await this.google.callbackWithContinuation(
        workspace,
        this.callbackUrl(),
        query,
        browserState,
      ));
    } finally {
      if (browserState && browserState === query.state) {
        res.clearCookie(COMMUNITY_GOOGLE_FLOW_COOKIE, { path: '/' });
      }
    }
    if (token === null) {
      return res.redirect('/login?google=pending', 302);
    }
    res.setCookie('authToken', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.environment.isHttps(),
      expires: this.environment.getCookieExpiresIn(),
    });
    return res.redirect(continuation || '/', 302);
  }

  private callbackUrl(): string {
    return `${this.environment.getAppUrl()}${CALLBACK_PATH}`;
  }

  private requireHttps(req: FastifyRequest): void {
    const forwarded = req.headers['x-forwarded-proto'];
    const protocol = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      ?.split(',')[0]
      .trim() || req.protocol;
    if (protocol !== 'https' || !this.environment.isHttps()) {
      throw new BadRequestException('HTTPS is required');
    }
  }
}
