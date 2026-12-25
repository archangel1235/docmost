import { NativeAiHistory } from './native-ai.history';

describe('NativeAiHistory', () => {
  it('scopes history and deletes to the caller and document', async () => {
    const query: any = {};
    for (const method of ['where', 'select', 'orderBy', 'limit'])
      query[method] = jest.fn().mockReturnValue(query);
    query.execute = jest
      .fn()
      .mockResolvedValue([{ role: 'user', content: 'one' }]);
    const db = {
      selectFrom: jest.fn().mockReturnValue(query),
      deleteFrom: jest.fn().mockReturnValue(query),
    };
    const history = new NativeAiHistory(db as any);
    expect(await history.get('w1', 'u1', 'p1')).toEqual([
      { role: 'user', content: 'one' },
    ]);
    expect(query.where.mock.calls).toEqual([
      ['workspaceId', '=', 'w1'],
      ['userId', '=', 'u1'],
      ['pageId', '=', 'p1'],
    ]);
    query.where.mockClear();
    await history.clear('w1', 'u1');
    expect(query.where.mock.calls).toEqual([
      ['workspaceId', '=', 'w1'],
      ['userId', '=', 'u1'],
      ['pageId', 'is', null],
    ]);
  });
});
