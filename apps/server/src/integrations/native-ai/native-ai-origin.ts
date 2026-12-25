import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';

export function assertNativeAiOrigin(req: FastifyRequest) {
  const origin = req.headers.origin;
  if (!origin) return;
  const host = req.headers.host;
  const protocol =
    req.headers['x-forwarded-proto']?.toString().split(',')[0].trim() ||
    req.protocol;
  if (typeof host !== 'string' || !/^https?:$/.test(protocol + ':'))
    throw new ForbiddenException('Cross-origin requests are not allowed');
  try {
    if (new URL(origin).origin !== origin || origin !== `${protocol}://${host}`)
      throw new Error();
  } catch {
    throw new ForbiddenException('Cross-origin requests are not allowed');
  }
}

@Injectable()
export class NativeAiOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    assertNativeAiOrigin(context.switchToHttp().getRequest<FastifyRequest>());
    return true;
  }
}
