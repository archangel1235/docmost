import { WorkspaceService } from './workspace.service';
import { UserRole } from '../../../common/helpers/types/permission';
import { ForbiddenException } from '@nestjs/common';
import { UpdateWorkspaceDto } from '../dto/update-workspace.dto';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';

const workspaceId = 'workspace-1';
const userId = 'user-1';
const authUser = { id: 'admin-1', role: UserRole.ADMIN } as any;

function buildService(opts: { googleOnly?: boolean; publicRow?: Record<string, unknown> } = {}) {
  const trx = {
    deleteFrom: jest.fn((table: string) => ({
      where: jest.fn(() => ({
        execute: jest.fn(),
        returning: (column: string) => ({
          execute: async () => [
            { [column]: table === 'groupUsers' ? 'group' : 'space' },
          ],
        }),
      })),
    })),
  };
  const db = {
    transaction: () => ({ execute: (cb: (t: any) => any) => cb(trx) }),
    ...(opts.publicRow ? {
      selectFrom: (() => {
        const driver = new DummyDriver();
        driver.acquireConnection = async () => ({
          executeQuery: async () => ({ rows: [opts.publicRow] }),
          streamQuery: async function* () {},
        }) as any;
        const queryDb = new Kysely<any>({
          dialect: {
            createAdapter: () => new PostgresAdapter(),
            createDriver: () => driver,
            createIntrospector: (db) => new PostgresIntrospector(db),
            createQueryCompiler: () => new PostgresQueryCompiler(),
          },
        });
        return queryDb.selectFrom.bind(queryDb);
      })(),
    } : {}),
  };
  const workspaceRepo = {
    findById: jest.fn().mockResolvedValue({ id: workspaceId }),
    updateWorkspace: jest.fn(),
  };
  const userRepo = {
    findById: jest.fn().mockResolvedValue({
      id: userId,
      role: UserRole.MEMBER,
      deactivatedAt: null,
      deletedAt: null,
    }),
    updateUser: jest.fn(),
  };
  const repoDeletingByUser = () => ({
    deleteByUserAndWorkspace: jest.fn(),
  });
  const userSessionRepo = { revokeByUserId: jest.fn() };
  const integrationConnectionRepo = { deleteUserConnections: jest.fn() };
  const spaceMemberService = { invalidateMemberCounts: jest.fn() };

  const service = new WorkspaceService(
    workspaceRepo as any,
    {} as any,
    spaceMemberService as any,
    {} as any,
    {} as any,
    userRepo as any,
    {
      isCommunityGoogleOnly: () => opts.googleOnly ?? false,
      isBetaPublicSpaces: () => true,
    } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    repoDeletingByUser() as any,
    repoDeletingByUser() as any,
    db as any,
    { add: jest.fn() } as any,
    {} as any,
    {} as any,
    { log: jest.fn() } as any,
    userSessionRepo as any,
    integrationConnectionRepo as any,
    { disconnectUser: jest.fn() } as any,
    { recheckAccess: jest.fn() } as any,
    { refreshSeatUsage: jest.fn() } as any,
  );

  return { service, trx, integrationConnectionRepo, workspaceRepo, spaceMemberService };
}

describe('WorkspaceService workspace controls', () => {
  it('reports effective SSO publicly and in workspace info without changing stored policy', async () => {
    const stored = { id: workspaceId, enforceSso: false, settings: {}, licenseKey: 'private', plan: 'starter' };
    const { service, workspaceRepo } = buildService({ googleOnly: true, publicRow: stored });
    workspaceRepo.findById.mockResolvedValue(stored);

    await expect(service.getWorkspacePublicData(workspaceId)).resolves.toMatchObject({
      id: workspaceId, enforceSso: true, defaultLocale: 'en-US',
    });
    expect(await service.getWorkspacePublicData(workspaceId)).not.toHaveProperty('licenseKey');
    await expect(service.getWorkspaceInfo(workspaceId)).resolves.toMatchObject({ enforceSso: true });
    expect(stored.enforceSso).toBe(false);
    expect(workspaceRepo.updateWorkspace).not.toHaveBeenCalled();
  });

  it('preserves the stored SSO policy when Google-only is disabled', async () => {
    const stored = { id: workspaceId, enforceSso: false };
    const { service, workspaceRepo } = buildService({ publicRow: stored });
    workspaceRepo.findById.mockResolvedValue(stored);

    await expect(service.getWorkspacePublicData(workspaceId)).resolves.toMatchObject({ enforceSso: false });
    await expect(service.getWorkspaceInfo(workspaceId)).resolves.toMatchObject({ enforceSso: false });
    await expect(service.update(workspaceId, { enforceSso: false } as UpdateWorkspaceDto))
      .resolves.toMatchObject({ enforceSso: false });
    expect(workspaceRepo.updateWorkspace).toHaveBeenCalledWith({ enforceSso: false }, workspaceId, expect.anything());
  });

  it('does not write a stored policy change in Google-only mode but still saves unrelated settings', async () => {
    const stored = { id: workspaceId, enforceSso: false };
    const { service, workspaceRepo } = buildService({ googleOnly: true });
    workspaceRepo.findById.mockResolvedValue(stored);

    await expect(service.update(workspaceId, { enforceSso: true } as UpdateWorkspaceDto))
      .resolves.toMatchObject({ enforceSso: true });
    await expect(service.update(workspaceId, { enforceSso: false } as UpdateWorkspaceDto))
      .resolves.toMatchObject({ enforceSso: true });
    expect(workspaceRepo.updateWorkspace).not.toHaveBeenCalled();

    await expect(service.update(workspaceId, { name: 'Renamed', enforceSso: false } as UpdateWorkspaceDto))
      .resolves.toMatchObject({ enforceSso: true });
    expect(workspaceRepo.updateWorkspace).toHaveBeenCalledWith({ name: 'Renamed' }, workspaceId, expect.anything());
    expect(stored.enforceSso).toBe(false);
  });

  it('rejects enabling MFA in the community build without persisting changes', async () => {
    const { service, workspaceRepo } = buildService();

    await expect(
      service.update(workspaceId, { enforceMfa: true } as UpdateWorkspaceDto),
    ).rejects.toEqual(
      new ForbiddenException('MFA is not available in this build'),
    );
    expect(workspaceRepo.findById).not.toHaveBeenCalled();
    expect(workspaceRepo.updateWorkspace).not.toHaveBeenCalled();
  });
});

describe('WorkspaceService user offboarding', () => {
  it('deletes personal integration connections on deactivation', async () => {
    const { service, trx, integrationConnectionRepo } = buildService();

    await service.deactivateUser(authUser, userId, workspaceId);

    expect(integrationConnectionRepo.deleteUserConnections).toHaveBeenCalledWith(
      userId,
      trx,
    );
  });

  it('deletes personal integration connections on deletion', async () => {
    const { service, trx, integrationConnectionRepo, spaceMemberService } =
      buildService();

    await service.deleteUser(authUser, userId, workspaceId);
    expect(spaceMemberService.invalidateMemberCounts).toHaveBeenCalledWith(
      ['space'],
      ['group'],
    );

    expect(integrationConnectionRepo.deleteUserConnections).toHaveBeenCalledWith(
      userId,
      trx,
    );
  });
});
