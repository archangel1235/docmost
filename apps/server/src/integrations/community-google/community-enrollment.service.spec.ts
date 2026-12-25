import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CommunityEnrollmentService } from './community-enrollment.service';

describe('CommunityEnrollmentService', () => {
  const workspace = { id: 'w', emailDomains: [], enforceMfa: false } as any;
  const owner = { id: 'owner', workspaceId: 'w', role: 'owner' } as any;
  const identity = {
    email: 'person@example.com',
    sub: 'google-sub',
    name: 'Person',
  };
  let service: CommunityEnrollmentService,
    store: any,
    config: Record<string, string>,
    users: any,
    groups: any,
    license: any,
    trx: any;
  let members: Map<string, any>,
    identities: any[],
    requests: any[],
    invitations: any[],
    next: number,
    tail: Promise<void>,
    active: number;

  beforeEach(() => {
    config = {
      COMMUNITY_GOOGLE_SIGNUP: 'true',
      COMMUNITY_GOOGLE_ONLY: 'true',
      COMMUNITY_GOOGLE_OWNER_EMAIL: 'owner@example.com',
    };
    members = new Map();
    identities = [];
    requests = [];
    invitations = [];
    next = 0;
    active = 0;
    tail = Promise.resolve();
    trx = {
      insertInto: jest.fn(() => ({
        values: (value: any) => ({
          returning: () => ({
            executeTakeFirstOrThrow: async () => {
              const user = { id: `user-${++next}`, ...value };
              delete user.password;
              members.set(value.email, user);
              active++;
              return user;
            },
          }),
        }),
      })),
    };
    const get = (id: string) =>
      [...members.values()].find((user) => user.id === id);
    users = {
      baseFields: ['id', 'email', 'name', 'workspaceId', 'role'],
      findByEmail: jest.fn(async (email, workspaceId) => {
        const user = members.get(email);
        return user?.workspaceId === workspaceId ? user : undefined;
      }),
      findById: jest.fn(async (id, workspaceId) => {
        const user = get(id);
        return user?.workspaceId === workspaceId ? user : undefined;
      }),
      updateUser: jest.fn(async (fields, id) => Object.assign(get(id), fields)),
    };
    groups = { addUserToDefaultGroup: jest.fn().mockResolvedValue(undefined) };
    license = { getHardSeatLimit: jest.fn().mockReturnValue(null) };
    service = new CommunityEnrollmentService(
      {} as any,
      { get: (key: string) => config[key] } as any,
      users,
      groups,
      license,
    );
    store = {
      transaction: jest.fn((_workspace, callback) => {
        const result = tail.then(() => callback(trx));
        tail = result.then(
          () => undefined,
          () => undefined,
        );
        return result;
      }),
      identity: jest.fn(async (_trx, workspaceId, sub) =>
        identities.find(
          (item) => item.workspaceId === workspaceId && item.googleSub === sub,
        ),
      ),
      identityByEmail: jest.fn(async (_trx, workspaceId, email) =>
        identities.find(
          (item) => item.workspaceId === workspaceId && item.email === email,
        ),
      ),
      identityByUser: jest.fn(async (_trx, workspaceId, userId) =>
        identities.find(
          (item) => item.workspaceId === workspaceId && item.userId === userId,
        ),
      ),
      subjectElsewhere: jest.fn(async (_trx, workspaceId, sub) =>
        identities.find(
          (item) => item.workspaceId !== workspaceId && item.googleSub === sub,
        ),
      ),
      bind: jest.fn(async (_trx, workspaceId, userId, sub, email) =>
        identities.push({ workspaceId, userId, googleSub: sub, email }),
      ),
      requestByEmail: jest.fn(async (_trx, workspaceId, email) =>
        requests.find(
          (item) => item.workspaceId === workspaceId && item.email === email,
        ),
      ),
      requestBySubject: jest.fn(async (_trx, workspaceId, sub) =>
        requests.find(
          (item) => item.workspaceId === workspaceId && item.googleSub === sub,
        ),
      ),
      requestById: jest.fn(async (_trx, workspaceId, id) =>
        requests.find(
          (item) => item.workspaceId === workspaceId && item.id === id,
        ),
      ),
      pending: jest.fn(async (workspaceId) =>
        requests
          .filter(
            (item) =>
              item.workspaceId === workspaceId && item.status === 'pending',
          )
          .map(({ id, email, name, createdAt }) => ({
            id,
            email,
            name,
            createdAt,
          })),
      ),
      createRequest: jest.fn(async (_trx, workspaceId, email, sub, name) =>
        requests.push({
          id: `request-${requests.length + 1}`,
          workspaceId,
          email,
          googleSub: sub,
          name,
          status: 'pending',
          createdAt: new Date('2026-01-01'),
        }),
      ),
      updateRequest: jest.fn(
        async (_trx, workspaceId, id, status, opts = {}) => {
          const item = requests.find(
            (entry) => entry.workspaceId === workspaceId && entry.id === id,
          );
          if (!item) return;
          Object.assign(item, {
            status,
            ...(opts.ownerId ? { decidedById: opts.ownerId } : {}),
            ...(opts.userId ? { consumedUserId: opts.userId } : {}),
          });
          return { id };
        },
      ),
      invitation: jest.fn(async (_trx, workspaceId, email) =>
        invitations.find(
          (item) =>
            item.workspaceId === workspaceId &&
            item.email === email &&
            item.expiresAt > new Date(),
        ),
      ),
      deleteInvitation: jest.fn(async (_trx, _workspaceId, id) => {
        invitations = invitations.filter((item) => item.id !== id);
      }),
      lockUser: jest.fn(async (_trx, workspaceId, id) =>
        get(id)?.workspaceId === workspaceId ? { id } : undefined,
      ),
      groups: jest.fn(async (_trx, _workspaceId, ids) =>
        ids.map((id) => ({ id })),
      ),
      addGroups: jest.fn().mockResolvedValue(undefined),
      licenseKey: jest.fn().mockResolvedValue('key'),
      activeUsers: jest.fn(async () => active),
    };
    (service as any).store = store;
  });

  const invite = (role = 'member', extra = {}) => ({
    id: 'invite',
    workspaceId: 'w',
    email: identity.email,
    role,
    invitedById: 'inviter',
    groupIds: ['group'],
    expiresAt: new Date(Date.now() + 60_000),
    ...extra,
  });
  const request = (status = 'pending', extra = {}) => ({
    id: '00000000-0000-4000-8000-000000000001',
    workspaceId: 'w',
    email: identity.email,
    googleSub: identity.sub,
    name: 'Person',
    status,
    createdAt: new Date('2026-01-01'),
    ...extra,
  });
  const member = (extra = {}) => ({
    id: 'existing',
    workspaceId: 'w',
    email: identity.email,
    role: 'member',
    ...extra,
  });

  it('fails closed unless both flags are true and rejects owner conflicts', async () => {
    config.COMMUNITY_GOOGLE_SIGNUP = 'false';
    await expect(service.resolve(workspace, identity, true)).rejects.toThrow(
      'Google signup is disabled',
    );
    config.COMMUNITY_GOOGLE_SIGNUP = 'TRUE';
    config.COMMUNITY_GOOGLE_ONLY = 'false';
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    config.COMMUNITY_GOOGLE_ONLY = 'true';
    await expect(
      service.resolve(
        workspace,
        { ...identity, email: 'OWNER@example.com' },
        true,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    members.set(identity.email, member({ role: 'owner' }));
    await expect(
      service.resolve(workspace, identity, true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.createRequest).not.toHaveBeenCalled();
  });

  it('returns active bound users only for an exact subject/email and rejects disabled, wrong-tenant and MFA users', async () => {
    const user: any = member({ role: 'admin' });
    members.set(identity.email, user);
    identities.push({
      workspaceId: 'w',
      userId: user.id,
      googleSub: identity.sub,
      email: identity.email,
    });
    await expect(service.resolve(workspace, identity, false)).resolves.toBe(
      user,
    );
    await expect(
      service.resolve(
        workspace,
        { ...identity, email: 'different@example.com' },
        false,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.resolve({ ...workspace, id: 'other' }, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    user.deactivatedAt = new Date();
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    user.deactivatedAt = null;
    user.mfa = { isEnabled: true };
    await expect(service.resolve(workspace, identity, false)).rejects.toThrow(
      'MFA',
    );
    await expect(
      service.resolve({ ...workspace, enforceMfa: true }, identity, false),
    ).rejects.toThrow('MFA');
  });

  it('never links an unrelated existing account by email alone', async () => {
    members.set(identity.email, member());
    await expect(
      service.resolve(workspace, identity, true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(store.bind).not.toHaveBeenCalled();
    expect(store.createRequest).not.toHaveBeenCalled();
    expect(trx.insertInto).not.toHaveBeenCalled();
  });

  it('onboards matching invitations on login or signup, honoring inviter, role and scoped groups without a password', async () => {
    invitations.push(invite('admin'));
    const user = await service.resolve(workspace, identity, false);
    expect(user).toMatchObject({
      email: identity.email,
      role: 'admin',
      invitedById: 'inviter',
      workspaceId: 'w',
    });
    expect(trx.insertInto.mock.results[0].value).toBeDefined();
    expect(groups.addUserToDefaultGroup).toHaveBeenCalledWith(
      user.id,
      'w',
      trx,
    );
    expect(store.addGroups).toHaveBeenCalledWith(trx, user.id, ['group']);
    expect(store.bind).toHaveBeenCalledWith(
      trx,
      'w',
      user.id,
      identity.sub,
      identity.email,
    );
    expect(store.deleteInvitation).toHaveBeenCalledWith(trx, 'w', 'invite');
    expect(user).not.toHaveProperty('password');
    expect(store.licenseKey).toHaveBeenCalledWith(trx, 'w');
    invitations.push(invite('member'));
    const secondIdentity = {
      ...identity,
      email: 'second@example.com',
      sub: 'second-sub',
    };
    invitations[invitations.length - 1].email = secondIdentity.email;
    await expect(
      service.resolve(workspace, secondIdentity, true),
    ).resolves.toMatchObject({ role: 'member' });
  });

  it('allows a matching invitation to authorize an unbound existing member without downgrading role', async () => {
    const user = member({ role: 'admin' });
    members.set(identity.email, user);
    invitations.push(invite('member'));
    await expect(service.resolve(workspace, identity, true)).resolves.toBe(
      user,
    );
    expect(user.role).toBe('admin');
    expect(store.bind).toHaveBeenCalledWith(
      trx,
      'w',
      user.id,
      identity.sub,
      identity.email,
    );
    expect(users.updateUser).toHaveBeenCalledWith(
      { invitedById: 'inviter' },
      user.id,
      'w',
      trx,
    );
    expect(trx.insertInto).not.toHaveBeenCalled();
  });

  it('rejects owner invitations, disallowed domains, expired invitations and exhausted seats', async () => {
    invitations.push(invite('owner'));
    await expect(service.resolve(workspace, identity, false)).rejects.toThrow(
      'cannot grant',
    );
    invitations = [
      invite('member', { expiresAt: new Date(Date.now() - 1000) }),
    ];
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    invitations = [invite('member')];
    await expect(
      service.resolve(
        { ...workspace, emailDomains: ['allowed.test'] },
        identity,
        false,
      ),
    ).rejects.toThrow('not approved');
    active = 2;
    license.getHardSeatLimit.mockReturnValue(2);
    await expect(service.resolve(workspace, identity, false)).rejects.toThrow(
      'no free seats',
    );
    expect(store.bind).not.toHaveBeenCalled();
  });

  it('creates an idempotent pending signup without membership or a session and rejects ordinary login', async () => {
    const results = await Promise.all([
      service.resolve(workspace, identity, true),
      service.resolve(workspace, identity, true),
    ]);
    expect(results).toEqual([null, null]);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      email: identity.email,
      googleSub: identity.sub,
      status: 'pending',
    });
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(trx.insertInto).not.toHaveBeenCalled();
    expect(store.bind).not.toHaveBeenCalled();
    expect(groups.addUserToDefaultGroup).not.toHaveBeenCalled();
  });

  it('enrolls an exact approved subject/email only on next login, single-use and member-only', async () => {
    requests.push(request('approved'));
    await expect(
      service.resolve(workspace, identity, true),
    ).resolves.toBeNull();
    expect(trx.insertInto).not.toHaveBeenCalled();
    await expect(
      service.resolve(workspace, { ...identity, sub: 'another' }, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    const results = await Promise.all([
      service.resolve(workspace, identity, false),
      service.resolve(workspace, identity, false),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(trx.insertInto).toHaveBeenCalledTimes(1);
    expect(store.bind).toHaveBeenCalledTimes(1);
    expect(requests[0]).toMatchObject({
      status: 'consumed',
      consumedUserId: results[0].id,
    });
    expect(results[0].role).toBe('member');
  });

  it('keeps rejected requests out of login and allows only the owner to list/decide pending requests', async () => {
    requests.push(request('pending'));
    requests.push(
      request('approved', {
        id: 'other',
        email: 'other@example.com',
        googleSub: 'other',
      }),
    );
    await expect(service.requests(workspace, owner)).resolves.toEqual({
      items: [
        {
          id: requests[0].id,
          email: identity.email,
          name: 'Person',
          createdAt: requests[0].createdAt,
        },
      ],
    });
    await expect(
      service.requests(workspace, { ...owner, role: 'admin' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.requests({ ...workspace, id: 'foreign' }, owner),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.decide(workspace, owner, 'wrong', 'approve'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.decide(workspace, owner, requests[0].id, 'reject'),
    ).resolves.toEqual({ ok: true });
    expect(requests[0]).toMatchObject({
      status: 'rejected',
      decidedById: owner.id,
    });
    await expect(
      service.resolve(workspace, identity, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.decide(workspace, owner, requests[0].id, 'approve'),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
