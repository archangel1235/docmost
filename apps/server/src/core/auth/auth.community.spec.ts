import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtType } from './dto/jwt-payload';

describe('community authentication fail-closed behavior', () => {
  it('does not issue password sessions when workspace MFA is enforced', async () => {
    const auth = { login: jest.fn() };
    const controller = new AuthController(auth as any, {} as any, {} as any, {} as any, {} as any);
    await expect(controller.login({ enforceMfa: true } as any, {} as any, {} as any)).rejects.toBeInstanceOf(ForbiddenException);
    expect(auth.login).not.toHaveBeenCalled();
  });

  it.each([JwtType.API_KEY, JwtType.OAUTH_ACCESS])('rejects unsupported %s credentials', async (type) => {
    const strategy = new JwtStrategy({} as any, {} as any, {} as any, {} as any, { getAppSecret: () => 'test-secret' } as any, {} as any);
    await expect(strategy.validate({ raw: { workspaceId: 'w1' } }, { type, workspaceId: 'w1' } as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
