/* ========================================================== reel viewer ==

   The vertical player for the Atelier row. A card that carries a film
   (data-film: a 1080 x 1920 vertical film; data-film-start: where it opens,
   0 on every card, so every film starts from its beginning) opens here on
   click, Enter or Space:

     - a tall 9:16 frame over a dimmed page, the whole film (never cropped:
       a horizontal reel is shown whole across the middle, with a blurred
       fill above and below, made by tools/reel-fit.swift), playing WITH sound
       (the click is the visitor's permission; if a browser still refuses,
       it plays muted and the Sound button says so)
     - a thin gold line showing how far through the film it is
     - the craft's name and number (no link off the film: the film is the
       whole of it)
     - arrows, the arrow keys, or a swipe for the previous / next craft
     - Esc, the close button, or a click on the dimmed page to close; focus
       goes back to the card it came from

   Cards without a film (photos, or real projects from the database) are
   left alone: they open their celebration's page as before (assets/cms.js).
   ========================================================================= */
(function () {
  'use strict';

  let root = null, video = null, els = {};
  let list = [], index = 0, opener = null, currentSrc = '', closing = 0;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function cards() {
    return Array.prototype.slice.call(document.querySelectorAll('.bento-card[data-film]'));
  }

  function build() {
    root = document.createElement('div');
    root.className = 'reel-viewer';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Film');
    // Focusable itself, so a click on the picture (pause) keeps the focus
    // inside the player and Esc and the arrow keys still work.
    root.tabIndex = -1;
    root.hidden = true;
    root.innerHTML =
        '<div class="rv-backdrop"></div>'
      + '<div class="rv-stage">'
      +   '<div class="rv-frame">'
      +     '<video class="rv-video" playsinline loop preload="auto"></video>'
      +     '<div class="rv-shade" aria-hidden="true"></div>'
      +     '<div class="rv-progress" aria-hidden="true"><i></i></div>'
      +     '<button class="rv-sound" type="button" aria-pressed="true">'
      +       '<span class="rv-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'
      +       '<span>Sound</span><span class="rv-sound-state" aria-hidden="true">on</span>'
      +     '</button>'
      +     '<div class="rv-info">'
      +       '<p class="rv-index"></p>'
      +       '<h3 class="rv-name"></h3>'
      +     '</div>'
      +     '<button class="rv-nav rv-prev" type="button" aria-label="Previous craft"><span aria-hidden="true">&#8249;</span></button>'
      +     '<button class="rv-nav rv-next" type="button" aria-label="Next craft"><span aria-hidden="true">&#8250;</span></button>'
      +   '</div>'
      +   '<button class="rv-close" type="button" aria-label="Close the film"><span aria-hidden="true">&#215;</span></button>'
      + '</div>';
    document.body.appendChild(root);

    video = root.querySelector('.rv-video');
    els = {
      frame: root.querySelector('.rv-frame'),
      bar: root.querySelector('.rv-progress i'),
      sound: root.querySelector('.rv-sound'),
      soundState: root.querySelector('.rv-sound-state'),
      index: root.querySelector('.rv-index'),
      name: root.querySelector('.rv-name'),
      prev: root.querySelector('.rv-prev'),
      next: root.querySelector('.rv-next'),
      close: root.querySelector('.rv-close')
    };

    root.querySelector('.rv-backdrop').addEventListener('click', close);
    els.close.addEventListener('click', close);
    els.prev.addEventListener('click', function () { go(-1); });
    els.next.addEventListener('click', function () { go(1); });
    els.sound.addEventListener('click', function () {
      setSound(video.muted);
      if (video.paused) play();
    });
    // A tap on the picture pauses and resumes.
    video.addEventListener('click', function () { if (video.paused) play(); else video.pause(); });
    video.addEventListener('timeupdate', function () {
      if (video.duration) els.bar.style.transform = 'scaleX(' + (video.currentTime / video.duration).toFixed(4) + ')';
    });

    // The page behind does not scroll while the film is open.
    ['wheel', 'touchmove'].forEach(function (ev) {
      root.addEventListener(ev, function (e) { e.preventDefault(); }, { passive: false });
    });

    // Swipe left / right on the frame for the next / previous craft.
    let x0 = null, y0 = null;
    els.frame.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    els.frame.addEventListener('touchend', function (e) {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) go(dx < 0 ? 1 : -1);
    });

    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === 'Tab') trapTab(e);
      // The page behind does not scroll from the keyboard either.
      else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].indexOf(e.key) !== -1) e.preventDefault();
    });
  }

  // Keep Tab inside the dialog while it is open.
  function trapTab(e) {
    const f = Array.prototype.filter.call(root.querySelectorAll('button, a[href]'), function (el) {
      return el.offsetParent !== null;
    });
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function setSound(on) {
    video.muted = !on;
    els.sound.setAttribute('aria-pressed', String(on));
    els.soundState.textContent = on ? 'on' : 'off';
    root.classList.toggle('has-sound', on);
  }

  function play() {
    const p = video.play();
    if (p && p.catch) {
      p.catch(function (err) {
        // Sound refused: play it silently, and let the button offer sound.
        // Only that refusal: Next / Prev while a film is still loading cuts
        // its start short (AbortError), and that used to turn the sound off
        // for every film after it.
        if (!err || err.name !== 'NotAllowedError') return;
        if (!video.muted) { setSound(false); const q = video.play(); if (q && q.catch) q.catch(function () {}); }
      });
    }
  }

  function show(i) {
    index = (i + list.length) % list.length;
    const card = list[index];
    const src = card.getAttribute('data-film');
    // Every film opens from its beginning (data-film-start is 0 on every card).
    const at = parseFloat(card.getAttribute('data-film-start')) || 0;
    const name = (card.querySelector('.bento-name') || {}).textContent || 'Film';

    els.index.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(list.length).padStart(2, '0');
    els.name.textContent = name;
    root.setAttribute('aria-label', name + ', film');
    els.bar.style.transform = 'scaleX(0)';
    const many = list.length > 1;
    els.prev.hidden = !many;
    els.next.hidden = !many;

    // Same film as before: just move to this craft's moment.
    if (src === currentSrc && video.readyState >= 1) {
      video.currentTime = at;
      play();
      return;
    }
    currentSrc = src;
    video.poster = card.getAttribute('data-film-poster') || '';
    video.src = src;
    video.addEventListener('loadedmetadata', function once() {
      video.removeEventListener('loadedmetadata', once);
      try { video.currentTime = Math.min(at, Math.max(0, video.duration - 0.5)); } catch (e) { /* not seekable yet */ }
    });
    play();
  }

  function go(step) { if (list.length > 1) show(index + step); }

  // The page's own videos (the cards' silent loops) pause, and are hidden by
  // html.is-viewing in hero-scene.css, while the film is open: some browsers
  // draw a playing video above everything else, so a card's loop showed
  // through the middle of the film. They carry on when it closes.
  let resting = [];
  function hush() {
    resting = Array.prototype.filter.call(document.querySelectorAll('video'), function (v) {
      return v !== video && !v.paused;
    });
    resting.forEach(function (v) { v.pause(); });
  }
  function wake() {
    resting.forEach(function (v) { const p = v.play(); if (p && p.catch) p.catch(function () {}); });
    resting = [];
  }

  function open(card) {
    if (!root) build();
    list = cards();
    const i = list.indexOf(card);
    if (i < 0) return;
    opener = card;
    // The homepage soundtrack steps aside while this film plays (assets/film.js).
    document.dispatchEvent(new CustomEvent('opula:viewer', { detail: { open: true } }));
    if (root.hidden) hush();
    clearTimeout(closing);
    root.hidden = false;
    document.documentElement.classList.add('is-viewing');
    // Opened by a click or a key: that is permission for sound.
    setSound(true);
    show(i);
    requestAnimationFrame(function () {
      root.classList.add('is-open');
      els.close.focus({ preventScroll: true });
    });
  }

  function close() {
    if (!root || root.hidden) return;
    video.pause();
    document.dispatchEvent(new CustomEvent('opula:viewer', { detail: { open: false } }));
    root.classList.remove('is-open');
    // The page's videos come back once the film has faded out, not before
    // (otherwise a card can flash through it again on the way out).
    const done = function () {
      root.hidden = true;
      document.documentElement.classList.remove('is-viewing');
      // Let the film go, so a closed player stops downloading it (it went on
      // fetching tens of megabytes after closing).
      video.removeAttribute('src');
      video.load();
      currentSrc = '';
      wake();
    };
    if (still) done(); else closing = setTimeout(done, 320);
    if (opener && opener.focus) opener.focus({ preventScroll: true });
  }

  // Cards with a film open here. (assets/cms.js leaves these cards to us.)
  document.addEventListener('click', function (e) {
    const card = e.target.closest && e.target.closest('.bento-card[data-film]');
    if (!card) return;
    e.preventDefault();
    open(card);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest && e.target.closest('.bento-card[data-film]');
    if (!card || card !== e.target) return;
    e.preventDefault();
    open(card);
  });
})();
