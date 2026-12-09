// TakeBouHome data API (Cloudflare Worker).
// Holds the GitHub token as a secret and reads/writes the JSON files in the data repo.
//   GET  /data/<collection>   -> the JSON array (supports If-None-Match / ETag)
//   POST /write               -> { collection, ops: [{t:'set'|'update'|'delete'|'replace', id, data, docs}] }
// Writes are applied on the server against the latest file, so two people saving at once don't overwrite each other.

const NAMES = ['users', 'reservations', 'blackouts', 'settings', 'locations'];
const MAX_BODY = 512 * 1024;

function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allow = env.ALLOWED_ORIGIN || '*';
  return {
    'Access-Control-Allow-Origin': allow === '*' ? '*' : allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag',
    'Vary': 'Origin',
    _ok: allow === '*' || origin === allow
  };
}

function json(body, status, h, extra) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, h, extra || {});
  delete headers._ok;
  return new Response(JSON.stringify(body), { status, headers });
}

function gh(env, name) {
  const path = (env.DATA_PATH || 'data/') + name + '.json';
  return {
    url: 'https://api.github.com/repos/' + env.REPO + '/contents/' + path,
    ref: '?ref=' + encodeURIComponent(env.BRANCH || 'main'),
    headers: {
      Authorization: 'Bearer ' + env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'takebouhome-worker',
      'X-GitHub-Api-Version': '2022-11-28'
    }
  };
}

const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
function b64encode(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const isDoc = (d) => d && typeof d === 'object' && !Array.isArray(d);
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 80;

function validateOps(ops) {
  if (!Array.isArray(ops) || !ops.length || ops.length > 200) return 'ops must be 1-200 items';
  for (const o of ops) {
    if (!o || typeof o !== 'object') return 'bad op';
    if (o.t === 'replace') {
      if (!Array.isArray(o.docs) || !o.docs.every((d) => isDoc(d) && validId(d.id))) return 'bad replace';
    } else if (o.t === 'set' || o.t === 'update') {
      if (!validId(o.id) || !isDoc(o.data)) return 'bad ' + o.t;
    } else if (o.t === 'delete') {
      if (!validId(o.id)) return 'bad delete';
    } else return 'unknown op';
  }
  return null;
}

function apply(arr, ops) {
  for (const o of ops) {
    if (o.t === 'replace') { arr = o.docs.slice(); continue; }
    const i = arr.findIndex((d) => d.id === o.id);
    if (o.t === 'set') { const d = Object.assign({}, o.data, { id: o.id }); if (i < 0) arr.push(d); else arr[i] = d; }
    else if (o.t === 'update') { if (i >= 0) arr[i] = Object.assign({}, arr[i], o.data, { id: o.id }); }
    else if (o.t === 'delete') { if (i >= 0) arr.splice(i, 1); }
  }
  return arr;
}

async function handleRead(env, req, name, h) {
  const g = gh(env, name);
  const headers = Object.assign({}, g.headers, { Accept: 'application/vnd.github.raw+json' });
  const inm = req.headers.get('If-None-Match');
  if (inm) headers['If-None-Match'] = inm;
  const r = await fetch(g.url + g.ref, { headers });
  const out = Object.assign({}, h); delete out._ok;
  const etag = r.headers.get('ETag'); if (etag) out.ETag = etag;
  if (r.status === 304) return new Response(null, { status: 304, headers: out });
  if (r.status === 404) { out['Content-Type'] = 'application/json'; return new Response('[]', { status: 200, headers: out }); }
  if (!r.ok) return json({ error: 'GitHub said ' + r.status }, 502, h);
  out['Content-Type'] = 'application/json';
  out['Cache-Control'] = 'no-store';
  return new Response(await r.text(), { status: 200, headers: out });
}

async function handleWrite(env, req, h) {
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'Too large' }, 413, h);
  let msg; try { msg = JSON.parse(text); } catch (e) { return json({ error: 'Bad JSON' }, 400, h); }
  const name = msg && msg.collection;
  if (NAMES.indexOf(name) < 0) return json({ error: 'Unknown collection' }, 400, h);
  const bad = validateOps(msg.ops);
  if (bad) return json({ error: bad }, 400, h);

  const g = gh(env, name);
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(g.url + g.ref, { headers: g.headers });
    let arr = [], sha;
    if (r.ok) { const f = await r.json(); sha = f.sha; try { arr = JSON.parse(b64decode(f.content)); } catch (e) { return json({ error: 'Stored file is not valid JSON' }, 500, h); } }
    else if (r.status !== 404) return json({ error: 'GitHub said ' + r.status + (r.status === 401 ? ' (worker token invalid)' : '') }, 502, h);
    if (!Array.isArray(arr)) arr = [];
    const next = apply(arr, msg.ops);
    const body = { message: 'Update ' + name + '.json (live)', content: b64encode(JSON.stringify(next, null, 2) + '\n'), branch: env.BRANCH || 'main' };
    if (sha) body.sha = sha;
    const p = await fetch(g.url, { method: 'PUT', headers: g.headers, body: JSON.stringify(body) });
    if (p.ok) return json({ ok: true, count: next.length }, 200, h);
    if (p.status !== 409 && p.status !== 422) return json({ error: 'GitHub said ' + p.status + (p.status === 403 || p.status === 404 ? ' (token needs Contents: read and write)' : '') }, 502, h);
  }
  return json({ error: 'Conflict, please retry' }, 409, h);
}

export default {
  async fetch(req, env) {
    const h = cors(env, req);
    if (req.method === 'OPTIONS') { const o = Object.assign({}, h); delete o._ok; return new Response(null, { status: 204, headers: o }); }
    if (!h._ok) return json({ error: 'Origin not allowed' }, 403, h);
    if (!env.GITHUB_TOKEN || !env.REPO) return json({ error: 'Worker is not configured' }, 500, h);
    const path = new URL(req.url).pathname;
    try {
      if (req.method === 'GET' && path.startsWith('/data/')) {
        const name = path.slice(6).replace(/\.json$/, '');
        if (NAMES.indexOf(name) < 0) return json({ error: 'Unknown collection' }, 404, h);
        return await handleRead(env, req, name, h);
      }
      if (req.method === 'POST' && path === '/write') return await handleWrite(env, req, h);
      return json({ error: 'Not found' }, 404, h);
    } catch (e) { return json({ error: 'Server error' }, 500, h); }
  }
};
