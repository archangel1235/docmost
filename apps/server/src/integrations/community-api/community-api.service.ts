import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { SpaceRepo } from '@docmost/db/repos/space/space.repo';
import { SpaceMemberRepo } from '@docmost/db/repos/space/space-member.repo';
import { findHighestUserSpaceRole } from '@docmost/db/repos/space/utils';
import { Page, User, Workspace } from '@docmost/db/types/entity.types';
import { PaginationOptions } from '@docmost/db/pagination/pagination-options';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { PageService } from '../../core/page/services/page.service';
import { SpaceMemberService } from '../../core/space/services/space-member.service';
import { SearchService } from '../../core/search/search.service';
import { SearchDTO } from '../../core/search/dto/search.dto';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from '../../core/casl/interfaces/space-ability.type';
import { jsonToMarkdown } from '../../collaboration/collaboration.util';
import { CommunityPrincipal } from './community-api.keys';

@Injectable()
export class CommunityApiService {
  constructor(
    private readonly pages: PageRepo,
    private readonly pageService: PageService,
    private readonly access: PageAccessService,
    private readonly spaces: SpaceRepo,
    private readonly members: SpaceMemberRepo,
    private readonly memberService: SpaceMemberService,
    private readonly spaceAbility: SpaceAbilityFactory,
    private readonly searchService: SearchService,
  ) {}

  require(principal: CommunityPrincipal, scope: 'read' | 'write') {
    if (!principal.scopes.includes(scope)) {
      throw new ForbiddenException(`This key needs ${scope} scope`);
    }
  }

  async listSpaces(principal: CommunityPrincipal) {
    this.require(principal, 'read');
    const { user } = principal;
    const pagination = new PaginationOptions();
    const result = await this.memberService.getUserSpaces(user.id, pagination);
    if (result.items.length) {
      const roles = await this.members.getUserRolesForSpaces(
        user.id,
        result.items.map((space) => space.id),
      );
      const bySpace = new Map<string, string[]>();
      for (const row of roles) {
        const existing = bySpace.get(row.spaceId) || [];
        existing.push(row.role);
        bySpace.set(row.spaceId, existing);
      }
      result.items = result.items.map((space) => {
        const spaceRoles = bySpace.get(space.id);
        const role = spaceRoles
          ? findHighestUserSpaceRole(
              spaceRoles.map((r) => ({ userId: user.id, role: r })),
            )
          : undefined;
        return { ...space, membership: { userId: user.id, role } } as any;
      });
    }
    return result;
  }

