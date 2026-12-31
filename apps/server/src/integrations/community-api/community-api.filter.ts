import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { FastifyReply } from 'fastify';

@Catch()
export class CommunityApiFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<FastifyReply>();
    const request = host.switchToHttp().getRequest();
    if (
      (exception as { code?: string })?.code ===
        'FST_ERR_CTP_INVALID_JSON_BODY' &&
      /^\/+mcp\/*$/.test(request.url?.split('?')[0] || '')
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
      const oauthError = (body as { error?: string; error_description?: string })?.error;
      return response.status(exception.getStatus()).send({
        error:
          oauthError === 'invalid_token' ? 'A valid MCP token is required' :
          exception instanceof UnauthorizedException &&
          (message === 'Unauthorized' || !message)
            ? 'Sign in to Docmost as the owner'
            : Array.isArray(message)
              ? message[0]
              : message || (oauthError ? 'A valid MCP token is required' : exception.message),
      });
    }
    return response.status(HttpStatus.INTERNAL_SERVER_ERROR).send({
      error: 'Internal server error',
    });
  }
}
