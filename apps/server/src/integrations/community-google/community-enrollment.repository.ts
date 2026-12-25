import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { sql, Selectable } from 'kysely';
import {
  enrollmentDb,
  EnrollmentStatus,
  GoogleRequestTable,
} from './community-enrollment.database';

export type EnrollmentRequest = Selectable<GoogleRequestTable>;

export class CommunityEnrollmentRepository {
  constructor(private readonly db: KyselyDB) {}

  transaction<T>(
    workspaceId: string,
    callback: (trx: KyselyTransaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`community-google-enrollment:${workspaceId}`}, 0))`.execute(
        trx,
      );
      return callback(trx);
    });
  }

  identity(trx: KyselyTransaction, workspaceId: string, sub: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleIdentities')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('googleSub', '=', sub)
      .executeTakeFirst();
  }

  identityByEmail(trx: KyselyTransaction, workspaceId: string, email: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleIdentities')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('email', '=', email)
      .executeTakeFirst();
  }

  identityByUser(trx: KyselyTransaction, workspaceId: string, userId: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleIdentities')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('userId', '=', userId)
      .executeTakeFirst();
  }

  subjectElsewhere(trx: KyselyTransaction, workspaceId: string, sub: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleIdentities')
      .select('workspaceId')
      .where('googleSub', '=', sub)
      .where('workspaceId', '!=', workspaceId)
      .executeTakeFirst();
  }

  async bind(
    trx: KyselyTransaction,
    workspaceId: string,
    userId: string,
    sub: string,
    email: string,
  ) {
    await enrollmentDb(trx)
      .insertInto('communityGoogleIdentities')
      .values({ workspaceId, userId, googleSub: sub, email })
      .execute();
  }

  requestByEmail(trx: KyselyTransaction, workspaceId: string, email: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleRequests')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('email', '=', email)
      .forUpdate()
      .executeTakeFirst();
  }

  requestBySubject(trx: KyselyTransaction, workspaceId: string, sub: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleRequests')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('googleSub', '=', sub)
      .forUpdate()
      .executeTakeFirst();
  }

  requestById(trx: KyselyTransaction, workspaceId: string, id: string) {
    return enrollmentDb(trx)
      .selectFrom('communityGoogleRequests')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
  }

  pending(workspaceId: string) {
    return enrollmentDb(this.db)
      .selectFrom('communityGoogleRequests')
      .select(['id', 'email', 'name', 'createdAt'])
      .where('workspaceId', '=', workspaceId)
      .where('status', '=', 'pending')
      .orderBy('createdAt', 'asc')
      .orderBy('id', 'asc')
      .execute();
  }

  async createRequest(
    trx: KyselyTransaction,
    workspaceId: string,
    email: string,
    sub: string,
    name: string | null,
  ) {
    await enrollmentDb(trx)
      .insertInto('communityGoogleRequests')
      .values({ workspaceId, email, googleSub: sub, name })
      .execute();
  }

  async updateRequest(
    trx: KyselyTransaction,
    workspaceId: string,
    id: string,
    status: EnrollmentStatus,
    opts: { ownerId?: string; userId?: string } = {},
  ) {
    return enrollmentDb(trx)
      .updateTable('communityGoogleRequests')
      .set({
        status,
        updatedAt: new Date(),
        ...(opts.ownerId
          ? { decidedById: opts.ownerId, decidedAt: new Date() }
          : {}),
        ...(opts.userId ? { consumedUserId: opts.userId } : {}),
      })
      .where('workspaceId', '=', workspaceId)
      .where('id', '=', id)
      .returning('id')
      .executeTakeFirst();
  }

  invitation(trx: KyselyTransaction, workspaceId: string, email: string) {
    return trx
      .selectFrom('workspaceInvitations')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where(sql`lower(email)`, '=', email)
      .where('expiresAt', '>', new Date())
      .forUpdate()
      .executeTakeFirst();
  }

  async deleteInvitation(
    trx: KyselyTransaction,
    workspaceId: string,
    id: string,
  ) {
    await trx
      .deleteFrom('workspaceInvitations')
      .where('id', '=', id)
      .where('workspaceId', '=', workspaceId)
      .execute();
  }

  async lockUser(trx: KyselyTransaction, workspaceId: string, userId: string) {
    return trx
      .selectFrom('users')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirst();
  }

  async groups(
    trx: KyselyTransaction,
    workspaceId: string,
    groupIds: string[],
  ) {
    if (!groupIds.length) return [];
    return trx
      .selectFrom('groups')
      .select('id')
      .where('workspaceId', '=', workspaceId)
      .where('id', 'in', groupIds)
      .where('deletedAt', 'is', null)
      .execute();
  }

  async addGroups(trx: KyselyTransaction, userId: string, groupIds: string[]) {
    if (!groupIds.length) return;
    await trx
      .insertInto('groupUsers')
      .values(groupIds.map((groupId) => ({ userId, groupId })))
      .onConflict((oc) => oc.columns(['userId', 'groupId']).doNothing())
      .execute();
  }

  async licenseKey(trx: KyselyTransaction, workspaceId: string) {
    const workspace = await trx
      .selectFrom('workspaces')
      .select('licenseKey')
      .where('id', '=', workspaceId)
      .executeTakeFirst();
    return workspace?.licenseKey;
  }

  async activeUsers(trx: KyselyTransaction, workspaceId: string) {
    const row = await trx
      .selectFrom('users')
      .select((eb) => eb.fn.countAll().as('count'))
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .where('deactivatedAt', 'is', null)
      .executeTakeFirstOrThrow();
    return Number(row.count);
  }
}
