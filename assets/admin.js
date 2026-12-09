/* ================================================================== admin ==

   The dashboard. Runs entirely in the browser, talking to:
     - Supabase  (sign-in, and the projects / media / categories tables). What
                 this page may read or change is decided by the database's own
                 rules (supabase/schema.sql), not by this file: a person who is
                 not an admin gets nothing back even if they edit this code.
     - /api/*    two small server functions that hold the Cloudinary secret:
                 one signs an upload, one deletes files.
     - Cloudinary directly, for the files themselves (never through our server).

   Everything that comes from the database is put on the page with
   textContent / DOM calls, never innerHTML, so nothing typed into a title or a
   caption can run as code.
   ========================================================================= */

(function () {
  'use strict';

  const cfg = window.OPULA_CONFIG || {};
  const app = document.getElementById('app');

  const MB = 1024 * 1024;
  const IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif', 'heic', 'heif'];
  const VIDEO_EXT = ['mp4', 'mov', 'webm', 'm4v'];
  const MAX_IMAGE = (cfg.maxImageMB || 10) * MB;
  const MAX_VIDEO = (cfg.maxVideoMB || 100) * MB;
  const CHUNK_AT = 40 * MB;          // larger files go up in pieces
  const CHUNK = 20 * MB;             // Cloudinary needs >= 5 MB per piece
  const CONCURRENCY = 3;             // files uploading at once
  // What to do about a video over the limit (Cloudinary's free plan stops at 100 MB).
  const SMALLER = 'Make a smaller copy first: on a Mac, open it in QuickTime Player, choose File > Export As > 1080p, and upload that copy.';

  /* ------------------------------------------------------------- helpers -- */

  function h(tag, props) {
    const el = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      const v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = v;
      else if (k === 'style') el.setAttribute('style', v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid === null || kid === undefined || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(function (k) { append(el, k); });
    else el.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function field(label, input, hint, id) {
    return h('div', { class: 'field' },
      h('label', { for: id }, label), input, hint ? h('span', { class: 'hint', text: hint }) : null);
  }

  function toast(msg, kind) {
    const box = document.getElementById('toasts');
    const t = h('div', { class: 'toast ' + (kind || ''), text: msg });
    box.appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'bad' ? 9000 : 4500);
  }

  function modal(opts) {
    return new Promise(function (resolve) {
      const back = h('div', { class: 'modal-back', role: 'presentation' });
      const done = function (v) { back.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = function (e) { if (e.key === 'Escape') done(false); };
      const ok = h('button', { class: 'btn ' + (opts.danger ? 'btn-danger' : 'btn-gold'), type: 'button', text: opts.ok || 'OK', onclick: function () { done(true); } });
      const no = h('button', { class: 'btn btn-quiet', type: 'button', text: opts.cancel || 'Cancel', onclick: function () { done(false); } });
      back.appendChild(h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title },
        h('h3', { text: opts.title }), h('p', { class: 'muted', text: opts.body || '' }),
        h('div', { class: 'acts' }, opts.noCancel ? null : no, ok)));
      back.addEventListener('click', function (e) { if (e.target === back) done(false); });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(back);
      (opts.danger ? no : ok).focus();
    });
  }

  function slugify(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  }

  /* Turn a failure into something a non-technical person can act on. */
  function explain(err) {
    if (!err) return 'Something went wrong.';
    const msg = err.message || String(err);
    if (err.code === '23505' || /duplicate|already exists/i.test(msg)) return 'That web address (slug) is already used by another project. Change it and save again.';
    if (err.code === '42501' || /row-level security|not an admin|permission/i.test(msg)) return 'You are not allowed to do that. Sign out and in again; if it continues, ask the site owner to check your admin access.';
    if (/Failed to fetch|NetworkError|Network error/i.test(msg)) return 'Network problem. Check your connection and try again.';
    if (err.code === '23514') return 'One of the values is not allowed (for example the web address may only use lowercase letters, numbers and dashes).';
    return msg;
  }

  /* ---------------------------------------------------------- start-up ---- */

  function notice(title, bodyKids, bad) {
    clear(app);
    app.appendChild(h('div', { class: 'login' }, h('h1', { text: title }),
      h('div', { class: 'notice' + (bad ? ' bad' : '') }, bodyKids)));
  }

  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    notice('Not set up yet', ['Open ', h('code', { text: 'assets/config.js' }), ' and fill in ',
      h('code', { text: 'supabaseUrl' }), ' and ', h('code', { text: 'supabaseAnonKey' }),
      '. The steps are in docs/BACKEND_SETUP.md.']);
    return;
  }
  if (!window.supabase || !window.supabase.createClient) {
    notice('Could not load', ['A required library did not load (check your internet connection and reload).'], true);
    return;
  }

  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  const state = {
    user: null, categories: [], projects: [], view: 'login', tab: 'projects',
    filter: { q: '', status: 'all' }, loginMessage: '', entering: false,
  };

  const whoEl = document.getElementById('who');
  const outBtn = document.getElementById('signout');
  const siteBtn = document.getElementById('viewsite');
  outBtn.addEventListener('click', function () { sb.auth.signOut(); });

  function chrome(signedIn) {
    outBtn.hidden = !signedIn; siteBtn.hidden = !signedIn;
    whoEl.textContent = signedIn && state.user ? state.user.email : '';
  }

  /* Ask our server functions to do something only they may do. The caller's
     own sign-in token goes with the request; the server checks it against the
     database before acting. */
  async function api(path, body) {
    const s = (await sb.auth.getSession()).data.session;
    if (!s) throw new Error('Your session has ended. Please sign in again.');
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token },
      body: JSON.stringify(body),
    });
    let data = {};
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) throw new Error(data.error || 'The server said no (' + res.status + ').');
    return data;
  }

  // The sign-out event can arrive a moment after our own code has already put
  // the sign-in form (and its message) on screen; only react if we are not
  // already there, or the message would be wiped.
  sb.auth.onAuthStateChange(function (evt) {
    if (evt === 'SIGNED_OUT' && !state.entering && state.view !== 'login') { state.user = null; showLogin(); }
  });

  /* Opened from an email Supabase sent (a "choose a new password" link, or an
     invitation to become an admin): Supabase sends the browser back here with
     a short-lived sign-in in the address (#access_token=…&type=recovery). It
     is read once and wiped from the address bar straight away. */
  function fromEmailLink() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (!p.get('access_token') && !p.get('error') && !p.get('error_description')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    return p;
  }
  const LINK_USED = 'That link has expired or was already used. Press “Forgot your password?” to get a new one.';

  async function boot() {
    const link = fromEmailLink();
    if (link) {
      if (!link.get('access_token')) { state.loginMessage = LINK_USED; showLogin(); return; }
      const r = await sb.auth.setSession({ access_token: link.get('access_token'), refresh_token: link.get('refresh_token') || '' });
      if (r.error || !r.data.session) { state.loginMessage = unreachable(r.error) ? OFFLINE : LINK_USED; showLogin(); return; }
      const type = link.get('type');
      if (type === 'recovery' || type === 'invite') { showNewPassword(r.data.session, type === 'invite'); return; }
      await enter(r.data.session);
      return;
    }
    const s = (await sb.auth.getSession()).data.session;
    if (s) await enter(s); else showLogin();
  }

  async function enter(session) {
    state.entering = true;
    try {
      const r = await sb.rpc('is_admin');
      // Could not ask at all (no internet, or the database is paused): say so
      // and stay signed in, so a reload works once it is back. Before, this
      // signed the owner out and called them "not an admin".
      if (r.error && (!r.status || r.status >= 500 || /fetch|network|load failed/i.test(r.error.message || ''))) {
        state.loginMessage = 'Cannot reach the website’s database right now. Check your internet connection and reload this page. '
          + 'If it keeps happening, the Supabase project is probably paused: open supabase.com/dashboard, choose the project and press Restore.';
        state.user = null; chrome(false); showLogin();
        return;
      }
      if (r.error || r.data !== true) {
        await sb.auth.signOut();
        state.loginMessage = 'This account is not set up as an admin. Ask the site owner to add you.';
        state.user = null; chrome(false); showLogin();
        return;
      }
      state.user = session.user; chrome(true);
      await Promise.all([loadCategories(), loadProjects()]);
      state.tab = 'projects'; showList();
    } catch (e) {
      notice('Could not load', [explain(e)], true);
    } finally { state.entering = false; }
  }

  /* ---------------------------------------------------------------- data -- */

  async function loadCategories() {
    const r = await sb.from('categories').select('*').order('sort_order').order('name');
    if (r.error) throw r.error;
    state.categories = r.data;
  }

  async function loadProjects() {
    const r = await sb.from('projects')
      .select('id,slug,title,status,featured,is_story,sort_order,created_at,category_id,location,'
        + 'category:categories(name),cover:media!projects_cover_fk(id,type,thumb_url,url),'
        + 'media_count:media!media_project_id_fkey(count)')
      .order('created_at', { ascending: false }).limit(2000);
    if (r.error) throw r.error;
    state.projects = r.data;
  }

  async function removeFiles(rows) {
    // Delete from Cloudinary in batches; returns how many could not be removed.
    let failed = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200).map(function (m) { return { public_id: m.public_id, resource_type: m.type }; });
      failed += (await api('/api/delete-asset', { items: batch })).failed;
    }
    return failed;
  }

  /* --------------------------------------------------------------- login -- */

  /* The database could not be reached at all (no connection, the Supabase
     project paused or gone, a server error), as opposed to a wrong password.
     They need different words: the first is not the person's fault, and no
     password would have worked. */
  function unreachable(e) {
    return !!e && (e.name === 'AuthRetryableFetchError' || !e.status || e.status >= 500);
  }
  const OFFLINE = 'Cannot reach the website’s database right now, so nobody can sign in (your password was not checked). '
    + 'Check your internet connection. If it keeps happening, the Supabase project is probably paused: '
    + 'open supabase.com/dashboard, choose the project and press Restore.';
  const msgLine = function (text) {
    return h('p', { class: 'err', role: 'alert', style: 'color:var(--bad);font-size:13px;min-height:1.2em' }, text || '');
  };

  function showLogin() {
    state.view = 'login'; chrome(false);
    clear(app);
    const email = h('input', { type: 'email', id: 'em', autocomplete: 'username', required: true, value: state.email || '' });
    const pass = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', required: true });
    const err = msgLine(state.loginMessage);
    state.loginMessage = '';
    const btn = h('button', { class: 'btn btn-gold', type: 'submit', text: 'Sign in' });
    const forgot = h('button', {
      class: 'linkish', type: 'button', id: 'forgot', text: 'Forgot your password?',
      onclick: function () { state.email = email.value.trim(); showForgot(); },
    });
    const form = h('form', {
      class: 'login', novalidate: true,
      onsubmit: async function (e) {
        e.preventDefault();
        err.textContent = '';
        if (!email.value.trim() || !pass.value) { err.textContent = 'Enter your email and password.'; return; }
        btn.disabled = true; btn.textContent = 'Signing in…';
        const r = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        btn.disabled = false; btn.textContent = 'Sign in';
        if (r.error) {
          if (unreachable(r.error)) { err.textContent = OFFLINE; return; }
          err.textContent = 'That email or password is not right.'; pass.value = ''; pass.focus(); return;
        }
        state.email = '';
        await enter(r.data.session);
      },
    },
      h('h1', { text: 'Sign in' }),
      h('p', { class: 'muted', text: 'Manage the photos and videos on the website.' }),
      field('Email', email, null, 'em'), field('Password', pass, null, 'pw'), err,
      h('div', { class: 'login-acts' }, btn, forgot),
      h('p', { class: 'muted login-note', text: 'Once signed in, you stay signed in on this browser until you press Sign out. Your browser can also offer to save the password.' }));
    app.appendChild(form);
    (email.value ? pass : email).focus();
  }

  /* Forgot the password: Supabase emails a link to choose a new one. It says
     the same thing whether or not the email belongs to an admin, so nobody
     can use this form to find out who the admins are. */
  function showForgot() {
    state.view = 'forgot'; chrome(false);
    clear(app);
    const email = h('input', { type: 'email', id: 'fem', autocomplete: 'username', required: true, value: state.email || '' });
    const msg = msgLine('');
    const btn = h('button', { class: 'btn btn-gold', type: 'submit', text: 'Send the link' });
    const back = h('button', {
      class: 'btn btn-quiet', type: 'button', text: 'Back to sign in',
      onclick: function () { state.email = email.value.trim(); showLogin(); },
    });
    const form = h('form', {
      class: 'login', novalidate: true,
      onsubmit: async function (e) {
        e.preventDefault();
        msg.textContent = ''; msg.style.color = 'var(--bad)';
        const addr = email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { msg.textContent = 'Enter the email you sign in with.'; return; }
        btn.disabled = true; btn.textContent = 'Sending…';
        const r = await sb.auth.resetPasswordForEmail(addr, { redirectTo: location.origin + location.pathname });
        btn.disabled = false; btn.textContent = 'Send the link';
        if (r.error) {
          if (r.error.status === 429) msg.textContent = 'Too many tries for now. Wait a few minutes, then try again.';
          else if (unreachable(r.error)) msg.textContent = OFFLINE;
          else msg.textContent = explain(r.error);
          return;
        }
        state.email = addr;
        msg.style.color = 'var(--ok)';
        msg.textContent = 'Sent. If ' + addr + ' is an admin account, an email with a link to choose a new password is on its way. '
          + 'Check the inbox (and the spam folder), and open the link on this computer.';
      },
    },
      h('h1', { text: 'Forgot your password?' }),
      h('p', { class: 'muted', text: 'Enter the email you sign in with, and we will email it a link to choose a new password.' }),
      field('Email', email, null, 'fem'), msg, h('div', { class: 'login-acts' }, btn, back));
    app.appendChild(form);
    email.focus();
  }

  /* Back from the emailed link: choose the new password (or, for someone
     invited as an admin, their first one), then straight into the dashboard. */
  function showNewPassword(session, invited) {
    state.view = 'reset'; chrome(false);
    clear(app);
    const addr = (session.user && session.user.email) || '';
    // For the browser's password manager: which account this password is for.
    const who = h('input', { type: 'email', autocomplete: 'username', value: addr, readonly: true, tabindex: '-1', 'aria-hidden': 'true', style: 'display:none' });
    const p1 = h('input', { type: 'password', id: 'np1', autocomplete: 'new-password', required: true });
    const p2 = h('input', { type: 'password', id: 'np2', autocomplete: 'new-password', required: true });
    const err = msgLine('');
    const btn = h('button', { class: 'btn btn-gold', type: 'submit', text: 'Save and sign in' });
    const form = h('form', {
      class: 'login', novalidate: true,
      onsubmit: async function (e) {
        e.preventDefault();
        err.textContent = '';
        if (p1.value.length < 8) { err.textContent = 'Use at least 8 characters.'; return; }
        if (p1.value !== p2.value) { err.textContent = 'The two passwords are not the same.'; return; }
        btn.disabled = true; btn.textContent = 'Saving…';
        const r = await sb.auth.updateUser({ password: p1.value });
        btn.disabled = false; btn.textContent = 'Save and sign in';
        if (r.error) {
          if (unreachable(r.error)) err.textContent = OFFLINE;
          else if (r.error.code === 'same_password') err.textContent = 'That is the password you have now. Choose a different one.';
          else if (r.error.code === 'weak_password' || r.error.name === 'AuthWeakPasswordError') err.textContent = 'That password is too easy to guess. Choose a longer one.';
          else err.textContent = explain(r.error);
          return;
        }
        toast('Your new password is saved.', 'ok');
        await enter((await sb.auth.getSession()).data.session || session);
      },
    },
      h('h1', { text: invited ? 'Choose your password' : 'Choose a new password' }),
      h('p', { class: 'muted', text: 'For ' + addr + '. You will sign in with it from now on.' }),
      who, field('New password', p1, 'At least 8 characters.', 'np1'), field('Type it again', p2, null, 'np2'), err,
      h('div', { class: 'login-acts' }, btn));
    app.appendChild(form);
    p1.focus();
  }

  /* ---------------------------------------------------------------- tabs -- */

  function tabs() {
    function t(id, label) {
      return h('button', {
        class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(state.tab === id), text: label,
        onclick: function () { state.tab = id; ({ projects: showList, stories: showStories, categories: showCategories, film: showFilm })[id](); },
      });
    }
    return h('div', { class: 'tabs', role: 'tablist' }, t('projects', 'Projects'), t('stories', 'Real Celebrations'),
      t('categories', 'Categories'), t('film', 'Home film'));
  }

  // Back to the list of the tab the person came from (Projects or Real Celebrations).
  function back() { if (state.tab === 'stories') showStories(); else showList(); }

  /* ---------------------------------------------------------------- list -- */

  function showList() {
    state.view = 'list'; clear(app);
    const q = h('input', { type: 'search', placeholder: 'Search projects…', 'aria-label': 'Search projects', value: state.filter.q });
    const st = h('select', { 'aria-label': 'Filter by status' },
      h('option', { value: 'all', text: 'All', selected: state.filter.status === 'all' }),
      h('option', { value: 'published', text: 'Published', selected: state.filter.status === 'published' }),
      h('option', { value: 'draft', text: 'Drafts', selected: state.filter.status === 'draft' }));
    const list = h('ul', { class: 'plist' });
    const draw = function () {
      state.filter.q = q.value; state.filter.status = st.value;
      const needle = q.value.trim().toLowerCase();
      const all = state.projects.filter(function (p) { return p.slug !== FILM_SLUG; });   // the home film has its own tab
      const rows = all.filter(function (p) {
        return (st.value === 'all' || p.status === st.value)
          && (!needle || (p.title + ' ' + p.slug + ' ' + (p.category ? p.category.name : '')).toLowerCase().indexOf(needle) !== -1);
      });
      clear(list);
      if (!rows.length) {
        list.appendChild(h('li', { class: 'empty' }, all.length
          ? 'No projects match.' : 'No projects yet. Click “New project” to add the first one.'));
      }
      rows.forEach(function (p) { list.appendChild(projectRow(p)); });
    };
    q.addEventListener('input', draw); st.addEventListener('change', draw);

    app.appendChild(h('div', { class: 'head' }, h('h1', { text: 'Website content' }),
      h('button', { class: 'btn btn-gold', type: 'button', text: '+ New project', onclick: function () { showEditor(null); } })));
    app.appendChild(tabs());
    app.appendChild(h('div', { class: 'tools' }, q, st));
    app.appendChild(list);
    draw();
  }

  function projectRow(p, opts) {
    const story = !!(opts && opts.story);      // a row in the Real Celebrations tab
    const media = p.media_count && p.media_count[0] ? p.media_count[0].count : 0;
    const cover = p.cover;
    const thumb = h('div', { class: 'thumb' });
    if (cover && (cover.thumb_url || cover.url) && cover.type !== 'video') thumb.style.backgroundImage = 'url("' + (cover.thumb_url || cover.url).replace(/"/g, '%22') + '")';
    else if (cover && cover.thumb_url) thumb.style.backgroundImage = 'url("' + cover.thumb_url.replace(/"/g, '%22') + '")';
    if (cover && cover.type === 'video') thumb.appendChild(h('span', { class: 'pill badge-v', text: 'Video' }));

    const warn = !cover && p.status === 'published';
    const row = h('li', { class: 'prow' }, thumb,
      h('div', null,
        h('div', { class: 'ptitle' }, p.featured ? h('span', { class: 'star', title: 'Featured', text: '★ ' }) : null, p.title),
        h('div', { class: 'pmeta' },
          h('span', { class: 'pill ' + (p.status === 'published' ? 'live' : 'draft'), text: p.status === 'published' ? 'Published' : 'Draft' }),
          p.is_story && !story ? h('span', { class: 'pill story', text: 'Celebration' }) : null,
          p.category ? h('span', { text: p.category.name }) : story ? null : h('span', { class: 'pill warn', text: 'No category' }),
          h('span', { text: media + (media === 1 ? ' file' : ' files') }),
          warn ? h('span', { class: 'pill warn', text: 'No cover — will not show' }) : null)),
      h('div', { class: 'pact' },
        story ? h('button', { class: 'icon-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', text: '↑',
          disabled: opts.i === 0, onclick: function () { moveStory(opts.all, opts.i, -1); } }) : null,
        story ? h('button', { class: 'icon-btn', type: 'button', title: 'Move down', 'aria-label': 'Move down', text: '↓',
          disabled: opts.i === opts.all.length - 1, onclick: function () { moveStory(opts.all, opts.i, 1); } }) : null,
        h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: 'Edit', onclick: function () { showEditor(p.id, story); } }),
        story ? null : h('button', {
          class: 'btn btn-quiet btn-small', type: 'button', text: p.featured ? '★ Unfeature' : '☆ Feature',
          onclick: async function (e) { await guarded(e.target, async function () { await patchProject(p, { featured: !p.featured }); }); },
        }),
        h('button', {
          class: 'btn btn-quiet btn-small', type: 'button', text: p.status === 'published' ? 'Unpublish' : 'Publish',
          onclick: async function (e) {
            await guarded(e.target, async function () {
              if (p.status !== 'published' && !p.cover) { toast('Add at least one photo or video before publishing.', 'bad'); return; }
              await patchProject(p, { status: p.status === 'published' ? 'draft' : 'published' });
            });
          },
        }),
        h('button', { class: 'btn btn-danger btn-small', type: 'button', text: 'Delete', onclick: function () { deleteProject(p); } })));
    return row;
  }

  async function guarded(btn, fn) {
    const label = btn.textContent;
    btn.disabled = true;
    try { await fn(); } catch (e) { toast(explain(e), 'bad'); }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  async function patchProject(p, patch) {
    const r = await sb.from('projects').update(patch).eq('id', p.id);
    if (r.error) throw r.error;
    Object.assign(p, patch);
    toast('Saved.', 'ok');
    if (state.view === 'list' || state.view === 'stories') back();
  }

  async function deleteProject(p) {
    const ok = await modal({
      title: 'Delete “' + p.title + '”?',
      body: 'This permanently removes the project and every photo and video in it, from the website and from storage. It cannot be undone.',
      ok: 'Delete project', danger: true,
    });
    if (!ok) return;
    try {
      // Supabase returns at most 1000 rows per request; a bulk-uploaded
      // project can hold thousands, and every file must be removed from
      // storage before the rows go, or the rest would be orphaned there.
      const files = [];
      for (let from = 0; ; from += 1000) {
        const m = await sb.from('media').select('id,public_id,type').eq('project_id', p.id).order('id').range(from, from + 999);
        if (m.error) throw m.error;
        files.push.apply(files, m.data);
        if (m.data.length < 1000) break;
      }
      // The project (and with it its media rows) goes first, then the files.
      // The other way round, a failed delete left the live site showing
      // pictures whose files were already gone; a leftover file is harmless.
      const r = await sb.from('projects').delete().eq('id', p.id);
      if (r.error) throw r.error;
      state.projects = state.projects.filter(function (x) { return x.id !== p.id; });
      let failed = 0;
      if (files.length) {
        try { failed = await removeFiles(files); } catch (e) { failed = files.length; }
      }
      if (failed) toast('Project deleted. ' + failed + ' file' + (failed === 1 ? '' : 's') + ' could not be removed from storage and will stay there until removed by hand.', 'bad');
      else toast('Project deleted.', 'ok');
      back();
    } catch (e) { toast(explain(e), 'bad'); }
  }

  /* --------------------------------------------------- real celebrations -- */

  /* The projects ticked "Celebration story": the cards under "Real
     Celebrations" on the home page, each opening its own page. This tab shows
     that row as it will look, and adds a celebration with a shorter form (no
     category, so it never takes over a crafts card or a ceremony slide). */

  // The home page's order for them (assets/cms.js): Order, then newest first.
  function homeOrder(a, b) {
    return (a.sort_order - b.sort_order) || String(b.created_at).localeCompare(String(a.created_at));
  }
  function celebrations() {
    return state.projects.filter(function (p) { return p.is_story && p.slug !== FILM_SLUG; }).sort(homeOrder);
  }
  // The sample cards the home page shows in the empty places, in its order
  // (the Real Celebrations row in index.html: keep the two in step).
  const SAMPLE_STORIES = [
    { src: 'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&q=80&w=480&h=600', cap: 'Aanya × Dev  //  Udaipur' },
    { src: 'https://images.unsplash.com/photo-1751257567128-a90534b263e6?auto=format&fit=crop&q=80&w=480&h=600', cap: 'Ishita × Rohan  //  Jaipur' },
    { src: 'https://images.unsplash.com/photo-1751257547111-9641cb540f4d?auto=format&fit=crop&q=80&w=480&h=600', cap: 'Meera × Arjun  //  Goa' },
  ];
  // A card's caption as the home page writes it: "AANYA × DEV // UDAIPUR".
  function caption(p) {
    const parts = String(p.title).split(/\s+(?:&|×)\s+/);
    return (parts.length === 2 ? parts.join(' × ') : p.title) + (p.location ? '  //  ' + p.location : '');
  }

  function showStories() {
    state.view = 'stories'; clear(app);
    const all = celebrations();
    const live = all.filter(function (p) { return p.status === 'published' && p.cover; });
    const waiting = all.length - live.length;          // drafts, or published without a picture yet

    app.appendChild(h('div', { class: 'head' }, h('h1', { text: 'Website content' }),
      h('button', { class: 'btn btn-gold', type: 'button', text: '+ New celebration', onclick: function () { showEditor(null, true); } })));
    app.appendChild(tabs());

    // The row as the home page shows it: up to six cards, three to a row;
    // with fewer than three, sample cards fill the empty places.
    const slots = [];
    for (let i = 0; i < Math.max(3, Math.min(6, live.length)); i++) slots.push(storySlot(live[i], SAMPLE_STORIES[i - live.length]));
    app.appendChild(h('div', { class: 'card' },
      h('h2', { text: 'On the home page' }),
      h('p', { class: 'muted', text: 'This is the “Real Celebrations” row on your home page now. Cards marked “Sample” are example pictures: each celebration you publish takes the place of one, and opens its own page with all its photos and its film.' }),
      h('ul', { class: 'story-slots', 'aria-label': 'The Real Celebrations row on the home page' }, slots),
      waiting ? h('p', { class: 'notice' }, waiting === 1 ? '1 celebration below is not on the home page yet. ' : waiting + ' celebrations below are not on the home page yet. ',
        'Open it with Edit, check it has photos, set Status to Published and click Save changes.') : null,
      live.length > 6 ? h('p', { class: 'muted small', text: 'Only the first six show on the home page. Move one up to show it.' }) : null,
      h('h3', { class: 'story-how', text: 'Adding a celebration' }),
      h('ol', { class: 'story-steps' },
        h('li', null, 'Click ', h('strong', { text: '+ New celebration' }), ', type its title and click ', h('strong', { text: 'Create celebration' }), '.'),
        h('li', null, 'Drop in all its photos and its film at once.'),
        h('li', null, 'Click ☆ on the photo for the card. (A photo with “cover” in its name is chosen for you.)'),
        h('li', null, 'Set ', h('strong', { text: 'Status' }), ' to Published and click ', h('strong', { text: 'Save changes' }), '.')),
      h('button', { class: 'btn btn-gold story-add', type: 'button', text: '+ New celebration', onclick: function () { showEditor(null, true); } })));

    const list = h('ul', { class: 'plist' });
    if (!all.length) list.appendChild(h('li', { class: 'empty' }, 'No celebrations yet. Click “+ New celebration” to add the first one.'));
    all.forEach(function (p, i) { list.appendChild(projectRow(p, { story: true, i: i, all: all })); });
    app.appendChild(h('h2', { class: 'list-head', text: 'All celebrations' }));
    app.appendChild(list);
  }

  function storySlot(p, sample) {
    const pic = h('div', { class: 'story-pic' });
    if (!p) {
      // The sample picture the home page shows here, until a celebration takes its place.
      if (sample) pic.style.backgroundImage = 'url("' + sample.src + '")';
      pic.appendChild(h('span', { class: 'story-tag', text: 'Sample' }));
      return h('li', { class: 'story-slot is-empty' }, pic,
        h('p', { class: 'story-cap', text: sample ? sample.cap : '' }),
        sample === SAMPLE_STORIES[0] ? h('p', { class: 'story-note', text: 'Your next celebration goes here' }) : null);
    }
    const src = p.cover.thumb_url || p.cover.url;
    if (src) pic.style.backgroundImage = 'url("' + src.replace(/"/g, '%22') + '")';
    return h('li', { class: 'story-slot' }, pic, h('p', { class: 'story-cap', text: caption(p) }));
  }

  // Swap a celebration with its neighbour, then number them all 10, 20, 30 …
  // in the new order (only the ones whose number changes are saved).
  async function moveStory(all, i, step) {
    const j = i + step;
    if (j < 0 || j >= all.length) return;
    const list = all.slice();
    const t = list[i]; list[i] = list[j]; list[j] = t;
    try {
      for (let k = 0; k < list.length; k++) {
        const want = (k + 1) * 10;
        if (list[k].sort_order === want) continue;
        const r = await sb.from('projects').update({ sort_order: want }).eq('id', list[k].id);
        if (r.error) throw r.error;
        list[k].sort_order = want;
      }
      toast('Order saved.', 'ok');
    } catch (e) { toast(explain(e), 'bad'); }
    showStories();
  }

  /* ---------------------------------------------------------- categories -- */

  function showCategories() {
    state.view = 'categories'; clear(app);
    app.appendChild(h('div', { class: 'head' }, h('h1', { text: 'Website content' })));
    app.appendChild(tabs());

    const card = h('div', { class: 'card' });
    card.appendChild(h('p', { class: 'muted small', text: 'Categories are the headings in the gallery. The gallery shows one picture per category, in this order (smallest number first). A category only appears once it has a published project.' }));

    state.categories.forEach(function (c) {
      const name = h('input', { type: 'text', value: c.name, 'aria-label': 'Name', maxlength: '80' });
      const order = h('input', { type: 'number', value: String(c.sort_order), 'aria-label': 'Order' });
      card.appendChild(h('div', { class: 'crow' },
        name, h('span', { class: 'muted small', text: c.slug }), order,
        h('span', { class: 'pact' },
          h('button', {
            class: 'btn btn-quiet btn-small', type: 'button', text: 'Save',
            onclick: function (e) {
              guarded(e.target, async function () {
                if (!name.value.trim()) throw new Error('A category needs a name.');
                const r = await sb.from('categories').update({ name: name.value.trim(), sort_order: parseInt(order.value, 10) || 0 }).eq('id', c.id);
                if (r.error) throw r.error;
                await loadCategories(); await loadProjects(); toast('Saved.', 'ok'); showCategories();
              });
            },
          }),
          h('button', {
            class: 'btn btn-danger btn-small', type: 'button', text: 'Delete',
            onclick: async function () {
              const used = state.projects.filter(function (p) { return p.category_id === c.id; }).length;
              const ok = await modal({
                title: 'Delete “' + c.name + '”?',
                body: used ? used + ' project' + (used === 1 ? ' uses' : 's use') + ' it. They stay, but will have no category (and will not appear in the gallery grid until you choose one).' : 'Nothing uses it.',
                ok: 'Delete', danger: true,
              });
              if (!ok) return;
              const r = await sb.from('categories').delete().eq('id', c.id);
              if (r.error) { toast(explain(r.error), 'bad'); return; }
              try { await loadCategories(); await loadProjects(); } catch (e) { toast('Deleted, but the list could not be refreshed: ' + explain(e), 'bad'); }
              showCategories();
            },
          }))));
    });

    const nn = h('input', { type: 'text', placeholder: 'New category name', maxlength: '80', 'aria-label': 'New category name' });
    card.appendChild(h('div', { class: 'crow' }, nn, h('span', null), h('span', null),
      h('button', {
        class: 'btn btn-gold btn-small', type: 'button', text: 'Add category',
        onclick: function (e) {
          guarded(e.target, async function () {
            const name = nn.value.trim(); if (!name) throw new Error('Type a name first.');
            if (state.categories.some(function (c) { return c.name.trim().toLowerCase() === name.toLowerCase(); })) throw new Error('There is already a category called “' + name + '”.');
            let slug = slugify(name); if (!slug) throw new Error('Use letters or numbers in the name.');
            // A renamed category keeps its old web address, so a new name can
            // still clash with it ("Bouquets" renamed "Flowers", then a new
            // "Bouquets"): give the new one a free address instead of an error
            // about a field this form does not have.
            const taken = state.categories.map(function (c) { return c.slug; });
            for (let n = 2; taken.indexOf(slug) !== -1; n++) slug = slugify(name) + '-' + n;
            const next = state.categories.reduce(function (m, c) { return Math.max(m, c.sort_order); }, 0) + 10;
            const r = await sb.from('categories').insert({ name: name, slug: slug, sort_order: next });
            if (r.error) throw (r.error.code === '23505' ? new Error('That category name is already taken. Try another name.') : r.error);
            await loadCategories(); toast('Added.', 'ok'); showCategories();
          });
        },
      })));
    app.appendChild(card);
  }

  /* -------------------------------------------------------------- editor -- */

  const ed = { p: null, queue: [], dirty: false, els: {} };

  /* ------------------------------------------------------------ home film --
     The film that opens the home page, inside the arch. Kept as a hidden
     project with the reserved address "home-film" (so no new table is
     needed): its video with layout "wide" is the computer film, the one with
     layout "tall" (optional) the phone film; its occasion and description
     hold the words shown beside it. The home page plays the files as
     uploaded, at full quality, with their own sound (assets/film.js); with
     none, it plays its built-in film. Never listed under Projects. */
  const FILM_SLUG = 'home-film';
  const film = { p: null, busy: false, box: null };

  async function loadFilm() {
    const r = await sb.from('projects')
      .select('id,slug,status,occasion,description,'
        + 'media:media!media_project_id_fkey(id,type,public_id,url,thumb_url,format,width,height,duration,bytes,layout,sort_order)')
      .eq('slug', FILM_SLUG).limit(1);
    if (r.error) throw r.error;
    film.p = (r.data && r.data[0]) || null;
    if (film.p) film.p.media = film.p.media || [];
  }
  function filmSlot(layout) {
    return film.p ? film.p.media.filter(function (m) { return m.type === 'video' && m.layout === layout; })[0] || null : null;
  }

  async function showFilm() {
    state.view = 'film'; clear(app);
    app.appendChild(h('div', { class: 'head' }, h('h1', { text: 'Website content' })));
    app.appendChild(tabs());
    film.box = h('div', { class: 'film-admin' }, h('p', { class: 'muted', text: 'Loading…' }));
    app.appendChild(film.box);
    try { await loadFilm(); }
    catch (e) { clear(film.box); film.box.appendChild(h('div', { class: 'notice bad' }, explain(e))); return; }
    drawFilm();
  }

  function drawFilm() {
    const box = film.box;
    if (!box || state.view !== 'film') return;
    clear(box);
    const wide = filmSlot('wide'), tall = filmSlot('tall');
    box.appendChild(h('div', { class: 'card' },
      h('h2', { text: 'Home page film' }),
      h('p', { class: 'muted', text: 'The film that opens the home page, inside the arch. A film uploaded here replaces the built-in Sangeet film. It plays exactly as uploaded, at full quality, with its own sound.' }),
      h('p', { class: 'film-now' + (wide ? ' is-yours' : ''), text: wide ? 'Now showing: your film.' : 'Now showing: the built-in Sangeet film.' }),
      h('div', { class: 'film-slots' }, filmSlotCard('wide', wide, !!wide), filmSlotCard('tall', tall, !!wide)),
      wide ? filmWords() : null,
      wide ? h('div', { class: 'film-reset' },
        h('button', { class: 'btn btn-danger', type: 'button', text: 'Go back to the built-in film', onclick: resetFilm })) : null));
  }

  function filmSlotCard(layout, m, haveWide) {
    const isWide = layout === 'wide';
    const prog = h('div', { class: 'film-progress', hidden: true });
    const input = h('input', {
      type: 'file', hidden: true, accept: 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm',
      'aria-label': isWide ? 'Choose the computer film' : 'Choose the phone film',
      onchange: function () { const f = input.files && input.files[0]; input.value = ''; if (f) uploadFilm(layout, f, prog); },
    });
    const meta = m ? [m.width && m.height ? m.width + ' × ' + m.height : '', m.duration ? Math.round(m.duration) + ' seconds' : '',
      m.bytes ? (m.bytes / MB).toFixed(1) + ' MB' : ''].filter(Boolean).join(' · ') : '';
    return h('div', { class: 'film-slot' + (isWide ? '' : ' is-tall') },
      h('h3', { text: isWide ? 'For computers (horizontal)' : 'For phones (vertical), optional' }),
      m
        ? h('video', { class: 'film-preview', src: m.url, poster: m.thumb_url || '', muted: true, controls: true, playsinline: true, preload: 'metadata' })
        : h('div', { class: 'film-empty', text: isWide ? 'Built-in Sangeet film' : (haveWide ? 'None: phones show the computer film' : 'Add a computer film first') }),
      meta ? h('p', { class: 'film-meta', text: meta }) : null,
      h('p', { class: 'hint', text: isWide
        ? 'A horizontal (landscape) video. MP4 works best; up to ' + (MAX_VIDEO / MB) + ' MB.'
        : 'A video filmed upright, for phones. Without one, phones show the computer film inside the arch.' }),
      h('div', { class: 'film-actions' },
        h('button', { class: 'btn btn-gold', type: 'button', text: m ? 'Replace' : 'Upload', disabled: !isWide && !haveWide,
          onclick: function () { input.click(); } }),
        m && !isWide ? h('button', { class: 'btn btn-quiet', type: 'button', text: 'Remove',
          onclick: function (e) { guarded(e.target, function () { return removeFilmMedia(m, true); }); } }) : null,
        input),
      prog);
  }

  async function uploadFilm(layout, file, prog) {
    if (film.busy) { toast('One film at a time: wait for this upload to finish.', 'bad'); return; }
    const ext = extOf(file.name);
    if (VIDEO_EXT.indexOf(ext) === -1) { toast('Choose a video file (.mp4 works best).', 'bad'); return; }
    if (!file.size) { toast('That file is empty.', 'bad'); return; }
    if (file.size > MAX_VIDEO) { toast('Too large: ' + (file.size / MB).toFixed(1) + ' MB (limit ' + (MAX_VIDEO / MB) + ' MB). ' + SMALLER, 'bad'); return; }
    film.busy = true;
    const item = { id: 'film-' + layout, file: file, kind: 'video', progress: 0, status: 'uploading' };
    prog.hidden = false; clear(prog);
    prog.setAttribute('data-q', item.id);                       // drawProgress finds the bar by this
    prog.appendChild(h('span', { class: 'qlabel', text: 'Preparing…' }));
    prog.appendChild(h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: 'width:0%' })));
    let out = null;
    try {
      const sig = await api('/api/sign-upload', { resource_type: 'video', folder: FILM_SLUG });
      out = await sendFile(item, sig);
      prog.querySelector('.qlabel').textContent = 'Saving…';
      if (!film.p) {
        const c = await sb.from('projects').insert({
          slug: FILM_SLUG, title: 'Home page film', status: 'published', is_story: false, featured: false, sort_order: 0,
        }).select('id,slug,status,occasion,description').single();
        if (c.error) throw c.error;
        film.p = c.data; film.p.media = [];
      }
      const old = filmSlot(layout);
      const r = await sb.from('media').insert({
        project_id: film.p.id, type: 'video', public_id: out.public_id, url: out.secure_url,
        thumb_url: 'https://res.cloudinary.com/' + sig.cloud_name + '/video/upload/so_10p,f_auto,q_auto,c_limit,w_600/' + out.public_id + '.jpg',
        width: out.width || null, height: out.height || null, duration: out.duration || null,
        bytes: out.bytes || file.size, format: out.format || ext, layout: layout, sort_order: layout === 'wide' ? 0 : 1,
      }).select('*').single();
      if (r.error) throw r.error;
      out = null;                                              // recorded: nothing to clean up now
      film.p.media.push(r.data);
      if (old) await removeFilmMedia(old, false);              // the film it replaces, row and file
      const w = r.data.width || 0, hgt = r.data.height || 0;
      if (layout === 'wide' && hgt > w) toast('Saved. Note: this film is taller than it is wide, so computers will show only its middle.', 'ok');
      else if (layout === 'tall' && w > hgt) toast('Saved. Note: this film is wider than it is tall; a phone film looks best filmed upright.', 'ok');
      else toast(layout === 'wide' ? 'Saved. The home page now plays your film.' : 'Saved. Phones now play your vertical film.', 'ok');
    } catch (e) {
      if (out && out.public_id) {                              // on Cloudinary but not recorded: remove it
        try { await api('/api/delete-asset', { items: [{ public_id: out.public_id, resource_type: 'video' }] }); } catch (x) { /* best effort */ }
      }
      toast(explain(e), 'bad');
    } finally {
      film.busy = false;
      drawFilm();
    }
  }

  // Remove one film: its row, then its file on Cloudinary.
  async function removeFilmMedia(m, redraw) {
    const r = await sb.from('media').delete().eq('id', m.id);
    if (r.error) throw r.error;
    film.p.media = film.p.media.filter(function (x) { return x.id !== m.id; });
    try { await removeFiles([m]); } catch (e) { /* the website no longer uses it; a stray file is harmless */ }
    if (redraw) { toast('Removed. Phones now show the computer film.', 'ok'); drawFilm(); }
  }

  async function resetFilm() {
    const ok = await modal({
      title: 'Go back to the built-in film?',
      body: 'The home page plays the built-in Sangeet film again. Your uploaded films are removed from the website and from Cloudinary.',
      ok: 'Go back', danger: true,
    });
    if (!ok || !film.p) return;
    try {
      const media = film.p.media.slice();
      const r = await sb.from('projects').delete().eq('id', film.p.id);       // its media rows go with it
      if (r.error) throw r.error;
      film.p = null;
      try { await removeFiles(media); } catch (e) { /* best effort */ }
      toast('Done. The home page plays the built-in film again.', 'ok');
    } catch (e) { toast(explain(e), 'bad'); }
    drawFilm();
  }

  function filmWords() {
    const name = h('input', { type: 'text', id: 'fl-name', maxlength: '60', value: film.p.occasion || '', placeholder: 'e.g. A Sangeet' });
    const cap = h('input', { type: 'text', id: 'fl-cap', maxlength: '90', value: film.p.description || '', placeholder: 'e.g. A sangeet, start to finish' });
    return h('div', { class: 'film-words-form' },
      h('h3', { text: 'Words beside the film' }),
      h('div', { class: 'row' },
        field('What is it?', name, 'Shown above the film as "The Film · A Sangeet".', 'fl-name'),
        field('Caption', cap, 'Shown at the bottom as the film fills the screen.', 'fl-cap')),
      h('button', { class: 'btn btn-quiet', type: 'button', text: 'Save words', onclick: function (e) {
        guarded(e.target, async function () {
          const patch = { occasion: name.value.trim(), description: cap.value.trim() };
          const r = await sb.from('projects').update(patch).eq('id', film.p.id);
          if (r.error) throw r.error;
          Object.assign(film.p, patch);
          toast('Saved.', 'ok');
        });
      } }));
  }

  async function showEditor(id, asStory) {
    state.view = 'edit'; clear(app);
    ed.queue = [];
    ed.story = !!asStory;              // opened from Real Celebrations: the shorter form
    if (id) {
      const r = await sb.from('projects').select('*,media:media!media_project_id_fkey(*)').eq('id', id)
        .order('sort_order', { referencedTable: 'media' }).single();
      if (r.error) { toast(explain(r.error), 'bad'); back(); return; }
      ed.p = r.data; ed.p.media = r.data.media || [];
    } else {
      ed.p = { id: null, title: '', slug: '', description: '', category_id: null, is_story: ed.story, location: '', occasion: '',
        credits: [], featured: false, status: 'draft', sort_order: 0, cover_media_id: null, media: [] };
    }
    ed.p._next = ed.p.media.reduce(function (m, x) { return Math.max(m, x.sort_order); }, -1) + 1;
    drawEditor();
  }

  function drawEditor() {
    const p = ed.p; clear(app);
    const isNew = !p.id;
    // A celebration has no category, Order or Featured (its place in the row
    // is set with the arrows in its tab); those keep their saved values.
    const story = ed.story;

    app.appendChild(h('div', { class: 'crumbs' },
      h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: story ? '← Real Celebrations' : '← All projects', onclick: leaveEditor })));
    app.appendChild(h('h1', { text: story ? (isNew ? 'New celebration' : 'Edit celebration') : (isNew ? 'New project' : 'Edit project') }));

    const f = {};
    f.title = h('input', { type: 'text', id: 'f-title', value: p.title, maxlength: '160', required: true });
    f.slug = h('input', { type: 'text', id: 'f-slug', value: p.slug, maxlength: '80' });
    f.cat = h('select', { id: 'f-cat' }, h('option', { value: '', text: '— choose —' }),
      state.categories.map(function (c) { return h('option', { value: c.id, text: c.name, selected: c.id === p.category_id }); }));
    f.story = h('input', { type: 'checkbox', id: 'f-story', checked: !!p.is_story });
    f.loc = h('input', { type: 'text', id: 'f-loc', value: p.location, maxlength: '120' });
    f.occ = h('input', { type: 'text', id: 'f-occ', value: p.occasion, maxlength: '120' });
    f.desc = h('textarea', { id: 'f-desc', maxlength: '4000' }); f.desc.value = p.description;
    f.feat = h('input', { type: 'checkbox', id: 'f-feat', checked: !!p.featured });
    f.status = h('select', { id: 'f-status' },
      h('option', { value: 'draft', text: 'Draft (hidden)', selected: p.status === 'draft' }),
      h('option', { value: 'published', text: 'Published (live on the website)', selected: p.status === 'published' }));
    f.order = h('input', { type: 'number', id: 'f-order', value: String(p.sort_order) });
    const slugErr = h('span', { class: 'err', role: 'alert' });
    ed.els = f;

    // The web address follows the title until the person edits it by hand.
    let slugTouched = !isNew;
    f.slug.addEventListener('input', function () { slugTouched = true; });
    f.title.addEventListener('input', function () { if (!slugTouched) f.slug.value = slugify(f.title.value); });

    // credits
    const creditsBox = h('div');
    const drawCredits = function () {
      clear(creditsBox);
      p.credits.forEach(function (c, i) {
        creditsBox.appendChild(h('div', { class: 'credits-row' },
          h('input', { type: 'text', value: c[0] || '', placeholder: 'e.g. Photography', 'aria-label': 'Credit label', maxlength: '60', oninput: function (e) { p.credits[i][0] = e.target.value; } }),
          h('input', { type: 'text', value: c[1] || '', placeholder: 'e.g. Studio name', 'aria-label': 'Credit value', maxlength: '120', oninput: function (e) { p.credits[i][1] = e.target.value; } }),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove credit', text: '✕', onclick: function () { p.credits.splice(i, 1); drawCredits(); } })));
      });
    };
    p.credits = (p.credits || []).map(function (c) { return [c[0], c[1]]; });
    drawCredits();

    const status = h('span', { class: 'status', role: 'status' });
    const save = h('button', { class: 'btn btn-gold', type: 'button', text: isNew ? (story ? 'Create celebration' : 'Create project') : 'Save changes' });
    save.addEventListener('click', async function () {
      slugErr.textContent = '';
      const title = f.title.value.trim();
      const slug = slugify(f.slug.value || title);
      if (!title) { toast('Give the project a title.', 'bad'); f.title.focus(); return; }
      if (!slug) { slugErr.textContent = 'Use letters or numbers.'; f.slug.focus(); return; }
      if (slug === FILM_SLUG) { slugErr.textContent = 'That web address is kept for the home page film. Choose another.'; f.slug.focus(); return; }
      if (f.status.value === 'published' && !ed.p.media.length) { toast('Add at least one photo or video before publishing.', 'bad'); return; }
      if (f.status.value === 'published' && !f.cat.value && !story) {
        const go = await modal({ title: 'No category chosen', body: 'Without a category this project will not appear in the gallery grid (it can still appear in the slideshow and as a celebration). Publish anyway?', ok: 'Publish anyway' });
        if (!go) return;
      }
      const row = {
        title: title, slug: slug, description: f.desc.value.trim(), category_id: f.cat.value || null,
        is_story: f.story.checked, location: f.loc.value.trim(), occasion: f.occ.value.trim(),
        credits: p.credits.filter(function (c) { return (c[0] || '').trim() && (c[1] || '').trim(); }).map(function (c) { return [c[0].trim(), c[1].trim()]; }),
        featured: f.feat.checked, status: f.status.value, sort_order: parseInt(f.order.value, 10) || 0,
      };
      save.disabled = true; status.textContent = 'Saving…';
      try {
        if (isNew) {
          const r = await sb.from('projects').insert(row).select('*').single();
          if (r.error) throw r.error;
          ed.p = Object.assign(r.data, { media: [], _next: 0 });
          toast(story ? 'Celebration created. Now add its photos and film.' : 'Project created. Now add photos and videos.', 'ok');
        } else {
          const r = await sb.from('projects').update(row).eq('id', p.id);
          if (r.error) throw r.error;
          Object.assign(ed.p, row);
          toast('Saved.', 'ok');
        }
        // Saved: show it at once. Refreshing the list is a nicety; when it
        // failed, the save was reported as failed and the button still said
        // "Create project", so a second click made a duplicate.
        drawEditor();
        try { await loadProjects(); } catch (e) { /* the list reloads when it is next opened */ }
      } catch (e) {
        if (e.code === '23505') slugErr.textContent = 'This web address is already used. Change it.';
        toast(explain(e), 'bad');
        status.textContent = '';
      } finally { save.disabled = false; }
    });

    app.appendChild(h('div', { class: 'card' },
      story
        ? field('Title', f.title, 'The couple’s names, like “Aanya & Dev”, or a name for the evening, like “Marigold Evening”. Shown on the card.', 'f-title')
        : h('div', { class: 'row' },
          field('Title', f.title, 'For a celebration use both names, like “Aanya & Dev”.', 'f-title'),
          field('Category', f.cat, 'Decides which heading it appears under in the gallery.', 'f-cat')),
      h('div', { class: 'row' },
        h('div', { class: 'field' }, h('label', { for: 'f-slug', text: 'Web address' }), f.slug,
          h('span', { class: 'hint', text: 'Used in the link, like story.html?s=…  Lowercase letters, numbers and dashes. Changing it later breaks old links.' }), slugErr),
        story ? null : field('Order', f.order, 'Smaller numbers come first.', 'f-order')),
      story ? null : h('label', { class: 'check', for: 'f-story' }, f.story, 'Celebration story — gets its own page and appears under “Real Celebrations”'),
      h('div', { class: 'row' },
        field('Location', f.loc, story ? 'The city or the venue, like “Udaipur”. Shown on the card.' : 'e.g. Udaipur', 'f-loc'),
        field('Occasion', f.occ, 'e.g. Wedding & Reception', 'f-occ')),
      field('Description', f.desc, story ? 'A line or two about the day. Shown on its own page.' : 'A short introduction. Shown on the celebration page.', 'f-desc'),
      h('div', { class: 'field' }, h('span', { class: 'label', text: 'Extra credits (optional)' }), creditsBox,
        h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: '+ Add credit', style: 'align-self:flex-start', onclick: function () { p.credits.push(['', '']); drawCredits(); } })),
      story
        ? h('div', { class: 'row' }, field('Status', f.status, 'Published puts it on the home page.', 'f-status'))
        : h('div', { class: 'row' },
          h('label', { class: 'check', for: 'f-feat' }, f.feat, 'Featured — its cover photo is the one shown for its category (on the home page slideshow and the crafts row)'),
          field('Status', f.status, null, 'f-status')),
      h('div', { class: 'sticky-save' }, save,
        h('button', { class: 'btn btn-quiet', type: 'button', text: 'Close', onclick: leaveEditor }), status)));

    // ---- media ------------------------------------------------------------
    const mediaCard = h('div', { class: 'card', id: 'media-card' });
    app.appendChild(mediaCard);
    if (isNew) {
      mediaCard.appendChild(h('h2', { text: 'Photos & videos' }));
      mediaCard.appendChild(h('p', { class: 'muted', text: story
        ? 'Create the celebration first (button above), then add its photos and film here.'
        : 'Create the project first (button above), then you can add photos and videos.' }));
    } else {
      drawMedia(mediaCard);
    }
    ed.snap = formSnap();               // what "unchanged" looks like
  }

  /* The form as it stands, to tell whether anything was typed since it was
     drawn or last saved. */
  function formSnap() {
    const f = ed.els;
    if (!f || !f.title || !f.title.isConnected) return '';
    return JSON.stringify([f.title.value, f.slug.value, f.cat.value, f.story.checked, f.loc.value, f.occ.value,
      f.desc.value, f.feat.checked, f.status.value, f.order.value, ed.p && ed.p.credits]);
  }
  function formChanged() { return !!ed.snap && formSnap() !== ed.snap; }

  async function leaveEditor() {
    const active = ed.queue.some(isActive);
    if (active) {
      const ok = await modal({ title: 'Uploads are still running', body: 'If you leave now the unfinished uploads will be cancelled.', ok: 'Leave and cancel', danger: true });
      if (!ok) return;
    }
    // Typed something (or chose Published) and not saved: say so first.
    if (formChanged()) {
      const ok = await modal({ title: 'Leave without saving?', body: 'Your changes to this ' + (ed.story ? 'celebration' : 'project') + ' are not saved. Press Cancel, then “' + (ed.p.id ? 'Save changes' : 'Create') + '” to keep them.', ok: 'Leave without saving', danger: true });
      if (!ok) return;
    }
    // Cancel everything unfinished: files still waiting never start (before,
    // they started in the background as the aborted ones ended), and uploads
    // being prepared or sent stop. A file already being saved is let finish,
    // into the project it was uploaded for.
    ed.queue.forEach(function (q) { if (q.status === 'queued' || q.status === 'signing' || q.status === 'uploading') cancel(q); });
    ed.snap = '';
    // A failed refresh used to leave the Close button doing nothing at all.
    try { await loadProjects(); } catch (e) { toast('The list could not be refreshed: ' + explain(e), 'bad'); }
    back();
  }

  window.addEventListener('beforeunload', function (e) {
    if (ed.queue.some(function (q) { return q.status === 'uploading' || q.status === 'signing' || q.status === 'saving'; })
        || (state.view === 'edit' && formChanged())) {
      e.preventDefault(); e.returnValue = '';
    }
  });

  // Photos let go a little outside the drop box: the browser would open the
  // photo in place of the dashboard, losing whatever was not saved.
  ['dragover', 'drop'].forEach(function (n) {
    window.addEventListener(n, function (e) { if (!e.target.closest || !e.target.closest('.drop')) e.preventDefault(); });
  });

  /* ---- media manager ----------------------------------------------------- */

  function drawMedia(card) {
    const p = ed.p; clear(card);
    card.appendChild(h('h2', { text: 'Photos & videos' }));
    card.appendChild(h('p', { class: 'muted small', text: 'Photos up to ' + (MAX_IMAGE / MB) + ' MB (JPG, PNG, WebP, AVIF, GIF, HEIC) and videos up to ' + (MAX_VIDEO / MB) + ' MB (MP4, MOV, WebM). Select as many files as you like; they upload a few at a time and keep the order of their names. A photo with “cover” in its name becomes the cover (otherwise the first file to arrive); change it with ★.' }));

    const input = h('input', { type: 'file', multiple: true, hidden: true, accept: IMAGE_EXT.concat(VIDEO_EXT).map(function (e) { return '.' + e; }).join(',') });
    input.addEventListener('change', function () { addFiles(Array.from(input.files)); input.value = ''; });
    const drop = h('div', { class: 'drop', tabindex: '0', role: 'button', 'aria-label': 'Choose photos and videos to upload' },
      h('strong', { text: 'Drop photos and videos here' }), h('span', { class: 'muted', text: 'or click to choose files' }));
    drop.addEventListener('click', function () { input.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(Array.from(e.dataTransfer.files)); });

    ed.els.queue = h('ul', { class: 'queue', 'aria-label': 'Uploads' });
    ed.els.grid = h('ul', { class: 'mgrid', 'aria-label': 'Files in this project' });
    card.appendChild(drop); card.appendChild(input); card.appendChild(ed.els.queue); card.appendChild(ed.els.grid);
    drawQueue(); drawGrid();
  }

  function drawGrid() {
    const p = ed.p, grid = ed.els.grid;
    if (!grid) return;
    clear(grid);
    if (!p.media.length) { grid.appendChild(h('li', { class: 'muted', text: 'Nothing here yet.' })); return; }

    p.media.forEach(function (m, i) {
      const isCover = p.cover_media_id === m.id;
      const img = h('div', { class: 'mimg' }, h('div', { class: 'tag' },
        m.type === 'video' ? h('span', { class: 'pill', text: 'Video' }) : null,
        isCover ? h('span', { class: 'pill live', text: '★ Cover' }) : null));
      if (m.thumb_url || m.type !== 'video') img.style.backgroundImage = 'url("' + String(m.thumb_url || m.url).replace(/"/g, '%22') + '")';

      const layout = h('select', { 'aria-label': 'Layout on the celebration page', disabled: m.type === 'video' },
        ['wide', 'tall', 'half'].map(function (v) {
          return h('option', { value: v, selected: m.layout === v, text: { wide: 'Auto (fits the rows)', tall: 'Big (its own full row)', half: 'Auto (fits the rows)' }[v] });
        }));
      layout.addEventListener('change', function () { updateMedia(m, { layout: layout.value }); });

      const alt = h('input', { type: 'text', value: m.alt || '', placeholder: 'Describe the picture (helps accessibility)', maxlength: '300', 'aria-label': 'Description' });
      alt.addEventListener('change', function () { updateMedia(m, { alt: alt.value.trim() }, true); });

      grid.appendChild(h('li', { class: 'mcard' + (isCover ? ' cover' : '') }, img,
        h('div', { class: 'mbody' }, alt, m.type === 'video' ? null : layout,
          h('div', { class: 'mrow' },
            h('button', { class: 'icon-btn', type: 'button', title: 'Move earlier', 'aria-label': 'Move earlier', text: '←', disabled: i === 0, onclick: function () { moveMedia(i, -1); } }),
            h('button', { class: 'icon-btn', type: 'button', title: 'Move later', 'aria-label': 'Move later', text: '→', disabled: i === p.media.length - 1, onclick: function () { moveMedia(i, 1); } }),
            h('button', { class: 'icon-btn', type: 'button', title: 'Use as cover', 'aria-label': 'Use as cover', text: isCover ? '★' : '☆', onclick: function () { setCover(m); } }),
            h('span', { class: 'grow' }),
            h('button', { class: 'icon-btn', type: 'button', title: 'Delete', 'aria-label': 'Delete this file', text: '🗑', onclick: function () { deleteMedia(m); } })))));
    });
  }

  async function updateMedia(m, patch, quiet) {
    const r = await sb.from('media').update(patch).eq('id', m.id);
    if (r.error) { toast(explain(r.error), 'bad'); drawGrid(); return; }
    Object.assign(m, patch);
    if (!quiet) toast('Saved.', 'ok');
  }

  async function moveMedia(i, dir) {
    const list = ed.p.media, j = i + dir;
    if (j < 0 || j >= list.length) return;
    // Swap the two in the list, then number the whole list 0, 1, 2… and save
    // only the rows whose number changed. Swapping just the pair's numbers
    // went wrong when rows shared a number (rows saved without one, or two
    // tabs uploading at once): the fallback numbers collided with neighbours.
    const next = list.slice();
    next[i] = list[j]; next[j] = list[i];
    const changed = next.filter(function (m, k) { return m.sort_order !== k; });
    const results = await Promise.all(changed.map(function (m) {
      return sb.from('media').update({ sort_order: next.indexOf(m) }).eq('id', m.id);
    }));
    const bad = results.find(function (r) { return r.error; });
    if (bad) { toast(explain(bad.error), 'bad'); return; }
    next.forEach(function (m, k) { m.sort_order = k; });
    // Uploads can finish (or files be deleted) while the order is saving:
    // keep those changes, they used to vanish from the grid.
    const now = ed.p.media;
    ed.p.media = next.filter(function (m) { return now.indexOf(m) !== -1; })
      .concat(now.filter(function (m) { return next.indexOf(m) === -1; }));
    ed.p._next = Math.max(ed.p._next || 0, next.length);
    drawGrid();
  }

  async function setCover(m) {
    const r = await sb.from('projects').update({ cover_media_id: m.id }).eq('id', ed.p.id);
    if (r.error) { toast(explain(r.error), 'bad'); return; }
    ed.p.cover_media_id = m.id; drawGrid(); toast('Cover updated.', 'ok');
  }

  async function deleteMedia(m) {
    const ok = await modal({ title: 'Delete this ' + (m.type === 'video' ? 'video' : 'photo') + '?', body: 'It is removed from the website and from storage. This cannot be undone.', ok: 'Delete', danger: true });
    if (!ok) return;
    try {
      // The row first, then the file: the other way round, a failed delete
      // left a broken picture on the live site. A leftover file is harmless.
      const r = await sb.from('media').delete().eq('id', m.id);
      if (r.error) throw r.error;
      ed.p.media = ed.p.media.filter(function (x) { return x.id !== m.id; });
      if (ed.p.cover_media_id === m.id) {
        const next = ed.p.media[0] ? ed.p.media[0].id : null;
        const u = await sb.from('projects').update({ cover_media_id: next }).eq('id', ed.p.id);
        // The database already cleared the cover (on delete set null).
        ed.p.cover_media_id = u.error ? null : next;
      }
      drawGrid();
      let failed = 0;
      try { failed = await removeFiles([m]); } catch (e) { failed = 1; }
      toast(failed ? 'Removed from the website. The file could not be removed from storage and will stay there until deleted by hand.' : 'Deleted.', failed ? 'bad' : 'ok');
    } catch (e) { toast(explain(e), 'bad'); }
  }

  /* ---- uploading --------------------------------------------------------- */

  function extOf(name) { const m = /\.([A-Za-z0-9]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }

  /* Decide whether a file may be uploaded, before any bytes are sent. */
  function validate(file) {
    const ext = extOf(file.name);
    const kind = IMAGE_EXT.indexOf(ext) !== -1 ? 'image' : VIDEO_EXT.indexOf(ext) !== -1 ? 'video' : null;
    if (!kind) return { error: 'Not a supported file type (.' + (ext || '?') + ').' };
    if (!file.size) return { error: 'The file is empty.' };
    const max = kind === 'image' ? MAX_IMAGE : MAX_VIDEO;
    if (file.size > max) return { error: 'Too large: ' + (file.size / MB).toFixed(1) + ' MB (limit ' + (max / MB) + ' MB for ' + kind + 's).' + (kind === 'video' ? ' ' + SMALLER : '') };
    return { kind: kind };
  }

  function addFiles(files) {
    if (!ed.p || !ed.p.id) return;
    let added = 0, skipped = 0;
    // In the order of their names (01, 02 … 10), whatever order they finish in.
    files.slice().sort(function (a, b) { return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }); })
      .forEach(function (file) {
      // The same file twice (dropped again by mistake) is skipped while it is
      // waiting, uploading, or uploaded and still in the project. Once it was
      // cancelled, or deleted from the project, it can be added again (before,
      // nothing happened and nothing said why).
      const dupe = ed.queue.some(function (q) {
        if (q.file.name !== file.name || q.file.size !== file.size) return false;
        if (q.status === 'queued' || isActive(q)) return true;
        return q.status === 'done' && !!q.media && ed.p.media.indexOf(q.media) !== -1;
      });
      if (dupe) { skipped++; return; }
      const v = validate(file);
      ed.queue.push({ id: ++addFiles.n, file: file, kind: v.kind, status: v.error ? 'error' : 'queued', progress: 0, error: v.error || '',
        order: v.error ? null : ed.p._next++ });       // its place, reserved now
      added++;
    });
    if (added) { drawQueue(); pump(); }
    if (skipped) toast(skipped + ' file' + (skipped === 1 ? ' was' : 's were') + ' skipped: already added to this project.', 'ok');
  }
  addFiles.n = 0;

  function isActive(q) { return q.status === 'signing' || q.status === 'uploading' || q.status === 'saving'; }

  /* Counted from this editor's own queue rather than kept as a running total:
     uploads abandoned in an earlier editor finish later, and decrementing a
     shared counter for them used to push it below zero, lifting the limit. */
  function pump() {
    let busy = ed.queue.filter(isActive).length;
    while (busy < CONCURRENCY) {
      const next = ed.queue.find(function (q) { return q.status === 'queued'; });
      if (!next) break;
      busy++;
      next.status = 'signing';
      run(next).finally(function () { drawQueue(); pump(); });
    }
  }

  async function run(item) {
    // The project this file belongs to, fixed now. The person can leave and
    // open another project while it is on its way; reading ed.p after each
    // wait used to file it under whichever project was open by then.
    const proj = ed.p;
    try {
      drawQueue();
      const sig = await api('/api/sign-upload', { resource_type: item.kind, folder: proj.slug });
      if (item.cancelled) throw cancelled();
      item.status = 'uploading'; drawQueue();
      const out = await sendFile(item, sig);
      item.status = 'saving'; item.progress = 1; drawQueue();

      const order = item.order != null ? item.order : proj._next++;   // reserved when added, so parallel uploads never share a number
      const cloud = sig.cloud_name;
      const thumb = item.kind === 'video'
        ? 'https://res.cloudinary.com/' + cloud + '/video/upload/so_10p,f_auto,q_auto,c_limit,w_600/' + out.public_id + '.jpg'
        : 'https://res.cloudinary.com/' + cloud + '/image/upload/f_auto,q_auto,c_limit,w_600/' + out.public_id;
      const row = {
        project_id: proj.id, type: item.kind, public_id: out.public_id, url: out.secure_url, thumb_url: thumb,
        width: out.width || null, height: out.height || null, duration: out.duration || null,
        bytes: out.bytes || item.file.size, format: out.format || extOf(item.file.name),
        layout: 'wide',
        sort_order: order,
      };
      const r = await sb.from('media').insert(row).select('*').single();
      if (r.error) {
        // The file is on Cloudinary but not recorded: remove it so nothing is orphaned.
        try { await api('/api/delete-asset', { items: [{ public_id: out.public_id, resource_type: item.kind }] }); } catch (e) { /* best effort */ }
        throw r.error;
      }
      proj.media.push(r.data);
      item.media = r.data;                 // so the same file can be added again once deleted
      proj.media.sort(function (a, b) { return a.sort_order - b.sort_order; });
      // A photo with "cover" in its name is the cover, whenever it lands
      // (once per visit, so it never undoes a cover picked with the star).
      const named = item.kind === 'image' && /cover/i.test(item.file.name) && !proj._namedCover;
      if (!proj.cover_media_id || named) {
        // Claimed before the wait: several uploads finishing together each
        // used to see "no cover" and set it, so the last one to land won.
        const before = proj.cover_media_id;
        if (named) proj._namedCover = true;
        proj.cover_media_id = r.data.id;
        const u = await sb.from('projects').update({ cover_media_id: r.data.id }).eq('id', proj.id);
        if (u.error && proj.cover_media_id === r.data.id) proj.cover_media_id = before || null;
      }
      item.status = 'done';
      if (ed.p === proj) drawGrid();
    } catch (e) {
      item.status = e && e.cancelled ? 'cancelled' : 'error';
      item.error = e && e.cancelled ? 'Cancelled.' : explain(e);
    }
  }

  function cancelled() { const e = new Error('Cancelled'); e.cancelled = true; return e; }

  function post(item, url, form, headers, onBytes) {
    return new Promise(function (resolve, reject) {
      // Cancel can land between two pieces of a big file, or during a retry
      // pause, when there is no request to abort; this stops the next one.
      if (item.cancelled) { reject(cancelled()); return; }
      const x = new XMLHttpRequest();
      x.open('POST', url);
      Object.keys(headers || {}).forEach(function (k) { x.setRequestHeader(k, headers[k]); });
      x.upload.onprogress = function (e) { if (e.lengthComputable) onBytes(e.loaded); };
      x.onload = function () {
        let j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* not JSON */ }
        if (x.status >= 200 && x.status < 300) resolve(j);
        else {
          const err = new Error((j.error && j.error.message) || ('Upload failed (' + x.status + ').'));
          err.retry = x.status >= 500 || x.status === 429; reject(err);
        }
      };
      x.onerror = function () { const e = new Error('Network error'); e.retry = true; reject(e); };
      x.onabort = function () { const e = new Error('Cancelled'); e.cancelled = true; reject(e); };
      item.abort = function () { x.abort(); };
      x.send(form);
    });
  }

  async function withRetry(fn) {
    let wait = 800;
    for (let attempt = 1; ; attempt++) {
      try { return await fn(); }
      catch (e) { if (!e.retry || attempt >= 3) throw e; await new Promise(function (r) { setTimeout(r, wait); }); wait *= 2; }
    }
  }

  /* One request for normal files; for big ones, 20 MB pieces sent in order
     (Cloudinary reassembles them), each retried on its own so a flaky
     connection does not restart a 500 MB upload from zero. */
  async function sendFile(item, sig) {
    const file = item.file, total = file.size;
    const fields = function (blob) {
      const f = new FormData();
      f.append('api_key', sig.api_key); f.append('timestamp', sig.timestamp); f.append('signature', sig.signature);
      f.append('folder', sig.folder); f.append('allowed_formats', sig.allowed_formats);
      f.append('file', blob, file.name);
      return f;
    };

    if (total <= CHUNK_AT) {
      return withRetry(function () {
        return post(item, sig.upload_url, fields(file), {}, function (b) { item.progress = b / total; drawProgress(item); });
      });
    }

    const uid = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
    let last = null;
    for (let start = 0; start < total; start += CHUNK) {
      const end = Math.min(start + CHUNK, total);
      const blob = file.slice(start, end);
      last = await withRetry(function () {
        return post(item, sig.upload_url, fields(blob),
          { 'X-Unique-Upload-Id': uid, 'Content-Range': 'bytes ' + start + '-' + (end - 1) + '/' + total },
          function (b) { item.progress = Math.min(1, (start + b) / total); drawProgress(item); });
      });
    }
    return last;
  }

  /* ---- upload list ------------------------------------------------------- */

  const STATE_TEXT = { queued: 'Waiting…', signing: 'Preparing…', uploading: 'Uploading', saving: 'Saving…', done: 'Done', error: 'Failed', cancelled: 'Cancelled' };

  function drawProgress(item) {
    const fill = document.querySelector('[data-q="' + item.id + '"] .bar-fill');
    const label = document.querySelector('[data-q="' + item.id + '"] .qlabel');
    if (fill) fill.style.width = Math.round(item.progress * 100) + '%';
    // Only the text span: setting textContent on .qstate itself deleted the
    // Cancel button inside it on the first progress event.
    if (label && item.status === 'uploading') label.textContent = 'Uploading ' + Math.round(item.progress * 100) + '%';
  }

  function drawQueue() {
    const ul = ed.els && ed.els.queue;
    if (!ul) return;
    clear(ul);
    ed.queue.forEach(function (q) {
      if (q.status === 'done') return;                     // finished ones move into the grid below
      const bad = q.status === 'error' || q.status === 'cancelled';
      const label = bad ? (q.error || STATE_TEXT[q.status]) : (q.status === 'uploading' ? 'Uploading ' + Math.round(q.progress * 100) + '%' : STATE_TEXT[q.status]);
      ul.appendChild(h('li', { class: 'qitem', 'data-q': String(q.id) },
        h('span', { class: 'qname', title: q.file.name, text: q.file.name + ' · ' + (q.file.size / MB).toFixed(1) + ' MB' }),
        h('span', { class: 'qstate' + (bad ? ' bad' : '') },
          h('span', { class: 'qlabel', text: label }),
          ' ',
          q.status === 'uploading' || q.status === 'queued' ? h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: 'Cancel', onclick: function () { cancel(q); } }) : null,
          bad ? h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: 'Remove', onclick: function () { ed.queue = ed.queue.filter(function (x) { return x !== q; }); drawQueue(); } }) : null,
          q.status === 'error' && q.kind ? h('button', { class: 'btn btn-quiet btn-small', type: 'button', text: 'Retry', onclick: function () { q.status = 'queued'; q.progress = 0; q.error = ''; drawQueue(); pump(); } }) : null),
        h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill' + (bad ? ' fail' : ''), style: 'width:' + Math.round(q.progress * 100) + '%' }))));
    });
  }

  function cancel(q) {
    q.cancelled = true;
    if (q.status === 'queued') { q.status = 'cancelled'; q.error = 'Cancelled.'; drawQueue(); }
    else if (q.abort) q.abort();
  }

  /* ---------------------------------------------------------------- go ---- */
  window.__opulaAdmin = { state: state };     // handy when checking by hand in the browser console
  boot();
})();
