import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';

@Catch()
export class CommunitySpacesExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<FastifyReply>();
    if (
      exception instanceof SyntaxError ||
      (exception as { code?: string })?.code === 'FST_ERR_CTP_INVALID_JSON_BODY'
    ) {
      return response
        .status(HttpStatus.BAD_REQUEST)
        .send({ error: 'Invalid JSON' });
    }
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : (body as { message?: string | string[] }).message;
      if (
        exception.getStatus() === HttpStatus.BAD_REQUEST &&
        typeof message === 'string' &&
        /^(Unexpected|Expected|Unterminated|Invalid JSON)/.test(message)
      ) {
        return response
          .status(HttpStatus.BAD_REQUEST)
          .send({ error: 'Invalid JSON' });
      }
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
