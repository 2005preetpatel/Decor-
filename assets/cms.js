/* ================================================================== cms ==

   Fills the gallery from Supabase, using the markup and classes the page
   already has — so nothing about the design changes; only where the pictures
   come from.

     reel     one slide per ceremony; one with published photos shows one of them
     bento    one card per category: the cover of its best published project
     stories  published projects marked "celebration"; each opens story.html

   Safe by construction:
     - Until supabaseUrl is set in assets/config.js this file does nothing.
     - If the database cannot be reached, the sample content already in the
       HTML stays exactly as it is.
     - With showDemoContent on (config.js), real photos come first and the
       sample content fills the remaining places, so the page never looks
       empty while content is still being added. With it off, only real
       content is shown (a section with nothing real is hidden).
     - Every value from the database is escaped before it touches the page.

   The last answer is kept in localStorage so a returning visitor sees the
   real photographs on the first paint; a fresh copy is fetched every time and
   the page is updated if anything changed.
   ========================================================================= */

/* Clicking a picture on the home page opens its page (story.html) with all
   of that celebration's photos and videos: the slideshow's current picture,
   or a gallery card. Real pictures carry their project's slug; the built-in
   sample pictures carry the slug of the sample celebration they belong to
   (assets/story-data.js). Wired here, before the database check below, so it
   works with or without a database. One delegated listener, so re-rendering
   never needs rewiring. */
(function () {
  'use strict';
  if (!document.getElementById('edReel') && !document.querySelector('.ed-bento')) return;

  function open(slug) { location.href = 'story.html?s=' + encodeURIComponent(slug); }
  // A slideshow picture: its ceremony's page (gallery.html?c=haldi), or, for
  // a picture that belongs to one celebration, that celebration's page.
  function openSlide(s) {
    if (s.dataset.ceremony) location.href = 'gallery.html?c=' + encodeURIComponent(s.dataset.ceremony);
    else if (s.dataset.slug) open(s.dataset.slug);
  }

  // The slideshow's picture on show. During a change both pictures carry
  // is-on for about a second; the one coming in is on top (z-index 2).
  function current() {
    const lit = document.querySelectorAll('#edReel .ed-slide.is-on');
    let on = lit[0];
    for (let i = 0; i < lit.length; i++) if (lit[i].style.zIndex === '2') on = lit[i];
    return on;
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    const card = e.target.closest('.bento-card[data-slug]');
    // A card with a film opens the vertical player instead (assets/reel-viewer.js).
    if (card) { if (!card.hasAttribute('data-film')) open(card.dataset.slug); return; }
    if (!e.target.closest('#edReel')) return;
    const on = current();
    if (on) openSlide(on);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (!e.target.closest) return;
    const card = e.target.closest('.bento-card[data-slug]');
    if (card && card === e.target) {
      if (card.hasAttribute('data-film')) return;      // the player takes this one
      e.preventDefault(); open(card.dataset.slug); return;
    }
    // Enter on the focused slideshow opens the picture on show (the arrow
    // keys already move it). Space is left to scroll the page.
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('ed-reel')) {
      const on = current();
      if (on && (on.dataset.ceremony || on.dataset.slug)) { e.preventDefault(); openSlide(on); }
    }
  });
})();

