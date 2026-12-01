import { WebContents } from 'electron';
import { VadakDatabase } from './database';

export class VadakAiService {
  constructor(private db: VadakDatabase) {}

  getConfig() {
    const raw = this.db.getSecret('ai_config_meta');
    const parsed = raw
      ? JSON.parse(raw)
      : { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' };
    return {
      ...parsed,
      hasApiKey: Boolean(this.db.getSecret('ai_api_key'))
    };
  }

  saveConfig(config: { provider: string; baseUrl: string; model: string; apiKey?: string }) {
    this.db.setSecret(
      'ai_config_meta',
      JSON.stringify({ provider: config.provider, baseUrl: config.baseUrl, model: config.model })
    );
    if (config.apiKey && config.apiKey.trim().length > 0) {
      this.db.setSecret('ai_api_key', config.apiKey.trim());
    }
  }

  async streamChat(
    sender: WebContents,
    requestId: string,
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  ) {
    const cfg = this.getConfig();
    const apiKey = this.db.getSecret('ai_api_key');

    if (!apiKey && cfg.provider !== 'ollama') {
      sender.send('ai:stream-error', {
        requestId,
        error: 'VADAK AI is not configured. Open AI Settings (gear icon) to add your API key.'
      });
      return;
    }

    try {
      const response = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
        },
        body: JSON.stringify({
          model: cfg.model,
          messages,
          stream: true
        })
      });

      if (!response.ok || !response.body) {
        const errText = await response.text();
        throw new Error(`Provider returned ${response.status}: ${errText}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        for (const line of chunk.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data: ')) continue;
          const payload = trimmed.slice(6);
          if (payload === '[DONE]') break;
          try {
            const json = JSON.parse(payload);
            const delta = json.choices?.[0]?.delta?.content;
            if (delta) {
              sender.send('ai:stream-chunk', { requestId, delta });
            }
          } catch {
            // Ignore partial SSE chunks
          }
        }
      }

      sender.send('ai:stream-done', { requestId });
    } catch (err: unknown) {
      sender.send('ai:stream-error', {
        requestId,
        error: err instanceof Error ? err.message : 'AI request failed.'
      });
    }
  }
}
