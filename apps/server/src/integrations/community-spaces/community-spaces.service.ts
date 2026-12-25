import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SpaceRepo } from '@docmost/db/repos/space/space.repo';
import { SpaceMemberRepo } from '@docmost/db/repos/space/space-member.repo';
import { findHighestUserSpaceRole } from '@docmost/db/repos/space/utils';
import { WorkspaceRepo } from '@docmost/db/repos/workspace/workspace.repo';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { FavoriteType } from '@docmost/db/repos/favorite/favorite.repo';
import { Space, User, Workspace } from '@docmost/db/types/entity.types';
import { SpaceService } from '../../core/space/services/space.service';
import { SpaceMemberService } from '../../core/space/services/space-member.service';
import { PageService } from '../../core/page/services/page.service';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { FavoriteService } from '../../core/favorite/services/favorite.service';
import SpaceAbilityFactory from '../../core/casl/abilities/space-ability.factory';
import {
  SpaceCaslAction,
  SpaceCaslSubject,
} from '../../core/casl/interfaces/space-ability.type';
import { SpaceRole, UserRole } from '../../common/helpers/types/permission';
import { createYdocFromJson } from '../../common/helpers/prosemirror/utils';
import {
  jsonToMarkdown,
  jsonToText,
} from '../../collaboration/collaboration.util';
import { CommunitySpacesRepository } from './community-spaces.repository';
import { CommunityTemplateRow } from './community-spaces.database';

const PERSONAL_UNAVAILABLE =
  'Your personal space is unavailable. It may have been moved to trash or your access removed.';
const OPTIONS = new Set(['personal', 'templates']);
const TEMPLATE_KEYS = new Set(['spaceId', 'title', 'content']);
const USE_KEYS = new Set(['title', 'parentPageId']);

@Injectable()
export class CommunitySpacesService {
  private readonly logger = new Logger(CommunitySpacesService.name);

  constructor(
    private readonly repository: CommunitySpacesRepository,
    private readonly spaces: SpaceRepo,
    private readonly members: SpaceMemberRepo,
    private readonly spaceMembers: SpaceMemberService,
    private readonly spaceService: SpaceService,
    private readonly workspaceRepo: WorkspaceRepo,
    private readonly pageService: PageService,
    private readonly pageRepo: PageRepo,
    private readonly pageAccess: PageAccessService,
    private readonly favorites: FavoriteService,
    private readonly spaceAbility: SpaceAbilityFactory,
  ) {}

  private scope(workspace: Workspace, user: User) {
    if (!workspace?.id || !user?.id || user.workspaceId !== workspace.id) {
      throw new ForbiddenException();
    }
  }

