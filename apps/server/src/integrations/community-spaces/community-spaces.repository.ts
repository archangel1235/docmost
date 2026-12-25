import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';
import { Insertable, sql, Updateable } from 'kysely';
import {
  CommunityTemplate,
  communitySpacesDb,
} from './community-spaces.database';

type TemplateInput = Pick<
  CommunityTemplate,
  'title' | 'content' | 'markdown' | 'textContent' | 'ydoc'
>;

@Injectable()
export class CommunitySpacesRepository {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  personalSpaceTransaction<T>(
    workspaceId: string,
    userId: string,
    callback: (trx: KyselyTransaction) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${`community-personal:${workspaceId}:${userId}`}, 0))`.execute(
        trx,
      );
      return callback(trx);
    });
  }

  async listTemplates(workspaceId: string, spaceIds: string[]) {
    if (spaceIds.length === 0) return [];
    return communitySpacesDb(this.db)
      .selectFrom('templates')
      .selectAll()
      .where('workspaceId', '=', workspaceId)
      .where('spaceId', 'in', spaceIds)
      .where('deletedAt', 'is', null)
      .orderBy(sql`lower(title)`)
      .orderBy('id')
      .execute();
  }

  async getTemplate(workspaceId: string, templateId: string) {
    return communitySpacesDb(this.db)
      .selectFrom('templates')
      .selectAll()
      .where('id', '=', templateId)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
  }

  async createTemplate(
    workspaceId: string,
    spaceId: string,
    userId: string,
    input: TemplateInput,
  ) {
    const values: Insertable<CommunityTemplate> = {
      workspaceId,
      spaceId,
      creatorId: userId,
      lastUpdatedById: userId,
      ...input,
    };
    return communitySpacesDb(this.db)
      .insertInto('templates')
      .values(values)
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async updateTemplate(
    workspaceId: string,
    templateId: string,
    userId: string,
    input: Partial<TemplateInput>,
  ) {
    const values: Omit<Updateable<CommunityTemplate>, 'updatedAt'> = {
      ...input,
      lastUpdatedById: userId,
    };
    return communitySpacesDb(this.db)
      .updateTable('templates')
      .set({
        ...values,
        updatedAt: sql<Date>`greatest(clock_timestamp(), updated_at + interval '1 millisecond')`,
      })
      .where('id', '=', templateId)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .returningAll()
      .executeTakeFirst();
  }

  async deleteTemplate(workspaceId: string, templateId: string) {
    const rows = await communitySpacesDb(this.db)
      .deleteFrom('templates')
      .where('id', '=', templateId)
      .where('workspaceId', '=', workspaceId)
      .where('deletedAt', 'is', null)
      .returning('id')
      .execute();
    return rows.length > 0;
  }
}
