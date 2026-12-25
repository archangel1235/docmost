import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  Query,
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
import { NativeAiService } from './native-ai.service';
import { NativeAiExceptionFilter } from './native-ai-exception.filter';
import { assertNativeAiOrigin } from './native-ai-origin';

@UseGuards(JwtAuthGuard)
@RequireSessionAuth()
@UseFilters(NativeAiExceptionFilter)
@Controller('integrations/ai-data')
export class NativeAiController {
  constructor(private readonly ai: NativeAiService) {}

  @Get('status')
  @SkipTransform()
  status(@Req() req: FastifyRequest) {
    assertNativeAiOrigin(req);
    return this.ai.status();
  }

  @Get('options')
  @SkipTransform()
  options(
    @Req() req: FastifyRequest,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.options(workspace, user);
  }

  @Post('options')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  updateOptions(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.setOption(workspace, user, body);
  }

  @Get('chat')
  @SkipTransform()
  history(
    @Req() req: FastifyRequest,
    @Query('pageId') pageId: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.getHistory(workspace, user, pageId);
  }

  @Delete('chat')
  @SkipTransform()
  clear(
    @Req() req: FastifyRequest,
    @Query('pageId') pageId: string,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.clear(workspace, user, pageId);
  }

  @Post('chat')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  chat(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.chat(workspace, user, body);
  }

  @Post('editor')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  editor(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.editor(workspace, user, body);
  }

  @Post('search')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  search(
    @Req() req: FastifyRequest,
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
  ) {
    assertNativeAiOrigin(req);
    return this.ai.searchPages(workspace, user, body);
  }

  @Get(':action')
  @SkipTransform()
  unknown() {
    throw new NotFoundException('Unknown AI action');
  }
}
