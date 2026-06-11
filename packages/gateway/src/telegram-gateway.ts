/**
 * TelegramGateway — Connect NexusAgent to Telegram
 * Requires: TELEGRAM_BOT_TOKEN in env or config
 */
import type { NexusConfig, AgentResult } from '@nexusagent/core';

export class TelegramGateway {
  private token: string;
  private agentRunner: ((input: string) => Promise<AgentResult>) | null = null;
  private offset = 0;
  private running = false;

  constructor(config: NexusConfig) {
    this.token = (config.telegram?.botToken || process.env.TELEGRAM_BOT_TOKEN) ?? '';
    if (!this.token) throw new Error('TELEGRAM_BOT_TOKEN not set in config or environment');
  }

  setAgentRunner(runner: (input: string) => Promise<AgentResult>) {
    this.agentRunner = runner;
  }

  async start() {
    this.running = true;
    console.log('[Telegram] Gateway started. Polling for messages...');
    while (this.running) {
      try {
        const updates = await this.getUpdates();
        for (const update of updates) {
          const msg = update.message as Record<string, unknown> | undefined;
          if (msg?.text && this.agentRunner) {
            const chat = msg.chat as Record<string, unknown>;
            const chatId = chat.id as number;
            const text = msg.text as string;
            const result = await this.agentRunner(text);
            await this.sendMessage(chatId, result.output);
          }
          this.offset = (update.update_id as number) + 1;
        }
      } catch { /* ignore transient errors */ }
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  stop() { this.running = false; }

  private async getUpdates(): Promise<Record<string, unknown>[]> {
    const res = await fetch(`https://api.telegram.org/bot${this.token}/getUpdates?offset=${this.offset}&timeout=5`);
    const data = await res.json() as { result: Record<string, unknown>[] };
    return data.result ?? [];
  }

  private async sendMessage(chatId: number, text: string) {
    await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 4096), parse_mode: 'Markdown' }),
    });
  }
}
