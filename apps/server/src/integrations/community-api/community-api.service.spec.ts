import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CommunityApiService } from './community-api.service';
import { CommunityApiMcp } from './community-api.mcp';

describe('Community API resource and MCP contracts', () => {
  const principal = {
    user: { id: 'owner' },
    workspace: { id: 'workspace' },
    scopes: ['read', 'write'],
  } as any;
  const page = {
    id: 'page',
    workspaceId: 'workspace',
    spaceId: 'space',
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
      ],
    },
  };
  let pages: any,
    pageService: any,
    access: any,
    spaces: any,
    members: any,
    memberService: any,
    ability: any,
    search: any,
    api: CommunityApiService,
    mcp: CommunityApiMcp;

  beforeEach(() => {
    pages = { findById: jest.fn().mockResolvedValue(page) };
    pageService = {
      create: jest.fn().mockResolvedValue(page),
      update: jest.fn().mockResolvedValue(page),
      updatePageContent: jest.fn(),
    };
    access = {
      validateCanCreate: jest.fn(),
      validateCanEdit: jest.fn().mockResolvedValue({ hasRestriction: true }),
      validateCanViewWithPermissions: jest
        .fn()
        .mockResolvedValue({ canEdit: true, hasRestriction: true }),
    };
    spaces = { findById: jest.fn().mockResolvedValue({ id: 'space' }) };
    members = {
      getUserRolesForSpaces: jest
        .fn()
        .mockResolvedValue([{ spaceId: 'space', role: 'admin' }]),
    };
    memberService = {
      getUserSpaces: jest
        .fn()
        .mockResolvedValue({
          items: [{ id: 'space', name: 'Space' }],
          meta: {},
        }),
    };
    ability = {
      createForUser: jest.fn().mockResolvedValue({ cannot: () => false }),
    };
    search = { searchPage: jest.fn().mockResolvedValue({ items: [] }) };
    api = new CommunityApiService(
      pages,
      pageService,
      access,
      spaces,
      members,
      memberService,
      ability,
      search,
    );
    mcp = new CommunityApiMcp(api);
  });

  it('lists only native memberships and passes native search ACL and options', async () => {
    expect(await api.listSpaces(principal)).toEqual({
      items: [
        {
          id: 'space',
          name: 'Space',
          membership: { userId: 'owner', role: 'admin' },
        },
      ],
      meta: {},
    });
    expect(memberService.getUserSpaces).toHaveBeenCalledWith(
      'owner',
      expect.objectContaining({ limit: 20 }),
    );
    expect(
      await api.search(principal, {
        query: 'hello',
        spaceId: 'space',
        limit: '10',
        titleOnly: 'true',
        includeArchived: 'false',
      }),
    ).toEqual({ items: [] });
    expect(search.searchPage).toHaveBeenCalledWith(
      {
        query: 'hello',
        spaceId: 'space',
        limit: 10,
        titleOnly: true,
        includeArchived: false,
      },
      { userId: 'owner', workspaceId: 'workspace' },
    );
    ability.createForUser.mockResolvedValue({ cannot: () => true });
    await expect(
      api.search(principal, { spaceId: 'space' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      api.search(principal, { titleOnly: 'yes' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('checks current page/space permissions and prevents cross-workspace page access', async () => {
    expect(await api.getPage(principal, 'page')).toEqual({
      ...page,
      content: 'Hello',
      permissions: { canEdit: true, hasRestriction: true },
    });
    expect(access.validateCanViewWithPermissions).toHaveBeenCalledWith(
      page,
      principal.user,
    );
    pages.findById.mockResolvedValue({ ...page, workspaceId: 'another' });
    await expect(api.getPage(principal, 'page')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(access.validateCanViewWithPermissions).toHaveBeenCalledTimes(1);
    pages.findById.mockResolvedValue(page);
    access.validateCanEdit.mockRejectedValue(new ForbiddenException());
    await expect(
      api.updatePage(principal, 'page', { title: 'new' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(pageService.update).not.toHaveBeenCalled();
  });

  it('validates parent and root creation and uses native page services for updates', async () => {
    await api.createPage(principal, {
      spaceId: 'space',
      title: 'Title',
      content: '# Hello',
    });
    expect(access.validateCanCreate).toHaveBeenCalledWith(
      'space',
      principal.user,
    );
    expect(pageService.create).toHaveBeenCalledWith('owner', 'workspace', {
      spaceId: 'space',
      title: 'Title',
      content: '# Hello',
      format: 'markdown',
    });
    await expect(
      api.createPage(principal, {
        spaceId: 'wrong',
        title: 'Title',
        parentPageId: 'page',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(access.validateCanEdit).not.toHaveBeenCalled();
    await api.createPage(principal, {
      spaceId: 'space',
      title: 'Title',
      parentPageId: 'page',
    });
    expect(access.validateCanEdit).toHaveBeenCalledWith(page, principal.user);
    await api.updatePage(principal, 'page', { content: '# New' });
    expect(pageService.update).toHaveBeenCalledWith(
      page,
      {
        pageId: 'page',
        content: '# New',
        format: 'markdown',
        operation: 'replace',
      },
      principal.user,
    );
    await expect(api.updatePage(principal, 'page', {})).rejects.toThrow(
      'Supply title or content',
    );
    await api.updatePage(principal, 'page', { content: '' });
    expect(pageService.updatePageContent).toHaveBeenCalledWith(
      'page',
      '',
      'replace',
      'markdown',
      principal.user,
    );
  });

  it('matches MCP initialization, tool scopes and JSON-RPC result/error envelopes', async () => {
    expect(
      await mcp.handle(principal, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'docmost-gateway', version: '1.0.0' },
      },
    });
    expect(
      await mcp.handle(principal, {
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      }),
    ).toBeUndefined();
    const read = { ...principal, scopes: ['read'] };
    const list = (await mcp.handle(read, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    })) as any;
    expect(list.result.tools.map((tool) => tool.name)).toEqual([
      'list_spaces',
      'search_pages',
      'get_page',
    ]);
    expect(
      await mcp.handle(read, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'update_page', arguments: {} },
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 3,
      error: { code: -32601, message: 'Unknown tool or insufficient scope' },
    });
    expect(
      await mcp.handle(principal, {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_page', arguments: { pageId: 'page' } },
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 4,
      result: {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              ...page,
              content: 'Hello',
              permissions: { canEdit: true, hasRestriction: true },
            }),
          },
        ],
      },
    });
    expect(
      await mcp.handle(principal, {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_page', arguments: {} },
      }),
    ).toEqual({
      jsonrpc: '2.0',
      id: 5,
      result: {
        content: [{ type: 'text', text: 'Missing or invalid fields' }],
        isError: true,
      },
    });
    const write = { ...principal, scopes: ['write'] };
    const writeTools = (await mcp.handle(write, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/list',
    })) as any;
    expect(writeTools.result.tools.map((tool) => tool.name)).toEqual([
      'create_page',
      'update_page',
    ]);
  });
});
