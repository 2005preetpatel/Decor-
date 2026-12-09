/* ================================================================= film ==

   The home page's film section.

   The film
     - Two files cut from one reel: a 16:9 one for landscape screens and a
       9:16 crop for portrait ones. The right one is picked on load, and
       swapped (keeping its place) if the screen is turned.
     - Nothing is downloaded until the section is near the screen, and it
       plays only while it is on screen.
     - The picture always plays muted. Its music, the film's original
       soundtrack, plays from its own small file with the picture kept in
       step: it starts by itself while the film is on screen and stops as
       the visitor scrolls on to the gallery (see "sound" below).
     - With reduced motion, or the browser's data saver on, nothing plays by
       itself, music included: the still is shown with a "Play the film"
       button. The same button appears if a browser refuses to autoplay
       (iOS Low Power Mode).

   The scroll
     The film opens the page. The section pins, and after a brief hold (so
     the very first touch of the wheel does not already start it) the arch
     opens out until the film fills the screen, the words either side slide
     away, and the caption arrives; then the page moves on.
     Without GSAP, or with reduced motion, the film is simply a framed film
     under its heading (.is-static).
   ========================================================================= */
(function () {
  'use strict';

  /* -------------------------------------------------------------- film -- */
  const section = document.querySelector('.ed-film');
  if (!section) return;
  const stage = section.querySelector('.film-stage');
  const win = section.querySelector('.film-window');
  const video = section.querySelector('.film-video');
  const gilt = section.querySelector('.film-gilt');
  const sound = section.querySelector('.film-sound');
  const play = section.querySelector('.film-play');
  if (!video) return;

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  let auto = !still && !saveData;      // may play by itself (muted)
  let chosen = false;                  // the visitor has asked for the film

  /* Which file. Landscape screens (computers) get the horizontal film
     (data-wide: the original stream, full quality); portrait screens (phones)
     the vertical one (data-tall). .is-tall on the section says which. */
  function shape() { return window.innerWidth / window.innerHeight < 0.8 ? 'tall' : 'wide'; }
  function fileFor(s) {
    // A phone gets the vertical film if there is one, else the horizontal.
    if ((s === 'tall' && video.dataset.tall) || !video.dataset.wide) return video.dataset.tall;
    const px = window.innerWidth * (window.devicePixelRatio || 1);
    return px > 1400 && video.dataset.wideHd ? video.dataset.wideHd : video.dataset.wide;
  }
  function posterFor(s) {
    return (s === 'tall' && video.dataset.tall && video.dataset.tallPoster) || video.dataset.widePoster || video.poster;
  }
  let current = shape();
  video.poster = posterFor(current);
  function markShape() { section.classList.toggle('is-tall', !!video.dataset.tall && fileFor(current) === video.dataset.tall); }
  markShape();

  /* ---- which film -------------------------------------------------------
     The film can be changed in the admin page (Home film): a computer film,
     and optionally a phone film, uploaded to Cloudinary and played as
     uploaded. Without one the page plays its built-in film (the data-*
     values in index.html). The answer is remembered in the browser, so a
     returning visitor's film starts at once; on a first visit the page
     waits up to 2.5 seconds for it (showing the still), so it never fetches
     one film only to swap it for another. */
  const builtIn = {
    wide: video.dataset.wide, widePoster: video.dataset.widePoster,
    tall: video.dataset.tall, tallPoster: video.dataset.tallPoster,
    wideSound: video.dataset.wideSound, tallSound: '', tallLead: video.dataset.tallLead, zoom: video.dataset.zoom,
    label: video.getAttribute('aria-label') || '',
    eyebrow: (section.querySelector('.film-eyebrow .film-in') || {}).textContent || '',
    sub: (section.querySelector('.film-sub .film-in') || {}).textContent || '',
    caption: (section.querySelector('.film-caption span') || {}).textContent || '',
  };
  function numberWords(n) {
    const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
      'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty'];
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : '');
  }
  function howLong(sec) {
    const s = Math.round(sec || 0);
    if (!s) return '';
    if (s < 60) return numberWords(s) + ' second' + (s === 1 ? '' : 's');
    const m = Math.round(s / 60);
    return m === 1 ? 'a minute' : numberWords(Math.min(m, 59)) + ' minutes';
  }
  function setText(sel, text) {
    const el = section.querySelector(sel);
    if (el && text) el.textContent = text;
  }
  function applyFilm(film) {
    const d = video.dataset, f = film && film.wide ? film : null;
    d.wide = f ? f.wide.src : builtIn.wide;
    d.widePoster = f ? f.wide.poster : builtIn.widePoster;
    d.tall = f ? (f.tall ? f.tall.src : '') : builtIn.tall;
    d.tallPoster = f ? (f.tall ? f.tall.poster : '') : builtIn.tallPoster;
    d.wideSound = f ? f.wide.sound : builtIn.wideSound;
    d.tallSound = f && f.tall ? f.tall.sound : '';
    d.tallLead = f ? '0' : builtIn.tallLead;
    d.zoom = f ? '1' : builtIn.zoom;                     // only the built-in film carries a stamp to hide
    section.classList.toggle('is-stamped', (parseFloat(d.zoom) || 1) > 1);
    const name = f && f.name;
    const cap = name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
    setText('.film-eyebrow .film-in', f ? (name ? 'The Film · ' + cap : 'The Film') : builtIn.eyebrow);
    const long = f ? howLong(f.wide.duration) : '';
    setText('.film-sub .film-in', f ? (long ? long.charAt(0).toUpperCase() + long.slice(1) + ' of one evening' : 'One evening, start to finish') : builtIn.sub);
    setText('.film-caption span', f ? (f.caption || (name ? cap + ', start to finish' : 'One evening, start to finish')) : builtIn.caption);
    video.setAttribute('aria-label', f ? (name ? cap + ': the film' : 'The film') : builtIn.label);
    section.setAttribute('aria-label', f ? 'Film' + (name ? ': ' + name : '') : 'Film: a sangeet');
    video.poster = posterFor(current);
    markShape();
  }

  const FILM_KEY = 'porwal-home-film';
  let filmReady = true, startWanted = false;
  const cms = window.OpulaGallery;
  if (cms && cms.configured && cms.fetchHomeFilm) {
    let cached;
    try { const raw = localStorage.getItem(FILM_KEY); cached = raw == null ? undefined : JSON.parse(raw); } catch (e) { cached = undefined; }
    if (cached !== undefined) applyFilm(cached); else filmReady = false;
    const open = function () {
      if (filmReady) return;
      filmReady = true;
      if (startWanted) { startWanted = false; start(); }
    };
    setTimeout(open, 2500);
    cms.fetchHomeFilm(6000).then(function (film) {
      try { localStorage.setItem(FILM_KEY, JSON.stringify(film)); } catch (e) { /* private mode */ }
      if (!filmReady) { applyFilm(film); open(); return; }
      if (JSON.stringify(film) !== JSON.stringify(cached === undefined ? null : cached)) {
        applyFilm(film);
        filmChanged();
      }
    }).catch(open);
  }

  function load() {
    if (!video.getAttribute('src')) video.src = fileFor(current);
  }
  function showPlay() {
    if (play) play.hidden = false;
  }
  /* Some browsers refuse to start even a muted film until the visitor has
     done something (Low Power Mode, some in-app browsers). Then the Play
     button shows, and the visitor's first click, tap or key anywhere on the
     page starts the film quietly too. */
  let retrying = false;
  function retryOnGesture() {
    if (retrying) return;
    retrying = true;
    const events = ['pointerdown', 'keydown', 'touchend'];
    const go = function () {
      events.forEach(function (ev) { document.removeEventListener(ev, go, true); });
      retrying = false;
      if (!video.paused || !onScreen) return;
      const p = video.play();
      if (p && p.then) p.then(function () { auto = true; }, function () {});
    };
    events.forEach(function (ev) { document.addEventListener(ev, go, true); });
  }
  function start() {
    if (!filmReady) { startWanted = true; return; }     // still finding out which film
    load();
    const p = video.play();
    if (p && p.catch) {
      p.catch(function () {
        // Refused (autoplay blocked, Low Power Mode): offer the button.
        if (video.paused) { auto = false; showPlay(); retryOnGesture(); }
      });
    }
  }
  // Whatever started it, a playing film needs no Play button.
  video.addEventListener('playing', function () { if (play) play.hidden = true; });

  // Turned the screen: swap to the other shape, from the same moment. (Only
  // a change of shape swaps; a window merely resized keeps its file.)
  let resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      const k = shape();
      if (k === current) return;
      const same = fileFor(k) === fileFor(current);
      current = k;
      markShape();
      if (same) return;                   // one file for both shapes: nothing to swap
      video.poster = posterFor(k);
      if (!video.getAttribute('src')) return;
      const at = video.currentTime, wasPlaying = !video.paused;
      video.src = fileFor(k);
      video.addEventListener('loadedmetadata', function once() {
        video.removeEventListener('loadedmetadata', once);
        try { video.currentTime = at; } catch (e) { /* not seekable yet */ }
        if (wasPlaying) start();
        resyncMusic();
      });
    }, 300);
  });

  /* A different film arrived from the admin while this one was showing (a
     returning visitor whose remembered film has since been changed): play
     the new one from its start, with its own sound, and re-measure the
     opening (its zoom may differ). */
  function filmChanged() {
    if (video.getAttribute('src') && video.getAttribute('src') !== fileFor(current)) {
      const wasPlaying = !video.paused;
      video.src = fileFor(current);
      if (wasPlaying) start();
    }
    resyncMusic();
    if (window.ScrollTrigger) window.ScrollTrigger.refresh();
  }

  /* ------------------------------------------------------------ sound --
     The film's music plays from its own small file,
     assets/video/sangeet-sound.m4a: the film's original soundtrack, copied
     out untouched (tools/sound-extract.swift). The picture keeps in step
     with it. It is separate so the picture can always start at once (a
     muted film may play by itself; sound may not) and so the music loops
     without a gap.

     The music goes with the film: it starts by itself when the film is on
     screen, fades as the visitor scrolls on to the gallery, and is silent
     once the gallery fills the screen; scrolling back up brings it back.
     The Sound button turns it off (off stays off until it is pressed again).

     Browsers decide when a page may start sound. On a first visit most want
     the visitor to have done something on the page first: then the music
     starts with the first click, tap or key press anywhere (scrolling with
     the wheel or a swipe does not count, by the browsers' own rules), and
     the Sound button glows softly until then. */
  const music = new Audio();
  music.loop = true;
  music.preload = 'auto';
  /* Where the music comes from: the playing film's own sound (data-wide-sound
     / data-tall-sound). The built-in film has one soundtrack, cut from its
     computer film; its phone film was cut 0.24s earlier in the reel
     (data-tall-lead), so it runs that much ahead of it. */
  const tallFile = function () { return !!video.dataset.tall && (video.getAttribute('src') || fileFor(current)) === video.dataset.tall; };
  const soundSrc = function () { return (tallFile() && video.dataset.tallSound) || video.dataset.wideSound || ''; };
  const lead = function () { return tallFile() && !video.dataset.tallSound ? (parseFloat(video.dataset.tallLead) || 0) : 0; };
  const toFilm = function (t) { return t + lead(); };
  const toMusic = function (t) { return t - lead(); };

  let vis = 0;                 // how much of the film shows, 0 to 1
  let onScreen = false;        // any of it
  let silenced = false;        // the visitor pressed Sound off
  let waiting = false;         // the browser wants a click, tap or key first
  let viewing = false;         // a film with its own sound is open (reel-viewer.js)
  let pendingAt = null;        // where to start, once the music file is open
  /* Only the window the visitor is using plays: not a tab in the background,
     a minimised window, or a second copy of the site left open beside the
     one they are using (two copies would mean two songs at once). */
  let here = document.visibilityState !== 'hidden' && document.hasFocus();

  /* Full volume while most of the film shows; fading as the gallery comes
     up; silent (and stopped) once less than 15% of the film is left. */
  const HEARD = 0.15;
  function loudness() { return Math.max(0, Math.min(1, (vis - HEARD) / 0.5)); }
  const autoSound = !still && !saveData;  // reduced motion, data saver: only on request
  function wanted() { return here && !silenced && !viewing && !headingAway() && vis > HEARD && (autoSound || chosen); }
  function audible() { return !music.paused && !music.muted; }

  // Point the music at the playing film's sound (it changes with the film).
  function openMusic() {
    const want = soundSrc();
    if (want && music.getAttribute('src') !== want) { music.src = want; pendingAt = null; }
    return !!want;
  }
  /* The film was swapped (the screen turned, or a new film arrived from the
     admin): the music follows it, from the same moment. */
  function resyncMusic() {
    const have = music.getAttribute('src');
    if (!have || have === soundSrc()) return;
    const was = audible();
    music.pause();
    openMusic();
    if (was) startMusic();
  }
  function seekMusic(t) {
    const d = music.duration;
    if (music.readyState < 1 || !d || !isFinite(d)) { pendingAt = t; return; }
    try { music.currentTime = ((t % d) + d) % d; } catch (e) { pendingAt = t; }
  }
  music.addEventListener('loadedmetadata', function () {
    if (pendingAt != null) { const t = pendingAt; pendingAt = null; seekMusic(t); }
  });

  // Start the music from where the picture is.
  function startMusic() {
    if (!openMusic()) return;                  // a film without sound
    seekMusic(toMusic(video.currentTime || 0));
    try { music.volume = loudness(); } catch (e) { /* iPhones: volume is fixed */ }
    music.muted = false;
    const p = music.play();
    if (p && p.then) {
      p.then(function () {
        waiting = false;
        askForGesture(false);
        if (!wanted()) music.pause();          // scrolled away while it was starting
        render();
      }, function (err) {
        // Not allowed yet: wait for the visitor's first click, tap or key.
        // Only that refusal: a start cut short by scrolling away (AbortError)
        // is not one, and treating it so kept the music silent on the way
        // back up until the visitor clicked.
        if (!silenced && err && err.name === 'NotAllowedError') { waiting = true; askForGesture(true); }
        render();
      });
    }
  }

  function updateSound() {
    if (wanted()) {
      try { music.volume = loudness(); } catch (e) { /* fixed on iPhones */ }
      if (music.paused && !waiting) startMusic();
    } else if (!music.paused && !music.muted) {
      music.pause();
    }
    render();
  }

  /* The visitor's first click, tap or key anywhere: the browser now allows
     sound. If the film is on screen the music starts; if not, the music is
     unlocked silently for when the visitor comes back up (iPhones only let a
     sound play later if a tap started it once). The Sound and Play buttons
     handle their own clicks. */
  const GESTURES = ['pointerdown', 'keydown', 'touchend'];
  let asking = false;
  function onGesture(e) {
    here = document.visibilityState !== 'hidden';   // a click or key: the visitor is here
    if (e.target && e.target.closest && e.target.closest('.film-sound, .film-play')) return;
    if (silenced) { askForGesture(false); return; }
    waiting = false;
    if (wanted()) { startMusic(); return; }
    if (!openMusic()) return;
    music.muted = true;
    const p = music.play();
    if (p && p.then) {
      p.then(function () {
        askForGesture(false);
        if (!wanted()) music.pause();
        music.muted = false;
        updateSound();
      }, function () { music.muted = false; waiting = true; });
    }
  }
  function askForGesture(on) {
    if (on === asking) return;
    asking = on;
    GESTURES.forEach(function (ev) {
      if (on) document.addEventListener(ev, onGesture, true);
      else document.removeEventListener(ev, onGesture, true);
    });
  }

  /* A link away from the film (Gallery, Contact, Reserve a Consult, a
     ceremony page): the music stops on that click instead of fading out
     over the scroll, and that click never starts it (on a first visit the
     browser holds the music until the first click, which is often Gallery).
     The same when the page opens at another section, e.g. index.html#work
     from the gallery or a story page: quiet until the jump has been made.
     Back at the film later, it plays as before. */
  let leaving = 0;             // until when a link click keeps the music quiet
  function inFilm(el) { return !!el && (section.contains(el) || el.contains(section)); }
  function headingAway() {
    if (performance.now() < leaving) return true;
    const h = window.__pendingHash;           // still to be honoured (assets/page.js)
    const el = h && document.getElementById(h);
    return !!el && !inFilm(el);
  }
  function leavesFilm(target) {
    const a = target && target.closest && target.closest('a[href]');
    if (!a) return false;
    const href = a.getAttribute('href') || '';
    if (href.charAt(0) !== '#') return true;  // another page
    const el = href.length > 1 && document.getElementById(href.slice(1));
    return !!el && !inFilm(el);
  }
  function noteLeaving(e) {
    if (e.type === 'keydown' && e.key !== 'Enter') return;
    if (!leavesFilm(e.target)) return;
    leaving = performance.now() + 3000;
    updateSound();
  }
  // Registered before the gesture listeners above, so it runs first.
  ['pointerdown', 'keydown'].forEach(function (ev) { document.addEventListener(ev, noteLeaving, true); });

  /* Keep the picture in step with the music: a jump only when they are
     visibly apart (the two clocks drift a little at each loop, and a film
     that stalled to load falls behind), never more than once in 3 seconds. */
  let lastJump = 0;
  function follow(now) {
    if (!audible() || !onScreen || !video.duration) return;
    const d = video.duration, want = ((toFilm(music.currentTime) % d) + d) % d;
    let gap = Math.abs(video.currentTime - want);
    gap = Math.min(gap, d - gap);                     // measured across the loop
    if (gap < (now ? 0.08 : 0.3)) return;
    const t = performance.now();
    if (!now && t - lastJump < 3000) return;
    lastJump = t;
    try { video.currentTime = want; } catch (e) { /* not seekable yet */ }
  }
  video.addEventListener('timeupdate', function () { follow(false); });
  video.addEventListener('playing', function () { follow(true); });

  // The Sound button shows whether the music is playing, and glows softly
  // while the browser is waiting for the visitor's first click.
  let drawn = '';
  function render() {
    const on = audible();
    // Called on every scroll: touch the page only when something changed.
    const state = on + '/' + (waiting && !silenced && !on);
    if (state === drawn) return;
    drawn = state;
    if (sound) {
      sound.setAttribute('aria-pressed', String(on));
      const state = sound.querySelector('.film-sound-state');
      if (state) state.textContent = on ? 'on' : 'off';
      sound.classList.toggle('is-asking', waiting && !silenced && !on);
    }
    section.classList.toggle('has-sound', on);
  }
  ['play', 'playing', 'pause', 'volumechange'].forEach(function (ev) { music.addEventListener(ev, render); });

  /* How much of the film shows, measured as the page scrolls. The film
     plays while any of it shows and rests when it is gone; the music
     follows wanted() above. */
  function measure() {
    const r = section.getBoundingClientRect(), h = window.innerHeight || 1;
    const shown = Math.min(r.bottom, h) - Math.max(r.top, 0);
    vis = Math.max(0, Math.min(1, shown / Math.min(h, r.height || h)));
    const was = onScreen;
    onScreen = shown > 1;
    if (onScreen !== was) {
      if (onScreen) { if (auto || chosen || wanted()) start(); }
      else if (!video.paused) video.pause();
    }
    updateSound();
  }
  // On every scroll (one box read, cheap), and twice a second as well: some
  // browsers and embedded views hold back scroll events and frames while
  // they are not being drawn, and the music must never outlive the film.
  window.addEventListener('scroll', measure, { passive: true });
  window.addEventListener('resize', measure);
  setInterval(function () { if (onScreen || !music.paused) measure(); }, 500);
  // Back to this page from the browser's memory (the Back button): look again.
  window.addEventListener('pageshow', function (e) { if (e.persisted) { waiting = false; measure(); } });
  // The visitor goes to another tab, window or app: quiet. Back: it plays on.
  window.addEventListener('blur', function () { here = false; updateSound(); });
  window.addEventListener('focus', function () { here = document.visibilityState !== 'hidden'; updateSound(); });
  document.addEventListener('visibilitychange', function () {
    here = document.visibilityState !== 'hidden' && document.hasFocus();
    updateSound();
  });

  /* An Atelier film opening in the vertical player has its own sound: the
     music steps aside while it plays (assets/reel-viewer.js announces it). */
  document.addEventListener('opula:viewer', function (e) {
    viewing = !!(e.detail && e.detail.open);
    updateSound();
  });

  if (sound) {
    sound.addEventListener('click', function () {
      chosen = true;
      here = true;
      if (play) play.hidden = true;
      if (audible()) {
        silenced = true;
        music.pause();
        askForGesture(false);
      } else {
        silenced = false;
        waiting = false;
        startMusic();
        if (video.paused) start();
      }
      render();
    });
  }
  if (play) {
    if (!auto) showPlay();
    play.addEventListener('click', function () {
      chosen = true;
      play.hidden = true;
      // A deliberate click: play it as it was made, with its sound.
      here = true;
      silenced = false;
      waiting = false;
      startMusic();
      start();
    });
  }
  measure();

  /* ------------------------------------------------------------ scroll -- */
  if (still || !window.gsap || !window.ScrollTrigger) {
    section.classList.add('is-static');
    // In the framed layout the buttons belong on the film itself.
    if (sound) win.appendChild(sound);
    if (play) win.appendChild(play);
    const m = section.querySelector('.film-mark');
    if (m) win.appendChild(m);
    return;
  }
  gsap.registerPlugin(ScrollTrigger);

  const words = section.querySelectorAll('.film-word');
  const quiet = section.querySelectorAll('.film-eyebrow, .film-sub, .film-note');
  const shade = section.querySelector('.film-shade');
  const caption = section.querySelector('.film-caption');
  const mark = section.querySelector('.film-mark');
  // The same query as the stacked layout in hero-scene.css.
  const narrow = function () { return window.matchMedia('(max-width: 900px), (max-aspect-ratio: 4/5)').matches; };

  /* ---------------------------------------------------------- dressing --
     The wedding-entrance decoration around the arch (see the "film:
     dressing" block in hero-scene.css). Drawn here because it is measured
     to the screen, and redrawn when the window changes size. */
  const ornament = section.querySelector('.film-ornament');
  const ladisBox = section.querySelector('.film-ladis');
  const petalsCanvas = section.querySelector('.film-petals');
  const backdrop = section.querySelector('.film-backdrop');
  const r1 = function (n) { return Math.round(n * 10) / 10; };

  // A fixed run of "random" numbers: the strings hang the same way on every
  // visit and after every resize.
  function seeded(seed) {
    return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  }

  /* The carved frame, drawn to the arch's size. Its SVG reaches --orn past
     the arch on every side, so the arch itself sits at (orn, orn). */
  let ornamentDrawn = false;
  function drawOrnament() {
    if (!ornament) return;
    const W = ornament.clientWidth, H = ornament.clientHeight;
    if (!W || !H) return;
    const P = parseFloat(getComputedStyle(section).getPropertyValue('--orn')) || 30;
    const w = W - 2 * P, h = H - 2 * P;              // the arch
    const cx = W / 2, cy = P + w / 2;                // centre of its round top
    const R = w / 2 + 20, sag = 6, lobes = 11;       // the scalloped edge
    const foot = P + h + 14;

    // Up one side, eleven lobes over the crown, down the other.
    let edge = 'M' + r1(cx - R) + ' ' + r1(foot) + ' L' + r1(cx - R) + ' ' + r1(cy);
    for (let i = 0; i < lobes; i++) {
      const am = Math.PI * (1 + (i + 0.5) / lobes), a1 = Math.PI * (1 + (i + 1) / lobes);
      edge += ' Q' + r1(cx + (R + sag * 2) * Math.cos(am)) + ' ' + r1(cy + (R + sag * 2) * Math.sin(am))
            + ' ' + r1(cx + R * Math.cos(a1)) + ' ' + r1(cy + R * Math.sin(a1));
    }
    edge += ' L' + r1(cx + R) + ' ' + r1(foot);
    // A fine line just outside the gilt one, so the two read as a double rule.
    const R2 = w / 2 + 13;
    const fine = 'M' + r1(cx - R2) + ' ' + r1(foot - 6) + ' L' + r1(cx - R2) + ' ' + r1(cy)
      + ' A' + r1(R2) + ' ' + r1(R2) + ' 0 0 1 ' + r1(cx + R2) + ' ' + r1(cy)
      + ' L' + r1(cx + R2) + ' ' + r1(foot - 6);
    // The plinth: two rules across the foot, long enough to hold the diyas.
    const plinth = 'M' + r1(cx - R - 46) + ' ' + r1(foot) + ' H' + r1(cx + R + 46)
      + ' M' + r1(cx - R - 8) + ' ' + r1(foot + 6) + ' H' + r1(cx + R + 8);
    // The kalash over the crown: a stem, the pot, its lip, and a bud on top.
    const top = cy - R - sag;
    const kalash = 'M' + r1(cx) + ' ' + r1(top) + ' V' + r1(top - 7)
      + ' C' + r1(cx + 9) + ' ' + r1(top - 9) + ' ' + r1(cx + 8) + ' ' + r1(top - 21) + ' ' + r1(cx) + ' ' + r1(top - 24)
      + ' C' + r1(cx - 8) + ' ' + r1(top - 21) + ' ' + r1(cx - 9) + ' ' + r1(top - 9) + ' ' + r1(cx) + ' ' + r1(top - 7)
      + ' M' + r1(cx - 5) + ' ' + r1(top - 24) + ' H' + r1(cx + 5);

    const pearl = function (x, y) { return '<circle class="orn-pearl" cx="' + r1(x) + '" cy="' + r1(y) + '" r="1.3"/>'; };
    const clasp = function (x, y) {
      return '<path class="orn-fill" d="M' + r1(x) + ' ' + r1(y - 4) + ' L' + r1(x + 4) + ' ' + r1(y)
        + ' L' + r1(x) + ' ' + r1(y + 4) + ' L' + r1(x - 4) + ' ' + r1(y) + ' Z"/>';
    };
    let out = '<path class="orn-line" pathLength="1" d="' + edge + '"/>'
      + '<path class="orn-line orn-fine" pathLength="1" d="' + fine + '"/>'
      + '<path class="orn-line" pathLength="1" d="' + plinth + '"/>'
      + '<path class="orn-line" pathLength="1" d="' + kalash + '"/>'
      + '<circle class="orn-fill" cx="' + r1(cx) + '" cy="' + r1(top - 28) + '" r="2.4"/>';
    // A row of pearls between the fine line and the scallops, all the way round.
    const Rp = w / 2 + 16.5, step = 9;
    const arcN = Math.max(8, Math.round(Math.PI * Rp / step));
    for (let i = 0; i <= arcN; i++) {
      const a = Math.PI * (1 + i / arcN);
      out += pearl(cx + Rp * Math.cos(a), cy + Rp * Math.sin(a));
    }
    for (let y = cy + step; y < foot - 8; y += step) out += pearl(cx - Rp, y) + pearl(cx + Rp, y);
    out += clasp(cx - R, foot) + clasp(cx + R, foot);

    // Two brass diyas on the plinth, either side of the arch, each with a
    // flickering flame and a little pool of light around it.
    const diya = function (x) {
      const g = foot;
      return '<circle class="orn-glow" cx="' + r1(x) + '" cy="' + r1(g - 10) + '" r="16" fill="url(#filmGlow)"/>'
        + '<path class="orn-flame" d="M' + r1(x) + ' ' + r1(g - 17) + ' C' + r1(x + 4.6) + ' ' + r1(g - 11) + ' ' + r1(x + 4)
        + ' ' + r1(g - 4.5) + ' ' + r1(x) + ' ' + r1(g - 2.5) + ' C' + r1(x - 4) + ' ' + r1(g - 4.5) + ' ' + r1(x - 4.6) + ' '
        + r1(g - 11) + ' ' + r1(x) + ' ' + r1(g - 17) + ' Z" fill="url(#filmFlame)"/>'
        + '<path class="orn-fill" d="M' + r1(x - 10) + ' ' + r1(g - 2) + ' C' + r1(x - 8) + ' ' + r1(g + 5) + ' ' + r1(x + 8) + ' '
        + r1(g + 5) + ' ' + r1(x + 10) + ' ' + r1(g - 2) + ' Q' + r1(x) + ' ' + r1(g + 0.5) + ' ' + r1(x - 10) + ' ' + r1(g - 2) + ' Z"/>';
    };
    out = '<defs>'
      + '<radialGradient id="filmFlame" cx="50%" cy="70%" r="65%"><stop offset="0" stop-color="#fff6d6"/>'
      + '<stop offset=".45" stop-color="#ffcf5a"/><stop offset="1" stop-color="#e8741c"/></radialGradient>'
      + '<radialGradient id="filmGlow"><stop offset="0" stop-color="#ffcf5a" stop-opacity=".55"/>'
      + '<stop offset="1" stop-color="#ffcf5a" stop-opacity="0"/></radialGradient>'
      + '</defs>' + out + diya(cx - R - 30) + diya(cx + R + 30);

    ornament.setAttribute('viewBox', '0 0 ' + r1(W) + ' ' + r1(H));
    if (ornamentDrawn) ornament.classList.add('no-intro');   // redraws do not replay the intro
    ornament.innerHTML = out;
    ornamentDrawn = true;
  }

  /* Marigold strings (genda phool ladis): a cluster at each side of the
     screen, hanging from a toran of mango leaves, the longest ending well
     above the words.

     Every flower is drawn once, as a symbol, and reused: a ruffled marigold
     (scalloped layers of petals, darker at the rim, lit from the top left),
     a ring of jasmine buds, a layered rose, a brass bell, and two mango
     leaves. Each use is turned a little differently and varies a little in
     size, so no two flowers in a string look alike. Strings run orange and
     yellow, with jasmine between runs, and end in a rose and a bell.
     Alternate strings hang a little further back (smaller, softer), which
     gives each cluster depth; hero-scene.css adds their shadows. */

  // A circle with `lobes` bumps round its edge: the outline of a petal layer.
  function scallop(r, lobes, depth, turn) {
    let d = '';
    for (let i = 0; i < lobes; i++) {
      const a0 = (i / lobes + turn) * 2 * Math.PI;
      const am = ((i + 0.5) / lobes + turn) * 2 * Math.PI;
      const a1 = ((i + 1) / lobes + turn) * 2 * Math.PI;
      if (!i) d += 'M' + r1((r - depth) * Math.cos(a0)) + ' ' + r1((r - depth) * Math.sin(a0));
      d += ' Q' + r1((r + depth) * Math.cos(am)) + ' ' + r1((r + depth) * Math.sin(am))
         + ' ' + r1((r - depth) * Math.cos(a1)) + ' ' + r1((r - depth) * Math.sin(a1));
    }
    return d + 'Z';
  }
  // Short curved strokes: the ruffled petal edges inside a layer.
  function ruffles(r, n, turn) {
    let d = '';
    for (let i = 0; i < n; i++) {
      const a = (i / n + turn) * 2 * Math.PI, b = a + 0.42;
      d += 'M' + r1(r * Math.cos(a)) + ' ' + r1(r * Math.sin(a)) + ' A' + r + ' ' + r + ' 0 0 1 '
         + r1(r * Math.cos(b)) + ' ' + r1(r * Math.sin(b)) + ' ';
    }
    return d;
  }
  // colours: rim (dark), rim (lit), second layer, third, heart, petal lines
  function marigold(id, c) {
    const rim = scallop(9.3, 16, 1.0, 0);
    return '<radialGradient id="' + id + 'g" cx="38%" cy="32%" r="72%"><stop offset="0" stop-color="' + c[1]
      + '"/><stop offset="1" stop-color="' + c[0] + '"/></radialGradient>'
      + '<symbol id="' + id + '" viewBox="-10.5 -10.5 21 21" overflow="visible">'
      + '<path d="' + rim + '" fill="url(#' + id + 'g)"/>'
      + '<path d="' + scallop(7.4, 13, 0.95, 0.04) + '" fill="' + c[2] + '"/>'
      + '<path d="' + ruffles(8.3, 9, 0.02) + ruffles(6.1, 7, 0.08) + '" fill="none" stroke="' + c[5]
      + '" stroke-width=".5" stroke-linecap="round" opacity=".6"/>'
      + '<path d="' + scallop(5.3, 10, 0.85, 0.1) + '" fill="' + c[3] + '"/>'
      + '<path d="' + ruffles(4.2, 6, 0.05) + '" fill="none" stroke="' + c[5] + '" stroke-width=".4" stroke-linecap="round" opacity=".45"/>'
      + '<path d="' + scallop(3.1, 8, 0.6, 0.02) + '" fill="' + c[4] + '"/>'
      + '<path d="' + rim + '" fill="url(#filmShade)"/>'           // light and shadow, kept inside the rim
      + '</symbol>';
  }
  function leaf(id, base, tip) {
    return '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + base
      + '"/><stop offset="1" stop-color="' + tip + '"/></linearGradient>'
      + '<symbol id="' + id + '" viewBox="-4 0 8 24" overflow="visible">'
      + '<path d="M0 0 C3.7 4 4.3 12.5 0 24 C-4.3 12.5 -3.7 4 0 0Z" fill="url(#' + id + 'g)"/>'
      + '<path d="M0 1.5 C0.5 9 0.4 16 0 22" stroke="#cfdca2" stroke-width=".5" fill="none" opacity=".75"/></symbol>';
  }
  let jasmine = '<radialGradient id="filmJasG" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#ffffff"/>'
    + '<stop offset="1" stop-color="#e7ddc7"/></radialGradient><symbol id="filmJasmine" viewBox="-10 -10 20 20" overflow="visible">';
  for (let i = 0; i < 6; i++) {
    jasmine += '<ellipse cx="0" cy="-4.4" rx="2.6" ry="4.7" transform="rotate(' + (i * 60 + 15)
      + ')" fill="url(#filmJasG)" stroke="#d3c5a6" stroke-width=".45"/>';
  }
  jasmine += '<circle r="2.1" fill="#a3b56d"/></symbol>';

  const FLOWERS = '<defs>'
    // One shared light: a soft highlight top left, a warm shadow bottom right.
    + '<radialGradient id="filmShade" cx="34%" cy="28%" r="78%"><stop offset="0" stop-color="#fff" stop-opacity=".32"/>'
    + '<stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#5a1e00" stop-opacity=".34"/></radialGradient>'
    + marigold('filmMgO', ['#c25509', '#ee8723', '#f2962e', '#f9ad42', '#ffd27a', '#a14705'])
    + marigold('filmMgO2', ['#b34c08', '#e3741a', '#ec8426', '#f59e37', '#ffc463', '#923f05'])
    + marigold('filmMgY', ['#cc890b', '#f2b62a', '#f6c33a', '#fbd256', '#fff0a8', '#a36f07'])
    + marigold('filmMgY2', ['#c27f08', '#e9a71c', '#f1b72c', '#f8c847', '#ffe48a', '#986705'])
    + jasmine
    + leaf('filmLeafA', '#4b6a24', '#6d8f35') + leaf('filmLeafB', '#5c7c2c', '#88a74d')
    // The rose: two sepals, the bloom, and petal edges spiralling in.
    + '<radialGradient id="filmRoseG" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#e2475c"/>'
    + '<stop offset="1" stop-color="#7a1325"/></radialGradient>'
    + '<symbol id="filmRose" viewBox="-10 -10 20 20" overflow="visible">'
    + '<path d="M0 -8.4 C-3 -11 -7 -10.4 -8.2 -7.4 C-5.2 -8.2 -2.6 -7.6 0 -8.4Z" fill="#4f6f27"/>'
    + '<path d="M0 -8.4 C3 -11 7 -10.4 8.2 -7.4 C5.2 -8.2 2.6 -7.6 0 -8.4Z" fill="#6f8f38"/>'
    + '<circle r="8.8" fill="url(#filmRoseG)"/>'
    + '<path d="M-7.6 1.5 C-7.8 -5.5 1 -8.6 6.2 -3.6 C8.6 -1 7.4 4.6 3 7" fill="none" stroke="#a51d35" stroke-width="1.15" stroke-linecap="round"/>'
    + '<path d="M-5.2 2.6 C-5.6 -2.6 1.4 -5.2 4.4 -1.6 C5.8 .4 4.8 3.8 1.6 4.8" fill="none" stroke="#dc4f63" stroke-width="1" stroke-linecap="round"/>'
    + '<path d="M-2.8 1.6 C-2.8 -1.6 1.6 -2.6 2.6 -.2 C3.2 1.4 2 2.8 .4 2.8" fill="none" stroke="#ef7888" stroke-width=".9" stroke-linecap="round"/>'
    + '<path d="M-.8 .6 C-.6 -.6 1 -.6 1 .4" fill="none" stroke="#ffadb8" stroke-width=".8" stroke-linecap="round"/>'
    + '</symbol>'
    // A small brass bell on a ring.
    + '<linearGradient id="filmBellG" x1="0" x2="1"><stop offset="0" stop-color="#7a5e2f"/><stop offset=".38" stop-color="#f3dc9f"/>'
    + '<stop offset=".7" stop-color="#c9a24b"/><stop offset="1" stop-color="#6f5428"/></linearGradient>'
    + '<symbol id="filmBell" viewBox="-6 -1 12 15" overflow="visible">'
    + '<circle cy=".6" r="1.1" fill="none" stroke="#8a6d3b" stroke-width=".7"/>'
    + '<path d="M0 1.8 C3.3 1.8 4.1 5.2 4.3 8.4 L5.2 10.2 H-5.2 L-4.3 8.4 C-4.1 5.2 -3.3 1.8 0 1.8Z" fill="url(#filmBellG)"/>'
    + '<path d="M-5.2 10.2 H5.2" stroke="#6f5428" stroke-width=".7"/>'
    + '<path d="M-2.4 3.6 C-2.9 5.4 -3 7 -3 8.6" stroke="#fff3c4" stroke-width=".7" fill="none" opacity=".7" stroke-linecap="round"/>'
    + '<circle cy="11.6" r="1.25" fill="#8a6d3b"/>'
    + '</symbol>'
    + '</defs>';

  let ladisDrawn = false;
  function drawLadis() {
    if (!ladisBox) return;
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H) return;
    const stacked = narrow(), rand = seeded(11);
    const perSide = stacked ? 3 : (W < 1100 ? 4 : 5);
    const band = stacked ? Math.min(W * 0.12, 54) : Math.min(W * 0.12, 200);
    const maxLen = H * (stacked ? 0.22 : 0.36);
    const r = stacked ? 4.2 : Math.max(4.8, Math.min(7.2, W / 228));   // a flower's radius
    const sw = Math.ceil(r * 3.6), cx = sw / 2;
    const use = function (id, x, y, w, h, turn) {
      return '<use href="#' + id + '" x="' + r1(x - w / 2) + '" y="' + r1(y - h / 2) + '" width="' + r1(w) + '" height="' + r1(h) + '"'
        + (turn ? ' transform="rotate(' + Math.round(turn) + ' ' + r1(x) + ' ' + r1(y) + ')"' : '') + '/>';
    };

    let html = '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' + FLOWERS + '</svg>';
    [-1, 1].forEach(function (side) {
      for (let i = 0; i < perSide; i++) {
        const far = i % 2 === 1, k = far ? 0.86 : 1;
        const rr = r * k, step = rr * 1.48;
        const t = (i + 0.5) / perSide;
        const x = side < 0 ? 8 + band * t : W - 8 - band * t;
        const n = Math.max(6, Math.floor(maxLen * (0.5 + 0.5 * rand()) * (far ? 0.9 : 1) / step));
        const run = 5 + Math.floor(rand() * 3), offset = Math.floor(rand() * 10), cycle = run * 2 + 2;
        let flowers = '<line x1="' + r1(cx) + '" y1="0" x2="' + r1(cx) + '" y2="' + r1(12 + n * step) + '" stroke="#8a6d3b" stroke-width=".8"/>';
        for (let j = 0; j < n; j++) {
          const p = (j + offset) % cycle, bud = p === run || p === cycle - 1;
          const y = 10 + j * step, jx = (rand() - 0.5) * 0.9;
          if (bud) {
            flowers += use('filmJasmine', cx + jx, y, rr * 1.7, rr * 1.7, rand() * 60);
          } else {
            const orange = p < run, alt = rand() < 0.35;
            const id = orange ? (alt ? 'filmMgO2' : 'filmMgO') : (alt ? 'filmMgY2' : 'filmMgY');
            const w = rr * 2.2 * (0.94 + rand() * 0.12);
            flowers += use(id, cx + jx, y, w, w, rand() * 360);
          }
        }
        const end = 10 + n * step;
        const rose = rr * 2.7, bellW = rr * 2.3, bellH = bellW * 15 / 12;
        const roseY = end + rose * 0.32, bellY = roseY + rose * 0.42 + bellH * 0.45;
        flowers += use('filmRose', cx, roseY, rose, rose, (rand() - 0.5) * 30)
          + use('filmBell', cx, bellY, bellW, bellH, 0);
        const sh = Math.ceil(bellY + bellH * 0.6 + 4);
        html += '<div class="ladi' + (far ? ' is-far' : '') + '" style="left:' + r1(x - sw / 2) + 'px;--d:' + (5 + rand() * 3).toFixed(2)
          + 's;--delay:-' + (rand() * 5).toFixed(2) + 's;--in:' + (0.6 + i * 0.09 + rand() * 0.15).toFixed(2) + 's">'
          + '<div class="ladi-drop"><svg width="' + sw + '" height="' + sh + '" viewBox="0 0 ' + sw + ' ' + sh + '">'
          + flowers + '</svg></div></div>';
      }
    });

    // The toran the strings hang from: a twisted gold cord across the top of
    // each cluster, mango leaves hanging from it at easy angles, and
    // marigolds tied along it.
    const tw = Math.round(band + 34), LL = stacked ? 17 : 23, gap = stacked ? 9.5 : 11.5;
    const toran = function (side) {
      let leaves = '', blooms = '';
      for (let x = 5, k = 0; x < tw - 2; x += gap, k++) {
        const ang = (k % 2 ? -10 : 9) + (rand() - 0.5) * 9;
        leaves += use(k % 2 ? 'filmLeafB' : 'filmLeafA', x, 3 + LL / 2, LL / 3, LL, 0)
          .replace('/>', ' transform="rotate(' + r1(ang) + ' ' + r1(x) + ' 3)"/>');
        if (k % 2 === 0) {
          const bw = r * (stacked ? 2.3 : 2.5);
          blooms += use(k % 4 === 0 ? 'filmMgO' : 'filmMgY', x + gap / 2, 5, bw, bw, rand() * 360);
        }
      }
      const cord = 'M0 3 Q' + tw / 2 + ' 6.5 ' + tw + ' 3';
      return '<svg class="toran" width="' + tw + '" height="' + (LL + 12) + '" viewBox="0 0 ' + tw + ' ' + (LL + 12) + '" style="'
        + (side < 0 ? 'left:0' : 'right:0') + '">'
        + '<path d="' + cord + '" stroke="#7a5e2f" stroke-width="1.7" fill="none"/>'
        + '<path d="' + cord + '" stroke="#e8c97f" stroke-width=".8" stroke-dasharray="1.6 2.2" fill="none"/>'
        + leaves + blooms + '</svg>';
    };
    html += toran(-1) + toran(1);

    if (ladisDrawn) ladisBox.classList.add('no-intro');
    ladisBox.innerHTML = html;
    ladisDrawn = true;
  }

  /* Petals: a handful of rose and marigold petals tumbling down, on a canvas
     (one paint per frame, however many there are). Only while the arch is
     closed enough to be seen around, the tab is visible, and motion is on. */
  const petals = (function () {
    if (!petalsCanvas || !petalsCanvas.getContext) return null;
    const ctx = petalsCanvas.getContext('2d');
    const COLORS = ['#d4505c', '#e99aa3', '#ee9a2e', '#f3bf45', '#f1e2c4', '#c8364a'];
    let w = 0, h = 0, items = [], raf = 0, last = 0, running = false;
    function make(anywhere) {
      return {
        x: Math.random() * w, y: anywhere ? Math.random() * h : -16 - Math.random() * 40,
        r: 5.5 + Math.random() * 6, vy: 14 + Math.random() * 20, drift: 8 + Math.random() * 16,
        phase: Math.random() * 6.3, spin: (Math.random() - 0.5) * 1.6, rot: Math.random() * 6.3,
        flip: Math.random() * 6.3, flipV: 1 + Math.random() * 2,
        c: COLORS[Math.floor(Math.random() * COLORS.length)], a: 0.5 + Math.random() * 0.4
      };
    }
    function size() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = petalsCanvas.clientWidth; h = petalsCanvas.clientHeight;
      petalsCanvas.width = Math.round(w * dpr);
      petalsCanvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.max(8, Math.min(22, Math.round(w * h / 60000)));
      while (items.length < want) items.push(make(true));
      items.length = want;
    }
    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0), t = now / 1000;
      last = now;
      ctx.clearRect(0, 0, w, h);
      items.forEach(function (p) {
        p.y += p.vy * dt;
        p.x += Math.sin(t * 0.7 + p.phase) * p.drift * dt;
        p.rot += p.spin * dt;
        p.flip += p.flipV * dt;
        if (p.y > h + 20) Object.assign(p, make(false));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(p.flip)));   // tumbling
        ctx.globalAlpha = p.a;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.moveTo(0, -p.r);
        ctx.bezierCurveTo(p.r * 0.95, -p.r * 0.65, p.r * 0.75, p.r * 0.7, 0, p.r);
        ctx.bezierCurveTo(-p.r * 0.75, p.r * 0.7, -p.r * 0.95, -p.r * 0.65, 0, -p.r);
        ctx.fill();
        ctx.restore();
      });
      raf = requestAnimationFrame(frame);
    }
    return {
      size: size,
      start: function () {
        if (running) return;
        running = true; last = performance.now(); raf = requestAnimationFrame(frame);
      },
      stop: function () {
        if (!running) return;
        running = false; cancelAnimationFrame(raf);
      }
    };
  })();

  /* Redrawn only when the frame or the stage really changed size. Phones
     fire resize when the browser's toolbar slides away on the first scroll,
     though the stage (100svh) stays the same: redrawing restarted the
     strings' sway and the flames mid-scroll, a visible twitch. */
  let dressed = '';
  function dress() {
    const now = (ornament ? ornament.clientWidth + 'x' + ornament.clientHeight : '') + '/' + stage.clientWidth + 'x' + stage.clientHeight;
    if (now === dressed) return;
    dressed = now;
    drawOrnament();
    drawLadis();
    if (petals) petals.size();
  }
  dress();
  let dressTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(dressTimer);
    dressTimer = setTimeout(dress, 200);
  });

  /* The arch, in pixels within the stage, read off its gilt line (which sits
     10px outside it). Measured on every refresh, so it follows the CSS. */
  function arch() {
    const s = stage.getBoundingClientRect(), g = gilt.getBoundingClientRect();
    const x = g.left - s.left + 10, y = g.top - s.top + 10;
    const w = g.width - 20, h = g.height - 20;
    return { x: x, y: y, w: w, h: h, right: s.width - x - w, bottom: s.height - y - h };
  }
  function archClip() {
    const a = arch(), r = a.w / 2;
    return 'inset(' + a.y + 'px ' + a.right + 'px ' + a.bottom + 'px ' + a.x + 'px round '
      + r + 'px ' + r + 'px 14px 14px)';
  }
  /* Where the arch opens to: the whole screen. Only when the vertical film is
     playing on a screen wider than 9:16 does it open to a tall, centred 9:16
     screen instead, so a vertical film is never stretched sideways. */
  function openClip() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!section.classList.contains('is-tall')) return 'inset(0px 0px 0px 0px round 0px 0px 0px 0px)';
    const side = Math.max(0, Math.round((W - Math.min(W, H * 9 / 16)) / 2));
    return 'inset(0px ' + side + 'px 0px ' + side + 'px round 0px 0px 0px 0px)';
  }
  const dim = section.querySelector('.film-dim');

  const HOLD = 0.06, OPENS = 0.62;     // fractions of the pinned scroll
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: section,
      start: 'top top',
      end: function () { return '+=' + Math.round(window.innerHeight * 1.6); },
      pin: true,
      pinSpacing: true,
      scrub: 0.6,
      invalidateOnRefresh: true,
      // Measured before the gallery row's pin, which sits below it.
      refreshPriority: -1
    }
  });

  tl.fromTo(win, { clipPath: archClip }, { clipPath: openClip, duration: OPENS, ease: 'power2.inOut' }, HOLD)
    /* The built-in horizontal film carries a large logo stamped in its
       top-left corner (the top 10.3% of the picture). As the arch opens, the
       film grows 14% (data-zoom) from its bottom edge, which takes that
       corner out of view by the time it would show; .film-mark puts a small,
       crisp logo in its place. A film from the admin has no stamp and keeps
       its full frame (zoom 1). The vertical film never shows it. */
    .fromTo(video, { scale: 1 }, {
      scale: function () { return section.classList.contains('is-tall') ? 1 : (parseFloat(video.dataset.zoom) || 1); },
      transformOrigin: '50% 100%', duration: OPENS, ease: 'power2.inOut'
    }, HOLD)
    // The room dims to a dark theatre around the vertical screen.
    .fromTo(dim, { opacity: 0 }, { opacity: 1, duration: OPENS * 0.8, ease: 'power1.inOut' }, HOLD + OPENS * 0.15)
    .to([gilt, ornament], { opacity: 0, duration: 0.12 }, HOLD)
    .to(quiet, { opacity: 0, duration: 0.15 }, HOLD)
    // The strings lift away like a curtain going up; petals and jaali fade.
    .to(ladisBox, { y: function () { return -window.innerHeight * 0.45; }, opacity: 0, duration: OPENS * 0.7, ease: 'power2.in' }, HOLD)
    .to([petalsCanvas, backdrop], { opacity: 0, duration: OPENS * 0.6 }, HOLD)
    // The drapes part like curtains, and the lights fade.
    .to('.drape-l', { xPercent: -100, duration: OPENS * 0.85, ease: 'power2.inOut' }, HOLD)
    .to('.drape-r', { xPercent: 100, duration: OPENS * 0.85, ease: 'power2.inOut' }, HOLD)
    .to('.film-bokeh', { opacity: 0, duration: OPENS * 0.6 }, HOLD);

  // Petals fall only while the arch is still mostly closed and the tab is
  // being looked at; past that they would be hidden behind the film anyway.
  let petalsReady = false;              // not before the opening has played
  function updatePetals() {
    if (!petals) return;
    if (petalsReady && !document.hidden && tl.progress() < 0.5) petals.start();
    else petals.stop();
  }
  tl.eventCallback('onUpdate', updatePetals);
  document.addEventListener('visibilitychange', updatePetals);
  setTimeout(function () { petalsReady = true; updatePetals(); }, 1300);

  // The words make way: sideways on a wide screen, up and down on a phone.
  if (words[0]) {
    tl.to(words[0], {
      x: function () { return narrow() ? 0 : -window.innerWidth * 0.32; },
      y: function () { return narrow() ? -window.innerHeight * 0.3 : 0; },
      opacity: 0, duration: OPENS * 0.8, ease: 'power2.in'
    }, HOLD);
  }
  if (words[1]) {
    tl.to(words[1], {
      x: function () { return narrow() ? 0 : window.innerWidth * 0.32; },
      y: function () { return narrow() ? window.innerHeight * 0.3 : 0; },
      opacity: 0, duration: OPENS * 0.8, ease: 'power2.in'
    }, HOLD);
  }

  // The Sound button rides down with the bottom of the arch and settles on
  // the caption's baseline. offsetTop, not the box on screen: it ignores the
  // transform this tween is itself writing.
  if (sound) {
    tl.to(sound, {
      y: function () {
        // On a phone the caption stands above the button, so the button
        // takes the bottom edge itself.
        const gap = narrow() ? 24 : (parseFloat(getComputedStyle(caption).bottom) || 32);
        return stage.clientHeight - gap - (sound.offsetTop + sound.offsetHeight);
      },
      duration: OPENS, ease: 'power2.inOut'
    }, HOLD);
  }

  tl.fromTo([shade, caption, mark].filter(Boolean), { opacity: 0 }, { opacity: 1, duration: 0.12 }, HOLD + OPENS - 0.05)
    .to({}, { duration: 1 - (HOLD + OPENS + 0.07) });   // a last hold, full screen

  /* The navbar is ivory glass, which washes out over a dark film. From the
     moment the film has mostly filled the screen until it has scrolled out
     from under the bar, it wears its dark coat (the one the footer uses). */
  const pill = document.querySelector('.nav-pill');
  if (pill) {
    const pin = tl.scrollTrigger;
    ScrollTrigger.create({
      start: function () { return pin.start + (pin.end - pin.start) * (HOLD + OPENS * 0.6); },
      end: function () { return pin.end + section.offsetHeight - 64; },
      onToggle: function (self) { pill.classList.toggle('on-ink', self.isActive); },
      invalidateOnRefresh: true,
      refreshPriority: -1
    });
  }
})();
