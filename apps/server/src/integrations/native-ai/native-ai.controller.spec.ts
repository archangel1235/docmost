import { ForbiddenException } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { NativeAiController } from './native-ai.controller';
import { NativeAiLegacyController } from './native-ai-legacy.controller';
import { NativeAiModule } from './native-ai.module';

describe('NativeAiController', () => {
  const request = (origin?: string) =>
    ({
      headers: { host: 'docs.example', origin, 'x-forwarded-proto': 'https' },
    }) as any;
  const ai = { status: jest.fn().mockReturnValue({ configured: false }) };
  const controller = new NativeAiController(ai as any);

  it('accepts the same origin and rejects unrelated origins', () => {
    expect(controller.status(request('https://docs.example'))).toEqual({
      configured: false,
    });
    expect(controller.status(request())).toEqual({ configured: false });
    expect(() => controller.status(request('https://evil.example'))).toThrow(
      ForbiddenException,
    );
  });

  it('registers legacy routes alongside the native integration controller', () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, NativeAiModule),
    ).toEqual(
      expect.arrayContaining([NativeAiController, NativeAiLegacyController]),
    );
  });
});