(function () {
  'use strict';

  const cfg = window.OPULA_CONFIG || {};
  const M = window.OpulaMedia;
  const api = (window.OpulaGallery = { configured: false });

  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !M) return;
  api.configured = true;

  const base = String(cfg.supabaseUrl).replace(/\/+$/, '');
  const KEY = 'opula:gallery:v1';
  const root = document.documentElement;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------- helpers -- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function get(path, ms) {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, ms || 8000);
    return fetch(base + '/rest/v1/' + path, {
      headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + cfg.supabaseAnonKey },
      cache: 'no-store',
      signal: ctl.signal,
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).finally(function () { clearTimeout(t); });
  }

  /* "Aanya & Dev" / "Aanya × Dev" -> ['Aanya', 'Dev']; anything else stays whole. */
  function names(title) {
    const parts = String(title).split(/\s+(?:&|×)\s+/);
    return parts.length === 2 ? parts : [String(title)];
  }

  /* -------------------------------------------------------------- queries -- */

  const COVER = 'cover:media!projects_cover_fk(id,type,public_id,url,thumb_url,width,height,duration,alt)';
  const LIST = 'projects?select=id,slug,title,is_story,featured,sort_order,created_at,location,'
    + 'category:categories(id,slug,name,sort_order),' + COVER
    + '&status=eq.published&order=sort_order.asc,created_at.desc&limit=1000';

  api.fetchList = function () { return get(LIST); };

  api.fetchProject = function (slug) {
    return get('projects?select=id,slug,title,description,location,occasion,credits,is_story,category:categories(name,slug),'
      + 'media:media!media_project_id_fkey(id,type,public_id,url,thumb_url,width,height,duration,alt,layout,sort_order)'
      + '&slug=eq.' + encodeURIComponent(slug)
      + '&status=eq.published&media.order=sort_order.asc&limit=1')
      .then(function (rows) { return rows[0] || null; });
  };

  /* Every published project with all of its media, for the ceremony pages
     (gallery.html), which group them by category themselves. */
  api.fetchGallery = function (ms) {
    return get('projects?select=slug,title,featured,sort_order,created_at,'
      + 'category:categories(id,slug,name,sort_order),' + COVER + ','
      + 'media:media!media_project_id_fkey(id,type,public_id,url,thumb_url,width,height,duration,alt,sort_order)'
      + '&status=eq.published&order=sort_order.asc,created_at.desc&media.order=sort_order.asc&limit=1000', ms);
  };

  /* The home page film chosen in the admin (Home film): a hidden project with
     the reserved address "home-film", holding a computer film (layout wide)
     and, optionally, a phone film (layout tall). Answers null when there is
     none, and the page keeps its built-in film. */
  api.FILM_SLUG = 'home-film';
  api.fetchHomeFilm = function (ms) {
    return get('projects?select=occasion,description,'
      + 'media:media!media_project_id_fkey(type,public_id,url,format,width,height,duration,layout)'
      + '&slug=eq.' + api.FILM_SLUG + '&status=eq.published&limit=1', ms)
      .then(function (rows) {
        const p = rows && rows[0];
        const pick = function (layout) {
          const m = (p && p.media || []).filter(function (x) { return x.type === 'video' && x.layout === layout; })[0];
          return m ? {
            src: M.filmUrl(m), poster: M.posterUrl(m, 1600), sound: M.audioUrl(m),
            w: m.width || 0, h: m.height || 0, duration: m.duration || 0,
          } : null;
        };
        const wide = pick('wide');
        if (!wide) return null;
        return { wide: wide, tall: pick('tall'), name: (p.occasion || '').trim(), caption: (p.description || '').trim() };
      });
  };

  api.fetchStoryOrder = function () {
    return get('projects?select=slug,title&is_story=eq.true&status=eq.published'
      + '&order=sort_order.asc,created_at.desc&limit=200');
  };

  /* ------------------------------------------------------------ selection -- */

  function hasCover(p) { return p && p.cover && (p.cover.public_id || p.cover.url || p.cover.thumb_url); }

  /* The ceremonies' slugs and names, lower-cased: from the slideshow's slides
     in the page (always there, even before assets/gallery-data.js has
     loaded) and from the ceremony list itself when it has. */
  function ceremonyKeys() {
    const keys = new Set();
    const add = function (v) { if (v) keys.add(String(v).trim().toLowerCase()); };
    (SAMPLE.reel || []).forEach(function (n) { add(n.dataset && n.dataset.ceremony); add(n.dataset && n.dataset.name); });
    if (typeof CEREMONIES !== 'undefined' && Array.isArray(CEREMONIES)) {
      CEREMONIES.forEach(function (c) { if (c) { add(c.slug); add(c.name); } });
    }
    return keys;
  }

  function pick(projects) {
    const ok = projects.filter(hasCover);

    // One card per category, in the category's own order: its featured
    // project if it has one, otherwise its newest. A category that is one of
    // the ceremonies (Haldi, Mehndi, …) gets no card: ceremonies have the
    // slideshow and their own pages; this row is for the crafts.
    const ceremony = ceremonyKeys();
    const byCat = new Map();
    ok.forEach(function (p) {
      if (!p.category) return;
      if (ceremony.has(String(p.category.slug || '').toLowerCase())
        || ceremony.has(String(p.category.name || '').trim().toLowerCase())) return;
      const cur = byCat.get(p.category.id);
      if (!cur || (p.featured && !cur.featured)) byCat.set(p.category.id, p);
    });
    const bento = Array.from(byCat.values()).sort(function (a, b) {
      return (a.category.sort_order - b.category.sort_order) || a.category.name.localeCompare(b.category.name);
    });

    const stories = ok.filter(function (p) { return p.is_story; }).slice(0, 6);
    return { bento: bento, stories: stories };
  }

  /* ------------------------------------------------------------ templates -- */

  function sizes(w) { return w.join(','); }

  /* A ceremony's slide in the slideshow, showing a real photo: the cover of
     the project filed under that ceremony's category. Photographs only: a
     video cover appears as a still frame from it. Clicking it opens the
     ceremony's page (data-ceremony), like the sample slide it replaces. */
  function reelSlide(p, ceremony, name) {
    const m = p.cover, alt = esc(m.alt || (name + ' décor: ' + p.title));
    const still = m.type === 'video';
    const src = still ? M.posterUrl(m, 1500) : M.imageUrl(m, 1500);
    return '<img class="ed-slide" data-real data-ceremony="' + esc(ceremony) + '" data-name="' + esc(name) + '"'
      + ' src="' + esc(src) + '"'
      + (!still && M.usable(m) ? ' srcset="' + esc(M.srcset(m, [640, 960, 1500])) + '"'
        + ' sizes="(min-width: 960px) 948px, 100vw"' : '')
      + ' loading="lazy" decoding="async" alt="' + alt + '">';
  }

  /* ceremony slug -> the project whose cover stands for it: one filed under
     the category with that slug (or that name), its featured project if it
     has one, otherwise its newest (the list comes newest first). */
  function ceremonyCovers(projects) {
    const out = new Map();
    projects.filter(hasCover).forEach(function (p) {
      if (!p.category) return;
      [p.category.slug, p.category.name].forEach(function (k) {
        const key = String(k || '').trim().toLowerCase();
        if (!key) return;
        const cur = out.get(key);
        if (!cur || (p.featured && !cur.featured)) out.set(key, p);
      });
    });
    return out;
  }

  /* What goes inside a card's frame: the cover photo, or the cover video
     (which index.html starts only while it is on screen). */
  function bentoMedia(p) {
    const m = p.cover, alt = esc(m.alt || p.title);
    const w = m.width || 900, h = m.height || 900;
    return m.type === 'video'
      ? '<video muted loop playsinline preload="none" width="' + w + '" height="' + h + '"'
        + ' poster="' + esc(M.posterUrl(m, 900)) + '" data-src="' + esc(M.videoUrl(m, 900)) + '"'
        + ' aria-label="' + alt + '"></video>'
      : '<img src="' + esc(M.imageUrl(m, 900)) + '"'
        + (M.usable(m) ? ' srcset="' + esc(M.srcset(m, [400, 640, 900, 1300])) + '"'
          + ' sizes="(max-width:640px) 90vw, 38vw"' : '')
        + ' width="' + w + '" height="' + h + '" loading="lazy" decoding="async" alt="' + alt + '">';
  }

  /* The frame shapes, in the order a card with no sample of its own takes
     them (see shapeUp below). */
  const SHAPES = ['is-arch', 'is-wide', 'is-pill', 'is-round'];

  /* A category's card. When the page already has a sample card with the same
     heading, that card is the template: it keeps its frame shape, colour chips
     and wording, and only the picture and the page it opens change. A category
     the samples never had gets a plain card: its name, and the project's title
     and place as the line under it. */
  function bentoCard(p, tpl) {
    if (tpl) {
      const card = tpl.cloneNode(true);
      card.setAttribute('data-slug', p.slug);                 // setAttribute: no escaping needed
      card.setAttribute('aria-label', p.title + ', see all photos and videos');
      const box = card.querySelector('.bento-media');
      if (box) box.innerHTML = bentoMedia(p);
      ['data-film', 'data-film-start', 'data-film-poster', 'aria-haspopup'].forEach(function (a) { card.removeAttribute(a); });
      card.setAttribute('role', 'link');
      const go = card.querySelector('.bento-go');
      if (go) go.innerHTML = 'View &#8594;';
      return card;
    }
    const line = [p.title, p.location].filter(Boolean).map(esc).join(' &middot; ');
    return nodes('<figure class="bento-card" data-slug="' + esc(p.slug) + '" tabindex="0" role="link"'
      + ' aria-label="' + esc(p.title) + ', see all photos and videos">'
      + '<div class="bento-frame"><div class="bento-media">' + bentoMedia(p) + '</div></div>'
      + '<figcaption class="bento-cap"><span class="bento-meta"><span class="bento-index">01</span>'
      + '<span class="bento-go" aria-hidden="true">View &#8594;</span></span>'
      + '<span class="bento-name">' + esc(p.category.name) + '</span>'
      + (line ? '<span class="bento-line">' + line + '</span>' : '')
      + '</figcaption></figure>')[0];
  }

  function shapeUp(card, i) {
    if (!SHAPES.some(function (s) { return card.classList.contains(s); })) card.classList.add(SHAPES[i % SHAPES.length]);
  }

  /* The panels between the cards (palettes, numbers, the sketch, the doorway)
     are design, not content, so they stay whatever the database holds. Each
     says which card it follows (data-after: a number, or "end") and how many
     cards there must be for it to appear (data-min), so a short row is not
     padded out with panels. */
  function withPanels(cards) {
    const out = [];
    function after(k) {
      SAMPLE.panels.forEach(function (n) {
        const at = n.getAttribute('data-after');
        if (cards.length < (Number(n.getAttribute('data-min')) || 0)) return;
        const here = at === 'end' ? k === cards.length : Number(at) === k && k < cards.length;
        if (here) out.push(n.cloneNode(true));
      });
    }
    cards.forEach(function (c, i) { out.push(c); after(i + 1); });
    return out;
  }

  function storyCard(p) {
    const m = p.cover;
    const n = names(p.title);
    const label = n.map(esc).join(' &times; ');
    const place = p.location ? ' <span>&#47;&#47;</span> ' + esc(p.location) + ' <span>&#47;&#47;</span>' : '';
    const img = M.imageUrl(m, 900);
    return '<figure><a class="ed-three-link" href="story.html?s=' + encodeURIComponent(p.slug) + '"'
      + ' aria-label="' + esc(n.join(' and ') + (p.location ? ' in ' + p.location : '')) + ', see the whole celebration">'
      + '<img src="' + esc(img) + '"'
      + (M.usable(m) ? ' srcset="' + esc(M.srcset(m, [400, 640, 900])) + '" sizes="(max-width:820px) 100vw, 33vw"' : '')
      + ' loading="lazy" decoding="async" alt="' + esc(m.alt || p.title) + '">'
      + '<span class="ed-three-open" aria-hidden="true">View the story &#8594;</span></a>'
      + '<figcaption>' + label + place + '</figcaption></figure>';
  }

  /* --------------------------------------------------------------- render -- */

  function section(sel) { return document.querySelector(sel); }

  /* The sample content that ships in the HTML, captured once, before anything
     has been replaced. With showDemoContent on, it fills whatever room the
     real content leaves, so the page keeps its full look from the first photo. */
  const SAMPLE = { reel: [], bento: [], panels: [], stories: [] };
  const mix = cfg.showDemoContent !== false;

  function snapshot() {
    [['#edReel', 'reel'], ['.ed-bento .bento-grid', 'bento'], ['.ed-stories .ed-three', 'stories']]
      .forEach(function (pair) {
        const el = section(pair[0]);
        if (el) SAMPLE[pair[1]] = Array.prototype.map.call(el.children, function (c) { return c.cloneNode(true); });
      });
    // The gallery row holds cards and, between them, panels; keep them apart.
    SAMPLE.panels = SAMPLE.bento.filter(function (n) { return n.classList.contains('bento-aside'); });
    SAMPLE.bento = SAMPLE.bento.filter(function (n) { return n.classList.contains('bento-card'); });
  }

  function nodes(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return Array.prototype.slice.call(t.content.children);
  }
  function copies(list) { return list.map(function (n) { return n.cloneNode(true); }); }

  function put(box, els, wrapSel) {
    const el = section(box);
    const wrap = wrapSel && section(wrapSel);
    if (!el) return;
    if (els.length) {
      el.replaceChildren.apply(el, els);
      if (wrap) wrap.hidden = false;
    } else {
      el.replaceChildren();
      if (wrap) wrap.hidden = true;     // nothing to show here (only when samples are switched off)
    }
  }

  function render(projects) {
    const s = pick(projects);

    // Slideshow: one slide per ceremony, in the menu's order. A ceremony with
    // published photos (filed under its category) shows one of them; the
    // others keep their sample picture (or, with samples off, are left out).
    const covers = ceremonyCovers(projects);
    const reelAll = [];
    SAMPLE.reel.forEach(function (n) {
      const slug = n.dataset.ceremony, name = n.dataset.name || slug;
      const p = slug && (covers.get(slug) || covers.get(String(name).trim().toLowerCase()));
      if (p) nodes(reelSlide(p, slug, name)).forEach(function (x) { reelAll.push(x); });
      else if (mix) reelAll.push(n.cloneNode(true));
    });
    reelAll.forEach(function (n, i) {
      n.classList.toggle('is-on', i === 0);
      if (i === 0) { n.removeAttribute('loading'); n.setAttribute('fetchpriority', 'high'); }
    });
    put('#edReel', reelAll, '.ed-reel');

    // Gallery row: a real card replaces the sample card with the same heading
    // (and takes its frame and wording); headings with no real project yet
    // keep their sample card.
    const heading = function (s) { return s.trim().toLowerCase(); };
    const tplByName = new Map();
    SAMPLE.bento.forEach(function (n) { tplByName.set(heading(n.querySelector('.bento-name').textContent), n); });
    const realByName = new Map();
    s.bento.forEach(function (p) {
      const key = heading(p.category.name);
      realByName.set(key, bentoCard(p, tplByName.get(key)));
    });
    let bentoAll = [];
    if (mix) {
      SAMPLE.bento.forEach(function (n) {
        const key = heading(n.querySelector('.bento-name').textContent);
        const real = realByName.get(key);
        if (real) { bentoAll.push(real); realByName.delete(key); }
        else bentoAll.push(n.cloneNode(true));
      });
      realByName.forEach(function (n) { bentoAll.push(n); });      // categories the samples never had
    } else {
      bentoAll = Array.from(realByName.values());
    }
    bentoAll.forEach(function (n, i) {
      n.querySelector('.bento-index').textContent = String(i + 1).padStart(2, '0');
      shapeUp(n, i);
    });
    put('.ed-bento .bento-grid', bentoAll.length ? withPanels(bentoAll) : [], '.ed-bento');

    // Real Celebrations: real stories first, samples fill up to three.
    const storyReal = [];
    s.stories.forEach(function (p) { nodes(storyCard(p)).forEach(function (n) { storyReal.push(n); }); });
    // A sample whose page is now a real story would be a second card for the
    // same celebration; leave it out.
    const realLinks = new Set(s.stories.map(function (p) { return 'story.html?s=' + encodeURIComponent(p.slug); }));
    const spare = copies(SAMPLE.stories).filter(function (n) {
      const a = n.querySelector('a[href]');
      return !(a && realLinks.has(a.getAttribute('href')));
    });
    put('.ed-stories .ed-three',
      storyReal.concat(mix ? spare.slice(0, Math.max(0, 3 - storyReal.length)) : []),
      '.ed-stories');

    api.rendered = true;
    window.dispatchEvent(new Event('opula:gallery'));
  }

  /* ----------------------------------------------------------------- boot -- */

  const onHome = !!(section('#edReel') || section('.ed-bento'));
  if (!onHome) return;                 // e.g. story.html: only the API above is wanted

  // Hold the sample pictures back until the real ones are ready, so they are
  // never seen being replaced. The timeout is the safety net.
  snapshot();                          // keep the samples before anything is replaced
  root.classList.add('cms-wait');
  const release = function () { root.classList.remove('cms-wait'); };
  setTimeout(release, 3500);

  let cached = null;
  try { cached = localStorage.getItem(KEY); } catch (e) { /* private mode */ }

  let shown = null;
  if (cached) {
    try { render(JSON.parse(cached)); shown = cached; release(); } catch (e) { cached = null; }
  }

  api.fetchList().then(function (projects) {
    const text = JSON.stringify(projects);
    try { localStorage.setItem(KEY, text); } catch (e) { /* private mode / full */ }
    if (text !== shown) { render(projects); shown = text; }
  }).catch(function () {
    // Unreachable: whatever is on the page (cached photos or the samples) stays.
  }).finally(release);
})();
