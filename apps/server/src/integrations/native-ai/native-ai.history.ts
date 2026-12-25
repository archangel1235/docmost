import { Injectable } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { AiMessage } from './native-ai.provider';

@Injectable()
export class NativeAiHistory {
  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  private scope(workspaceId: string, userId: string, pageId?: string) {
    let query = this.db
      .selectFrom('nativeAiHistory')
      .where('workspaceId', '=', workspaceId)
      .where('userId', '=', userId);
    query = pageId
      ? query.where('pageId', '=', pageId)
      : query.where('pageId', 'is', null);
    return query;
  }

  async get(
    workspaceId: string,
    userId: string,
    pageId?: string,
  ): Promise<AiMessage[]> {
    const rows = await this.scope(workspaceId, userId, pageId)
      .select(['role', 'content'])
      .orderBy('position', 'desc')
      .limit(12)
      .execute();
    return rows.reverse().map((row) => ({
      role: row.role as 'user' | 'assistant',
      content: row.content,
    }));
  }

  async clear(
    workspaceId: string,
    userId: string,
    pageId?: string,
  ): Promise<void> {
    let query = this.db
      .deleteFrom('nativeAiHistory')
      .where('workspaceId', '=', workspaceId)
      .where('userId', '=', userId);
    query = pageId
      ? query.where('pageId', '=', pageId)
      : query.where('pageId', 'is', null);
    await query.execute();
  }

  async save(
    workspaceId: string,
    userId: string,
    pageId: string | undefined,
    messages: AiMessage[],
  ): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto('nativeAiHistory')
        .values(
          messages.map((message) => ({
            workspaceId,
            userId,
            pageId: pageId ?? null,
            role: message.role,
            content: message.content,
          })),
        )
        .execute();
      let query = trx
        .selectFrom('nativeAiHistory')
        .select('id')
        .where('workspaceId', '=', workspaceId)
        .where('userId', '=', userId);
      query = pageId
        ? query.where('pageId', '=', pageId)
        : query.where('pageId', 'is', null);
      const ids = await query.orderBy('position', 'desc').offset(40).execute();
      if (ids.length)
        await trx
          .deleteFrom('nativeAiHistory')
          .where(
            'id',
            'in',
            ids.map((row) => row.id),
          )
          .execute();
    });
  }
}
