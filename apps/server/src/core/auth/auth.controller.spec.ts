import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { FastifyReply, FastifyRequest } from 'fastify';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { AUDIT_SERVICE } from '../../integrations/audit/audit.service';
import { EnvironmentService } from '../../integrations/environment/environment.service';
import { AUTH_THROTTLER } from '../../integrations/throttle/throttler-names';
import { AuditEvent, AuditResource } from '../../common/events/audit-events';
import { SessionService } from '../session/session.service';
import { AuthController } from './auth.controller';
import { AuthService } from './services/auth.service';
import { SetupGuard } from './guards/setup.guard';

describe('AuthController', () => {
  let controller: AuthController;
  const expires = new Date('2030-01-01T00:00:00Z');
  const workspace = { id: 'workspace-1' } as Workspace;
  const login = { email: 'owner@example.com', password: 'password' };
  const auth = {
    login: jest.fn(),
    setup: jest.fn(),
    forgotPassword: jest.fn(),
    passwordReset: jest.fn(),
    verifyUserToken: jest.fn(),
    changePassword: jest.fn(),
    getCollabToken: jest.fn(),
  };
  const sessions = { revokeSession: jest.fn() };
  const environment = {
    getCookieExpiresIn: jest.fn(() => expires),
    isHttps: jest.fn(() => true),
    isCommunityGoogleOnly: jest.fn(),
  };
  const audit = { log: jest.fn() };
  let response: { setCookie: jest.Mock; clearCookie: jest.Mock };

  beforeEach(async () => {
    jest.clearAllMocks();
    auth.login.mockResolvedValue('native-token');
    sessions.revokeSession.mockResolvedValue(undefined);
    environment.isHttps.mockReturnValue(true);
    environment.isCommunityGoogleOnly.mockReturnValue(false);
    response = { setCookie: jest.fn(), clearCookie: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot({
          throttlers: [{ name: AUTH_THROTTLER, ttl: 60_000, limit: 10 }],
        }),
      ],
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: SessionService, useValue: sessions },
        { provide: EnvironmentService, useValue: environment },
        { provide: WorkspaceRepo, useValue: {} },
        { provide: AUDIT_SERVICE, useValue: audit },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('resolves with the native throttler and guard dependencies', () => {
    expect(controller).toBeDefined();
  });

  it('issues the native auth cookie after a successful password login', async () => {
    await controller.login(workspace, response as unknown as FastifyReply, login);

    expect(auth.login).toHaveBeenCalledWith(login, workspace.id);
    expect(response.setCookie).toHaveBeenCalledWith('authToken', 'native-token', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires,
      secure: true,
    });
  });

  it('preserves the native cookie policy on an HTTP installation', () => {
    environment.isHttps.mockReturnValue(false);
    controller.setAuthCookie(response as unknown as FastifyReply, 'native-token');
    expect(response.setCookie).toHaveBeenCalledWith(
      'authToken',
      'native-token',
      expect.objectContaining({ secure: false, httpOnly: true, sameSite: 'lax' }),
    );
  });

  it('rejects SSO-enforced workspaces before attempting password login', async () => {
    await expect(
      controller.login(
        { ...workspace, enforceSso: true } as Workspace,
        response as unknown as FastifyReply,
        login,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(auth.login).not.toHaveBeenCalled();
    expect(response.setCookie).not.toHaveBeenCalled();
  });

  it('rejects workspace MFA before attempting password login', async () => {
    await expect(
      controller.login(
        { ...workspace, enforceMfa: true } as Workspace,
        response as unknown as FastifyReply,
        login,
      ),
    ).rejects.toThrow('MFA is unavailable; password login is disabled');
    expect(auth.login).not.toHaveBeenCalled();
    expect(response.setCookie).not.toHaveBeenCalled();
  });

  it('does not set a cookie when the service refuses a login', async () => {
    auth.login.mockRejectedValueOnce(new ForbiddenException('Account disabled'));
    await expect(
      controller.login(workspace, response as unknown as FastifyReply, login),
    ).rejects.toThrow('Account disabled');
    expect(response.setCookie).not.toHaveBeenCalled();
  });

  it('revokes the current native session on logout and clears only the auth cookie', async () => {
    const user = { id: 'owner', workspaceId: workspace.id } as User;
    const request = { raw: { sessionId: 'session-1' } } as unknown as FastifyRequest;
    await controller.logout(user, request, response as unknown as FastifyReply);

    expect(sessions.revokeSession).toHaveBeenCalledWith('session-1', user.id, workspace.id);
    expect(response.clearCookie).toHaveBeenCalledWith('authToken');
    expect(audit.log).toHaveBeenCalledWith({
      event: AuditEvent.USER_LOGOUT,
      resourceType: AuditResource.USER,
      resourceId: user.id,
    });
  });

  it('blocks all password entry points when Google-only is enabled without affecting native sessions', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const user = { id: 'owner', workspaceId: workspace.id } as User;
    const request = { raw: { sessionId: 'session-1' } } as unknown as FastifyRequest;
    const reply = response as unknown as FastifyReply;
    const sso = 'This workspace has enforced SSO login.';

    await expect(controller.login(workspace, reply, login)).rejects.toThrow(sso);
    await expect(controller.setupWorkspace(reply, {} as any)).rejects.toThrow(sso);
    await expect(controller.forgotPassword({ email: login.email }, workspace)).rejects.toThrow(sso);
    await expect(controller.passwordReset(reply, {} as any, workspace)).rejects.toThrow(sso);
    await expect(controller.verifyResetToken({} as any, workspace)).rejects.toThrow(sso);
    await expect(controller.changePassword({} as any, user, workspace, request)).rejects.toThrow(sso);

    for (const method of [auth.login, auth.setup, auth.forgotPassword, auth.passwordReset, auth.verifyUserToken, auth.changePassword]) {
      expect(method).not.toHaveBeenCalled();
    }
    expect(response.setCookie).not.toHaveBeenCalled();
    auth.getCollabToken.mockResolvedValueOnce({ token: 'collab' });
    await expect(controller.collabToken(user, workspace, request)).resolves.toEqual({ token: 'collab' });
    expect(auth.getCollabToken).toHaveBeenCalledWith(user, workspace.id, 'session-1');
    await controller.logout(user, request, reply);
    expect(sessions.revokeSession).toHaveBeenCalledWith('session-1', user.id, workspace.id);
  });

  it('blocks setup before querying the workspace when Google-only is enabled', async () => {
    const count = jest.fn();
    const guard = new SetupGuard({ count } as any, {
      isCommunityGoogleOnly: () => true,
    } as any);
    await expect(guard.canActivate()).rejects.toThrow('This workspace has enforced SSO login.');
    expect(count).not.toHaveBeenCalled();
  });
});
