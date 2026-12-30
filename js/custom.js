/* Progressive enhancements: theme manager, scroll tracking, active-nav indicator, staggered reveals, mobile drawer, native <dialog> modals, and toast feedback. */
(function () {
  function init() {
    const root = document.documentElement;
    const header = document.querySelector('.site-header');
    const progressBar = document.querySelector('.nav-progress');
    const navLinks = Array.from(document.querySelectorAll('.nav-link'));
    const navIndicator = document.querySelector('.nav-indicator');
    const menuToggle = document.querySelector('.navbar-toggler');
    const navDrawer = document.getElementById('primary-nav');
    const themeToggle = document.getElementById('theme-toggle');
    const themeLabel = themeToggle && themeToggle.querySelector('.theme-toggle-label');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    const year = document.getElementById('year');

    // The inline head script drops .js after 1.5s when this file has not initialised yet (slow network),
    // which un-hides content for no-JS users. If we arrive late, restore the enhanced UI without hiding
    // anything the visitor may already be reading: mark reveals visible first, then keep lists expanded.
    const lateInit = !root.classList.contains('js');
    if (lateInit) {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible'));
      root.classList.add('js');
    }

    if (year) year.textContent = new Date().getFullYear();

    const reducedMotionQuery = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    const prefersReducedMotion = () => Boolean(reducedMotionQuery && reducedMotionQuery.matches);

    /* ---------- 3-mode theme manager (Dark default / Light / System) ---------- */
    const THEME_KEY = 'portfolio_theme_v1';
    const THEME_MODES = ['dark', 'light', 'system'];
    const THEME_LABELS = { light: 'Light', dark: 'Dark', system: 'System' };
    const colorSchemeQuery = window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

    const readStoredMode = () => {
      try {
        const saved = localStorage.getItem(THEME_KEY);
        if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
      } catch (err) {
        // Storage blocked or unavailable; fall back to the dark default.
      }
      return 'dark';
    };

    const writeStoredMode = (mode) => {
      try {
        localStorage.setItem(THEME_KEY, mode);
      } catch (err) {
        // Ignore storage quota or privacy-mode failures.
      }
    };

    const resolveTheme = (mode) => {
      if (mode === 'system') {
        return !colorSchemeQuery || colorSchemeQuery.matches ? 'dark' : 'light';
      }
      return mode;
    };

    let currentMode = readStoredMode();

    const applyTheme = (mode) => {
      currentMode = mode;
      const resolved = resolveTheme(mode);
      root.dataset.theme = resolved;
      root.dataset.themeMode = mode;
      root.style.colorScheme = resolved;
      if (themeMeta) {
        themeMeta.setAttribute('content', resolved === 'dark' ? '#12151a' : '#fafafa');
      }
      if (themeToggle) {
        const nextMode = THEME_MODES[(THEME_MODES.indexOf(mode) + 1) % THEME_MODES.length];
        const stateText =
          mode === 'system' ? `System (${resolved === 'dark' ? 'Dark' : 'Light'})` : THEME_LABELS[mode];
        themeToggle.setAttribute(
          'aria-label',
          `Color theme: ${stateText}. Switch to ${THEME_LABELS[nextMode]}.`
        );
        themeToggle.setAttribute('title', `Theme: ${stateText}. Click for ${THEME_LABELS[nextMode]}.`);
      }
      if (themeLabel) {
        themeLabel.textContent = THEME_LABELS[mode];
      }
    };

    applyTheme(currentMode);

    // Repaint every surface in the same frame, then cross-fade old and new where the browser supports it.
    const switchTheme = (mode) => {
      currentMode = mode;
      const commit = () => {
        root.classList.add('is-theme-switching');
        applyTheme(currentMode);
        void root.offsetWidth;
        window.requestAnimationFrame(() => root.classList.remove('is-theme-switching'));
      };
      if (typeof document.startViewTransition !== 'function' || prefersReducedMotion()) {
        commit();
        return;
      }
      const transition = document.startViewTransition(commit);
      // A second click skips the running transition; that rejection is expected.
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
    };

    if (themeToggle) {
      let themeSwitchTimer = null;
      themeToggle.addEventListener('click', () => {
        const nextMode = THEME_MODES[(THEME_MODES.indexOf(currentMode) + 1) % THEME_MODES.length];
        writeStoredMode(nextMode);
        switchTheme(nextMode);
        if (!prefersReducedMotion()) {
          themeToggle.classList.remove('is-switching');
          void themeToggle.offsetWidth;
          themeToggle.classList.add('is-switching');
          if (themeSwitchTimer) clearTimeout(themeSwitchTimer);
          themeSwitchTimer = setTimeout(() => themeToggle.classList.remove('is-switching'), 220);
        }
      });
    }

    // The cross-fade overlay covers the page, so a press or release during it lands on the root element
    // and the button gets no click. Activate it on release when either half of the press was covered.
    if (themeToggle) {
      let pressTarget = null;
      const overToggle = (event) => {
        const box = themeToggle.getBoundingClientRect();
        return (
          event.button === 0 &&
          event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
        );
      };
      document.addEventListener('pointerdown', (event) => {
        pressTarget = overToggle(event) ? event.target : null;
      });
      document.addEventListener('pointerup', (event) => {
        const covered = pressTarget && (pressTarget === root || event.target === root);
        pressTarget = null;
        if (covered && overToggle(event)) themeToggle.click();
      });
    }

    if (colorSchemeQuery) {
      const handleSystemThemeChange = () => {
        if (currentMode === 'system') applyTheme('system');
      };
      if (typeof colorSchemeQuery.addEventListener === 'function') {
        colorSchemeQuery.addEventListener('change', handleSystemThemeChange);
      } else if (typeof colorSchemeQuery.addListener === 'function') {
        colorSchemeQuery.addListener(handleSystemThemeChange);
      }
    }

    /* ---------- Active section + scroll progress hairline ---------- */
    let activeLinkId = '';

    // Slides the tinted marker behind the active desktop nav link and matches its width.
    const positionNavIndicator = () => {
      if (!navIndicator) return;
      const activeLink = navLinks.find((link) => link.classList.contains('active'));
      const parent = navIndicator.offsetParent;
      if (!activeLink || !parent || window.innerWidth <= 991) return;
      const parentRect = parent.getBoundingClientRect();
      const linkRect = activeLink.getBoundingClientRect();
      navIndicator.style.transform = `translateX(${(linkRect.left - parentRect.left).toFixed(1)}px)`;
      navIndicator.style.width = `${linkRect.width.toFixed(1)}px`;
      if (!navIndicator.classList.contains('is-ready')) {
        window.requestAnimationFrame(() => navIndicator.classList.add('is-ready'));
      }
    };

    const setActiveLink = (id) => {
      if (id === activeLinkId) return;
      activeLinkId = id;
      navLinks.forEach((link) => {
        const isActive = link.getAttribute('href') === `#${id}`;
        link.classList.toggle('active', isActive);
        if (isActive) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
      positionNavIndicator();
    };

    const sections = navLinks
      .map((link) => document.querySelector(link.getAttribute('href')))
      .filter(Boolean);

    let sectionOffsets = [];
    let viewportHeight = 0;
    let viewportWidth = 0;
    let docHeight = 1;
    let maxScroll = 1;
    let markerOffset = 0;
    let measureFrame = 0;

    const measureLayout = (force = false) => {
      const nextHeight = window.innerHeight;
      const nextWidth = window.innerWidth;
      const nextDocHeight = root.scrollHeight;
      if (!force && nextWidth === viewportWidth && nextHeight === viewportHeight && nextDocHeight === docHeight) {
        return;
      }
      viewportHeight = nextHeight;
      viewportWidth = nextWidth;
      docHeight = nextDocHeight;
      maxScroll = Math.max(1, docHeight - viewportHeight);
      markerOffset = viewportHeight * 0.38;
      sectionOffsets = sections.map((section) => ({
        id: section.id,
        top: section.offsetTop,
      }));
      positionNavIndicator();
    };

    const scheduleMeasureLayout = (force = false) => {
      if (force) {
        if (measureFrame) {
          window.cancelAnimationFrame(measureFrame);
          measureFrame = 0;
        }
        measureLayout(true);
        return;
      }
      if (!measureFrame) {
        measureFrame = window.requestAnimationFrame(() => {
          measureFrame = 0;
          measureLayout(false);
          updateScrollState();
        });
      }
    };

    let scrollFrame = 0;
    const updateScrollState = () => {
      scrollFrame = 0;
      const scrollTop = window.scrollY;
      const liveViewport = window.innerHeight || viewportHeight;
      const liveDoc = root.scrollHeight || docHeight;
      const liveMaxScroll = Math.max(1, liveDoc - liveViewport);
      const progress = Math.min(1, Math.max(0, scrollTop / liveMaxScroll));
      const marker = scrollTop + liveViewport * 0.38;
      const isAtBottom = scrollTop + liveViewport >= liveDoc - 24;
      let activeId = sectionOffsets[0] ? sectionOffsets[0].id : '';
      if (isAtBottom && sectionOffsets.length) {
        activeId = sectionOffsets[sectionOffsets.length - 1].id;
      } else {
        for (let i = 0; i < sectionOffsets.length; i++) {
          if (sectionOffsets[i].top <= marker) activeId = sectionOffsets[i].id;
        }
      }

      if (activeId) setActiveLink(activeId);
      if (header) header.classList.toggle('scrolled', scrollTop > 10);
      if (progressBar) progressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
    };

    const scheduleScrollState = () => {
      if (!scrollFrame) scrollFrame = window.requestAnimationFrame(updateScrollState);
    };

    window.requestAnimationFrame(() => {
      measureLayout(true);
      updateScrollState();
    });
    window.addEventListener('load', () => {
      scheduleMeasureLayout(false);
    }, { once: true });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        scheduleMeasureLayout(false);
      });
    }
    // Web fonts and breakpoints change the width of the links without changing the page height.
    if (navIndicator && 'ResizeObserver' in window) {
      const navWidthObserver = new ResizeObserver(() => positionNavIndicator());
      navLinks.forEach((link) => navWidthObserver.observe(link));
    }
    document.querySelectorAll('.timeline-details').forEach((details) => {
      details.addEventListener('toggle', () => {
        scheduleMeasureLayout(true);
        scheduleScrollState();
      });
    });
    window.addEventListener('scroll', scheduleScrollState, { passive: true });
    window.addEventListener(
      'resize',
      () => {
        scheduleMeasureLayout(false);
      },
      { passive: true }
    );

    /* ---------- Scroll reveals (staggered among sibling reveal elements) ---------- */
    const revealEls = Array.from(document.querySelectorAll('.reveal'));
    revealEls.forEach((el) => {
      if (!el.parentElement) return;
      const siblings = Array.from(el.parentElement.children).filter((child) => child.classList.contains('reveal'));
      const index = siblings.indexOf(el);
      if (index > 0) el.style.setProperty('--reveal-delay', `${Math.min(index, 4) * 55}ms`);
    });

    const revealAllImmediately = () => {
      revealEls.forEach((el) => el.classList.add('is-visible'));
    };

    let revealObserver = null;
    const revealVisibleAndAbove = () => {
      const vh = window.innerHeight || root.clientHeight;
      revealEls.forEach((el) => {
        if (el.classList.contains('is-visible')) return;
        const rect = el.getBoundingClientRect();
        if (rect.height > 0 && rect.top < vh * 0.96) {
          el.classList.add('is-visible');
          if (revealObserver) revealObserver.unobserve(el);
        }
      });
    };

    if ('IntersectionObserver' in window && !prefersReducedMotion()) {
      revealObserver = new IntersectionObserver(
        (entries, observer) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting || (entry.boundingClientRect.height > 0 && entry.boundingClientRect.top < 0)) {
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: '0px 0px -48px 0px' }
      );
      revealEls.forEach((el) => revealObserver.observe(el));
      window.addEventListener('load', () => window.requestAnimationFrame(revealVisibleAndAbove), { once: true });
      window.addEventListener('hashchange', () => window.requestAnimationFrame(revealVisibleAndAbove));
    } else {
      revealAllImmediately();
    }
    root.classList.add('reveal-ready');

    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', () => {
        if (prefersReducedMotion()) revealAllImmediately();
      });
    }

    /* ---------- Native mobile navigation drawer ---------- */
    const navBackdrop = document.getElementById('nav-backdrop');
    const pageRegions = Array.from(document.querySelectorAll('.skip-link, main, .site-footer'));

    const setMenuOpen = (open) => {
      if (!menuToggle || !navDrawer) return;
      navDrawer.classList.toggle('is-open', open);
      menuToggle.classList.toggle('is-open', open);
      menuToggle.setAttribute('aria-expanded', String(open));
      if (navBackdrop) navBackdrop.classList.toggle('is-open', open);
      // Keep keyboard and screen-reader focus inside the header while the page behind it is dimmed.
      pageRegions.forEach((region) => {
        region.inert = open;
      });
    };

    if (menuToggle && navDrawer) {
      menuToggle.addEventListener('click', () => {
        setMenuOpen(!navDrawer.classList.contains('is-open'));
      });

      if (navBackdrop) {
        navBackdrop.addEventListener('click', () => setMenuOpen(false));
      }

      navLinks.forEach((link) => {
        link.addEventListener('click', () => setMenuOpen(false));
      });

      document.querySelectorAll('.nav-drawer [data-dialog-open]').forEach((trigger) => {
        trigger.addEventListener('click', (event) => {
          // Ctrl/Cmd/Shift-clicking the résumé link opens the PDF elsewhere; keep the drawer as it was.
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          setMenuOpen(false);
        });
      });

      document.addEventListener('click', (event) => {
        if (!navDrawer.classList.contains('is-open')) return;
        if (!event.target.closest('.site-nav')) setMenuOpen(false);
      });

      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && navDrawer.classList.contains('is-open')) {
          setMenuOpen(false);
          menuToggle.focus();
        }
      });

      window.addEventListener(
        'resize',
        () => {
          if (window.innerWidth > 991 && navDrawer.classList.contains('is-open')) {
            setMenuOpen(false);
          }
        },
        { passive: true }
      );
    }

    /* ---------- Native <dialog> modal & lightbox manager ---------- */
    const dialogTriggers = new WeakMap();
    const closingTimers = new WeakMap();
    const swapTimers = new WeakMap();
    const filterTimers = new WeakMap();

    // direction: 1 = next slide enters from the right, -1 = previous slide enters from the left.
    const animateMediaSwap = (imgEl, direction = 0) => {
      if (!imgEl || prefersReducedMotion()) return;
      const prevTimer = swapTimers.get(imgEl);
      if (prevTimer) clearTimeout(prevTimer);
      imgEl.classList.remove('is-swapping');
      imgEl.style.setProperty('--swap-x', `${direction * 18}px`);
      void imgEl.offsetWidth;
      imgEl.classList.add('is-swapping');
      swapTimers.set(
        imgEl,
        setTimeout(() => {
          imgEl.classList.remove('is-swapping');
          swapTimers.delete(imgEl);
        }, 240)
      );
    };

    const animateFilteredCards = (cards) => {
      if (!cards.length || prefersReducedMotion()) return;
      cards.forEach((card, idx) => {
        const prevTimer = filterTimers.get(card);
        if (prevTimer) clearTimeout(prevTimer);
        card.classList.remove('is-filtering-in');
        card.style.setProperty('--filter-delay', `${Math.min(idx, 5) * 35}ms`);
      });
      void cards[0].offsetWidth;
      cards.forEach((card) => {
        card.classList.add('is-filtering-in');
        filterTimers.set(
          card,
          setTimeout(() => {
            card.classList.remove('is-filtering-in');
            card.style.removeProperty('--filter-delay');
            filterTimers.delete(card);
          }, 480)
        );
      });
    };

    // Collapsing a list removes height above its toggle; scroll by the same amount so the toggle stays put.
    const keepInPlace = (el, update) => {
      const before = el.getBoundingClientRect().top;
      update();
      const shift = el.getBoundingClientRect().top - before;
      if (Math.abs(shift) > 1) window.scrollBy({ top: shift, behavior: 'instant' });
    };

    const hydrateLazyMedia = (dialog) => {
      dialog.querySelectorAll('source[data-srcset]').forEach((srcEl) => {
        if (dialog.id === 'resumeModal') return;
        if (!srcEl.getAttribute('srcset')) {
          srcEl.setAttribute('srcset', srcEl.dataset.srcset);
        }
      });
      dialog.querySelectorAll('img[data-src]').forEach((imgEl) => {
        if (dialog.id === 'resumeModal' || imgEl.dataset.loaded) return;
        imgEl.src = imgEl.dataset.src;
        imgEl.dataset.loaded = 'true';
      });
    };

    /* ---------- Résumé preview loading & error state machine ---------- */
    const PLACEHOLDER_GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
    const RESUME_TIMEOUT_MS = 12000;
    const resumeModal = document.getElementById('resumeModal');
    const resumeStage = document.getElementById('resume-preview-stage');
    const resumeImg = document.getElementById('resume-preview-img');
    const resumeSource = resumeStage && resumeStage.querySelector('source[data-srcset]');
    const resumeRetryBtn = document.getElementById('resume-retry-btn');
    let resumeLoadAttempt = 0;
    let resumeTimeoutId = 0;

    const clearResumeTimeout = () => {
      if (resumeTimeoutId) {
        clearTimeout(resumeTimeoutId);
        resumeTimeoutId = 0;
      }
    };

    const setResumeState = (state) => {
      if (!resumeStage) return;
      resumeStage.dataset.resumeState = state;
      resumeStage.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
    };

    const startResumePreviewLoad = ({ isRetry = false } = {}) => {
      if (!resumeStage || !resumeImg) return;
      const attemptId = ++resumeLoadAttempt;
      clearResumeTimeout();

      const targetSrc = resumeImg.dataset.src || '';
      const targetSrcset = resumeSource ? resumeSource.dataset.srcset || '' : '';
      const alreadyLoaded =
        resumeImg.dataset.resumeHydrated === 'true' &&
        resumeImg.complete &&
        resumeImg.naturalWidth > 1;

      if (!isRetry && alreadyLoaded) {
        setResumeState('loaded');
        return;
      }

      const previousFailed =
        resumeStage.dataset.resumeState === 'error' ||
        (resumeImg.dataset.resumeHydrated === 'true' && resumeImg.complete && resumeImg.naturalWidth <= 1);

      setResumeState('loading');
      if (isRetry && document.activeElement === resumeRetryBtn) {
        resumeStage.focus({ preventScroll: true });
      }
      resumeTimeoutId = setTimeout(() => {
        resumeTimeoutId = 0;
        if (attemptId !== resumeLoadAttempt || resumeStage.dataset.resumeState !== 'loading') return;
        setResumeState('error');
      }, RESUME_TIMEOUT_MS);

      const assignTargets = () => {
        if (attemptId !== resumeLoadAttempt) return;
        resumeImg.dataset.resumeHydrated = 'true';
        if (resumeSource && targetSrcset && resumeSource.getAttribute('srcset') !== targetSrcset) {
          resumeSource.setAttribute('srcset', targetSrcset);
        }
        if (targetSrc && resumeImg.getAttribute('src') !== targetSrc) {
          resumeImg.src = targetSrc;
        }
        if (resumeImg.complete && resumeImg.naturalWidth > 1) {
          clearResumeTimeout();
          setResumeState('loaded');
        }
      };

      if (isRetry || previousFailed) {
        resumeImg.dataset.resumeHydrated = 'false';
        if (resumeSource) resumeSource.removeAttribute('srcset');
        resumeImg.src = PLACEHOLDER_GIF;
        window.requestAnimationFrame(() => {
          if (attemptId !== resumeLoadAttempt) return;
          if (resumeSource && targetSrcset) resumeSource.setAttribute('srcset', targetSrcset);
          resumeImg.dataset.resumeHydrated = 'true';
          if (targetSrc) resumeImg.src = targetSrc;
          if (resumeImg.complete && resumeImg.naturalWidth > 1) {
            clearResumeTimeout();
            setResumeState('loaded');
          }
        });
      } else {
        assignTargets();
      }
    };

    if (resumeImg && resumeStage) {
      resumeImg.addEventListener('load', () => {
        if (resumeImg.dataset.resumeHydrated !== 'true' || resumeImg.naturalWidth <= 1) return;
        clearResumeTimeout();
        setResumeState('loaded');
      });
      resumeImg.addEventListener('error', () => {
        if (resumeImg.dataset.resumeHydrated !== 'true') return;
        clearResumeTimeout();
        setResumeState('error');
      });
    }

    if (resumeRetryBtn) {
      resumeRetryBtn.addEventListener('click', () => startResumePreviewLoad({ isRetry: true }));
    }

    const finishClose = (dialog) => {
      dialog.classList.remove('is-closing');
      if (dialog.open) dialog.close();
      if (dialog === resumeModal) {
        clearResumeTimeout();
        if (resumeStage && resumeStage.dataset.resumeState === 'loading') {
          resumeLoadAttempt += 1;
        }
      }
      if (dialog.id === 'certificate-lightbox') {
        const lbImg = document.getElementById('certificate-lightbox-image');
        const lbTitle = document.getElementById('certificate-lightbox-title');
        if (lbImg) {
          lbImg.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=';
          lbImg.alt = '';
        }
        if (lbTitle) lbTitle.textContent = 'Certificate preview';
      }
      if (!document.querySelector('dialog[open]')) {
        // Releasing the scroll lock can briefly shorten the page and clamp the position near its end.
        const lockedY = window.scrollY;
        document.body.classList.remove('is-dialog-open');
        if (window.scrollY !== lockedY) window.scrollTo({ top: lockedY, behavior: 'instant' });
      }
      let trigger = dialogTriggers.get(dialog);
      // A dialog opened from the mobile drawer closes that drawer, so return focus to its toggle instead.
      if (trigger && menuToggle && navDrawer && navDrawer.contains(trigger) && window.innerWidth <= 991) {
        trigger = menuToggle;
      }
      if (trigger && typeof trigger.focus === 'function') {
        trigger.focus();
      }
      dialogTriggers.delete(dialog);
    };

    const closeDialog = (dialog) => {
      if (!dialog || !dialog.open) return;
      const existingTimer = closingTimers.get(dialog);
      if (existingTimer) {
        clearTimeout(existingTimer);
        closingTimers.delete(dialog);
      }

      if (prefersReducedMotion()) {
        finishClose(dialog);
        return;
      }

      dialog.classList.add('is-closing');
      const timer = setTimeout(() => {
        closingTimers.delete(dialog);
        finishClose(dialog);
      }, 210);
      closingTimers.set(dialog, timer);
    };

    /* ---------- Project modal screenshot galleries ---------- */
    const galleryStates = new WeakMap();

    const showGallerySlide = (galleryEl, nextIndex, shouldAnimate) => {
      const state = galleryStates.get(galleryEl);
      if (!state || !state.slides.length) return;
      const total = state.slides.length;
      const index = ((nextIndex % total) + total) % total;
      const slide = state.slides[index];
      const changed = state.index !== index;
      const direction = nextIndex > state.index ? 1 : -1;
      state.index = index;

      if (state.imgEl) {
        if (shouldAnimate && changed) animateMediaSwap(state.imgEl, direction);
        state.imgEl.src = slide.src;
        state.imgEl.alt = slide.alt || '';
        if (slide.width) state.imgEl.setAttribute('width', String(slide.width));
        if (slide.height) state.imgEl.setAttribute('height', String(slide.height));
        state.imgEl.classList.toggle('media-light-surface', Boolean(slide.light));
      }
      if (state.stageEl) {
        state.stageEl.classList.toggle('is-portrait', Boolean(slide.portrait));
      }
      if (state.captionEl) {
        state.captionEl.textContent = slide.caption || '';
      }
      if (state.counterEl) {
        state.counterEl.textContent = `${index + 1} / ${total}`;
      }
      state.thumbButtons.forEach((btn, idx) => {
        const isCurrent = idx === index;
        btn.setAttribute('aria-pressed', String(isCurrent));
        if (isCurrent && state.thumbsEl && !state.thumbsEl.hidden) {
          const targetLeft = btn.offsetLeft - (state.thumbsEl.clientWidth - btn.clientWidth) / 2;
          state.thumbsEl.scrollTo({
            left: Math.max(0, targetLeft),
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
          });
        }
      });
    };

    const ensureGalleryInitialized = (galleryEl) => {
      let state = galleryStates.get(galleryEl);
      if (!state) {
        let slides = [];
        try {
          slides = JSON.parse(galleryEl.dataset.gallery || '[]');
        } catch (err) {
          slides = [];
        }
        if (!Array.isArray(slides) || !slides.length) return null;

        const stageEl = galleryEl.querySelector('.dialog-gallery-stage');
        const imgEl = galleryEl.querySelector('.dialog-gallery-img');
        const prevBtn = galleryEl.querySelector('.gallery-prev');
        const nextBtn = galleryEl.querySelector('.gallery-next');
        const captionEl = galleryEl.querySelector('.gallery-caption');
        const counterEl = galleryEl.querySelector('.gallery-counter');
        const thumbsEl = galleryEl.querySelector('.gallery-thumbs');
        const isSingle = slides.length <= 1;

        if (prevBtn) prevBtn.hidden = isSingle;
        if (nextBtn) nextBtn.hidden = isSingle;
        if (counterEl) counterEl.hidden = isSingle;

        const thumbButtons = [];
        if (thumbsEl) {
          thumbsEl.hidden = isSingle;
          if (!isSingle && !thumbsEl.childElementCount) {
            slides.forEach((slide, idx) => {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = slide.portrait ? 'gallery-thumb is-portrait-thumb' : 'gallery-thumb';
              btn.setAttribute('aria-label', `Show screenshot ${idx + 1}: ${slide.thumbLabel || slide.alt || 'View'}`);
              btn.setAttribute('aria-pressed', String(idx === 0));

              const thumbImg = document.createElement('img');
              thumbImg.src = slide.src;
              thumbImg.alt = '';
              thumbImg.width = slide.width || 1440;
              thumbImg.height = slide.height || 900;
              thumbImg.loading = 'lazy';
              thumbImg.decoding = 'async';
              if (slide.light) thumbImg.className = 'media-light-surface';

              const labelSpan = document.createElement('span');
              labelSpan.textContent = slide.thumbLabel || `Slide ${idx + 1}`;

              btn.appendChild(thumbImg);
              btn.appendChild(labelSpan);
              btn.addEventListener('click', () => {
                showGallerySlide(galleryEl, idx, true);
              });
              thumbsEl.appendChild(btn);
              thumbButtons.push(btn);
            });
          }
        }

        state = {
          slides,
          index: 0,
          stageEl,
          imgEl,
          prevBtn,
          nextBtn,
          captionEl,
          counterEl,
          thumbsEl,
          thumbButtons,
        };
        galleryStates.set(galleryEl, state);

        if (prevBtn && !isSingle) {
          prevBtn.addEventListener('click', () => showGallerySlide(galleryEl, state.index - 1, true));
        }
        if (nextBtn && !isSingle) {
          nextBtn.addEventListener('click', () => showGallerySlide(galleryEl, state.index + 1, true));
        }
      }
      showGallerySlide(galleryEl, 0, false);
      return state;
    };

    /* ---------- ChapterWhen tabs, architecture nodes & reader themes ---------- */
    const cwModal = document.getElementById('modal-chapterwhen');
    if (cwModal) {
      const tabButtons = Array.from(cwModal.querySelectorAll('.modal-tab[role="tab"]'));
      const activateTab = (targetTab, shouldFocus) => {
        const panelId = targetTab.getAttribute('aria-controls');
        tabButtons.forEach((btn) => {
          const active = btn === targetTab;
          btn.setAttribute('aria-selected', String(active));
          btn.setAttribute('tabindex', active ? '0' : '-1');
        });
        cwModal.querySelectorAll('.modal-tab-panel[role="tabpanel"]').forEach((panel) => {
          panel.hidden = panel.id !== panelId;
        });
        if (shouldFocus) targetTab.focus();
      };

      tabButtons.forEach((tabBtn, idx) => {
        tabBtn.addEventListener('click', () => activateTab(tabBtn, false));
        tabBtn.addEventListener('keydown', (event) => {
          let nextIdx = -1;
          if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabButtons.length;
          else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabButtons.length) % tabButtons.length;
          else if (event.key === 'Home') nextIdx = 0;
          else if (event.key === 'End') nextIdx = tabButtons.length - 1;
          if (nextIdx >= 0) {
            event.preventDefault();
            activateTab(tabButtons[nextIdx], true);
          }
        });
      });

      const ARCH_SPECS = {
        web: {
          title: 'Next.js + React (Cloudflare Workers)',
          desc: 'App Router frontend deployed via @opennextjs/cloudflare with Tailwind CSS, offline service-worker chapter caching, IndexedDB draft recovery, Bookcloth/Folio/Classic designs, and shared TypeScript domain contracts.',
        },
        api: {
          title: 'Modular NestJS REST API (Render)',
          desc: 'Modular TypeScript backend monolith with Argon2id hashing, HttpOnly JWT sessions (optional Clerk & Turnstile), Origin/CSRF verification, strict DTO validation, server-side HTML sanitization, Web Push, and throttling.',
        },
        db: {
          title: 'PostgreSQL + Prisma (Neon)',
          desc: 'Relational persistence accessed via Prisma (@prisma/adapter-pg) enforcing 3-tier server-side spoiler gates, versioned chapters, reading progress, bookmarks, and 3-level threaded comments.',
        },
        lore: {
          title: 'Tiptap Studio + @xyflow/react Universe',
          desc: 'Author Studio supporting Tiptap rich-text drafting, IndexedDB offline draft recovery, scheduled publishing, primary DOCX/PDF import alongside feature-flagged EPUB/HTML/archive parity & export, TTS, and @xyflow/react lore maps.',
        },
      };

      const archNodes = Array.from(cwModal.querySelectorAll('[data-arch-node]'));
      const archTitle = document.getElementById('cw-arch-title');
      const archDesc = document.getElementById('cw-arch-desc');

      archNodes.forEach((nodeBtn) => {
        nodeBtn.addEventListener('click', () => {
          const spec = ARCH_SPECS[nodeBtn.dataset.archNode];
          if (!spec) return;
          archNodes.forEach((btn) => btn.setAttribute('aria-pressed', String(btn === nodeBtn)));
          if (archTitle) archTitle.textContent = spec.title;
          if (archDesc) archDesc.textContent = spec.desc;
          animateMediaSwap(archTitle && archTitle.closest('.arch-spec-box'));
        });
      });

      const readerSwatches = Array.from(cwModal.querySelectorAll('[data-theme-choice]'));
      const readerExcerpt = document.getElementById('cw-reader-excerpt');
      readerSwatches.forEach((swatch) => {
        swatch.addEventListener('click', () => {
          const choice = swatch.dataset.themeChoice || 'paper';
          readerSwatches.forEach((btn) => btn.setAttribute('aria-pressed', String(btn === swatch)));
          if (readerExcerpt) readerExcerpt.dataset.readerTheme = choice;
        });
      });
    }

    const openDialog = (dialog, trigger) => {
      if (!dialog) return;
      const pendingTimer = closingTimers.get(dialog);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        closingTimers.delete(dialog);
      }
      dialog.classList.remove('is-closing');
      hydrateLazyMedia(dialog);
      if (dialog === resumeModal) {
        startResumePreviewLoad({ isRetry: false });
      }
      dialog.querySelectorAll('.dialog-gallery[data-gallery]').forEach((galleryEl) => {
        ensureGalleryInitialized(galleryEl);
      });
      if (trigger) dialogTriggers.set(dialog, trigger);
      if (!document.body.classList.contains('is-dialog-open')) {
        root.style.setProperty('--scrollbar-comp', `${Math.max(0, window.innerWidth - root.clientWidth)}px`);
      }
      document.body.classList.add('is-dialog-open');
      if (!dialog.open) dialog.showModal();
    };

    document.querySelectorAll('[data-dialog-open]').forEach((trigger) => {
      const targetId = trigger.getAttribute('data-dialog-open');
      const dialog = targetId && document.getElementById(targetId);
      if (!dialog) return;
      // Native links (e.g. the résumé PDF) keep working without this script; once enhanced they open the
      // preview dialog, while modified clicks (new tab/window, download) keep their native behaviour.
      if (trigger.tagName === 'A') trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.addEventListener('click', (event) => {
        if (trigger.tagName === 'A' && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
          return;
        }
        event.preventDefault();
        openDialog(dialog, trigger);
      });
    });

    document.querySelectorAll('dialog.app-dialog').forEach((dialog) => {
      dialog.querySelectorAll('[data-dialog-close]').forEach((btn) => {
        btn.addEventListener('click', () => closeDialog(dialog));
      });

      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
      });

      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        closeDialog(dialog);
      });
    });

    /* ---------- Certificate filters, mobile disclosure & lightbox carousel ---------- */
    const certGrid = document.getElementById('certificate-grid');
    const certCards = certGrid ? Array.from(certGrid.querySelectorAll('.certificate-card')) : [];
    const certFilterBtns = Array.from(document.querySelectorAll('.cert-filters [data-cert-filter]'));
    const certFilterStatus = document.getElementById('cert-filter-status');
    const certsToggle = document.getElementById('certs-toggle');
    const certsToggleLabel = certsToggle && certsToggle.querySelector('span');
    const mobileCertQuery = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
    const skillKeyChips = Array.from(document.querySelectorAll('.skill-chip[data-skill-key]'));
    const skillCertChips = Array.from(document.querySelectorAll('.skill-chip[data-skill-scroll][data-cert-filter]'));

    skillKeyChips.forEach((chip) => chip.setAttribute('aria-pressed', 'false'));
    skillCertChips.forEach((chip) => chip.setAttribute('aria-pressed', 'false'));

    // Show how much evidence sits behind each chip, counted from the project and certificate cards themselves.
    const labelChipCount = (chip, count, noun) => {
      if (!count) return;
      const name = chip.textContent.trim();
      chip.dataset.chipName = name;
      const badge = document.createElement('span');
      badge.className = 'skill-chip-count';
      badge.textContent = ` ${count}`;
      const hint = document.createElement('span');
      hint.className = 'sr-only';
      hint.textContent = ` matching ${noun}${count === 1 ? '' : 's'}`;
      // The accessible name now comes from the content, so it always matches what is on screen.
      chip.append(badge, hint);
      chip.removeAttribute('aria-label');
    };
    const countTokens = (selector, attribute, token) =>
      Array.from(document.querySelectorAll(selector)).filter((el) =>
        (el.dataset[attribute] || '').toLowerCase().split(/\s+/).includes(token)
      ).length;
    skillKeyChips.forEach((chip) => {
      labelChipCount(chip, countTokens('.project-card', 'skills', chip.dataset.skillKey.toLowerCase()), 'project');
    });
    skillCertChips.forEach((chip) => {
      labelChipCount(chip, countTokens('.certificate-card', 'certCategory', chip.dataset.certFilter.toLowerCase()), 'certificate');
    });

    let activeCertFilter = 'all';
    let certExpanded = lateInit;

    const isMobileCertViewport = () =>
      Boolean(mobileCertQuery ? mobileCertQuery.matches : window.innerWidth <= 767);

    const renderCertificates = ({ animate = false } = {}) => {
      if (!certGrid || !certCards.length) return;
      const key = activeCertFilter;
      const isFiltered = key !== 'all';
      const isMobile = isMobileCertViewport();
      const matchedCards = [];

      if (isFiltered) {
        const certToolbar = document.querySelector('.cert-toolbar.reveal');
        if (certToolbar) certToolbar.classList.add('is-visible');
      }

      certCards.forEach((card, idx) => {
        const cats = (card.dataset.certCategory || '').toLowerCase().split(/\s+/).filter(Boolean);
        const matches = !isFiltered || cats.includes(key);
        card.hidden = !matches;
        if (matches) {
          matchedCards.push(card);
          if (isFiltered || certExpanded || !isMobile || idx < 4) {
            card.classList.add('is-visible');
          }
        }
      });

      certGrid.classList.toggle('is-filtered', isFiltered);
      certGrid.classList.toggle('is-expanded', !isFiltered && certExpanded);

      if (animate) {
        const visibleMatched = isFiltered || certExpanded || !isMobile ? matchedCards : matchedCards.slice(0, 4);
        animateFilteredCards(visibleMatched);
      }

      if (certsToggle) {
        certsToggle.setAttribute('aria-expanded', String(certExpanded));
        if (certsToggleLabel) {
          certsToggleLabel.textContent = certExpanded
            ? 'Show fewer certifications'
            : `Show all ${certCards.length} certifications`;
        }
        if (certsToggle.parentElement) {
          certsToggle.parentElement.hidden = isFiltered || certCards.length <= 4;
        }
      }

      certFilterBtns.forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.certFilter === key));
      });
      skillCertChips.forEach((chip) => {
        chip.setAttribute('aria-pressed', String((chip.dataset.certFilter || '').toLowerCase() === key));
      });

      if (certFilterStatus) {
        const visibleCount = isFiltered
          ? matchedCards.length
          : !isMobile || certExpanded
            ? certCards.length
            : Math.min(4, certCards.length);
        certFilterStatus.textContent = `Showing ${visibleCount} of ${certCards.length} certifications`;
      }

      scheduleMeasureLayout(true);
      scheduleScrollState();
    };

    const applyCertFilter = (filterKey) => {
      activeCertFilter = (filterKey || 'all').toLowerCase();
      renderCertificates({ animate: true });
    };

    if (certsToggle && certGrid) {
      certsToggle.addEventListener('click', () => {
        certExpanded = !certExpanded;
        const render = () => renderCertificates({ animate: false });
        if (certExpanded) render();
        else keepInPlace(certsToggle, render);
      });
    }

    if (mobileCertQuery) {
      const handleCertViewportChange = () => renderCertificates({ animate: false });
      if (typeof mobileCertQuery.addEventListener === 'function') {
        mobileCertQuery.addEventListener('change', handleCertViewportChange);
      } else if (typeof mobileCertQuery.addListener === 'function') {
        mobileCertQuery.addListener(handleCertViewportChange);
      }
    }

    certFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => applyCertFilter(btn.dataset.certFilter || 'all'));
    });

    renderCertificates({ animate: false });

    const lightbox = document.getElementById('certificate-lightbox');
    const lightboxImage = document.getElementById('certificate-lightbox-image');
    const lightboxTitle = document.getElementById('certificate-lightbox-title');
    const lightboxCounter = document.getElementById('certificate-lightbox-counter');
    const lightboxPrev = document.getElementById('cert-lb-prev');
    const lightboxNext = document.getElementById('cert-lb-next');
    const lightboxVerify = document.getElementById('cert-lb-verify');
    const lightboxStatus = document.getElementById('cert-lb-status');

    let activeCertButtons = [];
    let activeCertIndex = 0;

    const showCertificateSlide = (nextIndex, shouldAnimate) => {
      if (!activeCertButtons.length || !lightboxImage || !lightboxTitle) return;
      const total = activeCertButtons.length;
      const prevIndex = activeCertIndex;
      activeCertIndex = ((nextIndex % total) + total) % total;
      const btn = activeCertButtons[activeCertIndex];
      const title = btn.dataset.certificateTitle || 'Certificate preview';
      const verifyUrl = btn.dataset.verifyUrl || '';
      const image = btn.querySelector('img');
      if (!image) return;

      if (shouldAnimate && prevIndex !== activeCertIndex) {
        animateMediaSwap(lightboxImage, nextIndex > prevIndex ? 1 : -1);
      }
      lightboxImage.src = image.currentSrc || image.src;
      lightboxImage.alt = `Larger view of ${title}`;
      lightboxImage.classList.toggle('media-light-surface', image.classList.contains('media-light-surface'));
      const natW = image.getAttribute('width');
      const natH = image.getAttribute('height');
      if (natW && natH) {
        lightboxImage.setAttribute('width', natW);
        lightboxImage.setAttribute('height', natH);
      }
      lightboxTitle.textContent = title;

      const isSingle = total <= 1;
      if (lightboxPrev) lightboxPrev.hidden = isSingle;
      if (lightboxNext) lightboxNext.hidden = isSingle;
      if (lightboxCounter) {
        lightboxCounter.hidden = isSingle;
        lightboxCounter.textContent = `${activeCertIndex + 1} / ${total}`;
      }
      if (lightboxVerify) {
        if (verifyUrl) {
          lightboxVerify.href = verifyUrl;
          lightboxVerify.hidden = false;
        } else {
          lightboxVerify.hidden = true;
          lightboxVerify.removeAttribute('href');
        }
      }
      if (lightboxStatus) {
        lightboxStatus.hidden = Boolean(verifyUrl);
      }
    };

    if (lightbox && lightboxImage && lightboxTitle) {
      document.querySelectorAll('.certificate-image').forEach((button) => {
        button.addEventListener('click', () => {
          activeCertButtons = Array.from(document.querySelectorAll('.certificate-image')).filter((item) => {
            const card = item.closest('.certificate-card');
            return !card || (!card.hidden && window.getComputedStyle(card).display !== 'none');
          });
          const idx = activeCertButtons.indexOf(button);
          activeCertIndex = idx >= 0 ? idx : 0;
          showCertificateSlide(activeCertIndex, false);
          openDialog(lightbox, button);
        });
      });

      if (lightboxPrev) {
        lightboxPrev.addEventListener('click', () => showCertificateSlide(activeCertIndex - 1, true));
      }
      if (lightboxNext) {
        lightboxNext.addEventListener('click', () => showCertificateSlide(activeCertIndex + 1, true));
      }
    }

    document.addEventListener('keydown', (event) => {
      const openDialogEl = document.querySelector('dialog.app-dialog[open]');
      if (!openDialogEl) return;
      if (event.target && event.target.closest('input, textarea, select')) return;
      if (event.target && event.target.closest('.modal-tabs')) return;

      if (openDialogEl === lightbox) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          showCertificateSlide(activeCertIndex - 1, true);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          showCertificateSlide(activeCertIndex + 1, true);
        } else if (event.key === 'Home') {
          event.preventDefault();
          showCertificateSlide(0, true);
        } else if (event.key === 'End' && activeCertButtons.length) {
          event.preventDefault();
          showCertificateSlide(activeCertButtons.length - 1, true);
        }
        return;
      }

      const activePanel = openDialogEl.querySelector('.modal-tab-panel:not([hidden])');
      const galleryEl = activePanel
        ? activePanel.querySelector('.dialog-gallery[data-gallery]')
        : openDialogEl.querySelector('.dialog-gallery[data-gallery]');
      if (!galleryEl) return;
      const state = galleryStates.get(galleryEl);
      if (!state || state.slides.length <= 1) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        showGallerySlide(galleryEl, state.index - 1, true);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        showGallerySlide(galleryEl, state.index + 1, true);
      } else if (event.key === 'Home') {
        event.preventDefault();
        showGallerySlide(galleryEl, 0, true);
      } else if (event.key === 'End') {
        event.preventDefault();
        showGallerySlide(galleryEl, state.slides.length - 1, true);
      }
    });

    /* ---------- Projects progressive disclosure, filters, Matrix view & skill cross-links ---------- */
    const projectsToggle = document.getElementById('projects-toggle');
    const projectGrid = document.getElementById('project-grid');
    const projectMatrixWrap = document.getElementById('project-matrix-wrap');
    const projectEmptyState = document.getElementById('project-empty-state');
    const projectEmptyClear = document.getElementById('project-empty-clear');
    const projectCards = projectGrid ? Array.from(projectGrid.querySelectorAll('.project-card')) : [];
    const matrixRows = projectMatrixWrap
      ? Array.from(projectMatrixWrap.querySelectorAll('tbody tr[data-project-id]'))
      : [];
    const projectFilterBtns = Array.from(document.querySelectorAll('[data-project-filter]'));
    const projectViewBtns = Array.from(document.querySelectorAll('[data-project-view]'));
    const projectActiveSkill = document.getElementById('project-active-skill');
    const projectActiveSkillLabel = projectActiveSkill && projectActiveSkill.querySelector('.active-filter-label');
    const projectFilterStatus = document.getElementById('project-filter-status');
    const toggleLabelSpan = projectsToggle && projectsToggle.querySelector('span');
    let skillHighlightTimer = null;

    const projectState = {
      view: 'grid',
      filterType: 'all',
      filterValue: 'all',
      filterLabel: '',
      gridExpanded: lateInit,
    };

    const updateToggleUi = (isExpanded) => {
      if (!projectsToggle) return;
      projectsToggle.setAttribute('aria-expanded', String(isExpanded));
      if (toggleLabelSpan) {
        toggleLabelSpan.textContent = isExpanded
          ? 'Show fewer projects'
          : `View all ${projectCards.length} projects`;
      }
    };

    const matchesProjectState = (el) => {
      if (projectState.filterType === 'skill' && projectState.filterValue) {
        const skills = (el.dataset.skills || '').toLowerCase().split(/\s+/).filter(Boolean);
        return skills.includes(projectState.filterValue);
      }
      if (projectState.filterType === 'domain' && projectState.filterValue !== 'all') {
        const cats = (el.dataset.category || '').toLowerCase().split(/\s+/).filter(Boolean);
        return cats.includes(projectState.filterValue);
      }
      return true;
    };

    const renderProjectsView = ({ animate = false, highlightSkill = false } = {}) => {
      if (!projectGrid || !projectCards.length) return;
      if (skillHighlightTimer) {
        clearTimeout(skillHighlightTimer);
        skillHighlightTimer = null;
      }
      projectCards.forEach((card) => {
        card.classList.remove('is-skill-highlight', 'is-tablet-wide');
      });

      const isFiltered = projectState.filterType !== 'all';
      const isMatrix = projectState.view === 'matrix';

      if (isFiltered) {
        const projectsSection = document.getElementById('projects');
        if (projectsSection) {
          projectsSection.querySelectorAll('.section-head.reveal, .project-toolbar.reveal').forEach((el) => {
            el.classList.add('is-visible');
          });
        }
      }

      const matchedCards = [];
      const visibleGridCards = [];
      projectCards.forEach((card, idx) => {
        const matches = matchesProjectState(card);
        card.hidden = !matches;
        if (matches) {
          matchedCards.push(card);
          if (isFiltered || projectState.gridExpanded || idx < 3) {
            card.classList.add('is-visible');
            visibleGridCards.push(card);
          }
        }
      });

      const matchedRows = [];
      matrixRows.forEach((row) => {
        const matches = matchesProjectState(row);
        row.hidden = !matches;
        if (matches) matchedRows.push(row);
      });

      // Keep 768px-991px 2-column Grid rows symmetrical when visible non-featured count is odd.
      const nonFeaturedVisible = visibleGridCards.filter((card) => !card.classList.contains('is-featured'));
      if (nonFeaturedVisible.length % 2 === 1) {
        nonFeaturedVisible[nonFeaturedVisible.length - 1].classList.add('is-tablet-wide');
      }

      projectGrid.classList.toggle('is-filtered', isFiltered);
      projectGrid.classList.toggle('is-expanded', !isFiltered && projectState.gridExpanded);
      projectGrid.hidden = isMatrix || matchedCards.length === 0;
      if (projectMatrixWrap) {
        projectMatrixWrap.hidden = !isMatrix || matchedRows.length === 0;
      }
      if (projectEmptyState) {
        projectEmptyState.hidden = matchedCards.length > 0;
      }

      if (animate && !isMatrix && visibleGridCards.length) {
        animateFilteredCards(visibleGridCards);
      }

      if (projectsToggle && projectsToggle.parentElement) {
        projectsToggle.parentElement.hidden = isMatrix || isFiltered || projectCards.length <= 3;
      }
      updateToggleUi(projectState.gridExpanded);

      projectViewBtns.forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.projectView === projectState.view));
      });
      projectFilterBtns.forEach((btn) => {
        const active =
          projectState.filterType === 'all'
            ? btn.dataset.projectFilter === 'all'
            : projectState.filterType === 'domain' && btn.dataset.projectFilter === projectState.filterValue;
        btn.setAttribute('aria-pressed', String(active));
      });
      skillKeyChips.forEach((chip) => {
        const active =
          projectState.filterType === 'skill' &&
          (chip.dataset.skillKey || '').toLowerCase() === projectState.filterValue;
        chip.setAttribute('aria-pressed', String(active));
      });

      if (projectActiveSkill) {
        const showSkillPill = projectState.filterType === 'skill' && Boolean(projectState.filterLabel);
        projectActiveSkill.hidden = !showSkillPill;
        if (showSkillPill) {
          if (projectActiveSkillLabel) projectActiveSkillLabel.textContent = `Skill: ${projectState.filterLabel}`;
          projectActiveSkill.setAttribute('aria-label', `Skill: ${projectState.filterLabel}, clear filter`);
        }
      }

      if (projectFilterStatus) {
        if (matchedCards.length === 0) {
          projectFilterStatus.textContent = 'Showing 0 matching projects';
        } else if (projectState.filterType === 'skill') {
          // The skill itself is named by the clear-filter pill beside this status.
          projectFilterStatus.textContent = `Showing ${matchedCards.length} of ${projectCards.length} projects`;
        } else if (projectState.filterType === 'domain') {
          projectFilterStatus.textContent = `Showing ${matchedCards.length} of ${projectCards.length} projects`;
        } else if (isMatrix) {
          projectFilterStatus.textContent = `Comparing all ${projectCards.length} projects`;
        } else {
          projectFilterStatus.textContent = projectState.gridExpanded
            ? `Showing all ${projectCards.length} projects`
            : `Showing 3 of ${projectCards.length} projects`;
        }
      }

      if (highlightSkill && !isMatrix && matchedCards.length) {
        matchedCards.forEach((card) => card.classList.add('is-skill-highlight'));
        skillHighlightTimer = setTimeout(() => {
          matchedCards.forEach((card) => card.classList.remove('is-skill-highlight'));
        }, 1600);
      }

      scheduleMeasureLayout(true);
      scheduleScrollState();
    };

    const applyProjectFilter = (mode, skillKey, skillLabel) => {
      if (mode === 'skill' && skillKey) {
        projectState.filterType = 'skill';
        projectState.filterValue = skillKey.toLowerCase();
        projectState.filterLabel = skillLabel || skillKey;
        renderProjectsView({ animate: true, highlightSkill: true });
        return;
      }
      const domain = (mode || 'all').toLowerCase();
      if (domain === 'all') {
        projectState.filterType = 'all';
        projectState.filterValue = 'all';
        projectState.filterLabel = '';
      } else {
        projectState.filterType = 'domain';
        projectState.filterValue = domain;
        projectState.filterLabel = '';
      }
      renderProjectsView({ animate: true, highlightSkill: false });
    };

    const clearToAllProjects = (restoreFocus = false) => {
      applyProjectFilter('all');
      if (restoreFocus) {
        const allBtn = projectFilterBtns.find((btn) => btn.dataset.projectFilter === 'all');
        if (allBtn) allBtn.focus();
      }
    };

    if (projectsToggle && projectGrid) {
      if (projectCards.length <= 3) {
        projectsToggle.parentElement.hidden = true;
      } else {
        projectsToggle.addEventListener('click', () => {
          projectState.gridExpanded = !projectState.gridExpanded;
          const render = () => renderProjectsView({ animate: false, highlightSkill: false });
          if (projectState.gridExpanded) render();
          else keepInPlace(projectsToggle, render);
        });
      }
    }

    projectFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => applyProjectFilter(btn.dataset.projectFilter || 'all'));
    });

    projectViewBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextView = btn.dataset.projectView === 'matrix' ? 'matrix' : 'grid';
        if (projectState.view === nextView) return;
        projectState.view = nextView;
        renderProjectsView({ animate: true, highlightSkill: false });
      });
    });

    if (projectActiveSkill) {
      projectActiveSkill.addEventListener('click', () => clearToAllProjects(true));
    }

    if (projectEmptyClear) {
      projectEmptyClear.addEventListener('click', () => clearToAllProjects(true));
    }

    renderProjectsView({ animate: false, highlightSkill: false });

    document.querySelectorAll('.skill-chip[data-skill-key]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.skillKey;
        if (!key) return;
        // Pressing the selected chip again clears the filter and stays in the toolkit.
        if (chip.getAttribute('aria-pressed') === 'true') {
          keepInPlace(chip, clearToAllProjects);
          return;
        }
        applyProjectFilter('skill', key, chip.dataset.chipName || chip.textContent.trim());
        if (projectActiveSkill) projectActiveSkill.focus({ preventScroll: true });
        const targetSection = document.getElementById('projects');
        if (targetSection) {
          targetSection.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start',
          });
        }
      });
    });

    document.querySelectorAll('[data-skill-scroll]').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const certFilter = trigger.dataset.certFilter;
        if (trigger.getAttribute('aria-pressed') === 'true') {
          applyCertFilter('all');
          return;
        }
        if (certFilter) {
          applyCertFilter(certFilter);
          const pressedPill = certFilterBtns.find((btn) => btn.getAttribute('aria-pressed') === 'true');
          if (pressedPill) pressedPill.focus({ preventScroll: true });
        }
        const targetSelector = trigger.dataset.skillScroll;
        const target = targetSelector ? document.querySelector(targetSelector) : null;
        if (target) {
          target.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start',
          });
        }
      });
    });

    /* ---------- Horizontal filter bars: overflow fade cue + keep the pressed pill in view ---------- */
    const filterBars = Array.from(document.querySelectorAll('.filter-bar'));
    if (filterBars.length) {
      let overflowFrame = 0;
      const updateAllOverflows = () => {
        overflowFrame = 0;
        // Read all bar metrics before writing attributes to avoid read/write layout thrashing.
        const updates = filterBars.map((bar) => {
          const max = bar.scrollWidth - bar.clientWidth;
          if (max <= 1) return { bar, next: null };
          const tokens = [];
          if (bar.scrollLeft > 1) tokens.push('start');
          if (bar.scrollLeft < max - 1) tokens.push('end');
          return { bar, next: tokens.join(' ') || null };
        });
        updates.forEach(({ bar, next }) => {
          const prev = bar.getAttribute('data-overflow');
          if (next === null) {
            if (prev !== null) bar.removeAttribute('data-overflow');
          } else if (prev !== next) {
            bar.setAttribute('data-overflow', next);
          }
        });
      };
      const scheduleOverflow = () => {
        if (!overflowFrame) overflowFrame = window.requestAnimationFrame(updateAllOverflows);
      };
      filterBars.forEach((bar) => {
        bar.addEventListener('scroll', scheduleOverflow, { passive: true });
        const centerPill = (event) => {
          const pill = event.target.closest('.filter-pill');
          if (!pill || bar.scrollWidth <= bar.clientWidth + 1) return;
          const barRect = bar.getBoundingClientRect();
          const pillRect = pill.getBoundingClientRect();
          const target = bar.scrollLeft + (pillRect.left - barRect.left) - (bar.clientWidth - pillRect.width) / 2;
          bar.scrollTo({ left: Math.max(0, target), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
        };
        // Centre the pill on press and on keyboard focus so it never sits under the faded edge.
        bar.addEventListener('click', centerPill);
        bar.addEventListener('focusin', centerPill);
      });
      window.addEventListener('resize', scheduleOverflow, { passive: true });
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleOverflow);
      scheduleOverflow();
    }

    /* ---------- Phone on-demand reveal ---------- */
    const revealPhoneBtn = document.getElementById('reveal-phone-btn');
    const phoneSlot = document.getElementById('phone-slot');
    if (revealPhoneBtn && phoneSlot) {
      let phoneVisible = false;
      revealPhoneBtn.addEventListener('click', () => {
        phoneVisible = !phoneVisible;
        phoneSlot.textContent = '';
        if (phoneVisible) {
          const groups = [
            [43, 57, 49],
            [57, 51, 54, 48, 57],
            [53, 56, 52, 55, 57],
          ].map((codes) => String.fromCharCode(...codes));
          const displayPhone = `${groups[0]} ${groups[1]} ${groups[2]}`;
          const link = document.createElement('a');
          link.className = 'phone-revealed-link';
          link.href = `tel:${groups.join('')}`;
          link.textContent = displayPhone;
          phoneSlot.appendChild(link);
          revealPhoneBtn.textContent = 'Hide phone';
          revealPhoneBtn.setAttribute('aria-expanded', 'true');
        } else {
          const strong = document.createElement('strong');
          strong.textContent = 'Available on request';
          phoneSlot.appendChild(strong);
          revealPhoneBtn.textContent = 'Reveal phone';
          revealPhoneBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    /* ---------- Copy email + micro-toast ---------- */
    const copyToast = document.getElementById('copy-toast');
    const copyToastText = document.getElementById('copy-toast-text');
    let toastTimer = null;
    let toastHideTimer = null;

    const showToast = (message) => {
      if (!copyToast || !copyToastText) return;
      if (toastTimer) clearTimeout(toastTimer);
      if (toastHideTimer) clearTimeout(toastHideTimer);
      copyToast.classList.remove('is-leaving');
      copyToastText.textContent = message;
      copyToast.hidden = false;

      toastTimer = setTimeout(() => {
        if (prefersReducedMotion()) {
          copyToast.hidden = true;
          return;
        }
        copyToast.classList.add('is-leaving');
        toastHideTimer = setTimeout(() => {
          copyToast.hidden = true;
          copyToast.classList.remove('is-leaving');
        }, 240);
      }, 2400);
    };

    document.querySelectorAll('[data-copy-email]').forEach((btn) => {
      const labelEl = btn.querySelector('span');
      let btnResetTimer = null;

      btn.addEventListener('click', async () => {
        const email = btn.getAttribute('data-copy-email');
        if (!email) return;

        let copied = false;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(email);
            copied = true;
          } catch (err) {
            copied = false;
          }
        }
        if (!copied) {
          const textarea = document.createElement('textarea');
          textarea.value = email;
          textarea.setAttribute('readonly', '');
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
          document.body.appendChild(textarea);
          textarea.select();
          try {
            copied = document.execCommand('copy');
          } catch (err) {
            copied = false;
          }
          document.body.removeChild(textarea);
        }

        if (copied) {
          btn.classList.add('is-copied');
          if (labelEl) labelEl.textContent = 'Copied';
          showToast(`Copied ${email}`);
          if (btnResetTimer) clearTimeout(btnResetTimer);
          btnResetTimer = setTimeout(() => {
            btn.classList.remove('is-copied');
            if (labelEl) labelEl.textContent = 'Copy';
          }, 2200);
        } else {
          showToast(`Could not copy. Email: ${email}`);
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
}());
