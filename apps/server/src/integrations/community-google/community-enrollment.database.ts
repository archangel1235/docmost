import { Kysely } from 'kysely';
import { DbInterface } from '@docmost/db/types/db.interface';
import { Generated, Timestamp } from '@docmost/db/types/db';
import { KyselyDB, KyselyTransaction } from '@docmost/db/types/kysely.types';

export type EnrollmentStatus = 'pending' | 'approved' | 'rejected' | 'consumed';

export interface GoogleIdentityTable {
  id: Generated<string>;
  workspaceId: string;
  userId: string;
  googleSub: string;
  email: string;
  createdAt: Generated<Timestamp>;
}

export interface GoogleRequestTable {
  id: Generated<string>;
  workspaceId: string;
  googleSub: string;
  email: string;
  name: string | null;
  status: Generated<EnrollmentStatus>;
  createdAt: Generated<Timestamp>;
  updatedAt: Generated<Timestamp>;
  decidedAt: Timestamp | null;
  decidedById: string | null;
  consumedUserId: string | null;
}

export interface EnrollmentDatabase extends DbInterface {
  communityGoogleIdentities: GoogleIdentityTable;
  communityGoogleRequests: GoogleRequestTable;
}

export function enrollmentDb(
  db: KyselyDB | KyselyTransaction,
): Kysely<EnrollmentDatabase> {
  return db as unknown as Kysely<EnrollmentDatabase>;
}
