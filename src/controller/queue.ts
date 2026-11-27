export interface WakeRequest { id: string; createdAt: string; expiresAt: string; reason: string; context: string }
export function parseWake(value: unknown, now = Date.now()): WakeRequest {
  if (!value || typeof value !== 'object') throw Error('invalid_wake');
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || !/^[a-f0-9-]{36}$/.test(v.id)) throw Error('invalid_id');
  for (const [name, max] of [['reason', 300], ['context', 1500]] as const)
    if (typeof v[name] !== 'string' || v[name].length > max) throw Error('invalid_' + name);
  if (typeof v.createdAt !== 'string' || typeof v.expiresAt !== 'string') throw Error('invalid_time');
  const start = Date.parse(v.createdAt), end = Date.parse(v.expiresAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > now + 30000 || end <= now || end <= start || end - start > 3600000) throw Error('expired_or_invalid_time');
  // Keys and environment dumps are never legitimate inference context.
  if (/sk-[a-zA-Z0-9_-]+|Bearer\s+\S+/i.test(String(v.context) + String(v.reason))) throw Error('credential_shaped_context');
  return { id: v.id, createdAt: v.createdAt, expiresAt: v.expiresAt, reason: v.reason as string, context: v.context as string };
}
export interface Budget { day: string; count: number; lastAt: number }
export function canWake(b: Budget, now = Date.now()): boolean {
  return (b.day !== new Date(now).toISOString().slice(0, 10) || b.count < 6) && now - b.lastAt >= 600000;
}
