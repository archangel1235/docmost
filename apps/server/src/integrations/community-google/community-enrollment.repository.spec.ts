import {
  CamelCasePlugin,
  CompiledQuery,
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { up } from '../../database/migrations/20261225T160000-community-enrollment';
import { CommunityEnrollmentRepository } from './community-enrollment.repository';

function database(camel = true) {
  const queries: CompiledQuery[] = [];
  const db = new Kysely<any>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (kysely) => new PostgresIntrospector(kysely),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    plugins: camel ? [new CamelCasePlugin()] : [],
    log: (event) => {
      if (event.level === 'query') queries.push(event.query);
    },
  });
  return { db, queries };
}

describe('CommunityEnrollmentRepository', () => {
  it('takes a workspace-wide transaction lock before enrollment work', async () => {
    const { db, queries } = database();
    const repository = new CommunityEnrollmentRepository(db);
    const callback = jest.fn().mockResolvedValue('result');
    await expect(repository.transaction('w', callback)).resolves.toBe('result');
    expect(queries[0].sql).toContain('pg_advisory_xact_lock(hashtextextended');
    expect(queries[0].parameters).toEqual(['community-google-enrollment:w']);
    expect(queries[0].sql).toContain(', 0)');
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('scopes and locks request/invitation decisions and scopes identity and pending-list queries', async () => {
    const { db, queries } = database();
    const repository = new CommunityEnrollmentRepository(db);
    await repository.requestById(db as any, 'w', 'request');
    await repository.requestByEmail(db as any, 'w', 'user@example.com');
    await repository.invitation(db as any, 'w', 'user@example.com');
    await repository.identity(db as any, 'w', 'subject');
    await repository.pending('w');
    for (const query of queries.slice(0, 3))
      expect(query.sql).toContain('for update');
    expect(queries[0].sql).toContain('"workspace_id" = $1');
    expect(queries[0].parameters).toEqual(['w', 'request']);
    expect(queries[1].parameters).toEqual(['w', 'user@example.com']);
    expect(queries[2].sql).toContain('lower(email)');
    expect(queries[2].sql).toContain('"expires_at" >');
    expect(queries[3].parameters).toEqual(['w', 'subject']);
    expect(queries[4].sql).toContain('"status" = $2');
    expect(queries[4].parameters).toEqual(['w', 'pending']);
    expect(queries[4].sql).not.toContain('google_sub');
  });

  it('compiles the migration, uniqueness constraints and pending partial index without a live database', async () => {
    const { db, queries } = database(false);
    await up(db);
    expect(queries).toHaveLength(3);
    expect(queries[0].sql).toContain('unique ("workspace_id", "google_sub")');
    expect(queries[0].sql).toContain('unique ("workspace_id", "user_id")');
    expect(queries[0].sql).toContain('unique ("workspace_id", "email")');
    expect(queries[1].sql).toContain(
      "status in ('pending', 'approved', 'rejected', 'consumed')",
    );
    expect(queries[1].sql).toContain('unique ("workspace_id", "email")');
    expect(queries[1].sql).toContain('unique ("workspace_id", "google_sub")');
    expect(queries[2].sql).toContain('where "status" = \'pending\'');
  });
});
