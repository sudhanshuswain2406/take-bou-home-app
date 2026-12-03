/* TakeBouHome data layer.
 * Every collection is a JSON array in data/<name>.json (each record has an "id").
 * App code talks to Store.db with collection/doc calls; all reads and writes are
 * plain JSON operations. Edits are kept in this browser (localStorage) until an
 * admin exports them or publishes them to the repository from the Data tab.
 * To move to a real backend later, only this file needs to change. */
(function () {
  var NAMES = ['users', 'reservations', 'blackouts', 'settings'];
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
  function notify(n) { (subs[n] || []).slice().forEach(function (f) { f(); }); }
  function persist(n) {
    dirty[n] = true;
    localStorage.setItem(KEY + n, JSON.stringify(cols[n]));
    notify(n);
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
    try { raw = localStorage.getItem(KEY + n); } catch (e) {}
    if (raw) {
      try { var a = JSON.parse(raw); if (valid(a)) { cols[n] = a; dirty[n] = true; return Promise.resolve(); } } catch (e) {}
    }
    return getJSON('data/' + n + '.json').then(function (a) { cols[n] = valid(a) ? a : []; })
      .catch(function () { cols[n] = []; window.Store.loadError = true; });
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
        this._init = Promise.all([getJSON('data/config.json').catch(function () { self.loadError = true; return DEFAULT_CONFIG; })].concat(NAMES.map(loadOne))).then(function (r) { self.config = r[0]; });
      }
      return this._init;
    }
  };
})();
