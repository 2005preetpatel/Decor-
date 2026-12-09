/* ============================================================== nav menu ==

   The "Ceremonies" button in the navbar, and the panel it opens: one link
   per ceremony (Haldi, Mehndi, Events…), straight to that ceremony's
   photos on gallery.html?c=<ceremony>, plus a link to all of them.

   The list is built from assets/gallery-data.js, the same list the ceremony
   pages use, so adding or renaming a ceremony there updates the menu too.
   Load this after gallery-data.js. Used on every page that has the navbar.

   The button goes into both copies of the links (the desktop row and the
   compact phone row); only one of them is ever on screen, and both open the
   same panel. Click or Enter/Space opens it, Esc / a click elsewhere / Tab
   out / scrolling away closes it.
   ========================================================================= */

(function () {
  'use strict';

  const pill = document.querySelector('.nav-pill');
  const list = typeof CEREMONIES !== 'undefined' && Array.isArray(CEREMONIES)
    ? CEREMONIES.filter(function (c) { return c && c.slug && c.name; })
    : [];
  if (!pill || !list.length) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // A small version of the ceremony's first photo, for the round thumbnail.
  // Unsplash and Cloudinary addresses can be asked for a small size; any
  // other address is used as it is.
  function thumb(c) {
    const p = c.cover || (c.photos && c.photos[0]);
    const src = String((p && (typeof p === 'string' ? p : p.src)) || '');
    if (/images\.unsplash\.com/.test(src)) return src.replace(/([?&])w=\d+&h=\d+/, '$1w=120&h=120');
    if (/res\.cloudinary\.com\/.+\/upload\//.test(src)) return src.replace(/\/upload\//, '/upload/c_fill,w_120,h_120,f_auto,q_auto/');
    return src;
  }

  // On a ceremony page (gallery.html, or /gallery where the host drops .html)
  // the matching link is marked as the current page.
  const here = /(^|\/)gallery(\.html)?$/.test(location.pathname)
    ? String(new URLSearchParams(location.search).get('c') || '').toLowerCase()
    : null;

  /* ---- the panel ------------------------------------------------------------ */

  const panel = document.createElement('div');
  panel.className = 'nav-panel';
  panel.id = 'navCeremonies';
  panel.setAttribute('aria-label', 'Ceremonies');
  panel.innerHTML =
    '<ul class="nav-panel-list">'
    + list.map(function (c, i) {
      const slug = String(c.slug).toLowerCase();
      return '<li><a class="nav-panel-link" href="gallery.html?c=' + encodeURIComponent(slug) + '"'
        + (here === slug ? ' aria-current="page"' : '') + '>'
        + '<span class="nav-panel-thumb" aria-hidden="true" data-src="' + esc(thumb(c)) + '"></span>'
        + '<span class="nav-panel-text"><span class="nav-panel-index">' + String(i + 1).padStart(2, '0') + '</span>'
        + '<span class="nav-panel-name">' + esc(c.name) + '</span></span></a></li>';
    }).join('')
    + '</ul>'
    + '<a class="nav-panel-all" href="gallery.html"' + (here === '' ? ' aria-current="page"' : '') + '>'
    + 'All ceremonies <span aria-hidden="true">&#8594;</span></a>';
  pill.appendChild(panel);

  /* ---- the buttons ---------------------------------------------------------- */

  const CHEVRON = '<svg class="nav-menu-chev" viewBox="0 0 10 6" aria-hidden="true">'
    + '<path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const buttons = [];
  pill.querySelectorAll('.nav-links, .nav-compact').forEach(function (row) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nav-link nav-menu-btn' + (here !== null ? ' is-current' : '');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-controls', panel.id);
    b.innerHTML = '<span>Ceremonies</span>' + CHEVRON;
    // Between Gallery and Contact.
    const links = row.querySelectorAll('.nav-link');
    row.insertBefore(b, links[1] || null);
    // On phones three links do not fit beside the wordmark and the Consult
    // button; there Contact makes way (Consult goes to the same place).
    if (row.classList.contains('nav-compact')) row.classList.add('has-menu');
    buttons.push(b);
  });

  /* ---- open / close --------------------------------------------------------- */

  let opener = null, openedAt = 0, thumbsLoaded = false;
  function isOpen() { return panel.classList.contains('is-open'); }

  function open(btn) {
    if (!thumbsLoaded) {                      // fetched only when first wanted
      thumbsLoaded = true;
      panel.querySelectorAll('.nav-panel-thumb[data-src]').forEach(function (t) {
        if (t.dataset.src) t.style.backgroundImage = 'url("' + t.dataset.src.replace(/"/g, '%22') + '")';
      });
    }
    opener = btn;
    openedAt = window.scrollY;
    panel.classList.add('is-open');
    buttons.forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
  }

  function close(returnFocus) {
    if (!isOpen()) return;
    panel.classList.remove('is-open');
    buttons.forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (returnFocus && opener) opener.focus();
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isOpen()) close(false); else open(b);
    });
    // Down arrow opens and moves into the list.
    b.addEventListener('keydown', function (e) {
      // Tab from the button of an open menu goes into the menu: the panel
      // sits at the end of the navbar, so the browser's own order went to
      // Contact and Consult first.
      if (e.key === 'Tab' && !e.shiftKey && isOpen()) {
        const into = panel.querySelector('a');
        if (into) { e.preventDefault(); into.focus(); }
        return;
      }
      if (e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (!isOpen()) open(b);
      const first = panel.querySelector('a');
      if (first) first.focus();
    });
  });

  // Up / down arrows move through the links; Esc closes, back to the button.
  panel.addEventListener('keydown', function (e) {
    const links = [].slice.call(panel.querySelectorAll('a'));
    const k = links.indexOf(document.activeElement);
    // Shift+Tab from the first link goes back to the button it came from.
    if (e.key === 'Tab' && e.shiftKey && k === 0 && opener) { e.preventDefault(); opener.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = e.key === 'ArrowDown' ? (k + 1) % links.length : (k <= 0 ? links.length - 1 : k - 1);
      links[n].focus();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isOpen()) close(true);
  });

  // A click anywhere else closes it.
  document.addEventListener('click', function (e) {
    if (isOpen() && !panel.contains(e.target)) close(false);
  });

  // Tabbing out of the panel (and off the button) closes it.
  panel.addEventListener('focusout', function (e) {
    const to = e.relatedTarget;
    if (to && !panel.contains(to) && buttons.indexOf(to) === -1) close(false);
  });

  // Scrolling away closes it; on the home page the navbar also hides itself
  // over the hero, and the panel must not be left open behind it.
  window.addEventListener('scroll', function () {
    if (isOpen() && Math.abs(window.scrollY - openedAt) > 60) close(false);
  }, { passive: true });
})();
