import { LicenseCheckService } from './license-check.service';

describe('LicenseCheckService', () => {
  it.each([true, false])('fails closed without entitlements (cloud=%s)', async (cloud) => {
    const moduleRef = { get: jest.fn() };
    const service = new LicenseCheckService(moduleRef as any, { isCloud: () => cloud } as any);
    expect(service.isValidEELicense('key')).toBe(false);
    expect(service.hasFeature('key', 'mfa', 'business')).toBe(false);
    expect(service.getFeatures('key')).toEqual([]);
    expect(service.resolveFeatures('key', 'business')).toEqual([]);
    expect(service.getHardSeatLimit('key')).toBeNull();
    await expect(service.refreshSeatUsage('key')).resolves.toBeUndefined();
    expect(moduleRef.get).not.toHaveBeenCalled();
  });
});
