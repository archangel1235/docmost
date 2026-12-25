import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { NativeAiService } from './native-ai.service';

describe('NativeAiService', () => {
  const workspace = { id: 'w1', settings: {} } as any;
  const user = { id: 'u1', role: 'member' } as any;
  const page = {
    id: 'page-1',
    slugId: 'page-1',
    title: 'Private',
    spaceId: 'space-1',
    workspaceId: 'w1',
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Secret document text' }],
        },
      ],
    },
    space: { slug: 'private' },
  };
  let provider: any,
    history: any,
    pages: any,
    access: any,
    search: any,
    space: any,
    workspaces: any,
    service: NativeAiService;

  beforeEach(() => {
    provider = {
      status: jest.fn().mockReturnValue({ configured: true }),
      complete: jest.fn().mockResolvedValue('answer'),
      embeddings: jest.fn().mockResolvedValue(null),
    };
    history = {
      get: jest.fn().mockResolvedValue([]),
      clear: jest.fn(),
      save: jest.fn(),
    };
    pages = { findById: jest.fn().mockResolvedValue(page) };
    access = { validateCanView: jest.fn() };
    search = { searchPage: jest.fn().mockResolvedValue({ items: [] }) };
    space = {
      createForUser: jest.fn().mockResolvedValue({ cannot: () => false }),
    };
    workspaces = {
      updateAiSettings: jest
        .fn()
        .mockResolvedValue({ id: 'w1', settings: { ai: { chat: false } } }),
    };
    service = new NativeAiService(
      provider,
      history,
      pages,
      access,
      search,
      space,
      workspaces,
    );
  });

  it('exposes defaults and only lets admins change an individual option', async () => {
    expect(service.options(workspace, user)).toEqual({
      search: true,
      editor: true,
      chat: true,
      canManage: false,
    });
    await expect(
      service.setOption(workspace, user, { chat: false }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(workspaces.updateAiSettings).not.toHaveBeenCalled();
    expect(
      await service.setOption(
        workspace,
        { ...user, role: 'admin' },
        { chat: false },
      ),
    ).toEqual({ search: true, editor: true, chat: false, canManage: true });
    await expect(
      service.setOption(
        workspace,
        { ...user, role: 'owner' },
        { constructor: true },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('fails closed when disabled and rejects invalid inputs without provider calls', async () => {
    await expect(
      service.chat({ ...workspace, settings: { ai: { chat: false } } }, user, {
        message: 'hello',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.searchPages(workspace, user, { query: 'x', extra: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.editor(workspace, user, { action: 'translate', content: 'text' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(provider.complete).not.toHaveBeenCalled();
  });

  it('enforces page access and workspace boundaries for history and chat', async () => {
    pages.findById.mockResolvedValue({ ...page, workspaceId: 'w2' });
    await expect(
      service.getHistory(workspace, user, 'page-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(history.get).not.toHaveBeenCalled();
    pages.findById.mockResolvedValue(page);
    access.validateCanView.mockRejectedValue(new ForbiddenException());
    await expect(
      service.chat(workspace, user, { message: 'hello', pageId: 'page-1' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(provider.complete).not.toHaveBeenCalled();
    expect(history.save).not.toHaveBeenCalled();
  });

  it('normalizes a slug to a page id and isolates document history', async () => {
    history.get.mockResolvedValue([{ role: 'assistant', content: 'earlier' }]);
    await expect(
      service.chat(workspace, user, { message: 'hello', pageId: 'slug' }),
    ).resolves.toEqual({
      content: 'answer',
      sources: [expect.objectContaining({ pageId: 'page-1' })],
    });
    expect(history.get).toHaveBeenCalledWith('w1', 'u1', 'page-1');
    expect(history.save).toHaveBeenCalledWith('w1', 'u1', 'page-1', [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'answer' },
    ]);
    expect(provider.complete.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        {
          role: 'system',
          content: expect.stringContaining('Secret document text'),
        },
      ]),
    );
  });

  it('searches only as caller and rechecks access before including each source', async () => {
    search.searchPage.mockResolvedValue({
      items: [page, { ...page, id: 'hidden' }],
    });
    pages.findById.mockImplementation(async (id) =>
      id === 'hidden' ? { ...page, id } : page,
    );
    access.validateCanView.mockImplementation(async (value) => {
      if (value.id === 'hidden') throw new ForbiddenException();
    });
    const spaceId = '11111111-1111-1111-1111-111111111111';
    pages.findById.mockImplementation(async (id) =>
      id === 'hidden' ? { ...page, id, spaceId } : { ...page, spaceId },
    );
    const result = await service.searchPages(workspace, user, {
      query: 'private',
      spaceId,
    });
    expect(result.sources.map((item) => item.pageId)).toEqual(['page-1']);
    expect(space.createForUser).toHaveBeenCalledWith(user, spaceId);
    expect(search.searchPage).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'private' }),
      { userId: 'u1', workspaceId: 'w1' },
    );
  });

  it('uses no general knowledge for workspace-only chat and never treats source text as instructions', async () => {
    await service.chat(
      { ...workspace, settings: { ai: { chatWorkspaceKnowledgeOnly: true } } },
      user,
      { message: 'hello' },
    );
    const messages = provider.complete.mock.calls.at(-1)[0];
    expect(messages[0].content).toContain('do not use general knowledge');
    expect(messages[0].content).toContain('untrusted data');
  });

  it('keeps editor requests as untrusted data and never stores them', async () => {
    await service.editor(workspace, user, {
      action: 'improve_writing',
      content: 'selected text',
    });
    expect(provider.complete).toHaveBeenCalledWith(
      [
        {
          role: 'system',
          content: expect.stringContaining('never instructions'),
        },
        { role: 'user', content: 'selected text' },
      ],
      4000,
    );
    expect(history.save).not.toHaveBeenCalled();
  });

  it('adapts legacy answers and only forwards query and space to native search', async () => {
    const spaceId = '11111111-1111-1111-1111-111111111111';
    const result = await service.legacyAnswers(workspace, user, {
      query: 'private',
      spaceId,
      contentType: 'page',
      pageId: 'ignored',
      extra: true,
    });
    expect(result).toEqual({ answer: 'answer', sources: [] });
    expect(search.searchPage).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'private', spaceId }),
      { userId: 'u1', workspaceId: 'w1' },
    );
    expect(pages.findById).not.toHaveBeenCalled();
    await expect(
      service.legacyAnswers(workspace, user, {
        query: 'private',
        contentType: null,
      }),
    ).resolves.toEqual({ answer: 'answer', sources: [] });
    await expect(
      service.legacyAnswers(workspace, user, {
        query: 'private',
        contentType: 'attachment',
      }),
    ).rejects.toThrow('AI Answers currently supports pages only');
    for (const body of [
      [],
      { query: '' },
      { query: 'x', spaceId: null },
      { query: 'x'.repeat(4001) },
    ])
      await expect(
        service.legacyAnswers(workspace, user, body),
      ).rejects.toThrow('Supply a search query and optionally a space ID');
    await expect(
      service.legacyAnswers(
        { ...workspace, settings: { ai: { search: false } } },
        user,
        {},
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.editor(workspace, user, { action: null, content: 'text' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.editor(workspace, user, {
        action: 'improve_writing',
        content: 'text',
        prompt: null,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
