import test from 'node:test';
import assert from 'node:assert/strict';
import { askDeepSeek, availableModels, redact, AgentFailure } from '../deepseek.js';

test('redaction strips the configured key and key-shaped values', () => {
  const old = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'unit-test-secret';
  try { assert.equal(redact('unit-test-secret sk-fake_test_123'), '[redacted] [redacted]'); }
  finally { if (old === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = old; }
});
test('missing credentials fail before network access', async () => {
  const old = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;
  try {
    await assert.rejects(askDeepSeek('Hello'), e => e instanceof AgentFailure && e.category === 'configuration');
    await assert.rejects(availableModels(), e => e instanceof AgentFailure && e.category === 'configuration');
  } finally { if (old !== undefined) process.env.DEEPSEEK_API_KEY = old; }
});
test('input and model validation cannot issue an accidental billable request', async () => {
  const old = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = 'unit-test-secret';
  try {
    await assert.rejects(askDeepSeek(''), /Prompt/);
    await assert.rejects(askDeepSeek('test', { model: 'not-a-real-model' }), /Model not present/);
  } finally { if (old === undefined) delete process.env.DEEPSEEK_API_KEY; else process.env.DEEPSEEK_API_KEY = old; }
});
