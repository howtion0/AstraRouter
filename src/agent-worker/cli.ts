import { hostname } from 'node:os';
import { AgentFailure, askDeepSeek, availableModels, redact } from './deepseek.js';

const mode = process.argv[2] ?? 'smoke';
async function main() {
  if (mode === 'models') {
    console.log(JSON.stringify({ status: 'pass', stage: 'models', models: await availableModels() }));
    return;
  }
  if (mode !== 'smoke' && mode !== 'ask') throw new AgentFailure('configuration', 'Usage: cli.js models|smoke|ask <prompt>');
  const prompt = mode === 'smoke' ? 'Reply with exactly ASTRA_OK and no other text.' : process.argv.slice(3).join(' ');
  const result = await askDeepSeek(prompt, { maxTokens: mode === 'smoke' ? 32 : 256 });
  const pass = mode !== 'smoke' || result.text.trim() === 'ASTRA_OK';
  console.log(JSON.stringify({
    status: pass ? 'pass' : 'fail', stage: 'pi-agent-core-deepseek', time: new Date().toISOString(),
    host: hostname(), arch: process.arch, node: process.version, sdkVersion: '1.6.1',
    rssMiB: +(process.memoryUsage().rss / 1048576).toFixed(1), ...result,
  }, null, 2));
  if (!pass) process.exitCode = 1;
}
main().catch(error => {
  console.error(JSON.stringify({ status: 'fail', stage: mode, category: error instanceof AgentFailure ? error.category : 'implementation', message: redact(error instanceof Error ? error.message : String(error)), time: new Date().toISOString(), host: hostname(), arch: process.arch }));
  process.exitCode = 1;
});
