import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { RequireSessionAuth } from '../../common/decorators/require-session-auth.decorator';
import { SkipTransform } from '../../common/decorators/skip-transform.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { NativeAiLegacyExceptionFilter } from './native-ai-exception.filter';
import { NativeAiOriginGuard } from './native-ai-origin';
import { NativeAiService } from './native-ai.service';

@UseGuards(NativeAiOriginGuard, JwtAuthGuard)
@RequireSessionAuth()
@UseFilters(NativeAiLegacyExceptionFilter)
@Controller('ai')
export class NativeAiLegacyController {
  constructor(private readonly ai: NativeAiService) {}

  private stream(reply: FastifyReply, content: string, sources?: unknown[]) {
    reply.raw.writeHead(HttpStatus.OK, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'X-Accel-Buffering': 'no',
    });
    if (sources?.length)
      reply.raw.write(`data: ${JSON.stringify({ sources })}\n\n`);
    reply.raw.write(`data: ${JSON.stringify({ content })}\n\n`);
    reply.raw.end('data: [DONE]\n\n');
  }

  @Post('answers')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  async answers(
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
    @Res() reply: FastifyReply,
  ) {
    const result = await this.ai.legacyAnswers(workspace, user, body);
    this.stream(reply, result.answer, result.sources);
  }

  @Post('generate/stream')
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  async generate(
    @Body() body: unknown,
    @AuthWorkspace() workspace: Workspace,
    @AuthUser() user: User,
    @Res() reply: FastifyReply,
  ) {
    const result = await this.ai.editor(workspace, user, body);
    this.stream(reply, result.content);
  }

  @Post('vector-cache-hint')
  @SkipTransform()
  @HttpCode(HttpStatus.NO_CONTENT)
  vectorCacheHint() {}
}
