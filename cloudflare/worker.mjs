export {WidgetSummary} from './widget-live.mjs';
import {widgetToken, readWidgetBackup} from './widget.mjs';
// StarLedger manual backup relay. Configure credentials as Worker secrets.
const primaryOrigin = 'https://no3456bite.github.io';
const publicPagesOrigin = 'https://starledger-web-dhp.pages.dev';

function pagesOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch {}
  return '';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const secondaryOrigin = pagesOrigin(env.PAGES_ORIGIN);
    if (origin && origin !== primaryOrigin && origin !== publicPagesOrigin && origin !== secondaryOrigin) return new Response('Origin not allowed', { status: 403, headers: { 'Cache-Control': 'no-store', Vary: 'Origin' } });
    const reply = (body, status = 200, extra = {}) => new Response(body, { status, headers: {
      'Access-Control-Allow-Origin': origin || primaryOrigin,
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
      ...extra
    } });
    if (request.method === 'OPTIONS') return reply(null, 204);
    if (!env.SYNC_TOKEN) return reply('Worker secrets are incomplete', 503);
    const isWidget = url.pathname === '/widget';
    const admin = request.headers.get('Authorization') === `Bearer ${env.SYNC_TOKEN}`;
    if (!admin && !(isWidget && request.headers.get('Authorization') === `Bearer ${await widgetToken(env.SYNC_TOKEN)}`)) return reply('Unauthorized', 401);
    if (isWidget && request.method !== 'GET') return reply('Method not allowed', 405);
    if (!['/health', '/status', '/backup', '/widget', '/widget-config', '/widget-live'].includes(url.pathname) || url.search) return reply('Not found', 404);
    if (!env.DAV_FILE_URL || !env.DAV_USERNAME || !env.DAV_PASSWORD) return reply('Worker secrets are incomplete', 503);
    // A separate health check tells the browser whether the Worker itself is reachable.
    if (url.pathname === '/health') return request.method === 'GET' ? reply(JSON.stringify({ ok: true }), 200, { 'Content-Type': 'application/json' }) : reply('Method not allowed', 405);
    let target;
    try {
      target = new URL(env.DAV_FILE_URL);
      if (target.protocol !== 'https:' || target.hostname !== 'dav.jianguoyun.com' || !target.pathname.startsWith('/dav/') || !target.pathname.endsWith('.zip') || target.search || target.hash) throw Error();
    } catch { return reply('Invalid DAV_FILE_URL', 503); }
    const started = Date.now();
    const summary = () => env.WIDGET_SUMMARY.get(env.WIDGET_SUMMARY.idFromName(JSON.stringify([target.href, env.DAV_USERNAME])));
    const internal = 'https://summary.internal/latest';
    if (url.pathname === '/widget-live') {
      if (request.method !== 'PUT') return reply('Method not allowed',405);
      if (!env.WIDGET_SUMMARY) return reply('Summary storage unavailable',503);
      if (request.headers.get('Content-Type') !== 'application/json') return reply('JSON required',415);
      try {
        const result = await summary().fetch(internal,{method:'PUT',body:request.body,duplex:'half'});
        return reply(result.body,result.status);
      } catch { return reply('Summary storage unavailable',503); }
    }
    if (isWidget && env.WIDGET_SUMMARY) {
      try {
        const result = await summary().fetch(internal);
        if (result.ok) return reply(result.body,200,{'Content-Type':'application/json'});
        if (result.status !== 404) return reply('Summary unavailable',503);
      } catch { return reply('Summary unavailable',503); }
    }
    const basic = btoa(String.fromCharCode(...new TextEncoder().encode(`${env.DAV_USERNAME}:${env.DAV_PASSWORD}`)));
    const headers = { Authorization: `Basic ${basic}` };
    if (url.pathname === '/widget-config') return request.method === 'GET' ? reply(JSON.stringify({endpoint: url.origin + '/widget', token: await widgetToken(env.SYNC_TOKEN)}), 200, {'Content-Type': 'application/json'}) : reply('Method not allowed', 405);
    const method = url.pathname === '/status' ? 'HEAD' : request.method;
    if (!['GET', 'HEAD', 'PUT'].includes(method)) return reply('Method not allowed', 405);
    if (method === 'PUT') {
      if (!request.body || request.headers.get('Content-Type') !== 'application/zip') return reply('ZIP required', 400);
      const size = Number(request.headers.get('Content-Length'));
      if (Number.isFinite(size) && size > 50 * 1024 * 1024) return reply('ZIP exceeds 50 MiB', 413);
      headers['Content-Type'] = 'application/zip';
    }
    let upstream;
    const controller = new AbortController();
    const timeout = (method === 'HEAD' || isWidget) ? setTimeout(() => controller.abort(), 12000) : null;
    try {
      upstream = await fetch(target, { method, headers, body: method === 'PUT' ? request.body : undefined, duplex: method === 'PUT' ? 'half' : undefined, redirect: 'manual', signal: controller.signal });
    } catch { return reply(controller.signal.aborted ? 'WebDAV timed out' : 'WebDAV connection failed', controller.signal.aborted ? 504 : 502); }
    finally { if (timeout) clearTimeout(timeout); }
    if (isWidget) {
      if (!upstream.ok) return reply(upstream.status === 404 ? '尚无云备份，请先在网页备份' : '坚果云读取失败', upstream.status === 404 ? 404 : 502);
      try { return reply(JSON.stringify(await readWidgetBackup(upstream)), 200, {'Content-Type': 'application/json'}); }
      catch (error) { return reply(error.message, 409); }
    }
    if (upstream.status === 404 && method === 'HEAD') return reply(JSON.stringify({ exists: false }), 200, { 'Content-Type': 'application/json' });
    if (!upstream.ok) return reply(`WebDAV returned ${upstream.status}`, 502);
    if (method === 'PUT' && env.WIDGET_SUMMARY) {
      try { await summary().fetch(internal,{method:'DELETE',headers:{'X-Backup-Started':String(started)}}); }
      catch { /* A verified upload also queues a fresh summary in the browser. */ }
    }
    if (method === 'HEAD' || method === 'PUT') {
      return reply(JSON.stringify({ exists: true, updatedAt: upstream.headers.get('Last-Modified') || '', etag: upstream.headers.get('ETag') || '', bytes: Number(upstream.headers.get('Content-Length')) || null }), 200, { 'Content-Type': 'application/json' });
    }
    return reply(upstream.body, 200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="StarLedger-cloud-backup.zip"' });
  }
};
