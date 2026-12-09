/* ================================================================ gallery ==

   gallery.html            the ceremony tiles (Haldi, Mehndi, Events…)
   gallery.html?c=haldi    every photo of one ceremony

   Two sources, merged the same way the home page merges them (cms.js):
     1. the database: published projects, grouped by their category. A photo
        from the database opens its event's page (story.html).
     2. the built-in list in assets/gallery-data.js. With showDemoContent on
        (config.js) these fill in behind the real photos; with it off, only
        real categories are shown. A photo from the list opens full screen,
        unless it names an `event`.
   If the database cannot be reached, the built-in list is shown.
   ========================================================================= */

(function gallery() {
  'use strict';

  const root = document.getElementById('galleryRoot');
  if (!root) return;

  const cfg = window.OPULA_CONFIG || {};
  const M = window.OpulaMedia;
  const cms = window.OpulaGallery;
  const mix = cfg.showDemoContent !== false;
  const want = String(new URLSearchParams(location.search).get('c') || '').trim().toLowerCase();

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function key(name) { return String(name).trim().toLowerCase(); }
  function story(slug) { return 'story.html?s=' + encodeURIComponent(slug); }

  /* Everything below works on one shape:
       ceremony  { slug, name, line, sort, cover, photos }
       photo     { src, srcset, w, h, alt, href, label, video }
     with every string already escaped for HTML. */

  /* ---- the built-in list --------------------------------------------------- */

  function samplePhoto(p, name) {
    const o = typeof p === 'string' ? { src: p } : (p || {});
    if (!o.src) return null;
    // The size, when the address says it (…&w=900&h=1125), so the wall can
    // lay itself out before the pictures arrive instead of jumping as they do.
    const wh = /[?&]w=(\d+)&h=(\d+)/.exec(o.src);
    return {
      w: o.w || (wh ? +wh[1] : 0),
      h: o.h || (wh ? +wh[2] : 0),
      src: esc(o.src),
      alt: esc(o.alt || name + ' décor by Porwal Tent & Decor'),
      href: o.event ? story(o.event) : '',
    };
  }

  function samples() {
    const list = typeof CEREMONIES !== 'undefined' && Array.isArray(CEREMONIES) ? CEREMONIES : [];
    return list.filter(function (c) { return c && c.slug && c.name; }).map(function (c) {
      const photos = (c.photos || []).map(function (p) { return samplePhoto(p, c.name); }).filter(Boolean);
      return {
        slug: key(c.slug),
        name: esc(c.name),
        line: esc(c.line || ''),
        cover: (c.cover && samplePhoto(c.cover, c.name)) || photos[0] || null,
        photos: photos,
      };
    });
  }

  /* ---- the database --------------------------------------------------------- */

  function dbPhoto(m, p) {
    return {
      src: esc(M.imageUrl(m, 900)),                      // a video gives its poster
      srcset: m.type !== 'video' && M.usable(m) ? esc(M.srcset(m, [480, 720, 900, 1400])) : '',
      w: m.width || 0,
      h: m.height || 0,
      alt: esc(m.alt || p.title),
      href: story(p.slug),
      label: esc(p.title),
      video: m.type === 'video',
    };
  }

  /* slug -> ceremony, for every category with at least one published photo. */
  function fromDb(projects) {
    const out = new Map();
    projects.forEach(function (p) {
      if (!p || !p.category || !p.category.slug) return;
      const slug = key(p.category.slug);
      let c = out.get(slug);
      if (!c) {
        c = { slug: slug, name: esc(p.category.name), line: '', sort: p.category.sort_order || 0, cover: null, photos: [], featured: false };
        out.set(slug, c);
      }
      (p.media || []).forEach(function (m) { c.photos.push(dbPhoto(m, p)); });
      // The tile: the cover of the category's featured project, else its first.
      if (p.cover && (!c.cover || (p.featured && !c.featured))) { c.cover = dbPhoto(p.cover, p); c.featured = !!p.featured; }
    });
    out.forEach(function (c, slug) {
      if (!c.cover) c.cover = c.photos[0] || null;
      if (!c.cover) out.delete(slug);
    });
    return out;
  }

  function merge(real) {
    const bySort = function (a, b) { return (a.sort - b.sort) || a.name.localeCompare(b.name); };
    if (!mix) return Array.from(real.values()).sort(bySort);

    const out = samples().map(function (s) {
      let r = real.get(s.slug);
      if (!r) real.forEach(function (x) { if (!r && key(x.name) === key(s.name)) r = x; });
      if (!r) return s;
      real.delete(r.slug);
      // Real photos first; the samples fill up to the sample count. The slug
      // stays the list's own: the menu and the home slideshow link to
      // ?c=haldi even when the database's Haldi category has another slug.
      return {
        slug: s.slug, name: r.name, line: s.line, cover: r.cover,
        photos: r.photos.concat(s.photos.slice(r.photos.length)),
      };
    });
    return out.concat(Array.from(real.values()).sort(bySort));   // categories the list never had
  }

  /* ---- the page -------------------------------------------------------------- */

  function img(p, sizes, eager) {
    return '<img src="' + p.src + '"'
      + (p.srcset ? ' srcset="' + p.srcset + '" sizes="' + sizes + '"' : '')
      + (p.w && p.h ? ' width="' + p.w + '" height="' + p.h + '"' : '')
      + (eager ? '' : ' loading="lazy"') + ' decoding="async" alt="' + p.alt + '">';
  }

  function n2(i) { return String(i + 1).padStart(2, '0'); }

  function tiles(list) {
    document.title = 'Ceremonies — Porwal Tent & Decor';
    root.innerHTML =
      '<section class="story-head">'
      + '<p class="story-eyebrow">Ceremonies</p>'
      + '<h1 class="story-title">Every ceremony,<em> dressed for its moment.</em></h1>'
      + '<p class="story-intro">From the first splash of haldi to the last dance at the '
      + 'reception. Choose a ceremony to see the work.</p>'
      + '</section>'
      + (list.length
        ? '<section class="gal-tiles" aria-label="Ceremonies">'
          + list.map(function (c, i) {
            return '<a class="gal-tile" style="--i:' + i + '" href="gallery.html?c=' + encodeURIComponent(c.slug) + '"'
              + ' aria-label="' + c.name + ', see the photos">'
              + img(c.cover, '(max-width:540px) 92vw, (max-width:900px) 46vw, 420px', i < 3)
              + '<span class="gal-tile-cap"><span class="gal-tile-index">' + n2(i) + '</span>'
              + '<span class="gal-tile-name">' + c.name + '</span>'
              + '<span class="gal-tile-go" aria-hidden="true">&#8594;</span></span></a>';
          }).join('')
          + '</section>'
        : '<section class="story-end"><p class="story-intro">New photographs are on their way.</p></section>');
  }

  /* A photo's height for its width (a portrait is about 1.5, a landscape
     about 0.67); unknown sizes count as a gentle portrait. */
  function ratio(p) { return p && p.w && p.h ? p.h / p.w : 1.25; }

  /* One clickable photo: it opens its celebration's page when it belongs to
     one (photos from the database), otherwise it opens full screen. The
     caption (number, and the celebration's name) shows on hover. */
  function frame(p, i, c, cls, sizes, eager) {
    const pic = img(p, sizes, eager) + (p.video ? '<span class="gal-play" aria-hidden="true"></span>' : '');
    const cap = '<span class="gal-photo-cap" aria-hidden="true"><span class="gal-photo-num">' + n2(i) + '</span>'
      + (p.label && p.href ? '<span class="gal-photo-label">' + p.label + ' &#8594;</span>' : '') + '</span>';
    return p.href
      ? '<a class="gal-photo ' + cls + '" href="' + p.href + '"'
        + ' aria-label="' + (p.label || c.name) + ', see the whole celebration">' + pic + cap + '</a>'
      : '<button class="gal-photo ' + cls + '" type="button" data-view'
        + ' aria-label="View photograph ' + (i + 1) + ' full screen">' + pic + cap + '</button>';
  }

  /* One ceremony's page: an exhibition rather than a grid. Its first photo
     stands in a tall arch beside its name; the rest hang in staggered
     columns (dealt out below, in layoutWall), every other tall one arched
     like the home page's frames, with an invitation among them. */
  function wall(list, at) {
    const c = list[at];
    const plain = c.name.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    document.title = plain + ' — Ceremonies — Porwal Tent & Decor';
    const next = list.length > 1 ? list[(at + 1) % list.length] : null;
    const total = c.photos.length;
    const lead = c.photos[0];

    let tall = 0;
    const items = c.photos.slice(1).map(function (p, k) {
      const r = ratio(p);
      const shape = r > 1.15 ? (tall++ % 2 === 1 ? 'is-arch' : 'is-tall') : (r < 0.87 ? 'is-wide' : 'is-square');
      return { r: r, cls: shape, html: frame(p, k + 1, c, '', '(max-width:620px) 92vw, (max-width:1000px) 46vw, 460px', false) };
    });
    // The invitation, after the third photo (or after the last, if fewer).
    items.splice(Math.min(3, items.length), 0, {
      r: 0.95, cls: 'gal-cta',
      html: '<p class="story-eyebrow">Your celebration</p>'
        + '<p class="gal-cta-title">Love this look?<em>Let&rsquo;s stage your ' + c.name + '.</em></p>'
        + '<a class="gal-cta-btn" href="index.html#contact">Reserve a consult <span aria-hidden="true">&#8594;</span></a>'
        + '<a class="gal-cta-alt" href="https://wa.me/919252448685" target="_blank" rel="noopener">or message us on WhatsApp</a>',
    });

    root.innerHTML =
      '<section class="story-head gal-intro">'
      + '<div class="gal-intro-text">'
      +   '<p class="gal-back"><a class="story-link" href="gallery.html">&#8592; All ceremonies</a></p>'
      +   '<p class="story-eyebrow">Ceremonies &middot; ' + n2(at) + ' / ' + String(list.length).padStart(2, '0') + '</p>'
      +   '<h1 class="story-title">' + c.name + '</h1>'
      +   (c.line ? '<p class="story-intro">' + c.line + '</p>' : '')
      +   '<p class="gal-count"><span>' + String(total).padStart(2, '0') + '</span> photograph' + (total === 1 ? '' : 's') + '</p>'
      + '</div>'
      + '<div class="gal-intro-media">' + frame(lead, 0, c, 'gal-lead', '(max-width:860px) 86vw, 480px', true) + '</div>'
      + '</section>'
      + '<section class="gal-wall" aria-label="' + c.name + ' photographs">'
      + items.map(function (it, k) {
        return '<div class="gal-item ' + it.cls + '" data-i="' + k + '" data-r="' + it.r.toFixed(3) + '">' + it.html + '</div>';
      }).join('')
      // A quote tile, used only to fill a column that would end far short of
      // the others (layoutWall decides).
      + '<div class="gal-item gal-quote" data-i="9999" data-r="0.6">'
      +   '<p class="gal-quote-text">' + (c.line || 'Every detail, staged for one evening.') + '</p>'
      +   '<p class="gal-quote-by">' + c.name + ' &middot; Porwal Tent &amp; Decor</p>'
      + '</div>'
      + '</section>'
      + '<section class="story-end">'
      + (next
        ? '<p class="story-eyebrow">Next ceremony</p>'
          + '<a class="story-next" href="gallery.html?c=' + encodeURIComponent(next.slug) + '">' + next.name
          + '<span class="story-next-arrow" aria-hidden="true">&#8594;</span></a>'
        : '')
      + '<p class="story-nav"><a class="story-link" href="gallery.html">All ceremonies</a></p>'
      + '</section>';
  }

  function notFound() {
    document.title = 'Not found — Porwal Tent & Decor';
    root.innerHTML =
      '<section class="story-head">'
      + '<p class="story-eyebrow">Not found</p>'
      + '<h1 class="story-title">That ceremony<em> is not here.</em></h1>'
      + '<p class="story-intro">The link may be out of date. Every ceremony we have is listed on one page.</p>'
      + '<p class="story-nav"><a class="story-link" href="gallery.html">See all ceremonies</a></p>'
      + '</section>';
  }

  /* A ceremony the menu lists that has no photos yet (with the samples
     switched off, every ceremony starts this way): not a broken link. */
  function comingSoon(name) {
    document.title = name.replace(/&amp;/g, '&') + ' — Ceremonies — Porwal Tent & Decor';
    root.innerHTML =
      '<section class="story-head">'
      + '<p class="story-eyebrow">Ceremonies</p>'
      + '<h1 class="story-title">' + name + '<em> photographs, coming soon.</em></h1>'
      + '<p class="story-intro">We are adding this ceremony\'s photographs. The others are on one page.</p>'
      + '<p class="story-nav"><a class="story-link" href="gallery.html">See all ceremonies</a></p>'
      + '</section>';
  }

  function show(list) {
    if (!want) { tiles(list); return; }
    const at = list.findIndex(function (c) { return c.slug === want; });
    if (at === -1 || !list[at].photos.length) {
      const known = samples().find(function (c) { return c.slug === want; });
      if (known) comingSoon(known.name); else notFound();
      return;
    }
    wall(list, at);
    layoutWall();
    reveal();
  }

  /* ---- the wall: columns, entrance and drift ------------------------------------ */

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WIDE = window.matchMedia('(min-width: 1000px)');
  const MID = window.matchMedia('(min-width: 620px)');

  /* Deal the photos into columns, each to the column that is shortest so
     far, so the columns end level. Three on a computer, the middle one a
     little wider (and, in the CSS, set lower); two on a tablet; one on a
     phone, where the CSS zigzags them. Re-dealt only when the count changes,
     moving the same elements, so nothing loads twice. */
  function layoutWall() {
    const el = root.querySelector('.gal-wall');
    if (!el) return;
    const n = WIDE.matches ? 3 : (MID.matches ? 2 : 1);
    if (el.dataset.cols === String(n)) return;
    el.dataset.cols = String(n);
    if (!el._quote) el._quote = el.querySelector('.gal-quote');
    const quote = el._quote;
    if (quote && quote.parentNode) quote.parentNode.removeChild(quote);
    const items = Array.prototype.slice.call(el.querySelectorAll('.gal-item'))
      .sort(function (a, b) { return a.dataset.i - b.dataset.i; });
    const grow = n === 3 ? [1, 1.3, 1] : (n === 2 ? [1, 1] : [1]);
    const start = n === 3 ? [0, 0.45, 0.18] : (n === 2 ? [0, 0.35] : [0]);   // the stagger, in column widths
    const cols = grow.map(function (g, k) {
      const d = document.createElement('div');
      d.className = 'gal-col';
      d.style.flexGrow = String(g);
      return { el: d, g: g, h: start[k] * g };
    });
    const shortest = function () {
      let best = cols[0];
      cols.forEach(function (col) { if (col.h < best.h) best = col; });
      return best;
    };
    // With columns, the invitation goes last, at the foot of the column that
    // ends highest, and stretches (CSS) so all the columns end level. On a
    // phone it keeps its place among the photos.
    const cta = n > 1 ? items.filter(function (it) { return it.classList.contains('gal-cta'); })[0] : null;
    items.forEach(function (it) {
      if (it === cta) return;
      const best = shortest();
      best.el.appendChild(it);
      best.h += (parseFloat(it.dataset.r) || 1.25) * best.g + 0.08;
    });
    el.replaceChildren.apply(el, cols.map(function (col) { return col.el; }));
    if (cta) {
      // Measured, not estimated: the photos carry their sizes, so the page
      // already knows where each column ends before they load.
      let best = cols[0], bestEnd = Infinity;
      cols.forEach(function (col) {
        const last = col.el.lastElementChild;
        const end = last ? last.getBoundingClientRect().bottom : col.el.getBoundingClientRect().top;
        if (end < bestEnd) { bestEnd = end; best = col; }
      });
      best.el.appendChild(cta);
    }
    // A column still ending far above the longest gets the quote tile, which
    // stretches (CSS) to meet the others' feet.
    if (n > 1 && quote) {
      el.classList.add('is-measuring');                  // the cards at their own height
      const ends = cols.map(function (col) {
        const last = col.el.lastElementChild;
        return last ? last.getBoundingClientRect().bottom : col.el.getBoundingClientRect().top;
      });
      el.classList.remove('is-measuring');
      const longest = Math.max.apply(null, ends), shortestEnd = Math.min.apply(null, ends);
      if (longest - shortestEnd > 220) cols[ends.indexOf(shortestEnd)].el.appendChild(quote);
    }
    drift();
  }
  const relayout = function () { layoutWall(); };
  [WIDE, MID].forEach(function (q) {
    if (q.addEventListener) q.addEventListener('change', relayout); else if (q.addListener) q.addListener(relayout);
  });

  /* Each photo rises in as it comes into view. */
  function reveal() {
    const els = Array.prototype.slice.call(root.querySelectorAll('.gal-item, .gal-intro-media'));
    const w = root.querySelector('.gal-wall');
    if (w && w._quote && els.indexOf(w._quote) === -1) els.push(w._quote);   // not placed (yet)
    if (still || !('IntersectionObserver' in window)) {
      els.forEach(function (e) { e.classList.add('is-in'); });
      return;
    }
    const io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add('is-in');
        io.unobserve(en.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (e) { io.observe(e); });
  }

  /* On a computer the columns drift a little as the page scrolls: the middle
     one rises furthest, the right one a little, swelling while the wall
     passes and settling back by its end, so the columns still finish level. */
  function drift() {
    const el = root.querySelector('.gal-wall');
    if (!el || still) return;
    const cols = el.querySelectorAll('.gal-col');
    const reach = el.dataset.cols === '3' ? [0, 70, 30] : [0, 0];
    const r = el.getBoundingClientRect(), vh = window.innerHeight;
    const pass = Math.max(0, Math.min(1, (vh - r.top) / (r.height + vh)));   // 0 arriving .. 1 gone
    const swell = Math.sin(pass * Math.PI);
    cols.forEach(function (col, k) {
      const y = -(reach[k] || 0) * swell;
      col.style.transform = Math.abs(y) > 0.5 ? 'translate3d(0,' + y.toFixed(1) + 'px,0)' : '';
    });
  }
  let drifting = false;
  window.addEventListener('scroll', function () {
    if (drifting) return;
    drifting = true;
    requestAnimationFrame(function () { drifting = false; drift(); });
  }, { passive: true });

  /* ---- behaviour ----------------------------------------------------------------- */

  // A photo with no event page opens full screen (assets/viewer.js).
  const view = window.OpulaViewer && window.OpulaViewer(root, '.gal-photo[data-view] img');
  root.addEventListener('click', function (e) {
    const b = e.target.closest && e.target.closest('.gal-photo[data-view]');
    if (b && view) view(b.querySelector('img'));
  });

  // The capsule turns light-on-dark over the footer's ink band (as on story.html).
  const pill = document.querySelector('.nav-pill');
  const ink = document.querySelector('.foot-dark');
  if (pill && ink) {
    let last = 0;
    const pass = function () {
      const r = ink.getBoundingClientRect();
      pill.classList.toggle('on-ink', r.top < 64 && r.bottom > 0);
    };
    const schedule = function () {
      const now = Date.now();
      if (now - last < 80) return;
      last = now;
      pass();
    };
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    pass();
  }

  /* ---- start ----------------------------------------------------------------------- */

  // No database configured, or it cannot be reached: the built-in list, as is.
  if (cms && cms.configured && cms.fetchGallery && M) {
    // Something on screen while the database answers (it can take seconds).
    root.innerHTML = '<section class="story-head"><p class="story-eyebrow">Loading&hellip;</p></section>';
    // The same wait as the home and story pages. If it fails, the sample
    // photos stand in only where samples are allowed: with them switched
    // off, stock pictures must never pass for the client's own work.
    cms.fetchGallery()
      .then(function (projects) { show(merge(fromDb(projects || []))); })
      .catch(function () { show(mix ? samples() : []); });
  } else {
    show(samples());
  }
})();
