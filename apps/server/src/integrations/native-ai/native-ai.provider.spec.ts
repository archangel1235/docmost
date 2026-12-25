import { ServiceUnavailableException } from '@nestjs/common';
import { NativeAiProvider } from './native-ai.provider';
import { ConfigService } from '@nestjs/config';
import { EnvironmentService } from '../environment/environment.service';

describe('NativeAiProvider', () => {
  const originalFetch = global.fetch;
  const config = {
    endpoint: 'https://provider.invalid/v1',
    key: 'private-key',
    deployment: 'model',
    embeddingDeployment: '',
    timeout: 1000,
  };
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('does not expose configuration and fails closed when not configured', async () => {
    const provider = new NativeAiProvider({
      getNativeAiConfig: () => ({ ...config, key: '' }),
    } as any);
    expect(provider.status()).toEqual({
      configured: false,
      deployment: 'model',
      embeddingDeployment: '',
    });
    await expect(
      provider.complete([{ role: 'user', content: 'hello' }]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('uses configured credentials only on the server and rejects incomplete responses', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'partial' }, finish_reason: 'length' }],
      }),
    }) as any;
    const provider = new NativeAiProvider({
      getNativeAiConfig: () => config,
    } as any);
    await expect(
      provider.complete([{ role: 'user', content: 'hello' }]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(global.fetch).toHaveBeenCalledWith(
      'https://provider.invalid/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer private-key',
        }),
        redirect: 'error',
      }),
    );
  });

  it('does not send an Azure key to OpenAI when Azure endpoint is absent', async () => {
    global.fetch = jest.fn() as any;
    const environment = new EnvironmentService(
      new ConfigService({
        AZURE_OPENAI_API_KEY: 'azure-key',
        AZURE_OPENAI_DEPLOYMENT: 'azure-model',
      }),
    );
    const provider = new NativeAiProvider(environment);
    expect(provider.status()).toEqual({
      configured: false,
      deployment: 'azure-model',
      embeddingDeployment: '',
    });
    await expect(
      provider.complete([{ role: 'user', content: 'hello' }]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(provider.embeddings(['hello'])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
