import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { REQUIRE_SESSION_AUTH_KEY } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TransformHttpResponseInterceptor } from '../../common/interceptors/http-response.interceptor';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { CommunitySpacesController } from './community-spaces.controller';
import { CommunitySpacesService } from './community-spaces.service';

describe('CommunitySpacesController', () => {
  const workspace = { id: 'workspace' } as any;
  const user = { id: 'user' } as any;
  const req = (origin?: string, method = 'GET') =>
    ({
      headers: { host: 'docs.example', origin, 'x-forwarded-proto': 'https' },
      method,
    }) as any;
  const service = {
    personal: jest.fn(),
    listTemplates: jest.fn(),
    useTemplate: jest.fn(),
  };
  const controller = new CommunitySpacesController(service as any);

  it('requires JWT sessions and exposes the unprefixed integration contracts', () => {
    expect(
      Reflect.getMetadata(REQUIRE_SESSION_AUTH_KEY, CommunitySpacesController),
    ).toBe(true);
    expect(Reflect.getMetadata(PATH_METADATA, CommunitySpacesController)).toBe(
      'integrations',
    );
    expect(Reflect.getMetadata(PATH_METADATA, controller.personal)).toBe(
      'personal-space',
    );
    expect(Reflect.getMetadata(PATH_METADATA, controller.listTemplates)).toBe(
      'template-data',
    );
    expect(Reflect.getMetadata(PATH_METADATA, controller.action)).toBe(
      'template-data/:id/:action',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, controller.action)).toBe(5);
  });

  describe('community spaces HTTP contracts', () => {
    let app: NestFastifyApplication;
    const service = {
      personal: jest
        .fn()
        .mockResolvedValue({
          space: null,
          suggestedName: "Jane's space",
          enabled: true,
        }),
      options: jest
        .fn()
        .mockReturnValue({ personal: true, templates: true, canManage: false }),
      setOption: jest
        .fn()
        .mockResolvedValue({
          personal: false,
          templates: true,
          canManage: true,
        }),
      listTemplates: jest
        .fn()
        .mockResolvedValue({ items: [], spaces: [], enabled: true }),
      createTemplate: jest.fn().mockResolvedValue({ id: 'template' }),
      getTemplate: jest
        .fn()
        .mockResolvedValue({ id: 'template', canEdit: true }),
      updateTemplate: jest.fn().mockResolvedValue({ id: 'template' }),
      deleteTemplate: jest.fn().mockResolvedValue({ deleted: true }),
      useTemplate: jest
        .fn()
        .mockResolvedValue({ page: { id: 'page' }, space: { id: 'space' } }),
    };

    beforeAll(async () => {
      const module = await Test.createTestingModule({
        controllers: [CommunitySpacesController],
        providers: [{ provide: CommunitySpacesService, useValue: service }],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate(context) {
            const request = context.switchToHttp().getRequest();
            const workspace = { id: 'workspace' };
            request.raw.workspace = workspace;
            request.user = {
              user: { id: 'user', workspaceId: 'workspace' },
              workspace,
            };
            return true;
          },
        })
        .compile();
      app = module.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter(),
      );
      app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDED_ROUTES });
      app.useGlobalInterceptors(
        new TransformHttpResponseInterceptor(app.get(Reflector)),
      );
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await app.close();
    });

    it('keeps gateway paths unprefixed and unwrapped with exact success statuses', async () => {
      const headers = {
        origin: 'https://docs.example',
        host: 'docs.example',
        'x-forwarded-proto': 'https',
      };
      const personal = await app.inject({
        method: 'GET',
        url: '/integrations/personal-space',
        headers,
      });
      expect(personal.statusCode).toBe(200);
      expect(personal.json()).toEqual({
        space: null,
        suggestedName: "Jane's space",
        enabled: true,
      });
      const options = await app.inject({
        method: 'POST',
        url: '/integrations/workspace-options',
        headers,
        payload: { personal: false },
      });
      expect(options.statusCode).toBe(200);
      expect(options.json()).toEqual({
        personal: false,
        templates: true,
        canManage: true,
      });
      const list = await app.inject({
        method: 'GET',
        url: '/integrations/template-data',
        headers,
      });
      expect(list.json()).toEqual({ items: [], spaces: [], enabled: true });
      const create = await app.inject({
        method: 'POST',
        url: '/integrations/template-data',
        headers,
        payload: { title: 'Title', spaceId: 'space' },
      });
      expect(create.statusCode).toBe(201);
      expect(create.json()).toEqual({ id: 'template' });
      const use = await app.inject({
        method: 'POST',
        url: '/integrations/template-data/template/use',
        headers,
        payload: {},
      });
      expect(use.statusCode).toBe(200);
      expect(use.json()).toEqual({
        page: { id: 'page' },
        space: { id: 'space' },
      });
      const unknown = await app.inject({
        method: 'GET',
        url: '/integrations/template-data/template/use',
        headers,
      });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json()).toEqual({ error: 'Unknown template action' });
      const prefixed = await app.inject({
        method: 'GET',
        url: '/api/integrations/personal-space',
        headers,
      });
      expect(prefixed.statusCode).toBe(404);
    });
  });

  it('allows same-origin and missing origins, rejects cross-origin, and rejects unknown actions', () => {
    controller.personal(req('https://docs.example'), workspace, user);
    controller.personal(req(), workspace, user);
    expect(service.personal).toHaveBeenCalledTimes(2);
    expect(() =>
      controller.personal(req('https://evil.example'), workspace, user),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.action(
        req(undefined, 'GET'),
        'id',
        'use',
        {},
        workspace,
        user,
      ),
    ).toThrow(NotFoundException);
    expect(() =>
      controller.action(
        req(undefined, 'POST'),
        'id',
        'bad',
        {},
        workspace,
        user,
      ),
    ).toThrow(NotFoundException);
    controller.action(req(undefined, 'POST'), 'id', 'use', {}, workspace, user);
    expect(service.useTemplate).toHaveBeenCalledWith(workspace, user, 'id', {});
  });
});
