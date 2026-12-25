import { ForbiddenException } from '@nestjs/common';
import { NativeAiController } from './native-ai.controller';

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
});
