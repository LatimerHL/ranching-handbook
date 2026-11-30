import { applyPreparedHomeGraphics, prepareCachedHomeMedia } from './home-media';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const contentFadeDuration = 140;
const contentSlideDistance = 16;
const contentSlideOffset = `0 ${contentSlideDistance}px`;
const contentFadeId = 'page-content-fade';
const progressDelay = 320;
let clearProgress: (() => void) | undefined;

function revealOrdinaryPage() {
  if (!document.querySelector('.home-hero')) document.body.removeAttribute('data-page-loading');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', revealOrdinaryPage, { once: true });
} else {
  revealOrdinaryPage();
}

function startProgress(destination: URL, signal: AbortSignal) {
  clearProgress?.();
  const bar = document.querySelector<HTMLElement>('#navigation-progress');
  const fill = bar?.querySelector('span');
  if (!bar || !fill || signal.aborted) return;

  const href = destination.href;
  const pageURL = href.split('#', 1)[0];
  const startedAt = performance.now();
  const reducedMotion = reduceMotion.matches;
  let width = .08;
  let stopFill: (() => void) | undefined;
  let fade: Animation | undefined;

  const fillTo = (target: number, duration: number) => {
    stopFill?.();
    const from = width;
    return new Promise<void>(resolve => {
      let start: number | undefined;
      let frame: number;
      const stop = () => {
        cancelAnimationFrame(frame);
        stopFill = undefined;
        resolve();
      };
      const draw = (now: number) => {
        start ??= now;
        const time = Math.min((now - start) / duration, 1);
        const eased = 1 - (1 - time) ** 4;
        width = from + (target - from) * eased;
        fill.style.transform = `scaleX(${width})`;
        if (time === 1) stop();
        else frame = requestAnimationFrame(draw);
      };
      stopFill = stop;
      frame = requestAnimationFrame(draw);
    });
  };

  const show = window.setTimeout(() => {
    // Astro's loader also parses HTML and prepares CSS after the fetch has finished.
    const fetched = performance.getEntriesByType('resource').some(entry =>
      entry instanceof PerformanceResourceTiming && entry.initiatorType === 'fetch' &&
      entry.startTime >= startedAt && entry.responseEnd > 0 &&
      (entry.name === href || entry.name === pageURL),
    );
    if (fetched) return;
    bar.hidden = false;
    // The router has no byte total. Reserve the end of the bar for actual readiness.
    if (!reducedMotion) void fillTo(.9, 3600);
  }, progressDelay);
  const clear = () => {
    window.clearTimeout(show);
    signal.removeEventListener('abort', clear);
    if (clearProgress !== clear) return;
    stopFill?.();
    fade?.cancel();
    bar.hidden = true;
    fill.style.removeProperty('transform');
    clearProgress = undefined;
  };
  clearProgress = clear;
  signal.addEventListener('abort', clear, { once: true });

  return async () => {
    if (clearProgress !== clear) return;
    window.clearTimeout(show);
    if (bar.hidden || reducedMotion || document.hidden) {
      clear();
      return;
    }

    try {
      // Start from the last width we drew when switching from waiting to completion.
      await fillTo(1, 140);
      if (clearProgress !== clear) return;
      fade = bar.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 115,
        easing: 'ease-out',
        fill: 'forwards',
      });
      await fade.finished;
    } catch {
      // A newer navigation can cancel either animation.
    } finally {
      clear();
    }
  };
}

async function fadeContentOut(nextDocument: Document, signal: AbortSignal) {
  if (signal.aborted || reduceMotion.matches || document.hidden) return;

  const outgoing = document.querySelector('main');
  const incoming = nextDocument.querySelector('main');
  if (!outgoing || !incoming) return;

  const drawer = outgoing.matches('.article-content') && incoming.matches('.article-content')
    ? document.querySelector('#article-sidebar[data-popover-panel]') : null;
  if (drawer) {
    await Promise.allSettled(drawer.getAnimations().map(animation => animation.finished));
    if (signal.aborted || reduceMotion.matches) return;
  }

  const home = outgoing.matches('.home-hero');
  const { opacity, translate } = getComputedStyle(outgoing);
  outgoing.removeAttribute('data-page-content-hidden');
  outgoing.getAnimations().find(animation => animation.id === contentFadeId)?.cancel();
  const timing: KeyframeAnimationOptions = {
    duration: contentFadeDuration,
    easing: 'ease-in',
    fill: 'both',
  };
  const fade = outgoing.animate([
    { opacity, translate },
    { opacity: 0, translate: home ? translate : contentSlideOffset },
  ], timing);
  fade.id = contentFadeId;
  const movingLayers = home ? outgoing.querySelectorAll(`
    .home-key-art-motion:not([data-sky-layer]), .home-light-accents, .home-shade,
    .home-loading > span, .home-sidebar-scrim, .home-title, .home-credit,
    .home-actions, .home-menu-toggle, .home-menu.is-open
  `) : [];
  const slides = Array.from(movingLayers, element => {
    if (element.classList.contains('home-light-accents')) {
      // Keep the beams blending with the sky by avoiding a new stacking context.
      return element.animate([
        { top: '0px', bottom: '0px' },
        { top: `${contentSlideDistance}px`, bottom: `-${contentSlideDistance}px` },
      ], timing);
    }
    return element.animate([
      { translate: '0 0' },
      { translate: contentSlideOffset },
    ], { ...timing, composite: 'add' });
  });
  const animations = [fade, ...slides];
  signal.addEventListener('abort', () => {
    for (const animation of animations) animation.cancel();
  }, { once: true });
  try {
    await Promise.all(animations.map(animation => animation.finished));
    if (!signal.aborted) incoming.setAttribute('data-page-content-hidden', '');
  } catch {
    // Navigation was superseded before the swap.
  }
}

document.addEventListener('astro:before-preparation', event => {
  const loadPage = event.loader;
  event.loader = async () => {
    const completeProgress = startProgress(event.to, event.signal);
    try {
      await loadPage();
    } finally {
      // The progress bar persists across the swap, so it can finish alongside the content transition.
      void completeProgress?.();
    }
    if (event.defaultPrevented || event.signal.aborted) return;
    event.newDocument.body.removeAttribute('data-page-loading');
    const hero = event.newDocument.body.querySelector<HTMLElement>('.home-hero[data-loading]');
    if (hero) await prepareCachedHomeMedia(hero, event.to, event.signal);
    await fadeContentOut(event.newDocument, event.signal);
  };
});

document.addEventListener('astro:before-swap', event => {
  // The native page snapshot would include the navigation, which stays in place.
  event.viewTransition.ready.catch(() => {});
  event.viewTransition.skipTransition();
});

document.addEventListener('astro:after-swap', () => {
  const hero = document.querySelector<HTMLElement>('.home-hero');
  if (hero) applyPreparedHomeGraphics(hero);
});

document.addEventListener('astro:page-load', () => {
  const content = document.querySelector('main[data-page-content-hidden]');
  if (!content) return;
  // Let the new content lay out before starting its fade, especially on long articles.
  requestAnimationFrame(() => {
    if (!content.isConnected || !content.hasAttribute('data-page-content-hidden')) return;
    if (!reduceMotion.matches) {
      const fade = content.animate([
        { opacity: 0, translate: contentSlideOffset },
        { opacity: 1, translate: '0 0' },
      ], {
        duration: contentFadeDuration,
        easing: 'ease-out',
        fill: 'backwards',
      });
      fade.id = contentFadeId;
    }
    content.removeAttribute('data-page-content-hidden');
  });
});
