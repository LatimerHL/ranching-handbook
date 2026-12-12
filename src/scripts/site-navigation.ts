import { prepareCachedHomeMedia } from './home-media';

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const contentFadeDuration = 140;
const sceneFadeDuration = 200;
const maxSceneFrameTime = 1000 / 24;
const contentSlideDistance = 16;
const contentSlideOffset = `0 ${contentSlideDistance}px`;
const contentFadeId = 'page-content-fade';
const contentSlideId = 'page-content-slide';
const progressDelay = 320;
let clearProgress: (() => void) | undefined;
let sceneTransition: { reveal: () => void; clear: () => void } | undefined;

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

function sceneMotion(content: HTMLElement) {
  const isHome = content.matches('.home-hero');
  const layers = isHome ? content.querySelectorAll<HTMLElement>(
    '.home-title, .home-actions, .home-menu.is-open, .home-loading > span',
  ) : [content];
  // Counter the frame's movement without writing to the sky's own entrance transform.
  const sky = content.querySelectorAll<HTMLElement>('.home-key-art-sky-offset');
  // The credit and toggle already use `translate` for the homepage entrance.
  const transformed = content.querySelectorAll<HTMLElement>(
    '.home-key-art > .home-key-art-frame, .home-credit, .home-menu-toggle',
  );

  return {
    paint(offset: number) {
      const translate = `0 ${offset}px`;
      const transform = `translate3d(0, ${offset}px, 0)`;
      const skyTransform = `translate3d(0, ${-offset}px, 0)`;
      for (const layer of layers) layer.style.translate = translate;
      for (const layer of transformed) layer.style.transform = transform;
      for (const layer of sky) layer.style.transform = skyTransform;
    },
    clear() {
      for (const layer of layers) layer.style.removeProperty('translate');
      for (const layer of transformed) layer.style.removeProperty('transform');
      for (const layer of sky) layer.style.removeProperty('transform');
    },
  };
}

// Animate a single layer that survives the swap, so neither page depends on a fade across two DOM trees.
async function coverScene(cover: HTMLElement, outgoing: HTMLElement, incoming: HTMLElement, signal: AbortSignal) {
  sceneTransition?.clear();
  cover.hidden = false;
  cover.style.backgroundColor = getComputedStyle(document.documentElement).backgroundColor;
  const exitMotion = sceneMotion(outgoing);
  const enterMotion = sceneMotion(incoming);
  outgoing.dataset.pageSceneFloating = 'out';
  incoming.dataset.pageSceneFloating = 'in';
  enterMotion.paint(contentSlideDistance);
  let frame = 0;
  let finishFade: (() => void) | undefined;
  const fadeTo = (motion: ReturnType<typeof sceneMotion>, from: number, to: number) => new Promise<void>(resolve => {
    const paint = (opacity: number) => {
      cover.style.opacity = String(opacity);
      motion.paint(opacity * contentSlideDistance);
    };
    paint(from);
    let previous: number | undefined;
    let elapsed = 0;
    finishFade = resolve;
    const step = (now: number) => {
      // A long layout frame must not use up the entire fade before anything can paint.
      if (previous !== undefined) elapsed += Math.min(now - previous, maxSceneFrameTime);
      previous = now;
      const progress = Math.min(elapsed / sceneFadeDuration, 1);
      const eased = progress * progress * (3 - 2 * progress);
      paint(from + (to - from) * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
      else {
        finishFade = undefined;
        resolve();
      }
    };
    frame = requestAnimationFrame(step);
  });
  const clear = () => {
    signal.removeEventListener('abort', clear);
    if (sceneTransition?.clear !== clear) return;
    cancelAnimationFrame(frame);
    finishFade?.();
    finishFade = undefined;
    cover.hidden = true;
    cover.style.removeProperty('opacity');
    cover.style.removeProperty('background-color');
    exitMotion.clear();
    enterMotion.clear();
    outgoing.removeAttribute('data-page-scene-floating');
    incoming.removeAttribute('data-page-scene-floating');
    sceneTransition = undefined;
  };
  const reveal = () => {
    if (reduceMotion.matches) clear();
    else void fadeTo(enterMotion, 1, 0).then(clear);
  };
  sceneTransition = { reveal, clear };
  signal.addEventListener('abort', clear, { once: true });
  await fadeTo(exitMotion, 0, 1);
}

function slideArticleContent(content: Element, from: string, to: string, timing: KeyframeAnimationOptions) {
  const slide = content.animate([{ translate: from }, { translate: to }], timing);
  slide.id = contentSlideId;
  return slide;
}

function fadePageSurface(surface: Element, from: string | number, to: number, timing: KeyframeAnimationOptions) {
  surface.getAnimations().find(animation => animation.id === contentFadeId)?.cancel();
  const fade = surface.animate([{ opacity: from }, { opacity: to }], timing);
  fade.id = contentFadeId;
  return fade;
}

function getArticleBackground(content: Element) {
  return content.closest('.article-layout')?.querySelector<HTMLElement>(':scope > .article-background');
}

async function fadeContentOut(nextDocument: Document, signal: AbortSignal) {
  if (signal.aborted || reduceMotion.matches || document.hidden) return;

  const outgoing = document.querySelector('main');
  const incoming = nextDocument.querySelector('main');
  if (!outgoing || !incoming) return;
  const crossesHome = outgoing.matches('.home-hero') !== incoming.matches('.home-hero');
  const cover = crossesHome && document.querySelector<HTMLElement>('.page-transition-cover');
  if (cover) {
    await coverScene(cover, outgoing, incoming, signal);
    return;
  }

  const drawer = outgoing.matches('.article-content') && incoming.matches('.article-content')
    ? document.querySelector('#article-sidebar[data-popover-panel]') : null;
  if (drawer) {
    await Promise.allSettled(drawer.getAnimations().map(animation => animation.finished));
    if (signal.aborted || reduceMotion.matches) return;
  }

  const { opacity, translate } = getComputedStyle(outgoing);
  const background = getArticleBackground(outgoing);
  const backgroundOpacity = background ? getComputedStyle(background).opacity : 1;
  outgoing.removeAttribute('data-page-content-hidden');
  outgoing.getAnimations().find(animation => animation.id === contentSlideId)?.cancel();
  const timing: KeyframeAnimationOptions = {
    duration: contentFadeDuration,
    easing: 'ease-in',
    fill: 'both',
  };
  const animations = [fadePageSurface(outgoing, opacity, 0, timing)];
  if (background) animations.push(fadePageSurface(background, backgroundOpacity, 0, timing));
  if (outgoing.matches('.article-content')) animations.push(slideArticleContent(outgoing, translate, contentSlideOffset, timing));
  signal.addEventListener('abort', () => {
    for (const animation of animations) animation.cancel();
  }, { once: true });
  try {
    await Promise.all(animations.map(animation => animation.finished));
    if (!signal.aborted) {
      incoming.setAttribute('data-page-content-hidden', '');
      getArticleBackground(incoming)?.setAttribute('data-page-content-hidden', '');
    }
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
    const hero = event.newDocument.body.querySelector<HTMLElement>('.home-hero[data-loading]');
    const preparation = hero && new AbortController();
    let prepared = false;
    if (hero && preparation) {
      const abort = () => preparation.abort();
      event.signal.addEventListener('abort', abort, { once: true });
      void prepareCachedHomeMedia(hero, event.to, preparation.signal).then(() => { prepared = true; }, abort);
    }
    try {
      await fadeContentOut(event.newDocument, event.signal);
    } finally {
      // Use the completed cache work and let the new page load any remaining media itself.
      if (!prepared) preparation?.abort();
    }
  };
});

