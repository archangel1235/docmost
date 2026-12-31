import {
  All,
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { EnvironmentService } from '../environment/environment.service';
import { CommunityApiFilter } from './community-api.filter';
import { CommunityApiKeys, CommunityPrincipal } from './community-api.keys';
import { CommunityApiMcp } from './community-api.mcp';
import { CommunityApiService } from './community-api.service';
import { CommunityMcpOAuthService, McpOAuthError } from './community-mcp-oauth.service';

type Request = FastifyRequest & {
  raw: FastifyRequest['raw'] & { workspaceId?: string };
  communityApi: CommunityPrincipal;
};

@Injectable()
export class CommunityApiKeyGuard implements CanActivate {
  constructor(
    private readonly keys: CommunityApiKeys,
    private readonly environment: EnvironmentService,
    @Optional() private readonly oauth?: CommunityMcpOAuthService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    origin(request, this.environment);
    const header = request.headers.authorization;
    const token =
      typeof header === 'string' && /^Bearer +\S+$/i.test(header)
        ? header.replace(/^Bearer +/i, '')
        : undefined;
    const mcp = /^\/+mcp\/*$/.test(request.url?.split('?')[0] || '');
    const oauthEnabled = this.environment.isCommunityMcpOAuth?.() === true || this.oauth?.enabled?.() === true;
    try {
      if (mcp && token?.startsWith('mcp_') && oauthEnabled && this.oauth) {
        request.communityApi = await this.oauth.authenticate(token, request.raw.workspaceId);
      } else {
        request.communityApi = await this.keys.authenticate(token, request.raw.workspaceId);
      }
    } catch (error) {
      if (mcp && oauthEnabled && (error instanceof McpOAuthError || (error as { getStatus?: () => number })?.getStatus?.() === 401)) {
        const response = context.switchToHttp().getResponse<FastifyReply>();
        const metadata = `${this.environment.getAppUrl()}/.well-known/oauth-protected-resource/mcp`;
        response.header('WWW-Authenticate', `Bearer resource_metadata="${metadata}"${token ? ', error="invalid_token"' : ''}`);
      }
      throw error;
    }
    return true;
  }
}

function origin(
  request: FastifyRequest,
  environment: EnvironmentService,
  required = false,
) {
  const value = request.headers.origin;
  if (!value) {
    if (required)
      throw new ForbiddenException('Cross-origin requests are not allowed');
    return;
  }
  const expected = environment.getAppUrl();
  try {
    if (new URL(value).origin === value && value === expected) return;
  } catch {
    // Invalid origins are never trusted.
  }
  throw new ForbiddenException('Cross-origin requests are not allowed');
}

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@UseFilters(CommunityApiFilter)
@Controller('integrations/keys')
export class CommunityApiManagementController {
  constructor(
    private readonly keys: CommunityApiKeys,
    private readonly environment: EnvironmentService,
  ) {}

  @Get()
  @SkipTransform()
  list(@AuthWorkspace() workspace: Workspace, @AuthUser() user: User) {
    return this.keys.list(workspace, user);
  }

  @Post()
  @SkipTransform()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Req() request: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.keys.assertOwner(workspace, user);
    origin(request, this.environment, true);
    return this.keys.create(workspace, user, body);
  }

  @Post('revoke')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  revoke(
    @Req() request: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.keys.assertOwner(workspace, user);
    origin(request, this.environment, true);
    return this.keys.revoke(workspace, user, body);
  }
}

@UseGuards(CommunityApiKeyGuard)
@UseFilters(CommunityApiFilter)
@Controller()
export class CommunityApiController {
  constructor(
    private readonly api: CommunityApiService,
    private readonly mcp: CommunityApiMcp,
    private readonly environment: EnvironmentService,
  ) {}

  @Get('gateway/spaces')
  @SkipTransform()
  spaces(@Req() request: Request) {
    origin(request, this.environment);
    return this.api.listSpaces(request.communityApi);
  }

  @Get('gateway/search')
  @SkipTransform()
  search(@Req() request: Request, @Query() query: Record<string, unknown>) {
    origin(request, this.environment);
    return this.api.search(request.communityApi, query);
  }

  @Get('gateway/pages/:id')
  @SkipTransform()
  getPage(@Req() request: Request, @Param('id') id: string) {
    origin(request, this.environment);
    return this.api.getPage(request.communityApi, id);
  }

  @Post('gateway/pages')
  @SkipTransform()
  @HttpCode(HttpStatus.CREATED)
  create(@Req() request: Request, @Body() body: unknown) {
    origin(request, this.environment);
    return this.api.createPage(request.communityApi, body);
  }

  @Patch('gateway/pages/:id')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  patch(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    origin(request, this.environment);
    return this.api.updatePage(request.communityApi, id, body);
  }

  @Put('gateway/pages/:id')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  put(@Req() request: Request, @Param('id') id: string, @Body() body: unknown) {
    origin(request, this.environment);
    return this.api.updatePage(request.communityApi, id, body);
  }

  @Post('mcp')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  async rpc(
    @Req() request: Request,
    @Body() body: unknown,
    @Res() response: FastifyReply,
  ) {
    origin(request, this.environment);
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      (body as { jsonrpc?: unknown }).jsonrpc !== '2.0'
    ) {
      throw new BadRequestException('Invalid JSON-RPC request');
    }
    const result = await this.mcp.handle(request.communityApi, body);
    if (result === undefined) return response.status(202).send();
    return response.send(result);
  }

  @Get('mcp')
  @SkipTransform()
  getMcp(@Req() request: Request) {
    origin(request, this.environment);
    throw new HttpException(
      'Streaming is not supported; use POST for MCP requests',
      HttpStatus.METHOD_NOT_ALLOWED,
    );
  }

  @Delete('mcp')
  @SkipTransform()
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteMcp(@Req() request: Request) {
    origin(request, this.environment);
  }

  @All(['gateway', 'gateway/*'])
  @SkipTransform()
  unknown(@Req() request: Request) {
    origin(request, this.environment);
    throw new NotFoundException('Unknown API resource');
  }
}
