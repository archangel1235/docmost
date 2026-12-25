import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { GroupUserRepo } from '@docmost/db/repos/group/group-user.repo';
import { sql } from 'kysely';
import { isUserDisabled } from '../../common/helpers';
import { UserRole } from '../../common/helpers/types/permission';
import { validateAllowedEmail } from '../../core/auth/auth.util';
import { NO_FREE_SEATS_MESSAGE } from '../../core/workspace/workspace.constants';
import {
  getWorkspaceDefaultLocale,
  getWorkspaceDefaultPageEditMode,
} from '../../core/workspace/workspace.util';
import { LicenseCheckService } from '../environment/license-check.service';
import {
  CommunityEnrollmentRepository,
  EnrollmentRequest,
} from './community-enrollment.repository';

export type GoogleEnrollmentIdentity = {
  email: string;
  sub: string;
  name?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DENIED =
  'This Google account is not linked to this workspace; sign up to request access';

@Injectable()
export class CommunityEnrollmentService {
  private readonly store: CommunityEnrollmentRepository;

  constructor(
    @InjectKysely() db: KyselyDB,
    private readonly config: ConfigService,
    private readonly users: UserRepo,
    private readonly groups: GroupUserRepo,
    private readonly license: LicenseCheckService,
  ) {
    this.store = new CommunityEnrollmentRepository(db);
  }

  private flag(key: string) {
    return (
      String(this.config.get<string>(key) ?? '')
        .trim()
        .toLowerCase() === 'true'
    );
  }

  private enabled() {
    if (
      !this.flag('COMMUNITY_GOOGLE_SIGNUP') ||
      !this.flag('COMMUNITY_GOOGLE_ONLY')
    ) {
      throw new ForbiddenException('Google signup is disabled');
    }
  }

  private workspace(workspace: Workspace) {
    if (!workspace?.id || workspace.deletedAt)
      throw new ForbiddenException('This workspace is unavailable');
  }

  private email(email: string) {
    const value = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (value.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(value)) {
      throw new BadRequestException('A verified Google email is required');
    }
    return value;
  }

  private subject(sub: string) {
    if (
      typeof sub !== 'string' ||
      !sub ||
      sub.length > 255 ||
      sub.trim() !== sub
    ) {
      throw new BadRequestException('A verified Google subject is required');
    }
    return sub;
  }

  private name(name?: string) {
    return typeof name === 'string' ? name.trim().slice(0, 200) || null : null;
  }

  private ownerEmail() {
    const email = this.config.get<string>('COMMUNITY_GOOGLE_OWNER_EMAIL');
    return typeof email === 'string' ? email.trim().toLowerCase() : '';
  }

  private owner(workspace: Workspace, user: User) {
    this.enabled();
    this.workspace(workspace);
    if (
      !user?.id ||
      user.workspaceId !== workspace.id ||
      user.role !== UserRole.OWNER ||
      isUserDisabled(user)
    ) {
      throw new ForbiddenException(
        'Only the workspace owner can manage Google signup requests',
      );
    }
  }

  private mfa(workspace: Workspace, user?: User) {
    if (
      workspace.enforceMfa ||
      (user as User & { mfa?: { isEnabled?: boolean } })?.mfa?.isEnabled
    ) {
      throw new ForbiddenException(
        'MFA is unavailable; Google login is disabled',
      );
    }
  }

  private member(user: User, workspace: Workspace) {
    if (
      !user ||
      user.workspaceId !== workspace.id ||
      isUserDisabled(user) ||
      user.role === UserRole.OWNER
    ) {
      throw new ForbiddenException(DENIED);
    }
    this.mfa(workspace, user);
    return user;
  }

  private invitationRole(role: string) {
    if (role !== UserRole.ADMIN && role !== UserRole.MEMBER) {
      throw new ForbiddenException(
        'This invitation cannot grant the requested role',
      );
    }
    return role;
  }

  private async seats(trx: KyselyTransaction, workspaceId: string) {
    const key = await this.store.licenseKey(trx, workspaceId);
    const limit = this.license.getHardSeatLimit(key);
    if (
      limit !== null &&
      (await this.store.activeUsers(trx, workspaceId)) >= limit
    ) {
      throw new BadRequestException(NO_FREE_SEATS_MESSAGE);
    }
  }

  private async createUser(
    trx: KyselyTransaction,
    workspace: Workspace,
    identity: GoogleEnrollmentIdentity,
    role: UserRole,
    invitedById?: string,
  ) {
    const pageEditMode = getWorkspaceDefaultPageEditMode(workspace);
    return trx
      .insertInto('users')
      .values({
        email: identity.email,
        name: this.name(identity.name) || identity.email.split('@')[0],
        password: null,
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
        workspaceId: workspace.id,
        role,
        invitedById: invitedById ?? null,
        locale: getWorkspaceDefaultLocale(workspace) ?? 'en-US',
        ...(pageEditMode
          ? {
              settings: sql`${JSON.stringify({ preferences: { pageEditMode } })}::text::jsonb`,
            }
          : {}),
      })
      .returning(this.users.baseFields)
      .executeTakeFirstOrThrow();
  }

  private async groupsFor(
    trx: KyselyTransaction,
    workspace: Workspace,
    user: User,
    groupIds?: string[] | null,
  ) {
    await this.groups.addUserToDefaultGroup(user.id, workspace.id, trx);
    if (groupIds?.length) {
      const valid = await this.store.groups(trx, workspace.id, groupIds);
      await this.store.addGroups(
        trx,
        user.id,
        valid.map((group) => group.id),
      );
    }
  }

  private async existing(
    trx: KyselyTransaction,
    workspace: Workspace,
    user: User,
  ) {
    const locked = await this.store.lockUser(trx, workspace.id, user.id);
    if (!locked) throw new ForbiddenException(DENIED);
    const current = await this.users.findById(user.id, workspace.id, {
      trx,
      includeUserMfa: true,
    });
    return this.member(current, workspace);
  }

  private async consumeRequest(
    trx: KyselyTransaction,
    workspace: Workspace,
    request: EnrollmentRequest | undefined,
    user: User,
  ) {
    if (
      request &&
      (request.status === 'pending' || request.status === 'approved')
    ) {
      await this.store.updateRequest(
        trx,
        workspace.id,
        request.id,
        'consumed',
        { userId: user.id },
      );
    }
  }

  async resolve(
    workspace: Workspace,
    supplied: GoogleEnrollmentIdentity,
    signup: boolean,
  ): Promise<User | null> {
    this.enabled();
    this.workspace(workspace);
    this.mfa(workspace);
    const identity = {
      email: this.email(supplied?.email),
      sub: this.subject(supplied?.sub),
      name: supplied?.name,
    };
    if (identity.email === this.ownerEmail())
      throw new ForbiddenException(DENIED);

    return this.store.transaction(workspace.id, async (trx) => {
      const binding = await this.store.identity(
        trx,
        workspace.id,
        identity.sub,
      );
      if (binding) {
        if (binding.email !== identity.email)
          throw new ForbiddenException(DENIED);
        const user = await this.users.findById(binding.userId, workspace.id, {
          trx,
          includeUserMfa: true,
        });
        if (!user || user.email?.trim().toLowerCase() !== identity.email)
          throw new ForbiddenException(DENIED);
        return this.existing(trx, workspace, user);
      }
      if (await this.store.subjectElsewhere(trx, workspace.id, identity.sub))
        throw new ForbiddenException(DENIED);
      const byEmail = await this.store.identityByEmail(
        trx,
        workspace.id,
        identity.email,
      );
      if (byEmail) throw new ForbiddenException(DENIED);

      const user = await this.users.findByEmail(identity.email, workspace.id, {
        trx,
        includeUserMfa: true,
      });
      if (user) {
        if (user.role === UserRole.OWNER || isUserDisabled(user))
          throw new ForbiddenException(DENIED);
        const bound = await this.store.identityByUser(
          trx,
          workspace.id,
          user.id,
        );
        if (bound) throw new ForbiddenException(DENIED);
      }

      const invitation = await this.store.invitation(
        trx,
        workspace.id,
        identity.email,
      );
      if (invitation) {
        const role = this.invitationRole(invitation.role);
        validateAllowedEmail(identity.email, workspace);
        if (user) {
          const current = await this.existing(trx, workspace, user);
          await this.store.bind(
            trx,
            workspace.id,
            current.id,
            identity.sub,
            identity.email,
          );
          if (!current.invitedById && invitation.invitedById) {
            await this.users.updateUser(
              { invitedById: invitation.invitedById },
              current.id,
              workspace.id,
              trx,
            );
          }
          if (invitation.groupIds?.length) {
            const valid = await this.store.groups(
              trx,
              workspace.id,
              invitation.groupIds,
            );
            await this.store.addGroups(
              trx,
              current.id,
              valid.map((group) => group.id),
            );
          }
          const request = await this.store.requestByEmail(
            trx,
            workspace.id,
            identity.email,
          );
          if (request?.googleSub === identity.sub)
            await this.consumeRequest(trx, workspace, request, current);
          await this.store.deleteInvitation(trx, workspace.id, invitation.id);
          return current;
        }
        await this.seats(trx, workspace.id);
        const created = await this.createUser(
          trx,
          workspace,
          identity,
          role,
          invitation.invitedById,
        );
        await this.groupsFor(trx, workspace, created, invitation.groupIds);
        await this.store.bind(
          trx,
          workspace.id,
          created.id,
          identity.sub,
          identity.email,
        );
        const request = await this.store.requestByEmail(
          trx,
          workspace.id,
          identity.email,
        );
        if (request?.googleSub === identity.sub)
          await this.consumeRequest(trx, workspace, request, created);
        await this.store.deleteInvitation(trx, workspace.id, invitation.id);
        return created;
      }

      if (user) throw new ForbiddenException(DENIED);
      const request = await this.store.requestByEmail(
        trx,
        workspace.id,
        identity.email,
      );
      const bySubject = await this.store.requestBySubject(
        trx,
        workspace.id,
        identity.sub,
      );
      if (
        (request && request.googleSub !== identity.sub) ||
        (bySubject && bySubject.email !== identity.email)
      ) {
        throw new ForbiddenException(DENIED);
      }
      if (request?.status === 'approved') {
        if (signup) return null;
        validateAllowedEmail(identity.email, workspace);
        await this.seats(trx, workspace.id);
        const created = await this.createUser(
          trx,
          workspace,
          identity,
          UserRole.MEMBER,
        );
        await this.groupsFor(trx, workspace, created);
        await this.store.bind(
          trx,
          workspace.id,
          created.id,
          identity.sub,
          identity.email,
        );
        await this.store.updateRequest(
          trx,
          workspace.id,
          request.id,
          'consumed',
          { userId: created.id },
        );
        return created;
      }
      if (request) {
        if (signup) return null;
        throw new ForbiddenException(DENIED);
      }
      if (!signup) throw new ForbiddenException(DENIED);
      validateAllowedEmail(identity.email, workspace);
      await this.store.createRequest(
        trx,
        workspace.id,
        identity.email,
        identity.sub,
        this.name(identity.name),
      );
      return null;
    });
  }

  async requests(workspace: Workspace, user: User) {
    this.owner(workspace, user);
    const items = await this.store.pending(workspace.id);
    return { items };
  }

  async decide(
    workspace: Workspace,
    user: User,
    id: string,
    action: 'approve' | 'reject',
  ) {
    this.owner(workspace, user);
    if (!UUID.test(id ?? ''))
      throw new NotFoundException('Google signup request not found');
    if (action !== 'approve' && action !== 'reject')
      throw new NotFoundException('Google signup action not found');
    return this.store.transaction(workspace.id, async (trx) => {
      const request = await this.store.requestById(trx, workspace.id, id);
      if (!request)
        throw new NotFoundException('Google signup request not found');
      const status = action === 'approve' ? 'approved' : 'rejected';
      if (request.status === status) return { ok: true };
      if (request.status !== 'pending')
        throw new ConflictException(
          'Google signup request is no longer pending',
        );
      await this.store.updateRequest(trx, workspace.id, request.id, status, {
        ownerId: user.id,
      });
      return { ok: true };
    });
  }
}
