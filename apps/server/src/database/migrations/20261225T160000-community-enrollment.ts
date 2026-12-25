import { Kysely, sql } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable('community_google_identities')
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn('workspace_id', 'uuid', (col) =>
      col.notNull().references('workspaces.id').onDelete('cascade'),
    )
    .addColumn('user_id', 'uuid', (col) =>
      col.notNull().references('users.id').onDelete('cascade'),
    )
    .addColumn('google_sub', 'text', (col) => col.notNull())
    .addColumn('email', 'text', (col) => col.notNull())
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addUniqueConstraint('community_google_identity_subject', [
      'workspace_id',
      'google_sub',
    ])
    .addUniqueConstraint('community_google_identity_user', [
      'workspace_id',
      'user_id',
    ])
    .addUniqueConstraint('community_google_identity_email', [
      'workspace_id',
      'email',
    ])
    .execute();

  await db.schema
    .createTable('community_google_requests')
    .addColumn('id', 'uuid', (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn('workspace_id', 'uuid', (col) =>
      col.notNull().references('workspaces.id').onDelete('cascade'),
    )
    .addColumn('google_sub', 'text', (col) => col.notNull())
    .addColumn('email', 'text', (col) => col.notNull())
    .addColumn('name', 'text')
    .addColumn('status', 'text', (col) =>
      col
        .notNull()
        .defaultTo('pending')
        .check(sql`status in ('pending', 'approved', 'rejected', 'consumed')`),
    )
    .addColumn('created_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('updated_at', 'timestamptz', (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn('decided_at', 'timestamptz')
    .addColumn('decided_by_id', 'uuid', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('consumed_user_id', 'uuid', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addUniqueConstraint('community_google_request_email', [
      'workspace_id',
      'email',
    ])
    .addUniqueConstraint('community_google_request_subject', [
      'workspace_id',
      'google_sub',
    ])
    .execute();

  await db.schema
    .createIndex('community_google_requests_pending')
    .on('community_google_requests')
    .columns(['workspace_id', 'created_at'])
    .where(sql.ref('status'), '=', 'pending')
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('community_google_requests').execute();
  await db.schema.dropTable('community_google_identities').execute();
}
