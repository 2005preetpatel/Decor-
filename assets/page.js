/* ================================================================= page ==

   Page-wide behaviour for the home page. All of this used to live inside
   hero-scene.js, the palace-hall opening, which has been replaced by the film
   section (assets/film.js). It never belonged to the hall; it only lived
   there because the hall was built first.

     - heroScrollTo(el, smooth) and heroSafeScrollY(el): jump to a section,
       then keep correcting for a few seconds while web fonts swap in and late
       images change the height of everything above it. (The names are kept:
       index.html's link handler and the tests call them.)
     - An incoming #hash, e.g. index.html#work from a story page. The script
       in <head> takes it away from the browser before first paint, because
       the browser would resolve it before the pinned sections have added
       their height, and lands the reader in the wrong place. It is honoured
       here once the page has loaded.
     - The navbar's dark coat while it is over the footer's ink band.
   ========================================================================= */
(function () {
  'use strict';

  window.heroSafeScrollY = function (el) {
    // A pinned section (the film, the gallery row) is left shifted down by
    // its pin's length once the page has scrolled past it, so its own box
    // reads the END of the pin: "Back to top" stopped 1440px down. The
    // spacer ScrollTrigger wraps it in stays put and marks where it starts.
    const box = el.closest('.pin-spacer') || el;
    return Math.round(box.getBoundingClientRect().top + window.scrollY);
  };

  let cancelPrevious = null;
  window.heroScrollTo = function (el, smooth) {
    // A new jump ends the previous one's corrections, so two quick clicks
    // never leave two loops pulling the page between two places.
    if (cancelPrevious) cancelPrevious();

    window.scrollTo({ top: window.heroSafeScrollY(el), behavior: smooth ? 'smooth' : 'auto' });

    let cancelled = false;
    const stop = function () { cancelled = true; };
    cancelPrevious = stop;
    // Any real input from the reader ends the corrections: nothing here may
    // yank a page somebody has taken hold of.
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    events.forEach(function (ev) { window.addEventListener(ev, stop, { passive: true }); });
    const release = function () {
      events.forEach(function (ev) { window.removeEventListener(ev, stop); });
    };

    let lastY = window.scrollY;
    const correct = function () {
      if (cancelled) return;
      // A smooth scroll still on its way is not drift: let it land.
      const y = window.scrollY, moving = Math.abs(y - lastY) > 1;
      lastY = y;
      if (smooth && moving) return;
      const want = window.heroSafeScrollY(el);
      if (Math.abs(window.scrollY - want) > 4) window.scrollTo({ top: want, behavior: 'auto' });
    };

    // About three seconds of checks; each is a no-op unless something moved.
    setTimeout(function () {
      let tries = 0;
      const fix = setInterval(function () {
        tries += 1;
        correct();
        if (cancelled || tries > 10) { clearInterval(fix); release(); }
      }, 250);
    }, 600);
    if (document.fonts && document.fonts.ready && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(function () { setTimeout(correct, 60); });
    }
    window.addEventListener('load', function () { setTimeout(correct, 80); }, { once: true });
  };

  /* The held-back #hash. By the time the page has loaded, every pinned
     section exists and has added its height, so the target is where it will
     stay. The cream cover the <head> script put up comes down just after. */
  function honourHash() {
    const pending = window.__pendingHash;
    if (!pending) return;
    window.__pendingHash = '';
    if (window.ScrollTrigger) window.ScrollTrigger.refresh();
    const el = document.getElementById(pending);
    if (el) {
      window.heroScrollTo(el, false);
      history.replaceState(null, '', location.pathname + location.search + '#' + pending);
    }
    setTimeout(function () { document.documentElement.classList.add('jump-done'); }, 150);
  }
  if (document.readyState === 'complete') setTimeout(honourHash, 60);
  else window.addEventListener('load', function () { setTimeout(honourHash, 60); }, { once: true });

  /* The capsule is ivory glass, right for every section except the footer's
     ink band; swap its coat while it is over that band. (The film section
     does the same while the film fills the screen; see assets/film.js.) */
  const pill = document.querySelector('.nav-pill');
  const ink = document.querySelector('.foot-dark');
  if (pill && ink && window.gsap && window.ScrollTrigger) {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.create({
      trigger: ink,
      // The pill sits ~0.85rem from the top, so it crosses onto the band a
      // little before the band reaches the top of the screen. ("4rem" as a
      // string would be read as 4px, hence the sum.)
      start: function () {
        return 'top ' + Math.round(4 * parseFloat(getComputedStyle(document.documentElement).fontSize)) + 'px';
      },
      end: 'bottom top',
      onToggle: function (self) { pill.classList.toggle('on-ink', self.isActive); },
      invalidateOnRefresh: true,
      refreshPriority: -2
    });
  }
})();
