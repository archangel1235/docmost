import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { InjectKysely } from 'nestjs-kysely';
import { Generated } from 'kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { User, Workspace } from '@docmost/db/types/entity.types';
import { UserRepo } from '@docmost/db/repos/user/user.repo';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { UserRole } from '../../common/helpers/types/permission';
import { isUserDisabled } from '../../common/helpers';

export type CommunityScope = 'read' | 'write';

interface CommunityApiKeysTable {
  id: Generated<string>;
  workspaceId: string;
  ownerId: string;
  name: string;
  hash: string;
  scopes: string;
  createdAt: Generated<Date>;
}

export interface CommunityPrincipal {
  user: User;
  workspace: Workspace;
  scopes: CommunityScope[];
}

@Injectable()
export class CommunityApiKeys {
  constructor(
    @InjectKysely() private readonly db: KyselyDB,
    private readonly users: UserRepo,
    private readonly workspaces: WorkspaceRepo,
  ) {}

  private get keys() {
    return this.db.withTables<{
      communityApiKeys: CommunityApiKeysTable;
    }>();
  }

  assertOwner(workspace: Workspace, user: User) {
    if (
      user?.role !== UserRole.OWNER ||
      isUserDisabled(user) ||
      user.workspaceId !== workspace.id
    ) {
      throw new UnauthorizedException('Sign in to Docmost as the owner');
    }
  }

  async list(workspace: Workspace, user: User) {
    this.assertOwner(workspace, user);
    return this.keys
      .selectFrom('communityApiKeys')
      .select(['name', 'scopes'])
      .where('workspaceId', '=', workspace.id)
      .where('ownerId', '=', user.id)
      .orderBy('name')
      .execute();
  }

  async create(workspace: Workspace, user: User, body: unknown) {
    this.assertOwner(workspace, user);
    const name = this.name(body);
    if (!body || typeof (body as { scopes?: unknown }).scopes !== 'string') {
      throw new BadRequestException('Key scopes are required');
    }
    const scopes = (body as { scopes: string }).scopes;
    const requested = [...new Set(scopes.split(','))];
    if (
      requested.length === 0 ||
      requested.some((scope) => scope !== 'read' && scope !== 'write')
    ) {
      throw new BadRequestException(
        'Supply a name and scopes (read or read,write)',
      );
    }
    requested.sort();
    const key = `dm_${randomBytes(32).toString('base64url')}`;
    try {
      await this.keys
        .insertInto('communityApiKeys')
        .values({
          workspaceId: workspace.id,
          ownerId: user.id,
          name,
          hash: this.hash(key),
          scopes: requested.join(','),
        })
        .execute();
    } catch (error) {
      if (
        (error as { code?: string }).code === '23505' ||
        (error as { cause?: { code?: string } }).cause?.code === '23505'
      ) {
        throw new BadRequestException('A key with that name already exists');
      }
      throw error;
    }
    return { key };
  }

  async revoke(workspace: Workspace, user: User, body: unknown) {
    this.assertOwner(workspace, user);
    const name = this.name(body);
    const result = await this.keys
      .deleteFrom('communityApiKeys')
      .where('workspaceId', '=', workspace.id)
      .where('ownerId', '=', user.id)
      .where('name', '=', name)
      .executeTakeFirst();
    if (Number(result.numDeletedRows) === 0) {
      throw new NotFoundException('Key not found');
    }
    return { revoked: true };
  }

  async authenticate(token: string | undefined, workspaceId?: string) {
    if (!token || !/^dm_[A-Za-z0-9_-]{43}$/.test(token)) {
      throw new UnauthorizedException('A valid API key is required');
    }
    let query = this.keys
      .selectFrom('communityApiKeys')
      .select(['ownerId', 'workspaceId', 'scopes'])
      .where('hash', '=', this.hash(token));
    if (workspaceId) query = query.where('workspaceId', '=', workspaceId);
    const key = await query.executeTakeFirst();
    if (!key) {
      throw new UnauthorizedException('A valid API key is required');
    }
    const [workspace, user] = await Promise.all([
      this.workspaces.findById(key.workspaceId),
      this.users.findById(key.ownerId, key.workspaceId),
    ]);
    if (
      !workspace ||
      !user ||
      isUserDisabled(user) ||
      user.role !== UserRole.OWNER
    ) {
      throw new UnauthorizedException('A valid API key is required');
    }
    return {
      workspace,
      user,
      scopes: key.scopes.split(',') as CommunityScope[],
    };
  }

  private name(body: unknown) {
    if (
      !body ||
      typeof body !== 'object' ||
      typeof (body as { name?: unknown }).name !== 'string' ||
      !(body as { name: string }).name.trim()
    ) {
      throw new BadRequestException('A key name is required');
    }
    return (body as { name: string }).name.trim();
  }

  private hash(key: string) {
    return createHash('sha256').update(key).digest('hex');
  }
}
