export type Decision = { action: 'ignore' | 'record' | 'wake'; reason: string };
export function parseDecision(text: string): Decision {
  let candidate=text.trim();
  if(!candidate.startsWith('{')||!candidate.endsWith('}')) {const matches=candidate.match(/\{[^{}]*\}/g);if(matches?.length!==1) throw new Error('ambiguous_decision');candidate=matches[0]!;}
  const value = JSON.parse(candidate);
  if (!value || !['ignore','record','wake'].includes(value.action) || typeof value.reason !== 'string' || value.reason.length > 300 || Object.keys(value).some(k => !['action','reason'].includes(k))) throw new Error('invalid_decision');
  return {action:value.action, reason:value.reason};
}
export function pressure(memKb:number, psiAvg10:number):boolean {return memKb < 1572864 || psiAvg10 > 5;}
export function safeSummary(value: unknown, limit=300):string {
  return String(value ?? '').replace(/sk-[A-Za-z0-9_-]+/g,'[redacted]').replace(/(bearer|password|token|api[_-]?key)\s*[:=]?\s*\S+/gi,'[redacted]').replace(/[\x00-\x1f]/g,' ').slice(0,limit);
}
export function failureBackoff(previousCount:number):{failures:number,delayMs:number} {
 const failures=Math.min(30,Math.max(0,Number.isFinite(previousCount)?Math.floor(previousCount):0)+1);
 return {failures,delayMs:Math.min(900000,60000*2**(failures-1))};
}
