import { closePopover, isPopoverOpen, openPopover } from './input-shim';
import { bindSidebarSwipe } from './sidebar-swipe';
import { articleHeadingId } from '../site.mjs';

const portrait = matchMedia('(orientation: portrait)');
// Keep in sync with the short viewport rules in assets/style.css.
const shortViewport = matchMedia('(max-height: 32rem)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const outlineMinWidthRem = 48;
const headerScrollThreshold = 16;
type OutlineItem = { link: HTMLAnchorElement; heading: HTMLElement };
let sidebarCollapsed = false;
let outlineItems: OutlineItem[] = [];
let currentOutlineLink: HTMLAnchorElement | undefined;
let handledFragment = '';
let previousHeaderScroll: number | undefined;
let headerTravel = 0;
let articleJump = false;

function revealArticleHeader() {
  document.documentElement.removeAttribute('data-article-header-hidden');
  headerTravel = 0;
}

function syncHeaderPosition(offset: number) {
  const delta = offset - (previousHeaderScroll ?? offset);
  previousHeaderScroll = offset;
  if (!shortViewport.matches || document.querySelector(
    '#article-sidebar-toggle[aria-expanded="true"], #article-outline.is-open, #article-theme.is-open, .top :focus-visible',
  ) || document.documentElement.dataset.drawerDragging === 'article-sidebar') {
    revealArticleHeader();
    return;
  }
  if (articleJump) return;
  if (offset <= headerScrollThreshold) {
    revealArticleHeader();
    return;
  }
  if (!delta) return;
  if (Math.sign(delta) !== Math.sign(headerTravel)) headerTravel = 0;
  headerTravel += delta;
  if (Math.abs(headerTravel) < headerScrollThreshold) return;
  document.documentElement.toggleAttribute('data-article-header-hidden', headerTravel > 0);
  headerTravel = 0;
}

function updateDesktopSidebar(sidebar: HTMLElement) {
  sidebar.closest('.article-layout')?.toggleAttribute('data-sidebar-collapsed', sidebarCollapsed);
  sidebar.inert = sidebarCollapsed;
  document.getElementById('article-sidebar-toggle')?.setAttribute('aria-expanded', String(!sidebarCollapsed));
}

function setDesktopSidebar(sidebar: HTMLElement, open: boolean) {
  sidebar.closest('.article-layout')?.setAttribute('data-sidebar-animate', '');
  sidebarCollapsed = !open;
  updateDesktopSidebar(sidebar);
  if (open) revealArticleHeader();
}

function setArticlePanelMode(panel: HTMLElement, popover: boolean) {
  closePopover(panel);
  panel.toggleAttribute('data-popover-panel', popover);
  panel.inert = popover;
}

function syncOutlineLayout() {
  const outline = document.getElementById('article-outline');
  if (!outline?.parentElement) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const popover = portrait.matches || outline.parentElement.clientWidth < outlineMinWidthRem * rem;
  if (outline.hasAttribute('data-popover-panel') !== popover) setArticlePanelMode(outline, popover);
}

function syncLayout() {
  const sidebar = document.getElementById('article-sidebar');
  if (sidebar) {
    setArticlePanelMode(sidebar, portrait.matches);
    if (!portrait.matches) updateDesktopSidebar(sidebar);
  }
  syncOutlineLayout();
  previousHeaderScroll = undefined;
  articleJump = false;
  revealArticleHeader();
}

function articleScroller() {
  const port = document.querySelector<HTMLElement>('.article-scrollport');
  if (!port) return null;
  return getComputedStyle(port).position === 'relative' ? port : document.scrollingElement;
}

function articleHeading(hash: string) {
  if (!hash) return null;
  try {
    return document.getElementById(articleHeadingId(decodeURIComponent(hash.slice(1))));
  } catch {
    return null;
  }
}

function headingOffset(heading: HTMLElement, scroller: Element) {
  // Layout offsets stay stable while the article entrance animation translates the page content.
  let top = heading.offsetTop;
  for (let parent = heading.offsetParent; parent instanceof HTMLElement && parent !== scroller; parent = parent.offsetParent) {
    top += parent.offsetTop + parent.clientTop;
  }
  return top;
}

function scrollToArticleTop() {
  keepHeaderDuringArticleJump();
  articleScroller()?.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

let saveScrollTimer = 0;
function rememberArticleScroll() {
  clearTimeout(saveScrollTimer);
  const port = articleScroller();
  const state = history.state;
  if (!port || !state) return;
  const offset = Math.max(0, Math.min(port.scrollTop, port.scrollHeight - port.clientHeight));
  if (state.articleScrollTop !== offset) history.replaceState({ ...state, articleScrollTop: offset }, '');
}

function scheduleScrollSave() {
  clearTimeout(saveScrollTimer);
  saveScrollTimer = window.setTimeout(rememberArticleScroll, 180);
}

function keepHeaderDuringArticleJump(revealHeader = true) {
  if (!shortViewport.matches) return;
  // Keep the heading offset stable until the reader starts scrolling again.
  articleJump = true;
  headerTravel = 0;
  if (revealHeader) revealArticleHeader();
}

function scrollToHeading(heading: HTMLElement, behavior: ScrollBehavior, revealHeader = true) {
  const scroller = shortViewport.matches ? articleScroller() : null;
  const header = scroller && document.querySelector<HTMLElement>('.article-page .top');
  keepHeaderDuringArticleJump(revealHeader);
  if (scroller && header) {
    const inset = document.documentElement.hasAttribute('data-article-header-hidden')
      ? parseFloat(getComputedStyle(header).paddingBlockStart)
      : header.offsetHeight;
    const gap = parseFloat(getComputedStyle(document.documentElement).fontSize);
    scroller.scrollTo({ top: headingOffset(heading, scroller) - inset - gap, behavior });
  } else heading.scrollIntoView({ block: 'start', behavior });
}

function restoreArticleLocation() {
  handledFragment = location.hash;
  const offset = history.state?.articleScrollTop;
  if (typeof offset === 'number') {
    keepHeaderDuringArticleJump();
    articleScroller()?.scrollTo({ top: offset, behavior: 'instant' });
    return;
  }
  // A resolved native fragment can make WebKit re-align the scrollport as images load.
  const heading = articleHeading(handledFragment);
  if (heading) scrollToHeading(heading, 'instant');
}

document.addEventListener('click', event => {
  if (!(event.target instanceof Element) || event.defaultPrevented || event.button !== 0 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  if (event.target.closest('#article-sidebar a[aria-current="page"]')) {
    event.preventDefault();
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    handledFragment = '';
    scrollToArticleTop();
    if (portrait.matches) document.getElementById('article-sidebar-toggle')?.focus({ preventScroll: true });
    return;
  }

  const link = event.target.closest<HTMLAnchorElement>(':is(#article-outline, .prose) a');
  if (!link || link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search ||
      (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
  const heading = articleHeading(link.hash);
  if (!heading) return;

  rememberArticleScroll();
  handledFragment = link.hash;
  const outline = link.closest<HTMLElement>('#article-outline');
  requestAnimationFrame(() => {
    if (!heading.isConnected || location.hash !== link.hash) return;
    if (outline?.hasAttribute('data-popover-panel')) closePopover(outline);
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    scrollToHeading(heading, reduceMotion.matches ? 'instant' : 'smooth', !outline);
    queueArticleScroll();
  });
}, { capture: true });

document.addEventListener('click', event => {
  const target = event.target as Element | null;
  if (target?.closest('#article-back-to-top')) {
    scrollToArticleTop();
    document.getElementById('article-sidebar-toggle')?.focus({ preventScroll: true });
    return;
  }
  const panelId = target?.closest<HTMLButtonElement>('button[data-popover-target]')?.dataset.popoverTarget;

  if (!portrait.matches && panelId === 'article-sidebar') {
    const sidebar = document.getElementById(panelId);
    if (sidebar) setDesktopSidebar(sidebar, sidebarCollapsed);
    return;
  }

  if (event.detail === 0 && (panelId === 'article-sidebar' || panelId === 'article-outline')) {
    const panel = document.getElementById(panelId);
    if (panel && isPopoverOpen(panel)) {
      const focus = panel.querySelector<HTMLElement>('[aria-current="location"]') ?? panel.querySelector<HTMLElement>('input:checked, a');
      focus?.focus();
    }
  }

  const link = target?.closest<HTMLAnchorElement>('#article-sidebar a');
  const panel = link?.closest<HTMLElement>('[data-popover-panel]');
  if (panel) closePopover(panel);
});

document.addEventListener('keydown', event => {
  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) resumeHeaderOnInput();
  if (event.key !== 'Escape') return;
  const panel = document.activeElement?.closest('#article-sidebar.is-open, #article-outline.is-open, #article-theme.is-open');
  if (panel) document.getElementById(panel.id + '-toggle')?.focus();
}, { capture: true });

document.addEventListener('focusin', event => {
  if (event.target instanceof HTMLElement && event.target.closest('.article-page .top')) revealArticleHeader();
});

function resumeHeaderOnInput() {
  articleJump = false;
}

window.addEventListener('wheel', resumeHeaderOnInput, { passive: true });
document.addEventListener('pointerdown', resumeHeaderOnInput, { passive: true, capture: true });

function updateOutlineLocation(offset: number, distance: number, scroller: Element) {
  if (!outlineItems.length) return;
  const readingTop = offset + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0);
  const atEnd = distance - offset <= 1;
  // Near the bottom, multiple headings may share the same reachable scroll position.
  const anchored = atEnd
    ? outlineItems.find(({ link, heading }) => link.hash === location.hash && headingOffset(heading, scroller) >= readingTop - 1)
    : undefined;
  const visible = atEnd && distance > 1
    ? outlineItems.at(-1)
    : outlineItems.findLast(({ heading }) => headingOffset(heading, scroller) <= readingTop + 1);
  const { link } = anchored ?? visible ?? outlineItems[0];

  const item = link.parentElement;
  const list = item?.parentElement;
  if (item && list) {
    const top = `${item.offsetTop}px`;
    const height = `${item.offsetHeight}px`;
    if (list.style.getPropertyValue('--outline-marker-top') !== top) list.style.setProperty('--outline-marker-top', top);
    if (list.style.getPropertyValue('--outline-marker-height') !== height) list.style.setProperty('--outline-marker-height', height);
  }
  if (currentOutlineLink === link) return;

  currentOutlineLink?.removeAttribute('aria-current');
  currentOutlineLink = link;
  link.setAttribute('aria-current', 'location');

  const outline = link.closest<HTMLElement>('#article-outline');
  if (!outline || outline.scrollHeight <= outline.clientHeight) return;
  const itemBounds = link.getBoundingClientRect();
  const outlineBounds = outline.getBoundingClientRect();
  const offsetWithinOutline = itemBounds.top < outlineBounds.top
    ? itemBounds.top - outlineBounds.top
    : Math.max(0, itemBounds.bottom - outlineBounds.bottom);
  outline.scrollTop += offsetWithinOutline;
}

let scrollFrame = 0;
function queueArticleScroll() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    const button = document.getElementById('article-back-to-top');
    const scroller = articleScroller();
    if (!button || !scroller) return;

    const distance = scroller.scrollHeight - scroller.clientHeight;
    const offset = Math.max(0, Math.min(scroller.scrollTop, distance));
    syncHeaderPosition(offset);
    updateOutlineLocation(offset, distance, scroller);
    button.hidden = distance <= 0 || offset < Math.min(320, distance / 2);
    if (button.hidden) return;

    const percent = distance - offset < 1 ? 100 : 100 * offset / distance;
    button.style.setProperty('--article-progress', `${percent}%`);
    const description = document.getElementById('article-scroll-progress');
    const label = `已滚动 ${Math.round(percent)}%`;
    if (description && description.textContent !== label) description.textContent = label;
  });
}

