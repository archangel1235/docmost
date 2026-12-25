import {
  All,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { CommunitySpacesService } from './community-spaces.service';
import { CommunitySpacesExceptionFilter } from './community-spaces-exception.filter';

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@UseFilters(CommunitySpacesExceptionFilter)
@Controller('integrations')
export class CommunitySpacesController {
  constructor(private readonly service: CommunitySpacesService) {}

  private origin(req: FastifyRequest) {
    const origin = req.headers.origin;
    if (!origin) return;
    const host = req.headers.host;
    const protocol =
      req.headers['x-forwarded-proto']?.toString().split(',')[0].trim() ||
      req.protocol;
    if (typeof host !== 'string' || !/^https?:$/.test(protocol + ':')) {
      throw new ForbiddenException('Cross-origin requests are not allowed');
    }
    try {
      if (
        new URL(origin).origin !== origin ||
        origin !== `${protocol}://${host}`
      )
        throw new Error();
    } catch {
      throw new ForbiddenException('Cross-origin requests are not allowed');
    }
  }

  @Get('personal-space')
  @SkipTransform()
  personal(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.personal(workspace, user);
  }

  @Post('personal-space')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  createPersonal(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.createPersonal(workspace, user, body);
  }

  @Get('workspace-options')
  @SkipTransform()
  options(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.options(workspace, user);
  }

  @Post('workspace-options')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  setOption(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.setOption(workspace, user, body);
  }

  @Get('template-data')
  @SkipTransform()
  listTemplates(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.listTemplates(workspace, user);
  }

  @Post('template-data')
  @SkipTransform()
  @HttpCode(HttpStatus.CREATED)
  createTemplate(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.createTemplate(workspace, user, body);
  }

  @Get('template-data/:id')
  @SkipTransform()
  getTemplate(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.getTemplate(workspace, user, id);
  }

  @Put('template-data/:id')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  updateTemplate(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.updateTemplate(workspace, user, id, body);
  }

  @Delete('template-data/:id')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  deleteTemplate(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.deleteTemplate(workspace, user, id);
  }

  @All('template-data/:id/:action')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  action(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    if (req.method !== 'POST' || action !== 'use')
      throw new NotFoundException('Unknown template action');
    return this.service.useTemplate(workspace, user, id, body);
  }
}
