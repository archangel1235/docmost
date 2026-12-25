import { LicenseCheckService } from './license-check.service';

it('reports free without a license and never grants cloud features', () => {
  const service = new LicenseCheckService({ get: jest.fn() } as any, { isCloud: () => false } as any);
  expect(service.resolveTier('key', 'business')).toBe('free');
  expect(service.resolveFeatures('key', 'business')).toEqual([]);
});
