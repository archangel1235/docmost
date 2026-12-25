import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';

@Catch()
export class NativeAiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<FastifyReply>();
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
