import { createHash } from 'node:crypto';
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { CommunityApiKeys } from './community-api.keys';

describe('CommunityApiKeys', () => {
  const owner = { id: 'owner', workspaceId: 'workspace', role: 'owner' } as any;
  const workspace = { id: 'workspace' } as any;
  let rows: any[];
  let filters: Record<string, unknown>;
  let db: any;
  let users: any;
  let workspaces: any;
  let keys: CommunityApiKeys;

  beforeEach(() => {
    rows = [];
    filters = {};
    const chain = {
      selectFrom: jest.fn(() => chain),
      insertInto: jest.fn(() => chain),
      deleteFrom: jest.fn(() => chain),
      select: jest.fn(() => chain),
      where: jest.fn((key, operator, value) => {
        filters[key] = value;
        return chain;
      }),
      orderBy: jest.fn(() => chain),
      values: jest.fn((row) => {
        if (
          rows.some(
            (item) =>
              item.workspaceId === row.workspaceId &&
              item.ownerId === row.ownerId &&
              item.name === row.name,
          )
        ) {
          throw Object.assign(new Error('duplicate'), { code: '23505' });
        }
        rows.push(row);
        return chain;
      }),
      execute: jest.fn(async () => {
        const result = rows.filter((row) =>
          Object.entries(filters).every(([key, value]) => row[key] === value),
        );
        filters = {};
        return result.map(({ name, scopes }) => ({ name, scopes }));
      }),
      executeTakeFirst: jest.fn(async () => {
        const result = rows.find((row) =>
          Object.entries(filters).every(([key, value]) => row[key] === value),
        );
        if (filters.hash) {
          filters = {};
          return result;
        }
        if (result) rows.splice(rows.indexOf(result), 1);
        filters = {};
        return { numDeletedRows: result ? 1 : 0 };
      }),
    };
    db = { withTables: () => chain };
    users = { findById: jest.fn().mockResolvedValue(owner) };
    workspaces = { findById: jest.fn().mockResolvedValue(workspace) };
    keys = new CommunityApiKeys(db, users, workspaces);
  });

  it('only lets the current workspace owner manage their keys and never stores plaintext', async () => {
    await expect(
      keys.list(workspace, { ...owner, role: 'admin' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      keys.list(workspace, { ...owner, workspaceId: 'other' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const { key } = await keys.create(workspace, owner, {
      name: ' automation ',
      scopes: 'write,read,read',
    });
    expect(key).toMatch(/^dm_[A-Za-z0-9_-]{43}$/);
    expect(rows[0]).toEqual({
      workspaceId: 'workspace',
      ownerId: 'owner',
      name: 'automation',
      hash: createHash('sha256').update(key).digest('hex'),
      scopes: 'read,write',
    });
    expect(await keys.list(workspace, owner)).toEqual([
      { name: 'automation', scopes: 'read,write' },
    ]);
    expect(await keys.authenticate(key)).toEqual({
      workspace,
      user: owner,
      scopes: ['read', 'write'],
    });
    await expect(keys.authenticate(key, 'wrong')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      keys.create(workspace, owner, { name: 'automation', scopes: 'read' }),
    ).rejects.toThrow('A key with that name already exists');
    await expect(
      keys.revoke(workspace, { ...owner, id: 'other' }, { name: 'automation' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await keys.revoke(workspace, owner, { name: 'automation' })).toEqual(
      { revoked: true },
    );
    await expect(keys.authenticate(key)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects invalid scopes, disabled/demoted owners and arbitrary bearer tokens', async () => {
    await expect(
      keys.create(workspace, owner, { name: 'key', scopes: 'admin' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      keys.create(workspace, owner, { name: '', scopes: 'read' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(keys.authenticate('invalid')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const { key } = await keys.create(workspace, owner, {
      name: 'key',
      scopes: 'write',
    });
    users.findById.mockResolvedValue({ ...owner, deactivatedAt: new Date() });
    await expect(keys.authenticate(key)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    users.findById.mockResolvedValue({ ...owner, role: 'member' });
    await expect(keys.authenticate(key)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
