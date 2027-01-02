/* ============================================================
   Vineeta Arya — Portfolio
   Nav, animations, sticky project deck, live GitHub data
   ============================================================ */
(() => {
  'use strict';

  const GITHUB_USER = 'vinnu8';
  const PROFILE_API = `https://api.github.com/users/${GITHUB_USER}`;
  const CONTRIB_API = `https://github-contributions-api.jogruber.de/v4/${GITHUB_USER}?y=last`;
  const CONTRIB_FALLBACK_API = `https://github-contributions-api.deno.dev/${GITHUB_USER}.json`;

  const mq = (query) =>
    typeof window.matchMedia === 'function'
      ? window.matchMedia(query)
      : { matches: false, addEventListener: null };

  const reduceMotion = mq('(prefers-reduced-motion: reduce)').matches;
  const finePointer = mq('(hover: hover) and (pointer: fine)').matches;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const clear = (el) => {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  };

  /* ------------------------------------------------------------
     Scroll dispatcher (one rAF-throttled listener for everything)
     ------------------------------------------------------------ */
  const scrollTasks = [];
  let ticking = false;

  function requestScrollUpdate() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      scrollTasks.forEach((fn) => fn());
    });
  }

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  window.addEventListener('resize', requestScrollUpdate);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(requestScrollUpdate).catch(() => {});
  }

  /* ------------------------------------------------------------
     Nav: mobile menu, active link, scrolled state, progress bar
     ------------------------------------------------------------ */
  const nav = $('#nav');
  const navToggle = $('#navToggle');
  const mobileMenu = $('#mobileMenu');
  const progressBar = $('#scrollProgress');

  function setMenu(open) {
    if (!navToggle || !mobileMenu) return;
    navToggle.setAttribute('aria-expanded', String(open));
    mobileMenu.classList.toggle('open', open);
  }

  if (navToggle && mobileMenu) {
    navToggle.addEventListener('click', () => {
      setMenu(navToggle.getAttribute('aria-expanded') !== 'true');
    });
    $$('a', mobileMenu).forEach((a) =>
      a.addEventListener('click', () => setMenu(false))
    );
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMenu(false);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 900) setMenu(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!mobileMenu.classList.contains('open')) return;
      if (nav && nav.contains(e.target)) return;
      if (mobileMenu.contains(e.target)) return;
      setMenu(false);
    });
  }

  const navLinkEls = $$('.nav-links a');
  const pageSections = $$('main section[id]');

  scrollTasks.push(() => {
    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    const progress = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;

    if (progressBar) progressBar.style.transform = `scaleX(${progress})`;
    if (nav) nav.classList.toggle('scrolled', window.scrollY > 8);

    const probe = window.scrollY + 140;
    let currentId = '';
    for (const section of pageSections) {
      const top = section.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) currentId = section.id;
    }
    if (
      pageSections.length &&
      window.innerHeight + window.scrollY >= doc.scrollHeight - 2
    ) {
      currentId = pageSections[pageSections.length - 1].id;
    }
    navLinkEls.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === `#${currentId}`);
    });
  });

  /* ------------------------------------------------------------
     Hero name letters — staggered rise, then react as a "signal
     field" to the cursor (pull, lift, tilt, color shift).
     ------------------------------------------------------------ */
  const heroName = $('#heroName');
  let nameLetters = [];
  let pointerX = -9999;
  let pointerY = -9999;
  let lettersFrame = 0;
  const LETTER_FIELD_RADIUS = 170;

  function updateLetters() {
    lettersFrame = 0;
    if (!nameLetters.length || reduceMotion || !heroName) return;
    if (
      document.documentElement.classList.contains('name-morph-active') ||
      document.documentElement.classList.contains('name-docked')
    ) {
      return;
    }

    const vh = window.innerHeight || document.documentElement.clientHeight || 1;
    const active =
      pointerY >= 0 &&
      pointerY <= vh &&
      pointerX > -1000 &&
      pointerY > -1000;

    nameLetters.forEach((letter) => {
      const isDot = letter.classList.contains('is-dot');
      if (!active) {
        letter.style.transform = '';
        if (!isDot) letter.classList.remove('is-near');
        return;
      }
      const row = letter.closest('.name-row');
      if (!row) return;
      const rr = row.getBoundingClientRect();
      if (rr.bottom < -260 || rr.top > vh + 260) {
        letter.style.transform = '';
        if (!isDot) letter.classList.remove('is-near');
        return;
      }

      const cx = rr.left + letter.offsetLeft + letter.offsetWidth / 2;
      const cy = rr.top + letter.offsetTop + letter.offsetHeight / 2;
      const dx = pointerX - cx;
      const dy = pointerY - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const t = clamp(1 - dist / LETTER_FIELD_RADIUS, 0, 1);

      if (t <= 0.001) {
        letter.style.transform = '';
        if (!isDot) letter.classList.remove('is-near');
        return;
      }

      const e = t * t * (3 - 2 * t);
      const tx = dx * 0.055 * e;
      const lift = -10 * e;
      const rot = clamp(dx * 0.045, -7, 7) * e;
      const scale = 1 + 0.075 * e;
      letter.style.transform =
        `translate3d(${tx.toFixed(2)}px, ${lift.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;

      if (!isDot) letter.classList.toggle('is-near', t > 0.2);
    });
  }

  function scheduleLetters() {
    if (lettersFrame || reduceMotion) return;
    lettersFrame = requestAnimationFrame(updateLetters);
  }

  scrollTasks.push(scheduleLetters);

  function splitHeroName() {
    if (!heroName || reduceMotion) return;

    let index = 0;
    function wrap(node) {
      if (node.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const ch of node.nodeValue) {
          if (/\s/.test(ch)) {
            frag.appendChild(document.createTextNode(ch));
            continue;
          }
          const span = document.createElement('span');
          span.className = 'name-letter' + (ch === '.' ? ' is-dot' : '');
          span.textContent = ch;
          span.style.setProperty('--i', index++);
          frag.appendChild(span);
        }
        return frag;
      }
      if (node.nodeType === 1) {
        const clone = node.cloneNode(false);
        node.childNodes.forEach((child) => clone.appendChild(wrap(child)));
        return clone;
      }
      return document.createDocumentFragment();
    }

    const frag = document.createDocumentFragment();
    Array.from(heroName.childNodes).forEach((child) => frag.appendChild(wrap(child)));
    clear(heroName);
    heroName.appendChild(frag);
    nameLetters = $$('.name-letter', heroName);
    heroName.classList.add('name-split');

    requestAnimationFrame(() => heroName.classList.add('name-ready'));
    const total = 760 + nameLetters.length * 34 + 140;
    setTimeout(() => {
      heroName.classList.add('name-settled');
      scheduleLetters();
    }, total);
  }

  splitHeroName();

  /* ------------------------------------------------------------
     Scroll-choreographed name → nav brand.
     As the hero name reaches the nav it briefly becomes a fixed
     layer, then each letter glides into the matching brand letter
     while "Arya" lifts away. Scrolling back reverses it.
     ------------------------------------------------------------ */
  function initNameDock() {
    const brand = $('#brand');
    const overlay = $('#nameMorph');
    if (!heroName || !brand || !overlay || reduceMotion || !nameLetters.length) {
      document.documentElement.classList.remove('name-dock-ready');
      return;
    }

    const brandLetters = $$('span', brand);
    const rows = $$('.name-row', heroName);
    if (!brandLetters.length || rows.length < 2) {
      document.documentElement.classList.remove('name-dock-ready');
      return;
    }

    const morphSpans = [];
    const isFade = [];
    const fadeDelay = [];
    const targetBrand = [];
    let fadeCount = 0;
    let brandIdx = 0;

    nameLetters.forEach((letter) => {
      const span = document.createElement('span');
      const dot = letter.classList.contains('is-dot');
      const row = letter.closest('.name-row');
      const fade = row === rows[1];
      span.className =
        'morph-letter' + (dot ? ' is-dot' : '') + (fade ? ' is-fade' : '');
      span.textContent = letter.textContent;
      overlay.appendChild(span);

      morphSpans.push(span);
      isFade.push(fade);
      fadeDelay.push(fade ? fadeCount++ * 0.02 : 0);

      if (fade) {
        targetBrand.push(null);
      } else {
        targetBrand.push(brandLetters[brandIdx++] || null);
      }
    });

    let startY = 0;
    let endY = 0;
    let startRects = [];
    let targets = [];
    let dockState = 'hero';
    let measured = false;

    const smooth = (t) => t * t * (3 - 2 * t);

    function resetHeroLetters() {
      nameLetters.forEach((letter) => {
        letter.style.transform = '';
        if (!letter.classList.contains('is-dot')) letter.classList.remove('is-near');
      });
    }

    function measure() {
      resetHeroLetters();

      const heroCS = getComputedStyle(heroName);
      overlay.style.fontFamily = heroCS.fontFamily;
      overlay.style.fontSize = heroCS.fontSize;
      overlay.style.fontWeight = heroCS.fontWeight;
      overlay.style.letterSpacing = heroCS.letterSpacing;
      overlay.style.lineHeight = heroCS.lineHeight;

      const h1Rect = heroName.getBoundingClientRect();
      const navRect = nav ? nav.getBoundingClientRect() : { height: 64 };
      const navH = navRect.height || 64;
      const startTop = navH + 16;
      const heroDocTop = h1Rect.top + (window.scrollY || window.pageYOffset || 0);
      startY = Math.max(0, heroDocTop - startTop);
      const range = clamp((window.innerHeight || 800) * 0.2, 120, 190);
      endY = startY + range;

      const heroLeft = h1Rect.left;
      startRects = nameLetters.map((letter) => {
        const row = letter.closest('.name-row');
        const rowRect = row.getBoundingClientRect();
        return {
          left: heroLeft + (rowRect.left - h1Rect.left) + letter.offsetLeft,
          top: startTop + (rowRect.top - h1Rect.top) + letter.offsetTop,
          width: letter.offsetWidth || 1,
          height: letter.offsetHeight || 1,
        };
      });

      targets = morphSpans.map((span, i) => {
        const brandLetter = targetBrand[i];
        if (!brandLetter) return null;
        const rect = brandLetter.getBoundingClientRect();
        const src = startRects[i];
        const widthScale = rect.width / src.width;
        const heightScale = rect.height / src.height;
        const scale = clamp(widthScale || heightScale || 0.18, 0.08, 0.6);
        return {
          left: rect.left,
          top: rect.top + (rect.height - src.height * scale) / 2,
          scale,
        };
      });

      measured = true;
      applyDockState();
    }

    function setClasses(state) {
      const root = document.documentElement;
      root.classList.toggle('name-morph-active', state === 'morph');
      root.classList.toggle('name-docked', state === 'docked');
      root.classList.toggle('name-brand', state === 'docked');
      overlay.classList.toggle('active', state === 'morph');
      if (state === 'hero' && dockState !== 'hero') {
        resetHeroLetters();
        scheduleLetters();
      }
      dockState = state;
    }

    function renderMorph(p) {
      const dockTotal = targets.reduce((n, t) => n + (t ? 1 : 0), 0) || 1;
      const maxDelay = 0.08;
      let dockCounter = 0;

      morphSpans.forEach((span, i) => {
        const src = startRects[i];
        if (!src) return;

        if (isFade[i]) {
          const fp = smooth(clamp((p - fadeDelay[i]) / 0.26, 0, 1));
          const y = src.top - 30 * fp;
          const scale = 1 - 0.28 * fp;
          span.style.transform =
            `translate3d(${src.left.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`;
          span.style.opacity = (1 - fp).toFixed(3);
          return;
        }

        const delay =
          dockTotal > 1 ? dockCounter++ * (maxDelay / (dockTotal - 1)) : 0;
        const lp = smooth(clamp((p - delay) / (1 - maxDelay), 0, 1));
        const tgt = targets[i] || { left: src.left, top: src.top, scale: 1 };
        const x = src.left + (tgt.left - src.left) * lp;
        const y = src.top + (tgt.top - src.top) * lp;
        const scale = 1 + (tgt.scale - 1) * lp;
        span.style.transform =
          `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        span.style.opacity = '1';
      });
    }

    function applyDockState() {
      if (!measured) return;
      const s = window.scrollY || window.pageYOffset || 0;
      let state;
      if (s <= startY + 0.5) state = 'hero';
      else if (s >= endY - 0.5) state = 'docked';
      else state = 'morph';

      if (state !== dockState) setClasses(state);

      if (state === 'morph') {
        renderMorph(clamp((s - startY) / Math.max(1, endY - startY), 0, 1));
      }
    }

    scrollTasks.push(applyDockState);
    window.addEventListener('resize', () => {
      measure();
      requestScrollUpdate();
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready
        .then(() => {
          measure();
          requestScrollUpdate();
        })
        .catch(() => {});
    }

    measure();
    requestScrollUpdate();
  }

  initNameDock();

  /* ------------------------------------------------------------
     Custom cursor: a mint core with a velocity-spun gold orbit
     and a contextual tag on interactive elements.
     ------------------------------------------------------------ */
  function initCursor() {
    const root = $('#cursor');
    const orbit = $('#cursorOrbit');
    const label = $('#cursorLabel');
    if (!root || !orbit || !label) return;
    if (reduceMotion || !finePointer || typeof PointerEvent === 'undefined') return;

    document.documentElement.classList.add('has-cursor');

    let mx = -100;
    let my = -100;
    let coreX = -100;
    let coreY = -100;
    let ringX = -100;
    let ringY = -100;
    let lastX = -100;
    let lastY = -100;
    let rot = 0;
    let visible = false;

    const showAt = (x, y) => {
      mx = x;
      my = y;
      if (!visible) {
        visible = true;
        coreX = ringX = x;
        coreY = ringY = y;
        lastX = x;
        lastY = y;
        root.classList.add('visible');
      }
    };

    const hide = () => {
      visible = false;
      root.classList.remove('visible', 'is-active', 'is-field');
      label.textContent = '';
      pointerX = -9999;
      pointerY = -9999;
      scheduleLetters();
    };

    const setHover = (target) => {
      const el = target && target.nodeType === 1 ? target : target && target.parentElement;
      if (!el || typeof el.closest !== 'function') return;
      const trigger = el.closest('[data-cursor], a, button');
      const field = !!el.closest('.hero-name');

      root.classList.toggle('is-field', field && !trigger);

      if (trigger) {
        label.textContent =
          trigger.dataset.cursor || (trigger.matches('button') ? 'OPEN' : 'GO');
        root.classList.add('is-active');
      } else {
        root.classList.remove('is-active');
        label.textContent = '';
      }
    };

    const tick = () => {
      requestAnimationFrame(tick);
      if (!visible) return;

      coreX += (mx - coreX) * 0.62;
      coreY += (my - coreY) * 0.62;
      ringX += (mx - ringX) * 0.16;
      ringY += (my - ringY) * 0.16;

      const vx = mx - lastX;
      const vy = my - lastY;
      const speed = Math.min(Math.sqrt(vx * vx + vy * vy), 45);
      lastX = mx;
      lastY = my;

      // Idle drift + spin proportional to pointer speed.
      rot += 0.18 + speed * 0.3;

      root.style.transform = `translate3d(${coreX.toFixed(2)}px, ${coreY.toFixed(2)}px, 0)`;
      orbit.style.transform =
        `translate3d(${(ringX - coreX).toFixed(2)}px, ${(ringY - coreY).toFixed(2)}px, 0) rotate(${rot.toFixed(1)}deg)`;
      root.classList.toggle('flip-x', coreX > window.innerWidth - 130);
      root.classList.toggle('flip-y', coreY > window.innerHeight - 70);
    };

    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        showAt(e.clientX, e.clientY);
        pointerX = e.clientX;
        pointerY = e.clientY;
        scheduleLetters();
      },
      { passive: true }
    );

    document.addEventListener(
      'pointerover',
      (e) => {
        if (e.pointerType === 'touch') return;
        setHover(e.target);
      },
      { passive: true }
    );

    document.documentElement.addEventListener('mouseleave', hide);
    window.addEventListener('blur', hide);
    window.addEventListener('mouseout', (e) => {
      if (!e.relatedTarget) hide();
    });

    tick();
  }

  initCursor();

  /* ------------------------------------------------------------
     Reveal on scroll
     ------------------------------------------------------------ */
  const revealEls = $$('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('in'));
  }

  /* ------------------------------------------------------------
     Contact buttons — targets stay hidden in markup (no visible
     links); clicks open the right destination.
     ------------------------------------------------------------ */
  const CONTACT_LINKS = {
    // TODO: replace the placeholder email with the real address.
    email: 'mailto:vineeta.arya.contact@example.com',
    github: 'https://github.com/vinnu8',
    linkedin: 'https://linkedin.com/in/vineeta-arya-aa9612394',
    kryvnexus: 'https://github.com/KryvNexus-Technologies',
  };

  $$('[data-contact]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = CONTACT_LINKS[btn.dataset.contact];
      if (!target) return;
      if (target.startsWith('mailto:')) {
        window.location.href = target;
      } else {
        window.open(target, '_blank', 'noopener,noreferrer');
      }
    });
  });

  /* ------------------------------------------------------------
     Projects: one-by-one sticky deck + depth + cover tilt
     ------------------------------------------------------------ */
  const projectStack = $('#projectStack');
  const projectCards = projectStack ? $$('.project-card', projectStack) : [];

  if (projectCards.length) {
    if ('IntersectionObserver' in window && !reduceMotion) {
      const projectObserver = new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('in');
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: '0px 0px -32px 0px' }
      );
      projectCards.forEach((card) => projectObserver.observe(card));
    } else {
      projectCards.forEach((card) => card.classList.add('in'));
    }

    const desktopMQ = mq('(min-width: 861px)');
    const mobileDeckMQ = mq('(max-width: 860px) and (min-height: 640px)');
    const NAV_H = 64;

    function updateDepth() {
      const isDesktop = desktopMQ.matches;
      const isMobileDeck = !isDesktop && mobileDeckMQ.matches;

      if (reduceMotion || (!isDesktop && !isMobileDeck)) {
        projectCards.forEach((card) => {
          card.style.transform = '';
          card.style.filter = '';
        });
        return;
      }

      const span = Math.max(
        1,
        window.innerHeight * (isDesktop ? 0.6 : 0.52)
      );
      const nextPinTop = NAV_H + (isDesktop ? 20 : 10);
      const maxScale = isDesktop ? 0.045 : 0.03;
      const maxShift = isDesktop ? 8 : 5;

      projectCards.forEach((card, i) => {
        const next = projectCards[i + 1];
        if (!next) {
          card.style.transform = '';
          card.style.filter = '';
          return;
        }
        const nextTop = next.getBoundingClientRect().top;
        const p = clamp(1 - (nextTop - nextPinTop) / span, 0, 1);
        const scale = 1 - p * maxScale;
        const shift = -p * maxShift;
        card.style.transform = `translate3d(0, ${shift.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        // Filtering every stacked card is a desktop-only polish; phones
        // already pay for the fixed WebGL background.
        card.style.filter = isDesktop
          ? `brightness(${(1 - p * 0.25).toFixed(3)})`
          : '';
      });
    }

    scrollTasks.push(updateDepth);
    if (desktopMQ.addEventListener) desktopMQ.addEventListener('change', updateDepth);
    if (mobileDeckMQ.addEventListener) mobileDeckMQ.addEventListener('change', updateDepth);

    if (!reduceMotion && finePointer) {
      $$('[data-tilt]').forEach((cover) => {
        let frame = 0;
        let px = 0;
        let py = 0;

        cover.addEventListener('pointermove', (e) => {
          if (e.pointerType === 'touch') return;
          const rect = cover.getBoundingClientRect();
          px = (e.clientX - rect.left) / rect.width - 0.5;
          py = (e.clientY - rect.top) / rect.height - 0.5;
          if (frame) return;
          frame = requestAnimationFrame(() => {
            frame = 0;
            cover.style.transition = 'transform .12s ease-out, border-color .3s ease';
            cover.style.transform = `perspective(900px) rotateX(${(-py * 6).toFixed(2)}deg) rotateY(${(px * 8).toFixed(2)}deg) scale(1.01)`;
          });
        });

        cover.addEventListener('pointerleave', () => {
          cover.style.transition = 'transform .5s cubic-bezier(.2,.8,.2,1), border-color .3s ease';
          cover.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)';
        });
      });
    }
  }

  /* ------------------------------------------------------------
     Live GitHub stats + contributions
     ------------------------------------------------------------ */
  const statEls = {};
  $$('[data-stat]').forEach((el) => {
    const key = el.dataset.stat;
    if (!statEls[key]) statEls[key] = [];
    statEls[key].push(el);
  });

  function animateCount(el, target) {
    const duration = 900;
    const start = performance.now();
    function frame(now) {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * eased).toLocaleString('en-US');
      if (t < 1) requestAnimationFrame(frame);
      else el.textContent = target.toLocaleString('en-US');
    }
    requestAnimationFrame(frame);
  }

  function setStat(key, value) {
    const els = statEls[key];
    const num = Number(value);
    if (!els || !Number.isFinite(num)) return;

    els.forEach((el) => {
      if (el._countObserver) {
        el._countObserver.disconnect();
        el._countObserver = null;
      }
      if (reduceMotion || !('IntersectionObserver' in window)) {
        el.textContent = num.toLocaleString('en-US');
        return;
      }
      if (el.dataset.counted === '1') return;
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            io.disconnect();
            el._countObserver = null;
            el.dataset.counted = '1';
            animateCount(el, num);
          });
        },
        { threshold: 0.4 }
      );
      io.observe(el);
      el._countObserver = io;
    });
  }

  async function fetchJSON(url, timeout = 9000) {
    let controller = null;
    let timer = 0;
    try {
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        timer = setTimeout(() => controller.abort(), timeout);
      }
      const res = await fetch(
        url,
        controller ? { signal: controller.signal, cache: 'no-store' } : { cache: 'no-store' }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // --- Profile (repos, followers) ---
  (async function loadProfile() {
    try {
      const user = await fetchJSON(PROFILE_API);
      setStat('repos', user.public_repos);
      setStat('followers', user.followers);
    } catch (err) {
      console.warn('[portfolio] GitHub profile request failed:', err);
    }
  })();

  // --- Contributions ---
  function normalizeContributions(data) {
    if (!data || !Array.isArray(data.contributions)) return null;
    let raw = data.contributions;
    if (raw.length && Array.isArray(raw[0])) raw = raw.flat();

    const days = raw
      .filter((d) => d && typeof d.date === 'string')
      .map((d) => ({
        date: d.date,
        count: Math.max(0, Number(d.count) || 0),
        level: clamp(Number(d.level) || 0, 0, 4),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    if (!days.length) return null;

    const sum = days.reduce((total, d) => total + d.count, 0);
    let total = sum;
    if (data.total != null) {
      if (typeof data.total === 'number') total = data.total;
      else if (typeof data.total.lastYear === 'number') total = data.total.lastYear;
    }

    return { days, total };
  }

  function setGraphStatus(label, live) {
    const el = $('#graphStatus');
    if (!el) return;
    el.classList.toggle('offline', !live);
    clear(el);
    const dot = document.createElement('i');
    el.appendChild(dot);
    el.appendChild(document.createTextNode(label));
  }

  function renderCalendar(days, total, activeDays) {
    const grid = $('#calGrid');
    const monthsEl = $('#calMonths');
    const track = $('#calTrack');
    const placeholder = $('#calPlaceholder');
    const scroller = $('#calScroll');
    if (!grid || !monthsEl || !track) return;

    const parse = (s) => new Date(`${s}T00:00:00`);
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    clear(grid);
    clear(monthsEl);

    const firstDow = parse(days[0].date).getDay();
    const totalSlots = firstDow + days.length;
    const weeks = Math.ceil(totalSlots / 7);

    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const dayIndex = i - firstDow;
      const day = dayIndex >= 0 && dayIndex < days.length ? days[dayIndex] : null;
      const cell = document.createElement('span');
      cell.className = 'cal-cell';

      if (day) {
        const level = clamp(day.level, 0, 4);
        cell.classList.add(`l${level}`);
        const dt = parse(day.date);
        const nice = dt.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        cell.title = `${day.count} contribution${day.count === 1 ? '' : 's'} on ${nice}`;
        if (day.count > 0) cells.push(cell);
      } else {
        cell.classList.add('l0', 'pad');
      }
      grid.appendChild(cell);
    }

    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      let dayIndex = w * 7 - firstDow;
      if (dayIndex < 0) dayIndex = 0;
      if (dayIndex >= days.length) break;
      const month = parse(days[dayIndex].date).getMonth();
      if (month !== lastMonth) {
        const label = document.createElement('span');
        label.textContent = monthNames[month];
        label.style.left = `${w * 15}px`;
        monthsEl.appendChild(label);
        lastMonth = month;
      }
    }

    const firstDate = parse(days[0].date);
    const lastDate = parse(days[days.length - 1].date);
    const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    const rangeEl = $('#graphRange');
    if (rangeEl) {
      rangeEl.textContent = `${fmt(firstDate)} — ${fmt(lastDate)} · ${Number(total).toLocaleString('en-US')} contributions`;
    }
    grid.setAttribute(
      'aria-label',
      `GitHub contribution calendar for @${GITHUB_USER} from ${fmt(firstDate)} to ${fmt(lastDate)}: ${total} contributions across ${activeDays} active days.`
    );

    track.hidden = false;
    if (placeholder) placeholder.remove();

    requestAnimationFrame(() => {
      if (scroller && scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = scroller.scrollWidth;
      }
    });

    if (cells.length && 'IntersectionObserver' in window && !reduceMotion) {
      const popObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            popObserver.disconnect();
            cells.forEach((cell, i) => {
              cell.style.setProperty('--pd', `${Math.min(i * 16, 1400)}ms`);
              cell.classList.add('pop');
            });
          });
        },
        { threshold: 0.25 }
      );
      popObserver.observe(grid);
    }
  }

  function renderGraphError() {
    const placeholder = $('#calPlaceholder');
    if (placeholder) {
      placeholder.textContent = 'Live contribution data is unavailable right now.';
    }
    setGraphStatus('Offline', false);
  }

  async function loadContributions() {
    try {
      return await fetchJSON(CONTRIB_API, 10000);
    } catch (primaryError) {
      console.warn('[portfolio] Primary contribution API failed, trying fallback:', primaryError);
      return await fetchJSON(CONTRIB_FALLBACK_API, 10000);
    }
  }

  (async function initContributions() {
    try {
      const data = await loadContributions();
      const normalized = normalizeContributions(data);
      if (!normalized) throw new Error('Unexpected contribution payload');

      const { days, total } = normalized;
      const activeDays = days.filter((d) => d.count > 0).length;
      const bestDay = days.reduce((max, d) => Math.max(max, d.count), 0);

      setStat('contrib', total);
      setStat('active', activeDays);
      setStat('best', bestDay);

      renderCalendar(days, total, activeDays);
      setGraphStatus('Live', true);
    } catch (err) {
      console.warn('[portfolio] Contribution data request failed:', err);
      renderGraphError();
    }
  })();

  /* ------------------------------------------------------------
     Privacy receipt — measured locally in the footer.
     ------------------------------------------------------------ */
  function updatePrivacyReceipt() {
    const receipt = $('#privacyReceipt');
    if (!receipt) return;
    const set = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };

    let cookies = 0;
    try {
      cookies = document.cookie
        ? document.cookie.split(';').filter((c) => c.trim()).length
        : 0;
    } catch {}
    set('receiptCookies', String(cookies));

    let stored = 0;
    try {
      if (window.localStorage) stored += localStorage.length;
      if (window.sessionStorage) stored += sessionStorage.length;
    } catch {}
    set('receiptStorage', stored === 0 ? 'none' : String(stored));

    let externalScripts = 0;
    $$('script[src]').forEach((s) => {
      try {
        if (new URL(s.src, location.href).origin !== location.origin) {
          externalScripts++;
        }
      } catch {}
    });
    set('receiptScripts', String(externalScripts));

    const weightEl = $('#receiptWeight');
    if (!weightEl) return;

    const entryBytes = (entry) =>
      entry.encodedBodySize || entry.decodedBodySize || entry.transferSize || 0;

    const perfSizes = () => {
      const sizes = new Map();
      try {
        if (performance.getEntriesByType) {
          const navEntry = performance.getEntriesByType('navigation')[0];
          if (navEntry) {
            sizes.set(new URL(location.href).href, entryBytes(navEntry));
          }
          performance.getEntriesByType('resource').forEach((entry) => {
            try {
              sizes.set(new URL(entry.name).href, entryBytes(entry));
            } catch {}
          });
        }
      } catch {}
      return sizes;
    };

    const ownAssets = () => {
      const urls = new Set();
      try {
        urls.add(new URL(location.href).href);
      } catch {}
      $$('link[rel="stylesheet"][href], script[src]').forEach((el) => {
        const raw = el.getAttribute('href') || el.getAttribute('src');
        try {
          const url = new URL(raw, location.href);
          if (url.origin === location.origin) urls.add(url.href);
        } catch {}
      });
      return Array.from(urls);
    };

    const fetchedSizes = new Map();
    const fetchPromises = new Map();
    const fetchSizes = (url) => {
      if (fetchedSizes.has(url)) return Promise.resolve(fetchedSizes.get(url));
      if (fetchPromises.has(url)) return fetchPromises.get(url);
      const promise = (async () => {
        let size = 0;
        try {
          const res = await fetch(url, {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (res.ok) {
            const header = parseInt(res.headers.get('content-length') || '', 10);
            const body = await res.arrayBuffer();
            size = Number.isFinite(header) && header > 0 ? header : body.byteLength;
          }
        } catch {}
        fetchedSizes.set(url, size);
        return size;
      })();
      fetchPromises.set(url, promise);
      return promise;
    };

    const formatWeight = (bytes) =>
      bytes > 0 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : '—';

    const refreshWeight = async () => {
      const assets = ownAssets();
      const perf = perfSizes();
      const sizes = await Promise.all(
        assets.map(async (url) => {
          const measured = perf.get(url) || 0;
          if (measured > 0) {
            fetchedSizes.set(url, measured);
            return measured;
          }
          // Cached or restricted timing entries can report 0; measure our own
          // same-origin assets directly instead (never third-party requests).
          return fetchSizes(url);
        })
      );
      weightEl.textContent = formatWeight(sizes.reduce((a, b) => a + b, 0));
    };

    refreshWeight();
    window.addEventListener('load', refreshWeight, { once: true });
    setTimeout(refreshWeight, 3500);
  }

  updatePrivacyReceipt();

  requestScrollUpdate();
})();
