import { parentPort } from 'node:worker_threads';

if (!parentPort) throw new Error('Worker fixture requires parentPort');
parentPort.on('message', (message: unknown) => {
  if (!message || typeof message !== 'object' || !('type' in message)) return;
  if (message.type === 'shutdown') parentPort?.close();
  if (message.type === 'ping') parentPort?.postMessage({ type: 'pong' });
});
console.log('Authorization: Bearer fixture-not-a-real-secret');
parentPort.postMessage({ type: 'ready' });
