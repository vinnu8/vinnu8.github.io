/* ============================================================
   Vineeta Arya — Portfolio
   Nav, reveal animations, sticky project deck, live GitHub data
   ============================================================ */
(() => {
  'use strict';

  const GITHUB_USER = 'vinnu8';
  const PROFILE_API = `https://api.github.com/users/${GITHUB_USER}`;
  const CONTRIB_API = `https://github-contributions-api.jogruber.de/v4/${GITHUB_USER}?y=last`;
  const CONTRIB_FALLBACK_API = `https://github-contributions-api.deno.dev/${GITHUB_USER}.json`;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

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
    $$('a', mobileMenu).forEach((a) => a.addEventListener('click', () => setMenu(false)));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMenu(false);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 900) setMenu(false);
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

    // Active nav link
    const probe = window.scrollY + 140;
    let currentId = '';
    for (const section of pageSections) {
      const top = section.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) currentId = section.id;
    }
    // At the very bottom the last section (Contact) may never reach the probe
    if (pageSections.length && window.innerHeight + window.scrollY >= doc.scrollHeight - 2) {
      currentId = pageSections[pageSections.length - 1].id;
    }
    navLinkEls.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === `#${currentId}`);
    });
  });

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
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('in'));
  }

  /* ------------------------------------------------------------
     Projects: one-by-one sticky deck + depth + cover tilt
     ------------------------------------------------------------ */
  const projectStack = $('#projectStack');
  const projectCards = projectStack ? $$('.project-card', projectStack) : [];

  if (projectCards.length) {
    // Each card reveals as it enters the viewport while scrolling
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
        { threshold: 0.12, rootMargin: '0px 0px -50px 0px' }
      );
      projectCards.forEach((card) => projectObserver.observe(card));
    } else {
      projectCards.forEach((card) => card.classList.add('in'));
    }

    // Depth effect: as the next card slides over, the pinned one sinks back
    const desktopMQ = window.matchMedia('(min-width: 861px)');
    const NAV_H = 64;

    function updateDepth() {
      if (reduceMotion || !desktopMQ.matches) {
        projectCards.forEach((card) => {
          card.style.transform = '';
          card.style.filter = '';
        });
        return;
      }
      const span = Math.max(1, window.innerHeight * 0.6);
      projectCards.forEach((card, i) => {
        const next = projectCards[i + 1];
        if (!next) {
          card.style.transform = '';
          card.style.filter = '';
          return;
        }
        const nextPinTop = NAV_H + 20;
        const nextTop = next.getBoundingClientRect().top;
        const p = clamp(1 - (nextTop - nextPinTop) / span, 0, 1);
        const scale = 1 - p * 0.045;
        const shift = -p * 8;
        card.style.transform = `translate3d(0, ${shift.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        card.style.filter = `brightness(${(1 - p * 0.25).toFixed(3)})`;
      });
    }

    scrollTasks.push(updateDepth);
    if (desktopMQ.addEventListener) desktopMQ.addEventListener('change', updateDepth);

    // 3D tilt on cover panels (fine pointers only)
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!reduceMotion && finePointer) {
      $$('[data-tilt]').forEach((cover) => {
        let frame = 0;
        let px = 0;
        let py = 0;

        cover.addEventListener('mousemove', (e) => {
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

        cover.addEventListener('mouseleave', () => {
          cover.style.transition = 'transform .5s cubic-bezier(.16,.84,.44,1), border-color .3s ease';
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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Profile (repos, followers) ---
  (async function loadProfile() {
    try {
      const user = await fetchJSON(PROFILE_API);
      setStat('repos', user.public_repos);
      setStat('followers', user.followers);
      setStat('following', user.following);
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
    el.replaceChildren();
    const dot = document.createElement('i');
    el.append(dot, document.createTextNode(label));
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

    grid.replaceChildren();
    monthsEl.replaceChildren();

    const firstDow = parse(days[0].date).getDay(); // 0 = Sunday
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
        const nice = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        cell.title = `${day.count} contribution${day.count === 1 ? '' : 's'} on ${nice}`;
        if (day.count > 0) cells.push(cell);
      } else {
        cell.classList.add('l0', 'pad');
      }
      grid.appendChild(cell);
    }

    // Month labels aligned to week columns (12px cell + 3px gap = 15px)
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

    // Show the most recent weeks first on narrow screens
    requestAnimationFrame(() => {
      if (scroller && scroller.scrollWidth > scroller.clientWidth) {
        scroller.scrollLeft = scroller.scrollWidth;
      }
    });

    // Pop non-zero cells when the graph scrolls into view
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
      placeholder.innerHTML = 'Live contribution data is unavailable right now. <a href="https://github.com/vinnu8" target="_blank" rel="noopener">View the graph on GitHub &nearr;</a>';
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

  // Kick off initial UI sync once DOM is ready (script is deferred)
  requestScrollUpdate();
})();