const scrollSize = new ResizeObserver(() => {
  syncOutlineLayout();
  queueArticleScroll();
});
function observeArticleScroll() {
  scrollSize.disconnect();
  currentOutlineLink?.removeAttribute('aria-current');
  currentOutlineLink = undefined;
  outlineItems = Array.from(document.querySelectorAll<HTMLAnchorElement>('#article-outline a')).flatMap(link => {
    const heading = articleHeading(link.hash);
    return heading ? [{ link, heading }] : [];
  });
  if (!document.getElementById('article-back-to-top')) return;
  scrollSize.observe(document.body);
  const reading = document.querySelector('.article-reading');
  if (reading) scrollSize.observe(reading);
  const outlineList = document.querySelector('#article-outline ul');
  if (outlineList) scrollSize.observe(outlineList);
  queueArticleScroll();
}

const cancelSidebarSwipe = bindSidebarSwipe('article-sidebar', {
  touchOnly: true,
  isOpen: sidebar => portrait.matches ? isPopoverOpen(sidebar) : !sidebarCollapsed,
  width: sidebar => portrait.matches ? sidebar.offsetWidth : sidebar.querySelector<HTMLElement>('.sidebar-navigation')?.offsetWidth ?? 0,
  onDragStart(sidebar) {
    revealArticleHeader();
    if (!portrait.matches) sidebar.closest('.article-layout')?.setAttribute('data-sidebar-animate', '');
  },
  setOpen(sidebar, open) {
    if (!portrait.matches) setDesktopSidebar(sidebar, open);
    else if (open) openPopover(sidebar);
    else closePopover(sidebar);
  },
});

