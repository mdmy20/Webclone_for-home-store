'use strict';

/**
 * tiksavegram — Reusable Liquid Glass × Hand-Drawn Sketch Logo Component
 *
 * Mounts crisp vector SVG logo pills into any [data-tsg-logo] element and
 * manages subtle boot loader dismissal & click micro-interactions.
 * Enforces strict lowercase "tiksavegram" typography everywhere.
 */
window.TSG_BRAND = (function () {
  let uidCounter = 0;

  function renderIconSvg(idPrefix, extraClass = '') {
    const g1 = `${idPrefix}_ig`;
    const g2 = `${idPrefix}_iw`;
    const p1 = `${idPrefix}_ih`;
    return `
      <svg class="tsg-icon-svg ${extraClass}" viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="${g1}" x1="12%" y1="88%" x2="90%" y2="14%">
            <stop offset="0%" stop-color="#6FA8F4"/>
            <stop offset="45%" stop-color="#A66EE8"/>
            <stop offset="82%" stop-color="#EA67A8"/>
            <stop offset="100%" stop-color="#F78AB8"/>
          </linearGradient>
          <linearGradient id="${g2}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.58"/>
            <stop offset="50%" stop-color="#C7B9E5" stop-opacity="0.16"/>
            <stop offset="100%" stop-color="#EBC6AD" stop-opacity="0.20"/>
          </linearGradient>
          <pattern id="${p1}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#292B32" stroke-width="0.6" stroke-opacity="0.13"/>
          </pattern>
        </defs>
        <path d="M35 17 C55 14.5, 76 14.2, 87 19.5 C98 24.8, 100.5 41, 99.5 60 C98.5 79, 95 92.5, 81 95.8 C65 99.5, 42 98.5, 29 94.2 C16.5 90, 14.5 74, 15.8 55 C17 36, 19.5 19, 35 17 Z" fill="url(#${g1})"/>
        <path d="M18 59 C25 38, 49 27, 89 31 C96 32, 98 44, 97 58 C95 77, 91 90, 77 93 C58 97, 34 95, 22 89 C16 83, 15.5 70, 18 59 Z" fill="url(#${g2})"/>
        <path d="M35 17 C55 14.5, 76 14.2, 87 19.5 C98 24.8, 100.5 41, 99.5 60 C98.5 79, 95 92.5, 81 95.8 C65 99.5, 42 98.5, 29 94.2 C16.5 90, 14.5 74, 15.8 55 C17 36, 19.5 19, 35 17 Z" fill="url(#${p1})"/>
        <path d="M27 24.5 C44 19, 67 18.8, 82 23.2" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.65"/>
        <path class="${extraClass ? 'tsg-sketch-stroke-anim' : ''}" d="M35.5 17.5 C55 15, 75.5 14.8, 86.5 20 C97.5 25, 100 41, 99 60 C98 78.5, 94.5 92, 80.5 95.3 C64.5 99, 42.5 98, 29.5 93.8 C17 89.5, 15 74, 16.3 55 C17.5 36.5, 20 19.5, 35.5 17.5 Z" stroke="#2C2E38" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M32 21.5 C50 17.5, 73 17.5, 85 22.5 C95 26.8, 97.5 42, 96.5 59.5 C95.5 76.5, 91.5 89.5, 78 93 C62 96.5, 40 96, 27.5 91.5" stroke="#3A3D4A" stroke-width="1.05" stroke-linecap="round" opacity="0.58"/>
        <path d="M18.5 69 C28 45, 53 31, 96 34.5" stroke="#2E303B" stroke-width="1.35" stroke-linecap="round" opacity="0.56"/>
        <path d="M47 41.5 C47 38.8, 49.8 37.3, 52.2 38.7 L71.5 50.2 C73.8 51.6, 73.8 54.9, 71.5 56.3 L52.2 67.8 C49.8 69.2, 47 67.7, 47 65 Z" fill="#FFFFFF" fill-opacity="0.96" stroke="#2D2F3A" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M77.5 62.5 C77.5 60.6, 79 59, 81 59 L88.5 59 C90.4 59, 92 60.6, 92 62.5 L92 78 L98.5 78 C101.4 78, 102.9 81.4, 100.9 83.5 L87.4 98.2 C85.9 99.8, 83.4 99.8, 81.9 98.2 L68.4 83.5 C66.4 81.4, 67.9 78, 70.8 78 L77.5 78 Z" fill="#FFFFFF" stroke="#363846" stroke-width="2.4" stroke-linejoin="round"/>
      </svg>
    `;
  }

  function buildLogoHtml({ size = 'md', interactive = true, iconOnly = false } = {}) {
    const prefix = `tsg_${++uidCounter}`;
    const sizeCls = `tsg-size-${['sm', 'md', 'lg', 'icon'].includes(size) ? size : 'md'}`;
    const interCls = interactive ? 'is-interactive' : '';

    return `
      <span class="tsg-logo-pill ${sizeCls} ${interCls}" aria-label="tiksavegram">
        <svg class="tsg-glass-glint" viewBox="0 0 320 96" preserveAspectRatio="none" fill="none" aria-hidden="true">
          <path d="M26 9 C96 4, 224 4, 294 9" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" opacity="0.72"/>
          <path d="M18 17 C28 11, 52 10, 74 11" stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" opacity="0.55"/>
          <path d="M276 13 C292 16, 304 26, 309 39" stroke="#FFFFFF" stroke-width="2.6" stroke-linecap="round" opacity="0.52"/>
          <path d="M36 89 C110 92, 212 92, 284 88" stroke="#C7B9E5" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>
        </svg>
        ${renderIconSvg(prefix)}
        ${iconOnly ? '' : `
          <span class="tsg-wordmark-wrap">
            <span class="tsg-wordmark"><span class="tsg-word-tiksave">tiksave</span><span class="tsg-word-gram">gram</span></span>
            <svg class="tsg-swoosh-svg" viewBox="0 0 210 14" preserveAspectRatio="none" fill="none" aria-hidden="true">
              <defs>
                <linearGradient id="${prefix}_sw1" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.85"/>
                  <stop offset="100%" stop-color="#D974C8" stop-opacity="0.55"/>
                </linearGradient>
                <linearGradient id="${prefix}_sw2" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stop-color="#EC5CA3" stop-opacity="0.82"/>
                  <stop offset="100%" stop-color="#F6A6C8" stop-opacity="0.35"/>
                </linearGradient>
              </defs>
              <path d="M6 10 C42 3, 94 2.5, 146 4.5" stroke="url(#${prefix}_sw1)" stroke-width="2.4" stroke-linecap="round"/>
              <path d="M84 12 C120 6.5, 162 6, 202 8" stroke="url(#${prefix}_sw2)" stroke-width="2.1" stroke-linecap="round"/>
            </svg>
          </span>
        `}
      </span>
    `;
  }

  function buildSketchLoaderHtml() {
    const prefix = `tsg_ld_${++uidCounter}`;
    return `<span class="tsg-sketch-loader" aria-hidden="true">${renderIconSvg(prefix, 'tsg-loader-icon')}</span>`;
  }

  function hydrateAll(scope = document) {
    scope.querySelectorAll('[data-tsg-logo]').forEach((el) => {
      if (el.dataset.tsgHydrated === '1') return;
      el.dataset.tsgHydrated = '1';
      const size = el.dataset.size || 'md';
      const interactive = el.dataset.interactive !== 'false';
      const iconOnly = size === 'icon' || el.dataset.iconOnly === 'true';
      el.innerHTML = buildLogoHtml({ size, interactive, iconOnly });
    });

    scope.querySelectorAll('[data-tsg-loader]').forEach((el) => {
      if (el.dataset.tsgHydrated === '1') return;
      el.dataset.tsgHydrated = '1';
      el.innerHTML = buildSketchLoaderHtml();
    });
  }

  function dismissBootLoader() {
    const boot = document.getElementById('tsgBootLoader');
    if (!boot) return;
    requestAnimationFrame(() => {
      setTimeout(() => {
        boot.classList.add('is-done');
        setTimeout(() => { try { boot.remove(); } catch (_) {} }, 380);
      }, 180);
    });
  }

  function init() {
    hydrateAll(document);
    dismissBootLoader();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    buildLogoHtml,
    buildSketchLoaderHtml,
    hydrateAll,
  };
})();
