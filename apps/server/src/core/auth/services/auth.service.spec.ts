import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { KYSELY_MODULE_CONNECTION_TOKEN } from 'nestjs-kysely';
import { UserSessionRepo } from '@docmost/db/repos/session/user-session.repo';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { UserTokenRepo } from '@docmost/db/repos/user-token/user-token.repo';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { hashPassword } from '../../../common/helpers';
import { UserRole } from '../../../common/helpers/types/permission';
import { AuditEvent, AuditResource } from '../../../common/events/audit-events';
import { AUDIT_SERVICE } from '../../../integrations/audit/audit.service';
import { DomainService } from '../../../integrations/environment/domain.service';
import { EnvironmentService } from '../../../integrations/environment/environment.service';
import { MailService } from '../../../integrations/mail/mail.service';
import { WsService } from '../../../ws/ws.service';
import { SessionService } from '../../session/session.service';
import { computeEmailSignature } from '../auth.util';
import { AuthService } from './auth.service';
import { SignupService } from './signup.service';
import { TokenService } from './token.service';

describe('AuthService', () => {
  let service: AuthService;
  let user: User;
  let passwordHash: string;
  const workspace = { id: 'workspace-1' } as Workspace;
  const login = { email: 'owner@example.com', password: 'correct-password' };
  const signup = { signup: jest.fn(), initialSetup: jest.fn() };
  const tokens = { generateCollabToken: jest.fn() };
  const sessions = { createSessionAndToken: jest.fn() };
  const users = { findByEmail: jest.fn(), updateLastLogin: jest.fn(), findById: jest.fn() };
  const userTokens = { findById: jest.fn() };
  const environment = { isCloud: jest.fn(), getAppSecret: jest.fn(), isCommunityGoogleOnly: jest.fn() };
  const audit = { setActorId: jest.fn(), log: jest.fn() };

  beforeAll(async () => {
    passwordHash = await hashPassword(login.password);
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    user = {
      id: 'owner',
      email: login.email,
      workspaceId: workspace.id,
      role: UserRole.OWNER,
      emailVerifiedAt: new Date('2025-01-01T00:00:00Z'),
      password: passwordHash,
    } as User;
    users.findByEmail.mockResolvedValue(user);
    users.updateLastLogin.mockResolvedValue(undefined);
    sessions.createSessionAndToken.mockResolvedValue('native-token');
    environment.isCloud.mockReturnValue(false);
    environment.getAppSecret.mockReturnValue('test-app-secret');
    environment.isCommunityGoogleOnly.mockReturnValue(false);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: SignupService, useValue: signup },
        { provide: TokenService, useValue: tokens },
        { provide: SessionService, useValue: sessions },
        { provide: UserSessionRepo, useValue: {} },
        { provide: UserRepo, useValue: users },
        { provide: UserTokenRepo, useValue: userTokens },
        { provide: MailService, useValue: {} },
        { provide: DomainService, useValue: {} },
        { provide: EnvironmentService, useValue: environment },
        { provide: EventEmitter2, useValue: {} },
        { provide: KYSELY_MODULE_CONNECTION_TOKEN(), useValue: {} },
        { provide: AUDIT_SERVICE, useValue: audit },
        { provide: WsService, useValue: {} },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('resolves with the native auth, database and audit dependencies', () => {
    expect(service).toBeDefined();
  });

  it('creates a native session and records a password login only after checking the hash', async () => {
    await expect(service.login(login, workspace.id)).resolves.toBe('native-token');
    expect(users.findByEmail).toHaveBeenCalledWith(login.email, workspace.id, {
      includePassword: true,
      includeUserMfa: true,
    });
    expect(users.updateLastLogin).toHaveBeenCalledWith(user.id, workspace.id);
    expect(user.lastLoginAt).toBeInstanceOf(Date);
    expect(sessions.createSessionAndToken).toHaveBeenCalledWith(user);
    expect(audit.setActorId).toHaveBeenCalledWith(user.id);
    expect(audit.log).toHaveBeenCalledWith({
      event: AuditEvent.USER_LOGIN,
      resourceType: AuditResource.USER,
      resourceId: user.id,
      metadata: { source: 'password' },
    });
  });

  it('uses the same failure for missing users, disabled users and wrong passwords', async () => {
    users.findByEmail.mockResolvedValueOnce(undefined);
    await expect(service.login(login, workspace.id)).rejects.toThrow(
      'Email or password does not match',
    );
    for (const field of ['deactivatedAt', 'deletedAt'] as const) {
      users.findByEmail.mockResolvedValueOnce({ ...user, [field]: new Date() });
      await expect(service.login(login, workspace.id)).rejects.toBeInstanceOf(UnauthorizedException);
    }
    users.findByEmail.mockResolvedValueOnce(user);
    await expect(
      service.login({ ...login, password: 'wrong-password' }, workspace.id),
    ).rejects.toThrow('Email or password does not match');
    expect(users.updateLastLogin).not.toHaveBeenCalled();
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('does not bypass user MFA for a correct password', async () => {
    users.findByEmail.mockResolvedValueOnce({ ...user, mfa: { isEnabled: true } });
    await expect(service.login(login, workspace.id)).rejects.toThrow(
      'MFA is unavailable; password login is disabled',
    );
    expect(users.updateLastLogin).not.toHaveBeenCalled();
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();
  });

  it('requires cloud email verification but permits unverified self-hosted accounts', async () => {
    user.emailVerifiedAt = null;
    environment.isCloud.mockReturnValue(true);
    try {
      await service.login(login, workspace.id);
      throw new Error('Expected login to require email verification');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        message: 'Please verify your email address. Check your inbox for the verification link.',
        emailSignature: computeEmailSignature(user.email, workspace.id, 'test-app-secret'),
      });
    }
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();
    environment.isCloud.mockReturnValue(false);
    await expect(service.login(login, workspace.id)).resolves.toBe('native-token');
  });

  it('creates a normal session for the workspace owner via Google without querying a password', async () => {
    user.password = undefined;
    await expect(service.loginWithGoogleOwner(login.email, { ...workspace, enforceSso: true } as Workspace))
      .resolves.toBe('native-token');
    expect(users.findByEmail).toHaveBeenCalledWith(login.email, workspace.id, {
      includeUserMfa: true,
    });
    expect(sessions.createSessionAndToken).toHaveBeenCalledWith(user);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      metadata: { source: 'google' },
    }));
  });

  it('does not issue a Google session for a non-owner or MFA-protected account', async () => {
    user.role = UserRole.ADMIN;
    await expect(service.loginWithGoogleOwner(login.email, workspace))
      .rejects.toBeInstanceOf(ForbiddenException);
    user.role = UserRole.OWNER;
    user['mfa'] = { isEnabled: true };
    await expect(service.loginWithGoogleOwner(login.email, workspace))
      .rejects.toThrow('MFA is unavailable; Google login is disabled');
    expect(users.updateLastLogin).not.toHaveBeenCalled();
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();
  });

  it('issues a native session for an enrolled non-owner after reloading MFA and account state', async () => {
    user.role = UserRole.MEMBER;
    users.findById.mockResolvedValueOnce(user);
    await expect(service.loginWithGoogleUser({ id: user.id, workspaceId: workspace.id } as User, workspace))
      .resolves.toBe('native-token');
    expect(users.findById).toHaveBeenCalledWith(user.id, workspace.id, { includeUserMfa: true });
    expect(sessions.createSessionAndToken).toHaveBeenCalledWith(user);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ metadata: { source: 'google' } }));
  });

  it('rejects enrolled users who are disabled, have MFA, are owners or belong to another workspace', async () => {
    const enrolled = { id: user.id, workspaceId: workspace.id } as User;
    for (const current of [
      { ...user, role: UserRole.MEMBER, deactivatedAt: new Date() },
      { ...user, role: UserRole.MEMBER, deletedAt: new Date() },
      { ...user, role: UserRole.OWNER },
      undefined,
    ]) {
      users.findById.mockResolvedValueOnce(current);
      await expect(service.loginWithGoogleUser(enrolled, workspace)).rejects.toBeInstanceOf(ForbiddenException);
    }
    users.findById.mockResolvedValueOnce({ ...user, role: UserRole.MEMBER, mfa: { isEnabled: true } });
    await expect(service.loginWithGoogleUser(enrolled, workspace)).rejects.toThrow('MFA is unavailable');
    await expect(service.loginWithGoogleUser({ ...enrolled, workspaceId: 'elsewhere' }, workspace))
      .rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.loginWithGoogleUser(enrolled, { ...workspace, deletedAt: new Date() } as Workspace))
      .rejects.toThrow('This workspace is unavailable');
    expect(users.updateLastLogin).not.toHaveBeenCalled();
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();
  });

  it('uses the native session service for signup and initial setup', async () => {
    const registration = { email: login.email, password: login.password, name: 'Owner' };
    signup.signup.mockResolvedValueOnce(user);
    await expect(service.register(registration, workspace.id)).resolves.toBe('native-token');
    expect(signup.signup).toHaveBeenCalledWith(registration, workspace.id);

    signup.initialSetup.mockResolvedValueOnce({ workspace, user });
    await expect(service.setup({ ...registration, workspaceName: 'Workspace' }))
      .resolves.toEqual({ workspace, authToken: 'native-token' });
    expect(sessions.createSessionAndToken).toHaveBeenNthCalledWith(1, user);
    expect(sessions.createSessionAndToken).toHaveBeenNthCalledWith(2, user);
  });

  it('blocks password and recovery entry points in Google-only mode, but still issues the Google native session', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const registration = { email: login.email, password: login.password, name: 'Owner' };
    const sso = 'This workspace has enforced SSO login.';

    await expect(service.login(login, workspace.id)).rejects.toThrow(sso);
    await expect(service.register(registration, workspace.id)).rejects.toThrow(sso);
    await expect(service.setup({ ...registration, workspaceName: 'Workspace' })).rejects.toThrow(sso);
    await expect(service.forgotPassword({ email: login.email }, workspace)).rejects.toThrow(sso);
    await expect(service.passwordReset({ token: 'reset', newPassword: 'new-password' }, workspace)).rejects.toThrow(sso);
    await expect(service.verifyUserToken({ token: 'reset', type: 'forgot-password' } as any, workspace.id)).rejects.toThrow(sso);
    await expect(service.changePassword({ oldPassword: login.password, newPassword: 'new-password' }, user.id, workspace.id)).rejects.toThrow(sso);

    expect(signup.signup).not.toHaveBeenCalled();
    expect(signup.initialSetup).not.toHaveBeenCalled();
    expect(users.findByEmail).not.toHaveBeenCalled();
    expect(users.findById).not.toHaveBeenCalled();
    expect(userTokens.findById).not.toHaveBeenCalled();
    expect(sessions.createSessionAndToken).not.toHaveBeenCalled();

    user.password = undefined;
    await expect(service.loginWithGoogleOwner(login.email, workspace)).resolves.toBe('native-token');
    expect(users.findByEmail).toHaveBeenCalledWith(login.email, workspace.id, { includeUserMfa: true });
    expect(sessions.createSessionAndToken).toHaveBeenCalledWith(user);
  });

  it('blocks direct signup and initial setup before accessing user or workspace repositories', async () => {
    environment.isCommunityGoogleOnly.mockReturnValue(true);
    const workspaceRepo = { findById: jest.fn() };
    const signupService = new SignupService(
      users as any, workspaceRepo as any, {} as any, {} as any, {} as any, audit as any, environment as any,
    );
    const registration = { email: login.email, password: login.password, name: 'Owner' };
    await expect(signupService.signup(registration, workspace.id)).rejects.toThrow('This workspace has enforced SSO login.');
    await expect(signupService.initialSetup({ ...registration, workspaceName: 'Workspace' }))
      .rejects.toThrow('This workspace has enforced SSO login.');
    expect(users.findByEmail).not.toHaveBeenCalled();
    expect(workspaceRepo.findById).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });
});