syncLayout();
observeArticleScroll();
// Restore on entry. The initial astro:page-load can arrive after the reader has started scrolling.
queueMicrotask(restoreArticleLocation);
portrait.addEventListener('change', () => {
  cancelSidebarSwipe();
  syncLayout();
});
shortViewport.addEventListener('change', () => {
  articleJump = false;
  previousHeaderScroll = undefined;
  revealArticleHeader();
  queueArticleScroll();
});
document.addEventListener('astro:after-swap', syncLayout);
document.addEventListener('astro:after-swap', observeArticleScroll);
document.addEventListener('astro:after-swap', () => queueMicrotask(restoreArticleLocation));
document.addEventListener('astro:before-preparation', event => {
  clearTimeout(saveScrollTimer);
  if (event.navigationType !== 'traverse') rememberArticleScroll();
  cancelSidebarSwipe();
  const sidebar = document.getElementById('article-sidebar');
  if (portrait.matches && sidebar && isPopoverOpen(sidebar)) closePopover(sidebar);
});
document.addEventListener('scroll', event => {
  if (event.target !== document && !(event.target instanceof HTMLElement && event.target.matches('.article-scrollport'))) return;
  scheduleScrollSave();
  queueArticleScroll();
}, { capture: true, passive: true });
window.addEventListener('popstate', event => {
  // Astro can also emit a stateless popstate for the fragment click we are already handling.
  if (event.state === null && location.hash === handledFragment) return;
  clearTimeout(saveScrollTimer);
  const current = document.querySelector<HTMLAnchorElement>('#article-sidebar a[aria-current="page"]');
  if (current?.pathname === location.pathname) {
    handledFragment = location.hash;
    requestAnimationFrame(restoreArticleLocation);
  }
});
window.addEventListener('resize', queueArticleScroll);
document.addEventListener('transitionend', event => {
  if (event.target === document.documentElement && event.propertyName === '--article-header-reveal') queueArticleScroll();
});
window.addEventListener('hashchange', () => {
  if (location.hash !== handledFragment) {
    handledFragment = location.hash;
    const heading = articleHeading(handledFragment);
    if (heading) scrollToHeading(heading, 'instant');
  }
  queueArticleScroll();
});
