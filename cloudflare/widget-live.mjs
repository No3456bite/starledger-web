// One private object per WebDAV destination. Only the relay can reach it.
const limit = 96 * 1024;
const fields = new Set(('config accounts debt income monthNet todayExpense weekExpense yearIncome yearExpense yearNet date month updated budgetRatio name currency asOf period net assets balanceReady expense expenseUnknown budget budgetSpent budgetLeft budgetUnknown').split(' '));

async function decode(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return;
  const reader = request.body.getReader(), bytes = new Uint8Array(limit);
  let size = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    if (size + value.length > limit) { await reader.cancel(); return; }
    bytes.set(value, size);
    size += value.length;
  }
  const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0,size)));
  if (data?.format !== 'starledger-widget' || data.version !== 1 ||
      !Array.isArray(data.ledgers) || !data.ledgers.length ||
      !data.ledgers.some(l => l.name === data.activeLedger) ||
      !data.ledgers.every(l => typeof l.name === 'string' && l.name && l.period?.start && l.period.end &&
        /^\d{4}-\d{2}$/.test(l.period.label) &&
        [l.period.start,l.period.end].every(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)) &&
        ['net','assets','budget','budgetLeft','expense','budgetSpent'].every(k=>l[k]===null||Number.isFinite(l[k])) &&
        Object.keys(l).every(k => fields.has(k)))) return;
  const time = Date.parse(data.backedUpAt);
  if (!Number.isFinite(time) || time > Date.now()+60000) return;
  return {format:data.format,version:1,source:'live',backedUpAt:new Date(time).toISOString(),
    activeLedger:data.activeLedger,ledgers:data.ledgers};
}

export class WidgetSummary {
  constructor(ctx) { this.storage = ctx.storage; }
  async fetch(request) {
    let data;
    if (request.method === 'PUT') {
      try { data = await decode(request); } catch {}
      if (!data) return new Response('Invalid or oversized widget summary', {status:400});
    }
    const current = await this.storage.get('latest');
    if (request.method === 'GET') return current?.data ? Response.json(current.data) : new Response(null,{status:404});
    // A successful full backup supersedes pending summaries from before it started.
    const time = data ? Date.parse(data.backedUpAt) : Number(request.headers.get('X-Backup-Started'));
    if (time < current?.time) return new Response(null,{status:409});
    await this.storage.put('latest',{time,data:data||null});
    return new Response(null,{status:204});
  }
}
