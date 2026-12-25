import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import { FastifyReply } from 'fastify';

@Catch()
export class NativeAiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<FastifyReply>();
    if (
      exception instanceof Error &&
      (exception as Error & { code?: string }).code ===
        'FST_ERR_CTP_INVALID_JSON_BODY'
    ) {
      return response.status(HttpStatus.BAD_REQUEST).send({
        error: 'Invalid JSON',
      });
    }
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : (body as { message?: string | string[] }).message;
      return response.status(exception.getStatus()).send({
        error: Array.isArray(message)
          ? message[0]
          : message || exception.message,
      });
    }
    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).send({
      error: 'Internal server error',
    });
  }
}

@Catch()
export class NativeAiLegacyExceptionFilter extends NativeAiExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    if (exception instanceof UnauthorizedException) {
      return super.catch(
        new UnauthorizedException('Sign in to Docmost to use AI'),
        host,
      );
    }
    return super.catch(exception, host);
  }
}

@Catch(HttpException)
export class NativeAiLegacyBodyFilter extends BaseExceptionFilter {
  constructor(adapter: HttpAdapterHost) {
    super(adapter.httpAdapter);
  }

  catch(exception: HttpException, host: ArgumentsHost) {
    const request = host.switchToHttp().getRequest<{ url: string }>();
    if (
      exception.getStatus() === HttpStatus.BAD_REQUEST &&
      ['/api/ai/answers', '/api/ai/generate/stream'].includes(
        request.url?.split('?')[0],
      ) &&
      exception.message.startsWith('Body is not valid JSON')
    ) {
      return host
        .switchToHttp()
        .getResponse<FastifyReply>()
        .status(HttpStatus.BAD_REQUEST)
        .send({ error: 'Invalid JSON' });
    }
    return super.catch(exception, host);
  }
}
