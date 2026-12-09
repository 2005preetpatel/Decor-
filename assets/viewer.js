/* ================================================================= viewer ==

   The full-screen photograph viewer, shared by the project page (story.js)
   and the ceremony pages (gallery.js).

     const open = OpulaViewer(container, 'img selector');
     open(clickedImg);

   Arrows, keyboard and swipe move between the photographs in `container`
   that match the selector (read fresh on every open, so a page that rebuilds
   itself never needs rewiring); Esc or the backdrop closes, and focus goes
   back to what opened it. Built once, on demand. Styles are the .lb rules in
   story.css.
   ========================================================================= */

window.OpulaViewer = function (root, selector) {
  let box = null, img, count, at = 0, list = [], opener = null, x0 = null, y0 = 0;

  function big(src) {                           // a larger Cloudinary rendition
    return src.replace(/(\/upload\/[^\/]*,)w_\d+\//, '$1w_2400/');
  }
  function show(i) {
    at = (i + list.length) % list.length;
    const el = list[at];
    img.classList.remove('is-in');
    img.alt = el.alt || '';
    img.onload = function () { img.classList.add('is-in'); };
    // The picture already on the page appears at once; the larger rendition
    // is fetched behind it and swapped in when it has arrived.
    const here = at, now = el.currentSrc || el.src, hi = big(now);
    img.src = now;
    if (hi !== now) {
      const up = new Image();
      up.onload = function () { if (at === here) img.src = hi; };
      up.src = hi;
    }
    count.textContent = (at + 1) + ' / ' + list.length;
  }
  function key(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') show(at + 1);
    else if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === 'Tab') {                 // keep focus inside, moving through the buttons
      e.preventDefault();
      const btns = [].slice.call(box.querySelectorAll('button')).filter(function (b) { return !b.hidden; });
      const k = btns.indexOf(document.activeElement);
      btns[e.shiftKey ? (k <= 0 ? btns.length - 1 : k - 1) : (k + 1) % btns.length].focus();
    }
  }
  function close() {
    if (!box || box.hidden) return;
    box.hidden = true;
    document.documentElement.classList.remove('lb-open');
    document.removeEventListener('keydown', key);
    if (opener && opener.focus) opener.focus();
  }
  function build() {
    box = document.createElement('div');
    box.className = 'lb';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Photograph viewer');
    box.innerHTML = '<button class="lb-close" type="button" aria-label="Close">&times;</button>'
      + '<button class="lb-nav lb-prev" type="button" aria-label="Previous photograph">&#8592;</button>'
      + '<img class="lb-img" alt="">'
      + '<button class="lb-nav lb-next" type="button" aria-label="Next photograph">&#8594;</button>'
      + '<p class="lb-count" aria-live="polite"></p>';
    img = box.querySelector('.lb-img');
    count = box.querySelector('.lb-count');
    box.addEventListener('click', function (e) {
      if (e.target.closest('.lb-prev')) show(at - 1);
      else if (e.target.closest('.lb-next')) show(at + 1);
      else if (e.target !== img) close();          // backdrop or the close button
    });
    // One finger, mostly sideways: a pinch-zoom or a downward swipe that
    // drifts sideways used to change the photograph.
    box.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchmove', function (e) { if (e.touches.length !== 1) x0 = null; }, { passive: true });
    box.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(at + (dx < 0 ? 1 : -1));
    });
    document.body.appendChild(box);
  }
  return function open(el) {
    if (!box) build();
    // In the order the photos are numbered, not the order they sit in the
    // page: a ceremony wall deals them into columns (gallery.js marks each
    // with data-i; the lead photo, outside the wall, comes first).
    const rank = function (n) { const o = n.closest('[data-i]'); return o ? +o.getAttribute('data-i') : -1; };
    list = [].slice.call(root.querySelectorAll(selector)).sort(function (a, b) { return rank(a) - rank(b); });
    const i = list.indexOf(el);
    if (i < 0) return;
    // Focus goes back to what was clicked when the viewer closes: the button
    // around the photo (an <img> cannot take focus).
    opener = el.closest('button, a[href], [tabindex]') || el;
    box.hidden = false;
    box.querySelectorAll('.lb-nav').forEach(function (b) { b.hidden = list.length < 2; });
    document.documentElement.classList.add('lb-open');
    document.addEventListener('keydown', key);
    show(i);
    box.querySelector('.lb-close').focus();
  };
};