  private object(body: unknown, message = 'Supply a JSON object') {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException(message);
    }
    return body as Record<string, unknown>;
  }

  private known(body: Record<string, unknown>, keys: Set<string>) {
    return Object.keys(body).every((key) => keys.has(key));
  }

  private uuid(id: string) {
    return (
      typeof id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    );
  }

  private canManage(user: User) {
    return user.role === UserRole.OWNER || user.role === UserRole.ADMIN;
  }

  options(workspace: Workspace, user: User) {
    this.scope(workspace, user);
    const settings = (workspace.settings ?? {}) as {
      spaces?: { allowPersonal?: boolean };
      templates?: { allowMemberTemplates?: boolean };
    };
    return {
      personal: settings.spaces?.allowPersonal !== false,
      templates: settings.templates?.allowMemberTemplates !== false,
      canManage: this.canManage(user),
    };
  }

  async setOption(workspace: Workspace, user: User, body: unknown) {
    if (!this.options(workspace, user).canManage) {
      throw new ForbiddenException(
        'Only workspace admins can change these options',
      );
    }
    const data = this.object(body, 'Supply personal or templates as a boolean');
    const keys = Object.keys(data);
    if (
      keys.length !== 1 ||
      !OPTIONS.has(keys[0]) ||
      typeof data[keys[0]] !== 'boolean'
    ) {
      throw new BadRequestException(
        'Supply personal or templates as a boolean',
      );
    }
    const key = keys[0];
    const value = data[key] as boolean;
    const updated =
      key === 'personal'
        ? await this.workspaceRepo.updateSpaceSettings(
            workspace.id,
            'allowPersonal',
            value,
          )
        : await this.workspaceRepo.updateTemplateSettings(
            workspace.id,
            'allowMemberTemplates',
            value,
          );
    return this.options(updated, user);
  }

  private suggestedName(user: User) {
    const name = (user.name ?? '').trim().split(/\s+/)[0];
    return `${name || user.email?.split('@')[0] || 'Personal'}'s space`;
  }

  private slug(name: string, userId: string) {
    const base =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 35) || 'space';
    return `${base}-${userId}`;
  }

  private async role(user: User, spaceId: string) {
    return findHighestUserSpaceRole(
      await this.members.getUserSpaceRoles(user.id, spaceId, {
        skipCache: true,
      }),
    );
  }

  private async spaceInfo(space: Space, user: User) {
    const info = await this.spaceService.getSpaceInfo(
      space.id,
      space.workspaceId,
    );
    const role = await this.role(user, info.id);
    if (!role) throw new NotFoundException('Space permissions not found');
    const ability = await this.spaceAbility.createForUser(user, info.id, {
      skipCache: true,
    });
    if (ability.cannot(SpaceCaslAction.Read, SpaceCaslSubject.Settings)) {
      throw new ForbiddenException();
    }
    const homePage = await this.spaceService.getHomePage(info, user.id);
    return {
      ...info,
      membership: { userId: user.id, role, permissions: ability.rules },
      homePage,
    };
  }

  private async personalInfo(space: Space, user: User) {
    try {
      return await this.spaceInfo(space, user);
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ForbiddenException
      ) {
        throw new NotFoundException(PERSONAL_UNAVAILABLE);
      }
      throw error;
    }
  }

  async personal(workspace: Workspace, user: User) {
    const options = this.options(workspace, user);
    const space = await this.spaces.findPersonalSpace(user.id, workspace.id);
    if (!space) {
      if (await this.spaces.findTrashedPersonalSpace(user.id, workspace.id)) {
        throw new NotFoundException(PERSONAL_UNAVAILABLE);
      }
      return {
        space: null,
        suggestedName: this.suggestedName(user),
        enabled: options.personal,
      };
    }
    return {
      space: await this.personalInfo(space, user),
      enabled: options.personal,
    };
  }

  async createPersonal(workspace: Workspace, user: User, body: unknown) {
    if (!this.options(workspace, user).personal) {
      throw new ForbiddenException(
        'Personal spaces are disabled for this workspace',
      );
    }
    const data = this.object(body, 'A space name is required');
    if (
      Object.keys(data).length !== 1 ||
      !Object.prototype.hasOwnProperty.call(data, 'name') ||
      typeof data.name !== 'string'
    ) {
      throw new BadRequestException('A space name is required');
    }
    const name = data.name.trim();
    if (name.length < 2 || name.length > 100) {
      throw new BadRequestException(
        'Space names must be between 2 and 100 characters',
      );
    }

    const { space, created } = await this.repository.personalSpaceTransaction(
      workspace.id,
      user.id,
      async (trx) => {
        const existing = await this.spaces.findPersonalSpace(
          user.id,
          workspace.id,
          trx,
        );
        if (existing) return { space: existing, created: false };
        if (await this.spaces.findTrashedPersonalSpace(user.id, workspace.id)) {
          throw new NotFoundException(PERSONAL_UNAVAILABLE);
        }
        try {
          const space = await this.spaceService.createSpace(
            user,
            workspace.id,
            { name, slug: this.slug(name, user.id), description: '' },
            trx,
            { isPersonal: true },
          );
          return { space, created: true };
        } catch (error: any) {
          if (
            error?.code === '23505' &&
            error?.constraint === 'spaces_personal_creator_unique'
          ) {
            const concurrent = await this.spaces.findPersonalSpace(
              user.id,
              workspace.id,
              trx,
            );
            if (concurrent) return { space: concurrent, created: false };
          }
          throw error;
        }
      },
    );
    const info = await this.personalInfo(space, user);
    if (created) {
      try {
        await this.favorites.addFavorite(user.id, workspace.id, {
          type: FavoriteType.SPACE,
          spaceId: space.id,
        });
      } catch (error) {
        this.logger.warn(
          `Could not favorite personal space ${space.id}: ${error}`,
        );
      }
    }
    return { space: info };
  }

  private async accessibleSpaces(workspace: Workspace, user: User) {
    const spaces: Array<
      Space & { membership: { userId: string; role?: string } }
    > = [];
    let cursor: string | undefined;
    do {
      const page = await this.spaceMembers.getUserSpaces(user.id, {
        limit: 100,
        cursor,
        beforeCursor: undefined,
        query: undefined,
        adminView: false,
      });
      const scoped = page.items.filter(
        (space) => space.workspaceId === workspace.id,
      );
      const roles = await this.members.getUserRolesForSpaces(
        user.id,
        scoped.map((space) => space.id),
      );
      const roleMap = new Map<string, string[]>();
      for (const row of roles) {
        const entries = roleMap.get(row.spaceId) ?? [];
        entries.push(row.role);
        roleMap.set(row.spaceId, entries);
      }
      spaces.push(
        ...scoped.map((space) => ({
          ...space,
          membership: {
            userId: user.id,
            role: findHighestUserSpaceRole(
              (roleMap.get(space.id) ?? []).map((role) => ({
                userId: user.id,
                role,
              })),
            ),
          },
        })),
      );
      const next = page.meta?.nextCursor;
      if (!next || next === cursor) break;
      cursor = next;
    } while (cursor);
    return spaces;
  }

  private editable(role: string | undefined, enabled: boolean) {
    return role === SpaceRole.ADMIN || (role === SpaceRole.WRITER && enabled);
  }

  private writer(role: string | undefined) {
    return role === SpaceRole.ADMIN || role === SpaceRole.WRITER;
  }

  private async templateSpace(
    spaceId: string,
    workspace: Workspace,
    user: User,
  ) {
    if (typeof spaceId !== 'string' || !spaceId)
      throw new NotFoundException('Space not found');
    const space = await this.spaces.findById(spaceId, workspace.id);
    if (!space || space.deletedAt || space.workspaceId !== workspace.id)
      throw new NotFoundException('Space not found');
    const role = await this.role(user, space.id);
    if (!role) throw new NotFoundException('Space not found');
    return { space, role };
  }

  private async template(workspace: Workspace, user: User, templateId: string) {
    if (!this.uuid(templateId))
      throw new NotFoundException('Template not found');
    const item = await this.repository.getTemplate(workspace.id, templateId);
    if (!item || !item.spaceId)
      throw new NotFoundException('Template not found');
    let access: Awaited<ReturnType<CommunitySpacesService['templateSpace']>>;
    try {
      access = await this.templateSpace(item.spaceId, workspace, user);
    } catch (error) {
      if (error instanceof NotFoundException)
        throw new NotFoundException('Template not found');
      throw error;
    }
    return { item, ...access };
  }

  private seconds(value: Date | string) {
    return Math.floor(new Date(value).getTime() / 1000);
  }

  private output(item: CommunityTemplateRow) {
    return {
      id: item.id,
      workspace_id: item.workspaceId,
      space_id: item.spaceId,
      title: item.title,
      content:
        item.markdown ??
        (item.content
          ? jsonToMarkdown(item.content)
          : (item.textContent ?? '')),
      created_by: item.creatorId,
      created: this.seconds(item.createdAt),
      updated: this.seconds(item.updatedAt),
    };
  }

  private input(data: Record<string, unknown>, current?: CommunityTemplateRow) {
    if (
      !this.known(data, TEMPLATE_KEYS) ||
      typeof data.title !== 'string' ||
      data.title.trim().length < 1 ||
      data.title.trim().length > 200
    ) {
      throw new BadRequestException('Supply a title of 1 to 200 characters');
    }
    if (
      'content' in data &&
      (typeof data.content !== 'string' || data.content.length > 500000)
    ) {
      throw new BadRequestException(
        'Template content must be Markdown under 500,000 characters',
      );
    }
    if (current && 'spaceId' in data && data.spaceId !== current.spaceId) {
      throw new BadRequestException(
        'A template cannot be moved to another space',
      );
    }
    if (!current && typeof data.spaceId !== 'string') {
      throw new BadRequestException('A space is required');
    }
    const title = data.title.trim();
    const markdown =
      typeof data.content === 'string'
        ? data.content
        : current
          ? this.output(current).content
          : '';
    return { title, markdown };
  }

  private async parsed(title: string, markdown: string) {
    const content = markdown
      ? await this.pageService.parseProsemirrorContent(
          markdown,
          'markdown',
          'template',
        )
      : null;
    return {
      title,
      markdown,
      content,
      textContent: content ? jsonToText(content) : '',
      ydoc: content ? createYdocFromJson(content) : null,
    };
  }

  private requireEdit(
    role: string | undefined,
    workspace: Workspace,
    user: User,
  ) {
    if (!this.editable(role, this.options(workspace, user).templates)) {
      throw new ForbiddenException(
        'You need edit access and member template creation must be enabled',
      );
    }
  }

  async listTemplates(workspace: Workspace, user: User) {
    const options = this.options(workspace, user);
    const spaces = await this.accessibleSpaces(workspace, user);
    const spaceMap = new Map(spaces.map((space) => [space.id, space]));
    const templates = await this.repository.listTemplates(
      workspace.id,
      spaces.map((space) => space.id),
    );
    return {
      items: templates.map((item) => ({
        ...this.output(item),
        canEdit: this.editable(
          spaceMap.get(item.spaceId)?.membership.role,
          options.templates,
        ),
      })),
      spaces,
      enabled: options.templates,
    };
  }

  async getTemplate(workspace: Workspace, user: User, templateId: string) {
    const options = this.options(workspace, user);
    const { item, role } = await this.template(workspace, user, templateId);
    return {
      ...this.output(item),
      canEdit: this.editable(role, options.templates),
    };
  }

  async createTemplate(workspace: Workspace, user: User, body: unknown) {
    this.scope(workspace, user);
    const data = this.object(body, 'Supply a title of 1 to 200 characters');
    const input = this.input(data);
    const { space, role } = await this.templateSpace(
      data.spaceId as string,
      workspace,
      user,
    );
    this.requireEdit(role, workspace, user);
    const item = await this.repository.createTemplate(
      workspace.id,
      space.id,
      user.id,
      await this.parsed(input.title, input.markdown),
    );
    return this.output(item);
  }

  async updateTemplate(
    workspace: Workspace,
    user: User,
    templateId: string,
    body: unknown,
  ) {
    this.scope(workspace, user);
    const { item, role } = await this.template(workspace, user, templateId);
    this.requireEdit(role, workspace, user);
    const data = this.object(body, 'Supply a title of 1 to 200 characters');
    const input = this.input(data, item);
    const update =
      'content' in data
        ? await this.parsed(input.title, input.markdown)
        : { title: input.title };
    const updated = await this.repository.updateTemplate(
      workspace.id,
      templateId,
      user.id,
      update,
    );
    if (!updated) throw new NotFoundException('Template not found');
    return this.output(updated);
  }

  async deleteTemplate(workspace: Workspace, user: User, templateId: string) {
    this.scope(workspace, user);
    const { role } = await this.template(workspace, user, templateId);
    this.requireEdit(role, workspace, user);
    if (!(await this.repository.deleteTemplate(workspace.id, templateId)))
      throw new NotFoundException('Template not found');
    return { deleted: true };
  }

  async useTemplate(
    workspace: Workspace,
    user: User,
    templateId: string,
    body: unknown,
  ) {
    this.scope(workspace, user);
    const { item, space, role } = await this.template(
      workspace,
      user,
      templateId,
    );
    if (!this.writer(role))
      throw new ForbiddenException(
        'You need edit access to this space to create pages',
      );
    const data = this.object(body, 'Supply a title or parent page ID');
    if (
      !this.known(data, USE_KEYS) ||
      Object.values(data).some((value) => typeof value !== 'string')
    ) {
      throw new BadRequestException('Supply a title or parent page ID');
    }
    const parentPageId = (data.parentPageId as string) || undefined;
    if (parentPageId) {
      const parent = await this.pageRepo.findById(parentPageId);
      if (
        !parent ||
        parent.deletedAt ||
        parent.workspaceId !== workspace.id ||
        parent.spaceId !== space.id
      ) {
        throw new NotFoundException('Parent page not found');
      }
      await this.pageAccess.validateCanEdit(parent, user);
    } else {
      await this.pageAccess.validateCanCreate(space.id, user);
    }
    const markdown = this.output(item).content;
    const page = await this.pageService.create(user.id, workspace.id, {
      spaceId: space.id,
      title: (data.title as string) || item.title,
      content: markdown,
      format: 'markdown',
      ...(parentPageId ? { parentPageId } : {}),
    });
    const { canEdit, hasRestriction } =
      await this.pageAccess.validateCanViewWithPermissions(page, user);
    return {
      page: {
        ...page,
        content: page.content ? jsonToMarkdown(page.content) : page.content,
        permissions: { canEdit, hasRestriction },
      },
      space: await this.spaceInfo(space, user),
    };
  }
}
