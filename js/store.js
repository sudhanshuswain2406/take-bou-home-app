/* TakeBouHome data layer.
 * Every collection is a JSON array in data/<name>.json (each record has an "id").
 * App code talks to Store.db with collection/doc calls; all reads and writes are
 * plain JSON operations. Edits are kept in this browser (localStorage) until an
 * admin exports them or publishes them to the repository from the Data tab.
 * To move to a real backend later, only this file needs to change. */
(function () {
  var NAMES = ['users', 'reservations', 'blackouts', 'settings', 'locations'];
  var LOCS = []; // live list of location names, mutated in place so holders of the reference stay current
  function syncLocs() {
    var names = (cols.locations || []).map(function (d) { return d.name; }).filter(Boolean);
    if (!names.length && window.Store.locFallback) names = (window.Store.config && window.Store.config.locations) || [];
    LOCS.length = 0; names.forEach(function (x) { LOCS.push(x); });
  }
  var KEY = 'tbh:col:';
  var cols = {}, dirty = {}, subs = {};
  var DEFAULT_CONFIG = {
    appName: 'TakeBouHome', locations: [],
    contacts: { chatWhatsApp: '', supportWhatsApp: '', supportMessage: '' },
    taglines: ['Bou is coming… with her aura ✨'],
    celebrations: ['Yay, {n}! Bou is coming 🧳✨']
  };

  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function idx(n, id) { for (var i = 0; i < cols[n].length; i++) if (cols[n][i].id === id) return i; return -1; }
  function valid(a) { return Array.isArray(a) && a.every(function (d) { return d && typeof d.id === 'string' && d.id; }); }
  function getJSON(path) {
    return fetch(path, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' (' + r.status + ')');
      return r.json();
    });
  }
  function docSnap(n, id) {
    var i = idx(n, id), d = i < 0 ? null : clone(cols[n][i]);
    if (d) delete d.id;
    return { id: id, exists: !!d, data: function () { return d ? clone(d) : undefined; } };
  }
  function colSnap(n) { return { docs: cols[n].map(function (d) { return docSnap(n, d.id); }) }; }
  function notify(n) { if (n === 'locations') syncLocs(); (subs[n] || []).slice().forEach(function (f) { f(); }); }
  function persist(n) {
    dirty[n] = true;
    localStorage.setItem(KEY + n, JSON.stringify(cols[n]));
    notify(n);
    queueSync(n);
  }

  // ---- Live sync: every write is committed to the repo's JSON file (debounced) ----
  var AUTO = 'tbh:autosync', timers = {}, running = {}, again = {}, lastWrite = {};
  function autoCfg() {
    try { var c = JSON.parse(localStorage.getItem(AUTO) || 'null'); if (c && c.repo && c.token) return c; } catch (e) {}
    var s = window.Store && window.Store.config && window.Store.config.sync; // shared config from data/config.json
    return s && s.repo && s.token ? { repo: s.repo, branch: s.branch || 'main', path: s.path || 'data/', token: s.token } : null;
  }
  function ghHeaders(c, raw) {
    var h = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' };
    if (c.token) h.Authorization = 'Bearer ' + c.token;
    return h;
  }
  function ghUrl(c, n) { return 'https://api.github.com/repos/' + c.repo + '/contents/' + c.path + n + '.json'; }
  function setSyncState(s, msg) {
    window.Store.syncState = { status: s, message: msg || '' };
    window.dispatchEvent(new CustomEvent('tbh-sync', { detail: window.Store.syncState }));
    if (s === 'error') console.error('TakeBouHome live save failed:', msg);
    var el = document.getElementById('tbhSync');
    if (!el && document.body) {
      el = document.createElement('div'); el.id = 'tbhSync';
      el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;max-width:80vw;padding:6px 10px;border-radius:8px;font:12px system-ui,sans-serif;color:#fff;display:none';
      document.body.appendChild(el);
    }
    if (el) {
      el.style.display = s === 'off' || s === 'saved' ? 'none' : 'block';
      el.style.background = s === 'error' ? '#b3261e' : '#555';
      el.textContent = s === 'error' ? 'Not saved to GitHub: ' + msg : s === 'saving' ? 'Saving…' : 'Changes waiting to save…';
    }
  }
  function queueSync(n) {
    if (!autoCfg()) return;
    clearTimeout(timers[n]);
    setSyncState('pending');
    timers[n] = setTimeout(function () { flush(n); }, 300);
  }
  async function flush(n) {
    var c = autoCfg(); if (!c) return;
    if (running[n]) { again[n] = true; return; }
    running[n] = true; setSyncState('saving');
    try {
      for (var attempt = 0; attempt < 3; attempt++) {
        var text = window.Store.toJSON(n), url = ghUrl(c, n);
        var r = await fetch(url + '?ref=' + encodeURIComponent(c.branch), { headers: ghHeaders(c), cache: 'no-store' });
        var body = { message: 'Update ' + n + '.json (live)', content: b64(text), branch: c.branch };
        if (r.ok) body.sha = (await r.json()).sha;
        else if (r.status === 401) throw new Error('GitHub rejected the token (401). It is invalid, expired or revoked. Create a new one.');
        else if (r.status !== 404) throw new Error('GitHub said ' + r.status);
        var p = await fetch(url, { method: 'PUT', headers: ghHeaders(c), body: JSON.stringify(body) });
        if (p.ok) { lastWrite[n] = Date.now(); if (window.Store.toJSON(n) === text) delete dirty[n]; break; }
        if (p.status === 401) throw new Error('GitHub rejected the token (401). It is invalid, expired or revoked. Create a new one.');
        if (p.status === 403 || p.status === 404) throw new Error('GitHub refused the write (' + p.status + '). Check the token has Contents: read and write on ' + c.repo + '.');
        if (p.status !== 409 && p.status !== 422) { var j = {}; try { j = await p.json(); } catch (e) {} throw new Error(j.message || 'GitHub said ' + p.status); }
        if (attempt === 2) throw new Error('Conflict saving ' + n + '.json, will retry on next change');
      }
      setSyncState('saved');
    } catch (e) { setSyncState('error', e.message); }
    running[n] = false;
    if (again[n]) { again[n] = false; flush(n); }
  }
  // Pull the latest committed copy (GitHub API, not the cached Pages build) for collections with no unsaved edits.
  function readCfg() {
    var c = autoCfg(); if (c) return c;
    var s = window.Store.config && window.Store.config.sync;
    return s && s.repo ? { repo: s.repo, branch: s.branch || 'main', path: s.path || 'data/', token: '' } : null;
  }
  async function pullRemote(n) {
    var c = readCfg(); if (!c) return false;
    if (dirty[n] && autoCfg() || running[n] || Date.now() - (lastWrite[n] || 0) < 60000) return false; // never overwrite unsaved/just-saved edits (API reads can lag a commit)
    try {
      var u = ghUrl(c, n) + '?ref=' + encodeURIComponent(c.branch);
      var r = await fetch(u, { headers: ghHeaders(c, true), cache: 'no-store' });
      if (r.status === 401 && c.token) r = await fetch(u, { headers: ghHeaders({}, true), cache: 'no-store' }); // bad token: read publicly
      if (!r.ok) return false;
      var a = await r.json();
      if (!valid(a)) return false;
      if (dirty[n] && autoCfg() || running[n]) return false; // edited while we were fetching
      cols[n] = a; localStorage.setItem(KEY + n, JSON.stringify(a)); delete dirty[n]; return true;
    } catch (e) { return false; }
  }
  function listen(n, cb) {
    var f = function () { cb(); };
    (subs[n] = subs[n] || []).push(f);
    setTimeout(f, 0);
    return function () { subs[n] = subs[n].filter(function (x) { return x !== f; }); };
  }

  var db = {
    collection: function (n) {
      return {
        get: function () { return Promise.resolve(colSnap(n)); },
        onSnapshot: function (ok) { return listen(n, function () { ok(colSnap(n)); }); },
        doc: function (id) {
          return {
            get: function () { return Promise.resolve(docSnap(n, id)); },
            onSnapshot: function (ok) { return listen(n, function () { ok(docSnap(n, id)); }); },
            set: function (v) {
              try {
                var d = Object.assign(clone(v), { id: id }), i = idx(n, id);
                if (i < 0) cols[n].push(d); else cols[n][i] = d;
                persist(n);
                return Promise.resolve();
              } catch (e) { return Promise.reject(e); }
            },
            update: function (v) {
              try {
                var i = idx(n, id);
                if (i < 0) return Promise.reject(new Error('not-found'));
                Object.assign(cols[n][i], clone(v), { id: id });
                persist(n);
                return Promise.resolve();
              } catch (e) { return Promise.reject(e); }
            },
            delete: function () {
              try {
                var i = idx(n, id);
                if (i >= 0) { cols[n].splice(i, 1); persist(n); }
                return Promise.resolve();
              } catch (e) { return Promise.reject(e); }
            }
          };
        }
      };
    }
  };

  function loadOne(n) {
    var raw = null;
    if (readCfg()) {
      return pullRemote(n).then(function (ok) { if (!ok) return loadLocalOrRepo(n); });
    }
    return loadLocalOrRepo(n);
  }
  function loadLocalOrRepo(n) {
    var raw = null;
    try { raw = localStorage.getItem(KEY + n); } catch (e) {}
    if (raw) {
      try { var a = JSON.parse(raw); if (valid(a)) { cols[n] = a; dirty[n] = true; return Promise.resolve(); } } catch (e) {}
    }
    return getJSON('data/' + n + '.json').then(function (a) { cols[n] = valid(a) ? a : []; })
      .catch(function () { cols[n] = []; if (n === 'locations') window.Store.locFallback = true; else window.Store.loadError = true; });
  }

  // Keep other open tabs in sync.
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key.indexOf(KEY) !== 0) return;
    var n = e.key.slice(KEY.length);
    if (NAMES.indexOf(n) < 0) return;
    try {
      if (e.newValue) { cols[n] = JSON.parse(e.newValue); dirty[n] = true; }
      else { delete dirty[n]; getJSON('data/' + n + '.json').then(function (a) { cols[n] = a; notify(n); }); return; }
    } catch (x) { return; }
    notify(n);
  });

  function b64(text) { return btoa(unescape(encodeURIComponent(text))); }

  window.Store = {
    db: db,
    config: null,
    locs: LOCS,
    names: function () { return NAMES.slice(); },
    dirtyNames: function () { return NAMES.filter(function (n) { return dirty[n]; }); },
    toJSON: function (n) { return JSON.stringify(cols[n], null, 2) + '\n'; },
    replace: function (n, arr) {
      if (NAMES.indexOf(n) < 0) throw new Error('Unknown collection ' + n);
      if (!valid(arr)) throw new Error(n + '.json must be an array of records that each have an "id".');
      cols[n] = clone(arr); persist(n);
    },
    discardLocal: function () {
      return Promise.all(NAMES.map(function (n) {
        try { localStorage.removeItem(KEY + n); } catch (e) {}
        delete dirty[n];
        return getJSON('data/' + n + '.json').then(function (a) { cols[n] = valid(a) ? a : []; notify(n); });
      }));
    },
    autoSyncConfig: function () { return autoCfg(); },
    setAutoSync: function (c) {
      try { if (c) localStorage.setItem(AUTO, JSON.stringify(c)); else localStorage.removeItem(AUTO); } catch (e) {}
      setSyncState(c ? 'saved' : 'off');
    },
    syncNow: function () { return Promise.all(NAMES.filter(function (n) { return dirty[n]; }).map(flush)); },
    refresh: function () {
      return Promise.all(NAMES.filter(function (n) { return !dirty[n] && !running[n]; }).map(function (n) {
        return pullRemote(n).then(function (ok) { if (ok) notify(n); });
      }));
    },
    pushToGitHub: async function (c, names) {
      var h = { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json' };
      for (var i = 0; i < names.length; i++) {
        var url = 'https://api.github.com/repos/' + c.repo + '/contents/' + c.path + names[i] + '.json';
        var r = await fetch(url + '?ref=' + encodeURIComponent(c.branch), { headers: h });
        var body = { message: 'Update ' + names[i] + '.json from TakeBouHome admin', content: b64(Store.toJSON(names[i])), branch: c.branch };
        if (r.ok) body.sha = (await r.json()).sha; else if (r.status !== 404) throw new Error('GitHub said ' + r.status);
        var p = await fetch(url, { method: 'PUT', headers: h, body: JSON.stringify(body) });
        if (!p.ok) { var j = {}; try { j = await p.json(); } catch (e) {} throw new Error(j.message || 'GitHub said ' + p.status); }
      }
    },
    init: function () {
      if (!this._init) {
        var self = this;
        this._init = getJSON('data/config.json').catch(function () { self.loadError = true; return DEFAULT_CONFIG; })
          .then(function (cfg) { self.config = cfg; return Promise.all(NAMES.map(loadOne)); })
          .then(function () {
            syncLocs();
            // Poll the repo so other browsers' changes show up here.
            if (readCfg()) setInterval(function () { if (!document.hidden) self.refresh(); }, 30000);
          });
      }
      return this._init;
    }
  };
})();
