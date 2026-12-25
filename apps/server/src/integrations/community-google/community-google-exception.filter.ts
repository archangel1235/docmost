import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { FastifyReply } from 'fastify';

@Catch(HttpException)
export class CommunityGoogleExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<FastifyReply>();
    const body = exception.getResponse();
    const message = typeof body === 'string'
      ? body
      : (body as { message?: string | string[] }).message;
    return res.status(exception.getStatus()).send({
      error: Array.isArray(message) ? message[0] : message || exception.message,
    });
  }
}
