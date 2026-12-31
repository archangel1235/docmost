import { ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { UserRole } from '../../../common/helpers/types/permission';

describe('native Google owner authentication', () => {
  const workspace = { id: 'workspace-1' } as any;
  let user: any;
  let repo: { findByEmail: jest.Mock; updateLastLogin: jest.Mock };
  let session: { createSessionAndToken: jest.Mock };
  let audit: { setActorId: jest.Mock; log: jest.Mock };
  let auth: AuthService;

  beforeEach(() => {
    user = { id: 'owner', email: 'owner@example.com', role: UserRole.OWNER, workspaceId: workspace.id };
    repo = { findByEmail: jest.fn(async () => user), updateLastLogin: jest.fn() };
    session = { createSessionAndToken: jest.fn().mockResolvedValue('native-token') };
    audit = { setActorId: jest.fn(), log: jest.fn() };
    auth = new AuthService({} as any, {} as any, session as any, {} as any, repo as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, audit as any, {} as any, {} as any);
  });

  it('creates a normal session without passwords for the verified workspace owner and permits native SSO enforcement', async () => {
    workspace.enforceSso = true;
    expect(await auth.loginWithGoogleOwner('OWNER@EXAMPLE.COM', workspace)).toBe('native-token');
    expect(repo.findByEmail).toHaveBeenCalledWith('OWNER@EXAMPLE.COM', workspace.id, { includeUserMfa: true });
    expect(repo.updateLastLogin).toHaveBeenCalledWith(user.id, workspace.id);
    expect(session.createSessionAndToken).toHaveBeenCalledWith(user);
    expect(audit.setActorId).toHaveBeenCalledWith(user.id);
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ event: 'user.login', metadata: { source: 'google' } }));
  });

  it.each([
    ['missing account', () => { user = undefined; }],
    ['non-owner', () => { user.role = UserRole.ADMIN; }],
    ['different workspace', () => { user.workspaceId = 'another'; }],
    ['different email', () => { user.email = 'other@example.com'; }],
    ['deactivated', () => { user.deactivatedAt = new Date(); }],
    ['deleted', () => { user.deletedAt = new Date(); }],
    ['user MFA', () => { user.mfa = { isEnabled: true }; }],
    ['workspace MFA', () => { workspace.enforceMfa = true; }],
    ['deleted workspace', () => { workspace.deletedAt = new Date(); }],
  ])('fails closed for %s without updating login or creating a session', async (_name, change) => {
    change();
    await expect(auth.loginWithGoogleOwner('owner@example.com', workspace)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repo.updateLastLogin).not.toHaveBeenCalled();
    expect(session.createSessionAndToken).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  afterEach(() => {
    delete workspace.enforceMfa;
    delete workspace.enforceSso;
    delete workspace.deletedAt;
  });
});
