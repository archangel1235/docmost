import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { EnvironmentService } from './environment.service';

@Injectable()
export class LicenseCheckService {
  constructor(_moduleRef: ModuleRef, _environmentService: EnvironmentService) {}

  isValidEELicense(_licenseKey: string): boolean {
    return false;
  }

  hasFeature(_licenseKey: string, _feature: string, _plan?: string): boolean {
    return false;
  }

  getHardSeatLimit(_licenseKey: string): number | null {
    return null;
  }

  async refreshSeatUsage(_licenseKey: string): Promise<void> {
    return;
  }

  getFeatures(_licenseKey: string): string[] {
    return [];
  }

  resolveFeatures(_licenseKey: string, _plan: string): string[] {
    return [];
  }

  resolveTier(_licenseKey: string, _plan: string): string {
    return 'free';
  }
}
