import { Agent } from '@earendil-works/pi-agent-core';
import { createModels, type AssistantMessage } from '@earendil-works/pi-ai';
import { createTransport } from './transport.js';
import { deepseekProvider } from '@earendil-works/pi-ai/providers/deepseek';

export class AgentFailure extends Error {
  constructor(public readonly category: 'configuration' | 'authentication' | 'billing' | 'rate_limit' | 'network' | 'provider' | 'timeout', message: string) { super(message); }
}

export function redact(message: string): string {
  const secret = process.env.DEEPSEEK_API_KEY;
  return (secret ? message.split(secret).join('[redacted]') : message).replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 600);
}

function key(): string {
  const value = process.env.DEEPSEEK_API_KEY?.trim();
  if (!value) throw new AgentFailure('configuration', 'Missing DEEPSEEK_API_KEY; load the private board credentials file.');
  return value;
}

export async function availableModels(): Promise<string[]> {
  let response: Response;
  let responseText = '';
  const transport = createTransport();
  try {
    response = await transport.fetch('https://api.deepseek.com/models', {
      headers: { Authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(20_000),
    });
    responseText = await response.text();
  } catch (error) {
    if (error instanceof AgentFailure) throw error;
    throw new AgentFailure('network', 'DeepSeek models request failed or timed out.');
  } finally { transport.close(); }
  if (!response.ok) {
    const category = response.status === 401 || response.status === 403 ? 'authentication' : response.status === 402 ? 'billing' : response.status === 429 ? 'rate_limit' : 'provider';
    throw new AgentFailure(category, `DeepSeek models HTTP ${response.status}`);
  }
  const body = JSON.parse(responseText) as { data?: { id: string }[] };
  if (!Array.isArray(body.data)) throw new AgentFailure('provider', 'Invalid models response');
  return body.data.map(m => m.id).filter(id => typeof id === 'string');
}

/** One bounded Pi Agent run. No coding-agent shell/filesystem tools, no global auth files. */
export async function askDeepSeek(prompt: string, options: { model?: string; timeoutMs?: number; maxTokens?: number; signal?: AbortSignal } = {}) {
  if (!prompt.trim() || prompt.length > 8000) throw new AgentFailure('configuration', 'Prompt must be 1–8000 characters');
  key();
  const models = createModels();
  models.setProvider(deepseekProvider());
  const modelId = options.model ?? process.env.DEEPSEEK_MODEL ?? 'deepseek-flash';
  const model = models.getModel('deepseek', modelId);
  if (!model) throw new AgentFailure('configuration', `Model not present in pinned Pi SDK: ${modelId}`);
  const timeoutMs = Math.min(90_000, Math.max(1000, options.timeoutMs ?? 45_000));
  const maxTokens = Math.min(1024, Math.max(8, options.maxTokens ?? 128));
  let httpStatus: number | undefined;
  let turns = 0;
  let timedOut = false;
  const transport = createTransport();
  const agent = new Agent({
    initialState: {
      systemPrompt: 'You are Astra, the concise assistant of AstraRouter. Answer the user directly. Never claim to have executed actions or inspected hardware.',
      model, tools: [], thinkingLevel: 'off',
    },
    streamFn: (selected, context, streamOptions) => models.streamSimple(selected, context, {
      ...streamOptions, fetch:transport.fetch, apiKey: key(), maxTokens, temperature: 0, timeoutMs,
      maxRetries: 0, onResponse: response => { httpStatus = response.status; },
    }),
    finishTurn: () => ({ action: 'end' }),
  });
  agent.subscribe(event => { if (event.type === 'turn_start') turns++; });
  const abort = () => agent.abort();
  if (options.signal?.aborted) { transport.close(); throw new AgentFailure('timeout', 'Cancelled before request'); }
  options.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; agent.abort(); }, timeoutMs);
  const start = performance.now();
  try {
    await agent.prompt(prompt);
    const message = agent.state.messages.findLast(m => m.role === 'assistant') as AssistantMessage | undefined;
    if (timedOut || options.signal?.aborted || message?.stopReason === 'aborted') throw new AgentFailure('timeout', 'Agent request timed out or was cancelled');
    if (!message || message.stopReason === 'error') {
      const status = httpStatus;
      const category = status === 401 || status === 403 ? 'authentication' : status === 402 ? 'billing' : status === 429 ? 'rate_limit' : status ? 'provider' : 'network';
      throw new AgentFailure(category, `Pi provider request failed${status ? ` (HTTP ${status})` : ''}: ${redact(message?.errorMessage ?? agent.state.errorMessage ?? 'No assistant response')}`);
    }
    const text = message.content.filter(c => c.type === 'text').map(c => c.text).join('');
    if (!text.trim()) throw new AgentFailure('provider', 'Provider returned no text');
    return { text, model: model.id, provider: 'deepseek', httpStatus, turns, elapsedMs: Math.round(performance.now() - start), usage: message.usage, stopReason: message.stopReason };
  } finally {
    clearTimeout(timer);
    transport.close();
    options.signal?.removeEventListener('abort', abort);
  }
}
