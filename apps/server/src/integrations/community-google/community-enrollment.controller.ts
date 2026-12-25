import {
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CommunityGoogleExceptionFilter } from './community-google-exception.filter';
import { CommunityEnrollmentService } from './community-enrollment.service';

@Controller('integrations/google/requests')
@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@UseFilters(CommunityGoogleExceptionFilter)
export class CommunityEnrollmentController {
  constructor(private readonly service: CommunityEnrollmentService) {}

  private origin(req: FastifyRequest) {
    const origin = req.headers.origin;
    if (!origin) return;
    const host = req.headers.host;
    const forwarded = req.headers['x-forwarded-proto'];
    const protocol =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)
        ?.split(',')[0]
        .trim() || req.protocol;
    if (typeof host !== 'string' || !/^https?:$/.test(`${protocol}:`)) {
      throw new ForbiddenException('Cross-origin requests are not allowed');
    }
    try {
      const expected = new URL(`${protocol}://${host}`).origin;
      if (new URL(origin).origin !== origin || origin !== expected)
        throw new Error();
    } catch {
      throw new ForbiddenException('Cross-origin requests are not allowed');
    }
  }

  @Get()
  @SkipTransform()
  list(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.requests(workspace, user);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @SkipTransform()
  approve(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.decide(workspace, user, id, 'approve');
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @SkipTransform()
  reject(
    @Req() req: FastifyRequest,
    @Param('id') id: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    this.origin(req);
    return this.service.decide(workspace, user, id, 'reject');
  }
}
