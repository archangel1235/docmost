import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { REQUIRE_SESSION_AUTH_KEY } from '../../common/decorators/require-session-auth.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { API_PREFIX_EXCLUDED_ROUTES } from '../../main-routing';
import { CommunityEnrollmentController } from './community-enrollment.controller';
import { CommunityEnrollmentService } from './community-enrollment.service';

describe('Community enrollment routes', () => {
  let app: NestFastifyApplication;
  const workspace = { id: 'w' };
  const owner = { id: 'owner', workspaceId: 'w', role: 'owner' };
  const service = { requests: jest.fn(), decide: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    service.requests.mockResolvedValue({
      items: [
        {
          id: 'request',
          email: 'user@example.com',
          name: 'User',
          createdAt: '2026-01-01',
        },
      ],
    });
    service.decide.mockResolvedValue({ ok: true });
    const module = await Test.createTestingModule({
      controllers: [CommunityEnrollmentController],
      providers: [{ provide: CommunityEnrollmentService, useValue: service }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app
      .getHttpAdapter()
      .getInstance()
      .addHook('onRequest', (req, _res, done) => {
        req['user'] = { user: owner, workspace };
        done();
      });
    app.setGlobalPrefix('api', { exclude: API_PREFIX_EXCLUDED_ROUTES });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('uses unwrapped gateway paths and requires session auth', async () => {
    expect(
      Reflect.getMetadata(
        REQUIRE_SESSION_AUTH_KEY,
        CommunityEnrollmentController,
      ),
    ).toBe(true);
    const response = await app.inject({
      method: 'GET',
      url: '/integrations/google/requests',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [
        {
          id: 'request',
          email: 'user@example.com',
          name: 'User',
          createdAt: '2026-01-01',
        },
      ],
    });
    expect(service.requests).toHaveBeenCalledWith(workspace, owner);
    for (const action of ['approve', 'reject']) {
      const response = await app.inject({
        method: 'POST',
        url: `/integrations/google/requests/request/${action}`,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ ok: true });
      expect(service.decide).toHaveBeenCalledWith(
        workspace,
        owner,
        'request',
        action,
      );
    }
  });

  it('rejects foreign origin without exposing errors or invoking service', async () => {
    for (const method of ['GET', 'POST'] as const) {
      const response = await app.inject({
        method,
        url:
          method === 'GET'
            ? '/integrations/google/requests'
            : '/integrations/google/requests/request/approve',
        headers: {
          origin: 'https://evil.test',
          host: 'docs.test',
          'x-forwarded-proto': 'https',
        },
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({
        error: 'Cross-origin requests are not allowed',
      });
    }
    expect(service.requests).not.toHaveBeenCalled();
    expect(service.decide).not.toHaveBeenCalled();
    const same = await app.inject({
      method: 'GET',
      url: '/integrations/google/requests',
      headers: {
        origin: 'https://docs.test',
        host: 'docs.test',
        'x-forwarded-proto': 'https, http',
      },
    });
    expect(same.statusCode).toBe(200);
    const defaultPort = await app.inject({
      method: 'GET',
      url: '/integrations/google/requests',
      headers: {
        origin: 'https://docs.test',
        host: 'docs.test:443',
        'x-forwarded-proto': 'https',
      },
    });
    expect(defaultPort.statusCode).toBe(200);
  });

  it('returns unwrapped owner failures', async () => {
    service.requests.mockRejectedValue(
      new ForbiddenException('Only the workspace owner'),
    );
    const response = await app.inject({
      method: 'GET',
      url: '/integrations/google/requests',
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ error: 'Only the workspace owner' });
  });
});