document.addEventListener('astro:before-swap', event => {
  event.viewTransition.ready.catch(() => {});
  // The site's exit finishes before the new page enters from the shared backdrop.
  event.viewTransition.skipTransition();
});

document.addEventListener('astro:after-swap', () => {
  if (!document.body.hasAttribute('data-page-loading')) sceneTransition?.reveal();
});

export function revealArticlePage(page: HTMLElement) {
  if (page !== document.body || !page.hasAttribute('data-page-loading')) return;
  const content = page.querySelector('main[data-page-content-hidden]');
  const background = content && getArticleBackground(content);
  if (content && !reduceMotion.matches) {
    const timing: KeyframeAnimationOptions = {
      duration: contentFadeDuration,
      easing: 'ease-out',
      fill: 'backwards',
    };
    fadePageSurface(content, 0, 1, timing);
    if (background) {
      const image = background.querySelector('img');
      // On a cold load the article can enter first. Fade in the image once it can paint.
      if (image && !image.complete) {
        image.style.opacity = '0';
        void image.decode().then(() => {
          if (!image.isConnected) return;
          if (!reduceMotion.matches) fadePageSurface(image, 0, 1, timing);
          image.style.removeProperty('opacity');
        }, () => {});
      }
      fadePageSurface(background, 0, 1, timing);
    }
    if (content.matches('.article-content')) slideArticleContent(content, contentSlideOffset, 'none', timing);
  }
  content?.removeAttribute('data-page-content-hidden');
  background?.removeAttribute('data-page-content-hidden');
  page.removeAttribute('data-page-loading');
  sceneTransition?.reveal();
}

// Keep the static article readable if the module that sets up its layout fails to load.
const initialPage = document.body;
if (initialPage?.hasAttribute('data-page-loading')) {
  document.addEventListener('DOMContentLoaded', () => revealArticlePage(initialPage), { once: true });
}

let pageWithScriptError: HTMLElement | undefined;
window.addEventListener('error', ({ target }) => {
  if (target instanceof HTMLScriptElement && target.type === 'module' && document.body.hasAttribute('data-page-loading')) {
    pageWithScriptError = document.body;
  }
}, true);
document.addEventListener('astro:page-load', () => {
  if (pageWithScriptError) revealArticlePage(pageWithScriptError);
  pageWithScriptError = undefined;
});
