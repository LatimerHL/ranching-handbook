import { applyPreparedHomeGraphics, homeGraphicsReady, prepareCachedHomeMedia } from './home-media';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const contentFadeDuration = 140;
const contentSlideDistance = 16;
const contentSlideOffset = `0 ${contentSlideDistance}px`;
const contentFadeId = 'page-content-fade';
const homeBackdropProperty = '--home-entry-backdrop';
const homeArtLayers = '.home-key-art-motion:not([data-sky-layer]), .home-light-accents';
const homeForegroundLayers = `.home-shade, .home-loading > span, .home-sidebar-scrim, .home-title,
  .home-credit, .home-actions, .home-menu-toggle, .home-menu.is-open`;
const homeLayers = `${homeArtLayers}, ${homeForegroundLayers}`;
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

function slideHomeLayers(layers: NodeListOf<Element>, from: number, to: number, timing: KeyframeAnimationOptions) {
  return Array.from(layers, element => {
    // Use insets for the beams so they keep blending with the sky.
    const moveWithInsets = element.classList.contains('home-light-accents');
    const keyframes = [from, to].map(offset => moveWithInsets
      ? { top: `${offset}px`, bottom: `${-offset}px` }
      : { translate: `0 ${offset}px` });
    return element.animate(keyframes, { ...timing, composite: 'add' });
  });
}

function revealHomeLayers(hero: Element, timing: KeyframeAnimationOptions) {
  if (!hero.hasAttribute('data-loading')) {
    slideHomeLayers(hero.querySelectorAll(homeLayers), contentSlideDistance, 0, timing);
    return;
  }

  slideHomeLayers(hero.querySelectorAll(homeForegroundLayers), contentSlideDistance, 0, timing);
  // The shell can appear while the artwork is still decoding.
  hero.setAttribute('data-home-art-pending', '');
  hero.addEventListener(homeGraphicsReady, () => {
    if (!hero.isConnected || reduceMotion.matches) {
      hero.removeAttribute('data-home-art-pending');
      return;
    }
    const fades = Array.from(hero.querySelectorAll('.home-key-art > .home-key-art-frame'), frame =>
      frame.animate([{ opacity: 0 }, { opacity: 1 }], timing));
    const slides = slideHomeLayers(hero.querySelectorAll(homeArtLayers), contentSlideDistance, 0, timing);
    const animations = [...fades, ...slides];
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = 0;
    }
    // Hold the transparent frame until the newly decoded artwork has had a chance to lay out.
    requestAnimationFrame(() => {
      hero.removeAttribute('data-home-art-pending');
      for (const animation of animations) {
        if (hero.isConnected && !reduceMotion.matches) animation.play();
        else animation.cancel();
      }
    });
  }, { once: true });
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
  const slides = home ? slideHomeLayers(outgoing.querySelectorAll(homeLayers), 0, contentSlideDistance, timing) : [];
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
    if (hero) {
      hero.setAttribute('data-home-navigation', '');
      await prepareCachedHomeMedia(hero, event.to, event.signal);
    }
    await fadeContentOut(event.newDocument, event.signal);
  };
});

document.addEventListener('astro:before-swap', event => {
  if (event.newDocument.querySelector('.home-hero[data-page-content-hidden]')) {
    const backdrop = document.querySelector('.article-layout') ?? document.documentElement;
    event.newDocument.documentElement.style.setProperty(homeBackdropProperty, getComputedStyle(backdrop).backgroundColor);
  }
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
    const home = content.matches('.home-hero');
    const clearHomeBackdrop = () => {
      if (content.isConnected) document.documentElement.style.removeProperty(homeBackdropProperty);
    };
    if (!reduceMotion.matches) {
      const timing: KeyframeAnimationOptions = {
        duration: contentFadeDuration,
        easing: 'ease-out',
        fill: 'backwards',
      };
      const fade = content.animate([
        { opacity: 0, translate: home ? 'none' : contentSlideOffset },
        { opacity: 1, translate: 'none' },
      ], timing);
      fade.id = contentFadeId;
      if (home) {
        revealHomeLayers(content, timing);
        void fade.finished.then(clearHomeBackdrop, clearHomeBackdrop);
      }
    } else if (home) {
      clearHomeBackdrop();
    }
    content.removeAttribute('data-page-content-hidden');
  });
});
