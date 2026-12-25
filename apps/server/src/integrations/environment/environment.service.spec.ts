import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EnvironmentService } from './environment.service';
import { EnvironmentVariables } from './environment.validation';

function createService(env: Record<string, string>) {
  return new EnvironmentService(new ConfigService(env));
}

describe('EnvironmentService', () => {
  describe('getPageHistoryInterval', () => {
    it('defaults to five minutes', () => {
      expect(createService({}).getPageHistoryInterval()).toBe(5 * 60 * 1000);
    });

    it('reads a duration', () => {
      expect(
        createService({ PAGE_HISTORY_INTERVAL: '2m' }).getPageHistoryInterval(),
      ).toBe(2 * 60 * 1000);
    });

    it('never goes below one minute', () => {
      expect(
        createService({
          PAGE_HISTORY_INTERVAL: '10s',
        }).getPageHistoryInterval(),
      ).toBe(60 * 1000);
    });

    it('falls back to five minutes for an empty or unreadable value', () => {
      expect(
        createService({ PAGE_HISTORY_INTERVAL: '' }).getPageHistoryInterval(),
      ).toBe(5 * 60 * 1000);
      expect(
        createService({
          PAGE_HISTORY_INTERVAL: 'soon',
        }).getPageHistoryInterval(),
      ).toBe(5 * 60 * 1000);
    });
  });

  it('returns a configured value', () => {
    const service = createService({ FILE_UPLOAD_SIZE_LIMIT: '10mb' });
    expect(service.getFileUploadSizeLimit()).toBe('10mb');
  });

  it('falls back to the default when a value is unset', () => {
    expect(createService({}).getFileUploadSizeLimit()).toBe('50mb');
  });

  it('falls back to the default when a value is blank', () => {
    const service = createService({
      FILE_UPLOAD_SIZE_LIMIT: '',
      JWT_TOKEN_EXPIRES_IN: '',
    });
    expect(service.getFileUploadSizeLimit()).toBe('50mb');
    expect(service.getJwtTokenExpiresIn()).toBe('90d');
  });

  it('treats a blank value without a default as unset', () => {
    expect(createService({ DRAWIO_URL: '' }).getDrawioUrl()).toBeUndefined();
  });

  it('enables Google-only login only when explicitly configured', () => {
    expect(createService({}).isCommunityGoogleOnly()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'false' }).isCommunityGoogleOnly()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: '' }).isCommunityGoogleOnly()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'true' }).isCommunityGoogleOnly()).toBe(true);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'TRUE' }).isCommunityGoogleOnly()).toBe(true);
  });

  it('validates the Google-only opt-in without silently accepting misspelled values', () => {
    const required = {
      DATABASE_URL: 'postgres://localhost/docmost',
      REDIS_URL: 'redis://localhost:6379',
      APP_SECRET: 'a'.repeat(32),
    };
    const validate = (value?: string) => validateSync(plainToInstance(EnvironmentVariables, {
      ...required, ...(value === undefined ? {} : { COMMUNITY_GOOGLE_ONLY: value }),
    }));
    for (const value of [undefined, '', 'true', 'false', 'TRUE', ' true ']) {
      expect(validate(value)).toEqual([]);
    }
    expect(validate('tru')).toEqual([
      expect.objectContaining({ property: 'COMMUNITY_GOOGLE_ONLY' }),
    ]);
  });

  it('enables Google signup only when both opt-ins are true', () => {
    expect(createService({}).isCommunityGoogleSignup()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_SIGNUP: 'true' }).isCommunityGoogleSignup()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'true' }).isCommunityGoogleSignup()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'true', COMMUNITY_GOOGLE_SIGNUP: 'false' }).isCommunityGoogleSignup()).toBe(false);
    expect(createService({ COMMUNITY_GOOGLE_ONLY: 'TRUE', COMMUNITY_GOOGLE_SIGNUP: ' true ' }).isCommunityGoogleSignup()).toBe(true);
    const base = {
      DATABASE_URL: 'postgres://localhost/docmost',
      REDIS_URL: 'redis://localhost:6379',
      APP_SECRET: 'a'.repeat(32),
    };
    expect(validateSync(plainToInstance(EnvironmentVariables, { ...base, COMMUNITY_GOOGLE_SIGNUP: 'tru' })))
      .toEqual([expect.objectContaining({ property: 'COMMUNITY_GOOGLE_SIGNUP' })]);
  });

  describe('getNativeAiConfig', () => {
    const azure = {
      AZURE_OPENAI_API_KEY: 'azure-key',
      AZURE_OPENAI_ENDPOINT: 'https://azure.example/openai/v1/',
      AZURE_OPENAI_DEPLOYMENT: 'azure-model',
      AZURE_OPENAI_EMBEDDING_DEPLOYMENT: 'azure-embedding',
    };
    const generic = {
      AI_API_KEY: 'generic-key',
      AI_API_URL: 'https://compatible.example/v1/',
      AI_CHAT_MODEL: 'generic-model',
      AI_EMBEDDING_MODEL: 'generic-embedding',
    };

    it('defaults generic OpenAI configuration to its public endpoint', () => {
      expect(
        createService({
          AI_API_KEY: 'key',
          AI_CHAT_MODEL: 'model',
        }).getNativeAiConfig(),
      ).toMatchObject({
        endpoint: 'https://api.openai.com/v1',
        key: 'key',
        deployment: 'model',
      });
    });

    it('keeps Azure keys, endpoint and deployments together', () => {
      expect(createService(azure).getNativeAiConfig()).toMatchObject({
        endpoint: 'https://azure.example/openai/v1',
        key: 'azure-key',
        deployment: 'azure-model',
        embeddingDeployment: 'azure-embedding',
      });
    });

    it.each([
      { AZURE_OPENAI_API_KEY: 'azure-key' },
      {
        AZURE_OPENAI_API_KEY: 'azure-key',
        AZURE_OPENAI_DEPLOYMENT: 'azure-model',
      },
      {
        AZURE_OPENAI_API_KEY: 'azure-key',
        AZURE_OPENAI_ENDPOINT: 'https://azure.example',
        AI_CHAT_MODEL: 'generic-model',
      },
      {
        AZURE_OPENAI_API_KEY: 'azure-key',
        AZURE_OPENAI_ENDPOINT: 'https://azure-user:secret@azure.example',
        AZURE_OPENAI_DEPLOYMENT: 'azure-model',
      },
    ])(
      'never falls back to OpenAI for incomplete or unsafe Azure configuration',
      (values) => {
        const config = createService(values).getNativeAiConfig();
        expect(config.endpoint && config.key && config.deployment).toBeFalsy();
        expect(config.endpoint).not.toBe('https://api.openai.com/v1');
      },
    );

    it('does not mix Azure and generic values when no driver disambiguates them', () => {
      expect(
        createService({ ...generic, ...azure }).getNativeAiConfig(),
      ).toMatchObject({
        endpoint: undefined,
        key: undefined,
        deployment: undefined,
        embeddingDeployment: undefined,
      });
      const partial = createService({
        AZURE_OPENAI_API_KEY: 'azure-key',
        AI_API_URL: generic.AI_API_URL,
        AI_CHAT_MODEL: generic.AI_CHAT_MODEL,
      }).getNativeAiConfig();
      expect(partial.endpoint).toBeUndefined();
      expect(partial.key).toBeUndefined();
    });

    it('uses only the explicitly selected family and supports legacy OpenAI names', () => {
      expect(
        createService({
          ...azure,
          ...generic,
          AI_DRIVER: 'azure',
        }).getNativeAiConfig(),
      ).toMatchObject({
        endpoint: 'https://azure.example/openai/v1',
        key: 'azure-key',
        deployment: 'azure-model',
      });
      expect(
        createService({
          ...azure,
          ...generic,
          AI_DRIVER: 'openai-compatible',
        }).getNativeAiConfig(),
      ).toMatchObject({
        endpoint: 'https://compatible.example/v1',
        key: 'generic-key',
        deployment: 'generic-model',
      });
      expect(
        createService({
          OPENAI_API_KEY: 'legacy',
          OPENAI_API_URL: 'https://legacy.example/v1',
          AI_COMPLETION_MODEL: 'legacy-model',
        }).getNativeAiConfig(),
      ).toMatchObject({
        endpoint: 'https://legacy.example/v1',
        key: 'legacy',
        deployment: 'legacy-model',
      });
      expect(
        createService({ ...azure, AI_DRIVER: 'openai' }).getNativeAiConfig()
          .key,
      ).toBeUndefined();
      expect(
        createService({ ...generic, AI_DRIVER: 'azure' }).getNativeAiConfig()
          .key,
      ).toBeUndefined();
    });

    it('validates Azure and generic aliases without demanding values from another family', () => {
      const required = {
        DATABASE_URL: 'postgres://localhost/docmost',
        REDIS_URL: 'redis://localhost:6379',
        APP_SECRET: 'a'.repeat(32),
      };
      const validate = (values: Record<string, string>) =>
        validateSync(
          plainToInstance(EnvironmentVariables, { ...required, ...values }),
        );
      expect(
        validate({ AI_DRIVER: 'azure', AZURE_OPENAI_API_KEY: 'key' }),
      ).toEqual([]);
      expect(validate({ AI_DRIVER: 'azure-openai', ...azure })).toEqual([]);
      expect(validate({ AI_DRIVER: 'openai-compatible', ...generic })).toEqual(
        [],
      );
      expect(
        validate({
          AI_DRIVER: 'openai',
          AI_API_KEY: 'key',
          AI_CHAT_MODEL: 'model',
        }),
      ).toEqual([]);
    });
  });
});
