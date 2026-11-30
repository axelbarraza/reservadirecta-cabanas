/* ==========================================================================
   ReservaDirecta Cabañas — Motor de Scroll Vivo, Parallax 3D y Tilt Especular
   ========================================================================== */
(function (root) {
  'use strict';

  const RD = (root.RD = root.RD || {});

  let revealObserver = null;
  let scrollTicking = false;
  let initialized = false;

  function prefersReducedMotion() {
    return Boolean(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function revealVisibleOrPassed() {
    const targets = Array.from(document.querySelectorAll('[data-reveal]:not(.is-revealed)'));
    if (!targets.length) return;
    const vh = root.innerHeight || 800;
    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < vh * 0.96) {
        el.classList.add('is-revealed');
        if (revealObserver) revealObserver.unobserve(el);
      }
    });
  }

  function updateScrollVariables() {
    scrollTicking = false;
    const docEl = document.documentElement;
    const scrollY = root.scrollY || docEl.scrollTop || 0;
    const maxScroll = Math.max(1, docEl.scrollHeight - root.innerHeight);
    const totalProgress = Math.max(0, Math.min(1, scrollY / maxScroll));

    const bar = document.getElementById('scroll-progress-bar');
    if (bar) {
      bar.style.transform = `scaleX(${totalProgress.toFixed(4)})`;
    }

    const header = document.querySelector('.top-header');
    if (header) {
      header.classList.toggle('is-scrolled', scrollY > 36);
    }

    revealVisibleOrPassed();

    if (!prefersReducedMotion()) {
      const heroProgress = Math.max(0, Math.min(1.4, scrollY / Math.max(420, root.innerHeight * 0.85)));
      docEl.style.setProperty('--hero-y', `${(heroProgress * 76).toFixed(1)}px`);
      docEl.style.setProperty('--hero-scale', (1 + heroProgress * 0.08).toFixed(4));
      docEl.style.setProperty('--hero-copy-y', `${(-heroProgress * 26).toFixed(1)}px`);
    }
  }

  function onScroll() {
    if (!scrollTicking) {
      scrollTicking = true;
      requestAnimationFrame(updateScrollVariables);
    }
  }

  function setupReveals() {
    if (revealObserver) {
      revealObserver.disconnect();
      revealObserver = null;
    }

    const targets = Array.from(document.querySelectorAll('[data-reveal]'));
    if (!targets.length) return;

    if (prefersReducedMotion() || typeof IntersectionObserver !== 'function') {
      targets.forEach((el) => el.classList.add('is-revealed'));
      return;
    }

    revealVisibleOrPassed();

    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );

    targets.forEach((el) => {
      if (!el.classList.contains('is-revealed')) {
        revealObserver.observe(el);
      }
    });
  }

  function bind3DTiltCards() {
    if (prefersReducedMotion()) return;
    if (root.matchMedia && !root.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    document.querySelectorAll('.tilt-3d').forEach((card) => {
      if (card.dataset.tiltBound === '1') return;
      card.dataset.tiltBound = '1';

      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        const px = (e.clientX - rect.left) / Math.max(1, rect.width);
        const py = (e.clientY - rect.top) / Math.max(1, rect.height);
        const rx = (0.5 - py) * 7;
        const ry = (px - 0.5) * 7;
        card.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
        card.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
        card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      });

      card.addEventListener('pointerleave', () => {
        card.style.setProperty('--rx', '0deg');
        card.style.setProperty('--ry', '0deg');
      });
    });
  }

  function init() {
    if (!initialized) {
      initialized = true;
      root.addEventListener('scroll', onScroll, { passive: true });
      root.addEventListener('resize', onScroll, { passive: true });
    }
    refresh();
  }

  function refresh() {
    updateScrollVariables();
    setupReveals();
    bind3DTiltCards();
  }

  RD.Motion = {
    init,
    refresh,
  };
})(typeof window !== 'undefined' ? window : globalThis);
