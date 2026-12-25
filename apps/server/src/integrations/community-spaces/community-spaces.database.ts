import { DbInterface } from '@docmost/db/types/db.interface';
import { Templates } from '@docmost/db/types/db';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { Kysely, Selectable } from 'kysely';

export interface CommunityTemplate extends Templates {
  markdown: string | null;
}

export type CommunityTemplateRow = Selectable<CommunityTemplate>;

export interface CommunitySpacesDatabase extends Omit<
  DbInterface,
  'templates'
> {
  templates: CommunityTemplate;
}

export function communitySpacesDb(
  db: KyselyDB,
): Kysely<CommunitySpacesDatabase> {
  return db as unknown as Kysely<CommunitySpacesDatabase>;
}
