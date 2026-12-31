import { HttpException, Injectable } from '@nestjs/common';
import { CommunityPrincipal } from './community-api.keys';
import { CommunityApiService } from './community-api.service';

const tools = [
  {
    name: 'list_spaces',
    description: 'List spaces available to the authenticated Docmost user.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'search_pages',
    description: 'Search Docmost pages by title or content.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        spaceId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_page',
    description: 'Read a Docmost page as Markdown.',
    inputSchema: {
      type: 'object',
      properties: { pageId: { type: 'string' } },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_page',
    description: 'Create a Markdown page in a space.',
    inputSchema: {
      type: 'object',
      properties: {
        spaceId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        parentPageId: { type: 'string' },
      },
      required: ['spaceId', 'title'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_page',
    description: 'Update a page title or replace its Markdown content.',
    inputSchema: {
      type: 'object',
      properties: {
        pageId: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['pageId'],
      additionalProperties: false,
    },
  },
];

const writeTools = new Set(['create_page', 'update_page']);

@Injectable()
export class CommunityApiMcp {
  constructor(private readonly api: CommunityApiService) {}

  async handle(principal: CommunityPrincipal, message: unknown) {
    if (
      !message ||
      typeof message !== 'object' ||
      Array.isArray(message) ||
      (message as { jsonrpc?: unknown }).jsonrpc !== '2.0'
    ) {
      throw new Error('Invalid JSON-RPC request');
    }
    const request = message as {
      id?: string | number | null;
      method?: unknown;
      params?: unknown;
    };
    if (request.id === undefined || request.id === null) return undefined;
    const id = request.id;
    const params =
      request.params &&
      typeof request.params === 'object' &&
      !Array.isArray(request.params)
        ? (request.params as Record<string, unknown>)
        : {};
    switch (request.method) {
      case 'initialize':
        return this.rpc(id, {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'docmost-gateway', version: '1.0.0' },
        });
      case 'ping':
        return this.rpc(id, {});
      case 'tools/list':
        return this.rpc(id, {
          tools: tools.filter((tool) =>
            principal.scopes.includes(
              writeTools.has(tool.name) ? 'write' : 'read',
            ),
          ),
        });
      case 'tools/call': {
        const name = params.name;
        const tool = tools.find((item) => item.name === name);
        if (
          !tool ||
          !principal.scopes.includes(
            writeTools.has(tool.name) ? 'write' : 'read',
          )
        ) {
          return this.rpc(id, undefined, {
            code: -32601,
            message: 'Unknown tool or insufficient scope',
          });
        }
        try {
          const data = await this.call(
            tool.name,
            params.arguments || {},
            principal,
          );
          return this.rpc(id, {
            content: [{ type: 'text', text: JSON.stringify(data) }],
          });
        } catch (error) {
          const text =
            error instanceof HttpException
              ? this.message(error)
              : error instanceof Error
                ? error.message
                : 'Docmost request failed';
          return this.rpc(id, {
            content: [{ type: 'text', text }],
            isError: true,
          });
        }
      }
      default:
        return this.rpc(id, undefined, {
          code: -32601,
          message: 'Method not found',
        });
    }
  }

  private async call(
    name: string,
    args: unknown,
    principal: CommunityPrincipal,
  ) {
    if (name === 'list_spaces') {
      return this.api.listSpaces(principal);
    }
    if (name === 'search_pages') {
      return this.api.search(
        principal,
        this.api.fields(args, ['query', 'spaceId', 'limit'], ['query']),
      );
    }
    if (name === 'get_page') {
      const fields = this.api.fields(args, ['pageId'], ['pageId']);
      return this.api.getPage(principal, fields.pageId as string);
    }
    if (name === 'create_page') return this.api.createPage(principal, args);
    if (name === 'update_page') {
      const fields = this.api.fields(
        args,
        ['pageId', 'title', 'content'],
        ['pageId'],
      );
      const { pageId, ...body } = fields;
      return this.api.updatePage(principal, pageId as string, body);
    }
    throw new Error('Unknown tool');
  }

  private message(error: HttpException) {
    const response = error.getResponse();
    return typeof response === 'string'
      ? response
      : (response as { message?: string | string[] }).message?.toString() ||
          error.message;
  }

  private rpc(
    id: string | number,
    result?: unknown,
    error?: { code: number; message: string },
  ) {
    return { jsonrpc: '2.0', id, ...(error ? { error } : { result }) };
  }
}