  async search(principal: CommunityPrincipal, query: Record<string, unknown>) {
    this.require(principal, 'read');
    const dto = this.searchFields(query);
    if (dto.spaceId) {
      await this.space(dto.spaceId, principal.workspace);
      const ability = await this.spaceAbility.createForUser(
        principal.user,
        dto.spaceId,
      );
      if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Page)) {
        throw new ForbiddenException();
      }
    }
    return this.searchService.searchPage(dto, {
      userId: principal.user.id,
      workspaceId: principal.workspace.id,
    });
  }

  async getPage(principal: CommunityPrincipal, id: string) {
    this.require(principal, 'read');
    const page = await this.page(id, principal.workspace, true);
    const permissions = await this.access.validateCanViewWithPermissions(
      page,
      principal.user,
    );
    return this.markdown(page, permissions);
  }

  async createPage(principal: CommunityPrincipal, body: unknown) {
    this.require(principal, 'write');
    const fields = this.fields(
      body,
      ['spaceId', 'title', 'content', 'parentPageId'],
      ['spaceId', 'title'],
    );
    await this.space(fields.spaceId as string, principal.workspace);
    if (fields.parentPageId) {
      const parent = await this.page(
        fields.parentPageId as string,
        principal.workspace,
      );
      if (parent.deletedAt || parent.spaceId !== fields.spaceId) {
        throw new NotFoundException('Parent page not found');
      }
      await this.access.validateCanEdit(parent, principal.user);
    } else {
      await this.access.validateCanCreate(
        fields.spaceId as string,
        principal.user,
      );
    }
    const page = await this.pageService.create(
      principal.user.id,
      principal.workspace.id,
      { ...fields, spaceId: fields.spaceId as string, format: 'markdown' },
    );
    const permissions = await this.access.validateCanViewWithPermissions(
      page,
      principal.user,
    );
    return this.markdown(page, permissions);
  }

  async updatePage(principal: CommunityPrincipal, id: string, body: unknown) {
    this.require(principal, 'write');
    const fields = this.fields(body, ['title', 'content'], []);
    if (Object.keys(fields).length === 0) {
      throw new BadRequestException('Supply title or content');
    }
    const page = await this.page(id, principal.workspace);
    if (page.deletedAt) throw new NotFoundException('Page not found');
    const { hasRestriction } = await this.access.validateCanEdit(
      page,
      principal.user,
    );
    const updated = await this.pageService.update(
      page,
      {
        ...fields,
        pageId: page.id,
        format: 'markdown',
        ...(fields.content !== undefined ? { operation: 'replace' } : {}),
      },
      principal.user,
    );
    if (fields.content === '') {
      // The native update method skips falsy content; explicitly route an empty
      // replacement through its collaboration-aware content service.
      await this.pageService.updatePageContent(
        page.id,
        '',
        'replace',
        'markdown',
        principal.user,
      );
      return this.markdown(
        await this.page(page.id, principal.workspace, true),
        {
          canEdit: true,
          hasRestriction,
        },
      );
    }
    return this.markdown(updated, { canEdit: true, hasRestriction });
  }

  private async page(id: string, workspace: Workspace, content = false) {
    if (!id) throw new NotFoundException('Page not found');
    const page = await this.pages.findById(
      id,
      content
        ? {
            includeSpace: true,
            includeContent: true,
            includeCreator: true,
            includeLastUpdatedBy: true,
            includeContributors: true,
            includeDeletedBy: true,
          }
        : undefined,
    );
    if (!page || page.workspaceId !== workspace.id) {
      throw new NotFoundException('Page not found');
    }
    return page;
  }

  private async space(id: string, workspace: Workspace) {
    if (!id) throw new NotFoundException('Space not found');
    const space = await this.spaces.findById(id, workspace.id);
    if (!space) throw new NotFoundException('Space not found');
    return space;
  }

  private markdown(
    page: Page,
    permissions: { canEdit: boolean; hasRestriction: boolean },
  ) {
    return {
      ...page,
      ...(page.content ? { content: jsonToMarkdown(page.content) } : {}),
      permissions,
    };
  }

  fields(
    body: unknown,
    allowed: string[],
    required: string[],
  ): Record<string, string | number> {
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      Object.keys(body).some((key) => !allowed.includes(key)) ||
      required.some((key) => !(key in body))
    ) {
      throw new BadRequestException('Missing or invalid fields');
    }
    const data = body as Record<string, unknown>;
    if (
      Object.values(data).some(
        (value) =>
          !['string', 'number'].includes(typeof value) ||
          (typeof value === 'number' && !Number.isInteger(value)),
      )
    ) {
      throw new BadRequestException('Fields must be strings or integers');
    }
    if (
      required.some(
        (key) => typeof data[key] !== 'string' || !(data[key] as string).trim(),
      )
    ) {
      throw new BadRequestException(
        'Required fields must be non-empty strings',
      );
    }
    if (
      'limit' in data &&
      (typeof data.limit !== 'number' || data.limit < 1 || data.limit > 100)
    ) {
      throw new BadRequestException('limit must be between 1 and 100');
    }
    if (
      Object.entries(data).some(
        ([key, value]) => key !== 'limit' && typeof value !== 'string',
      )
    ) {
      throw new BadRequestException('Fields other than limit must be strings');
    }
    return { ...data } as Record<string, string | number>;
  }

  private searchFields(query: Record<string, unknown>): SearchDTO {
    const dto: SearchDTO = { spaceId: undefined };
    if (query.query !== undefined) {
      if (typeof query.query !== 'string')
        throw new BadRequestException('query must be a string');
      if (query.query.length > 200)
        throw new BadRequestException('query must be at most 200 characters');
      dto.query = query.query;
    }
    if (query.spaceId !== undefined) {
      if (typeof query.spaceId !== 'string')
        throw new BadRequestException('spaceId must be a string');
      dto.spaceId = query.spaceId;
    }
    if (query.limit !== undefined) {
      const value =
        typeof query.limit === 'string' && /^-?\d+$/.test(query.limit)
          ? Number(query.limit)
          : query.limit;
      if (
        typeof value !== 'number' ||
        !Number.isInteger(value) ||
        value < 1 ||
        value > 100
      ) {
        throw new BadRequestException('limit must be between 1 and 100');
      }
      dto.limit = value;
    }
    for (const name of ['titleOnly', 'includeArchived'] as const) {
      if (query[name] === undefined) continue;
      const value = query[name];
      if (value !== 'true' && value !== 'false' && typeof value !== 'boolean') {
        throw new BadRequestException(`${name} must be true or false`);
      }
      dto[name] = value === true || value === 'true';
    }
    return dto;
  }
}
