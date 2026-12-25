import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CommunitySpacesService } from './community-spaces.service';

describe('CommunitySpacesService', () => {
  const workspace = {
    id: 'workspace',
    settings: { ai: { search: false }, other: true },
  } as any;
  const user = {
    id: 'user',
    workspaceId: 'workspace',
    role: 'member',
    name: '  Jane Doe',
    email: 'jane@example.test',
  } as any;
  const admin = { ...user, role: 'admin' };
  const space = {
    id: 'space',
    workspaceId: 'workspace',
    slug: 'my-space',
    name: 'My space',
  } as any;
  const second = { ...space, id: 'space2', slug: 'other', name: 'Other' };
  const template = {
    id: '00000000-0000-4000-8000-000000000001',
    workspaceId: 'workspace',
    spaceId: 'space',
    title: 'Template',
    markdown: '# Heading\n',
    content: null,
    textContent: null,
    creatorId: 'creator',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
  } as any;
  let repo: any,
    spaces: any,
    members: any,
    spaceMembers: any,
    spaceService: any;
  let workspaces: any,
    pageService: any,
    pages: any,
    access: any,
    favorites: any,
    ability: any,
    service: CommunitySpacesService;

  beforeEach(() => {
    repo = {
      personalSpaceTransaction: jest.fn((_w, _u, cb) => cb({})),
      listTemplates: jest.fn().mockResolvedValue([template]),
      getTemplate: jest.fn().mockResolvedValue(template),
      createTemplate: jest.fn().mockResolvedValue(template),
      updateTemplate: jest.fn().mockResolvedValue(template),
      deleteTemplate: jest.fn().mockResolvedValue(true),
    };
    spaces = {
      findPersonalSpace: jest.fn().mockResolvedValue(undefined),
      findTrashedPersonalSpace: jest.fn().mockResolvedValue(undefined),
      findById: jest.fn().mockResolvedValue(space),
    };
    members = {
      getUserSpaceRoles: jest
        .fn()
        .mockResolvedValue([{ userId: 'user', role: 'admin' }]),
      getUserRolesForSpaces: jest
        .fn()
        .mockImplementation((_user, ids) =>
          Promise.resolve(
            ids.map((spaceId: string) => ({ spaceId, role: 'writer' })),
          ),
        ),
    };
    spaceMembers = {
      getUserSpaces: jest.fn().mockResolvedValue({
        items: [space, second],
        meta: { nextCursor: null },
      }),
    };
    spaceService = {
      getSpaceInfo: jest.fn().mockResolvedValue(space),
      getHomePage: jest.fn().mockResolvedValue(null),
      createSpace: jest.fn().mockResolvedValue(space),
    };
    workspaces = {
      updateSpaceSettings: jest.fn().mockImplementation((_id, _key, value) =>
        Promise.resolve({
          ...workspace,
          settings: {
            ...workspace.settings,
            spaces: { allowPersonal: value },
          },
        }),
      ),
      updateTemplateSettings: jest.fn().mockImplementation((_id, _key, value) =>
        Promise.resolve({
          ...workspace,
          settings: {
            ...workspace.settings,
            templates: { allowMemberTemplates: value },
          },
        }),
      ),
    };
    pageService = {
      parseProsemirrorContent: jest.fn().mockResolvedValue({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Heading' }] },
        ],
      }),
      create: jest
        .fn()
        .mockResolvedValue({ id: 'page', slugId: 'slug', content: null }),
    };
    pages = {
      findById: jest.fn().mockResolvedValue({
        id: 'parent',
        workspaceId: 'workspace',
        spaceId: 'space',
      }),
    };
    access = {
      validateCanEdit: jest.fn(),
      validateCanCreate: jest.fn(),
      validateCanViewWithPermissions: jest
        .fn()
        .mockResolvedValue({ canEdit: true, hasRestriction: false }),
    };
    favorites = { addFavorite: jest.fn() };
    ability = {
      createForUser: jest
        .fn()
        .mockResolvedValue({ cannot: () => false, rules: [] }),
    };
    service = new CommunitySpacesService(
      repo,
      spaces,
      members,
      spaceMembers,
      spaceService,
      workspaces,
      pageService,
      pages,
      access,
      favorites,
      ability,
    );
  });

  it('uses gateway defaults and only updates one native non-AI setting', async () => {
    expect(service.options(workspace, user)).toEqual({
      personal: true,
      templates: true,
      canManage: false,
    });
    expect(
      service.options(
        {
          ...workspace,
          settings: {
            spaces: { allowPersonal: false },
            templates: { allowMemberTemplates: true },
          },
        },
        admin,
      ),
    ).toEqual({ personal: false, templates: true, canManage: true });
    await expect(
      service.setOption(workspace, user, { personal: false }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.setOption(workspace, admin, { search: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setOption(workspace, admin, { personal: false, templates: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setOption(workspace, admin, { personal: 'false' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.setOption(workspace, admin, { personal: false }),
    ).resolves.toEqual({ personal: false, templates: true, canManage: true });
    expect(workspaces.updateSpaceSettings).toHaveBeenCalledWith(
      'workspace',
      'allowPersonal',
      false,
    );
    await expect(
      service.setOption(workspace, admin, { templates: false }),
    ).resolves.toEqual({ personal: true, templates: false, canManage: true });
    expect(workspaces.updateTemplateSettings).toHaveBeenCalledWith(
      'workspace',
      'allowMemberTemplates',
      false,
    );
    expect(workspace.settings.ai.search).toBe(false);
  });

  it('lets an ordinary member provision a private personal space and idempotently reuses it', async () => {
    await expect(service.personal(workspace, user)).resolves.toEqual({
      space: null,
      suggestedName: "Jane's space",
      enabled: true,
    });
    const result = await service.createPersonal(workspace, user, {
      name: ' My space ',
    });
    expect(result.space.membership).toEqual({
      userId: 'user',
      role: 'admin',
      permissions: [],
    });
    expect(repo.personalSpaceTransaction).toHaveBeenCalledWith(
      'workspace',
      'user',
      expect.any(Function),
    );
    expect(spaceService.createSpace).toHaveBeenCalledWith(
      user,
      'workspace',
      { name: 'My space', slug: 'myspace-user', description: '' },
      {},
      { isPersonal: true },
    );
    expect(favorites.addFavorite).toHaveBeenCalledWith('user', 'workspace', {
      type: 'space',
      spaceId: 'space',
    });
    spaces.findPersonalSpace.mockResolvedValue(space);
    spaceService.createSpace.mockClear();
    await expect(
      service.createPersonal(workspace, user, { name: 'New name' }),
    ).resolves.toMatchObject({ space: { id: 'space' } });
    expect(spaceService.createSpace).not.toHaveBeenCalled();
  });

  it('rejects disabled personal creation, cross-workspace users, trash and revoked access', async () => {
    await expect(
      service.createPersonal(
        { ...workspace, settings: { spaces: { allowPersonal: false } } },
        user,
        { name: 'Name' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.personal({ ...workspace, id: 'other' }, user),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createPersonal(workspace, user, { name: 'x' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    spaces.findTrashedPersonalSpace.mockResolvedValue(space);
    await expect(service.personal(workspace, user)).rejects.toThrow(
      'Your personal space is unavailable',
    );
    spaces.findTrashedPersonalSpace.mockResolvedValue(undefined);
    spaces.findPersonalSpace.mockResolvedValue(space);
    members.getUserSpaceRoles.mockResolvedValue([]);
    await expect(service.personal(workspace, user)).rejects.toThrow(
      'Your personal space is unavailable',
    );
  });

  it('only lists accessible scoped spaces and templates and annotates writer editing', async () => {
    spaceMembers.getUserSpaces
      .mockResolvedValueOnce({
        items: [space, { ...second, workspaceId: 'foreign' }],
        meta: { nextCursor: 'next' },
      })
      .mockResolvedValueOnce({ items: [second], meta: { nextCursor: null } });
    const result = await service.listTemplates(workspace, user);
    expect(result.spaces.map((entry) => entry.id)).toEqual(['space', 'space2']);
    expect(repo.listTemplates).toHaveBeenCalledWith('workspace', [
      'space',
      'space2',
    ]);
    expect(result.items[0]).toMatchObject({
      id: template.id,
      content: '# Heading\n',
      created_by: 'creator',
      canEdit: true,
    });
    expect(result.items[0]).not.toHaveProperty('creatorId');
    expect(result.spaces[0].membership).toEqual({
      userId: 'user',
      role: 'writer',
    });
    const disabled = await service.listTemplates(
      {
        ...workspace,
        settings: { templates: { allowMemberTemplates: false } },
      },
      user,
    );
    expect(disabled.items[0].canEdit).toBe(false);
  });

  it('enforces template access, write settings, immutable space and gateway response shape', async () => {
    await expect(
      service.getTemplate(workspace, user, 'not-uuid'),
    ).rejects.toBeInstanceOf(NotFoundException);
    members.getUserSpaceRoles.mockResolvedValue([]);
    await expect(
      service.getTemplate(workspace, user, template.id),
    ).rejects.toThrow('Template not found');
    members.getUserSpaceRoles.mockResolvedValue([{ role: 'reader' }]);
    await expect(
      service.getTemplate(workspace, user, template.id),
    ).resolves.toMatchObject({ canEdit: false });
    await expect(
      service.updateTemplate(workspace, user, template.id, { title: 'No' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    members.getUserSpaceRoles.mockResolvedValue([{ role: 'writer' }]);
    const disabled = {
      ...workspace,
      settings: { templates: { allowMemberTemplates: false } },
    };
    await expect(
      service.createTemplate(disabled, user, {
        spaceId: 'space',
        title: 'Title',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.deleteTemplate(disabled, user, template.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
    members.getUserSpaceRoles.mockResolvedValue([{ role: 'admin' }]);
    await expect(
      service.updateTemplate(disabled, user, template.id, {
        spaceId: 'different',
        title: 'Name',
      }),
    ).rejects.toThrow('A template cannot be moved');
    await expect(
      service.createTemplate(disabled, user, {
        spaceId: 'space',
        title: 'x'.repeat(201),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createTemplate(disabled, user, {
        spaceId: 'space',
        title: 'Name',
        content: 'x'.repeat(500001),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const created = await service.createTemplate(disabled, user, {
      spaceId: 'space',
      title: ' Name ',
      content: '# Heading\n',
    });
    expect(created).toEqual({
      id: template.id,
      workspace_id: 'workspace',
      space_id: 'space',
      title: 'Template',
      content: '# Heading\n',
      created_by: 'creator',
      created: 1767225600,
      updated: 1767312000,
    });
    expect(repo.createTemplate).toHaveBeenCalledWith(
      'workspace',
      'space',
      'user',
      expect.objectContaining({
        title: 'Name',
        markdown: '# Heading\n',
        content: expect.any(Object),
        ydoc: expect.any(Buffer),
      }),
    );
    await service.updateTemplate(disabled, user, template.id, {
      title: 'Renamed',
    });
    expect(repo.updateTemplate).toHaveBeenCalledWith(
      'workspace',
      template.id,
      'user',
      { title: 'Renamed' },
    );
    await expect(
      service.deleteTemplate(disabled, user, template.id),
    ).resolves.toEqual({ deleted: true });
  });

  it('uses native page creation and checks both space and parent access even when member templates are disabled', async () => {
    members.getUserSpaceRoles.mockResolvedValue([{ role: 'writer' }]);
    const disabled = {
      ...workspace,
      settings: { templates: { allowMemberTemplates: false } },
    };
    await expect(
      service.useTemplate(disabled, user, template.id, {}),
    ).resolves.toMatchObject({
      page: {
        slugId: 'slug',
        permissions: { canEdit: true, hasRestriction: false },
      },
      space: { id: 'space' },
    });
    expect(access.validateCanCreate).toHaveBeenCalledWith('space', user);
    expect(pageService.create).toHaveBeenCalledWith('user', 'workspace', {
      spaceId: 'space',
      title: 'Template',
      content: '# Heading\n',
      format: 'markdown',
    });
    await service.useTemplate(disabled, user, template.id, {
      title: 'Override',
      parentPageId: 'parent',
    });
    expect(access.validateCanEdit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'parent' }),
      user,
    );
    expect(pageService.create).toHaveBeenLastCalledWith(
      'user',
      'workspace',
      expect.objectContaining({ title: 'Override', parentPageId: 'parent' }),
    );
    pages.findById.mockResolvedValue({
      id: 'parent',
      workspaceId: 'foreign',
      spaceId: 'space',
    });
    await expect(
      service.useTemplate(disabled, user, template.id, {
        parentPageId: 'parent',
      }),
    ).rejects.toThrow('Parent page not found');
    members.getUserSpaceRoles.mockResolvedValue([{ role: 'reader' }]);
    await expect(
      service.useTemplate(disabled, user, template.id, {}),
    ).rejects.toThrow('You need edit access');
  });
});
