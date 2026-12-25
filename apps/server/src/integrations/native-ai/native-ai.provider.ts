import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EnvironmentService } from '../environment/environment.service';

export type AiMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

@Injectable()
export class NativeAiProvider {
  constructor(private readonly environment: EnvironmentService) {}

  private config() {
    const config = this.environment.getNativeAiConfig();
    if (!config.endpoint || !config.key || !config.deployment) {
      throw new ServiceUnavailableException('AI is not configured');
    }
    return config;
  }

  status() {
    const config = this.environment.getNativeAiConfig();
    return {
      configured: !!(config.endpoint && config.key && config.deployment),
      deployment: config.deployment || '',
      embeddingDeployment: config.embeddingDeployment || '',
    };
  }

  private async post(
    path: string,
    data: Record<string, unknown>,
  ): Promise<any> {
    const config = this.config();
    let response: Response;
    try {
      response = await fetch(config.endpoint + path, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(config.timeout),
        redirect: 'error',
      });
    } catch {
      throw new ServiceUnavailableException(
        'AI is unavailable; try again shortly',
      );
    }
    if (!response.ok) {
      if (response.status === 429)
        throw new ServiceUnavailableException(
          'AI is rate limited; try again shortly',
        );
      throw new ServiceUnavailableException(
        'AI request failed; check the server configuration',
      );
    }
    try {
      return await response.json();
    } catch {
      throw new ServiceUnavailableException('AI returned an invalid response');
    }
  }

  async complete(messages: AiMessage[], maxTokens = 2000): Promise<string> {
    const config = this.config();
    const data = await this.post('/chat/completions', {
      model: config.deployment,
      messages,
      max_completion_tokens: maxTokens,
    });
    const choice = data?.choices?.[0];
    let content = choice?.message?.content;
    if (Array.isArray(content))
      content = content
        .filter((part) => typeof part?.text === 'string')
        .map((part) => part.text)
        .join('');
    if (
      typeof content !== 'string' ||
      !content.trim() ||
      ['length', 'max_output_tokens', 'content_filter'].includes(
        choice?.finish_reason,
      )
    ) {
      throw new ServiceUnavailableException(
        'AI returned an empty or incomplete response',
      );
    }
    return content.trim();
  }

  async embeddings(texts: string[]): Promise<number[][] | null> {
    const config = this.config();
    if (!config.embeddingDeployment) return null;
    const data = await this.post('/embeddings', {
      model: config.embeddingDeployment,
      input: texts,
    });
    const rows = data?.data;
    if (
      !Array.isArray(rows) ||
      rows.length !== texts.length ||
      rows.some(
        (row) =>
          !Number.isInteger(row?.index) ||
          row.index < 0 ||
          row.index >= texts.length ||
          !Array.isArray(row.embedding) ||
          !row.embedding.length ||
          row.embedding.some(
            (value) => typeof value !== 'number' || !Number.isFinite(value),
          ),
      )
    ) {
      throw new ServiceUnavailableException('AI returned invalid embeddings');
    }
    return [...rows]
      .sort((a, b) => a.index - b.index)
      .map((row) => row.embedding);
  }
}
