import { CommunitySpacesRepository } from './community-spaces.repository';
import { Kysely, PostgresDialect } from 'kysely';

describe('CommunitySpacesRepository', () => {
  it('serializes personal creation inside a single database transaction', async () => {
    const compiler = new Kysely<any>({
      dialect: new PostgresDialect({ pool: {} as any }),
    }).getExecutor();
    const executeQuery = jest.fn().mockResolvedValue({ rows: [] });
    const trx = {
      executeQuery,
      getExecutor: () => ({
        transformQuery: compiler.transformQuery.bind(compiler),
        compileQuery: compiler.compileQuery.bind(compiler),
        executeQuery,
      }),
    };
    const db = {
      transaction: () => ({ execute: (callback: any) => callback(trx) }),
    };
    const repository = new CommunitySpacesRepository(db as any);
    const callback = jest.fn().mockResolvedValue('created');
    await expect(
      repository.personalSpaceTransaction('workspace', 'user', callback),
    ).resolves.toBe('created');
    expect(trx.executeQuery.mock.calls[0][0].sql).toContain(
      'pg_advisory_xact_lock(hashtextextended',
    );
    expect(trx.executeQuery.mock.calls[0][0].parameters).toEqual([
      'community-personal:workspace:user',
    ]);
    expect(trx.executeQuery.mock.calls[0][0].sql).toContain(', 0)');
    expect(callback).toHaveBeenCalledWith(trx);
  });

  it('limits template reads and mutations to a workspace and filters deleted templates', async () => {
    const chain: any = {};
    for (const name of [
      'selectFrom',
      'selectAll',
      'where',
      'orderBy',
      'updateTable',
      'set',
      'returningAll',
      'deleteFrom',
      'returning',
    ]) {
      chain[name] = jest.fn(() => chain);
    }
    chain.execute = jest.fn().mockResolvedValue([{ id: 'template' }]);
    chain.executeTakeFirst = jest.fn().mockResolvedValue({ id: 'template' });
    const repository = new CommunitySpacesRepository(chain);
    await expect(repository.listTemplates('workspace', [])).resolves.toEqual(
      [],
    );
    expect(chain.selectFrom).not.toHaveBeenCalled();
    await repository.listTemplates('workspace', ['space']);
    expect(chain.where).toHaveBeenCalledWith('workspaceId', '=', 'workspace');
    expect(chain.where).toHaveBeenCalledWith('spaceId', 'in', ['space']);
    expect(chain.where).toHaveBeenCalledWith('deletedAt', 'is', null);
    await repository.getTemplate('workspace', 'template');
    expect(chain.where).toHaveBeenCalledWith('id', '=', 'template');
    await repository.updateTemplate('workspace', 'template', 'user', {
      title: 'new',
    });
    expect(chain.set).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'new', lastUpdatedById: 'user' }),
    );
    await expect(
      repository.deleteTemplate('workspace', 'template'),
    ).resolves.toBe(true);
    expect(chain.where).toHaveBeenCalledWith('workspaceId', '=', 'workspace');
    expect(chain.where).toHaveBeenCalledWith('deletedAt', 'is', null);
  });
});
