import { closePopover, isPopoverOpen, openPopover } from './input-shim';
import { bindSidebarSwipe } from './sidebar-swipe';

// Keep in sync with the compact article layout in assets/style.css.
const compact = matchMedia('(orientation: portrait)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
type OutlineItem = { link: HTMLAnchorElement; heading: HTMLElement };
let sidebarCollapsed = false;
let outlineItems: OutlineItem[] = [];
let currentOutlineLink: HTMLAnchorElement | undefined;

function updateDesktopSidebar(sidebar: HTMLElement) {
  sidebar.closest('.article-layout')?.toggleAttribute('data-sidebar-collapsed', sidebarCollapsed);
  sidebar.inert = sidebarCollapsed;
  document.getElementById('article-sidebar-toggle')?.setAttribute('aria-expanded', String(!sidebarCollapsed));
}

function setDesktopSidebar(sidebar: HTMLElement, open: boolean) {
  sidebar.closest('.article-layout')?.setAttribute('data-sidebar-animate', '');
  sidebarCollapsed = !open;
  updateDesktopSidebar(sidebar);
}

function syncLayout() {
  const sidebar = document.getElementById('article-sidebar');
  if (!sidebar) return;

  for (const panel of [sidebar, document.getElementById('article-outline')]) {
    if (!panel) continue;
    closePopover(panel);
    panel.toggleAttribute('data-popover-panel', compact.matches);
    panel.inert = compact.matches;
  }
  if (!compact.matches) updateDesktopSidebar(sidebar);
}

function articleScrollport() {
  const port = document.querySelector<HTMLElement>('.article-scrollport');
  return port && getComputedStyle(port).position === 'relative' ? port : null;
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
  (articleScrollport() ?? document.scrollingElement)?.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

let saveScrollTimer = 0;
function rememberArticleScroll() {
  clearTimeout(saveScrollTimer);
  const port = articleScrollport();
  const state = history.state;
  if (!port || !state) return;
  const offset = Math.max(0, Math.min(port.scrollTop, port.scrollHeight - port.clientHeight));
  if (state.articleScrollTop !== offset) history.replaceState({ ...state, articleScrollTop: offset }, '');
}

function restoreArticleScroll() {
  const offset = history.state?.articleScrollTop;
  if (typeof offset === 'number') articleScrollport()?.scrollTo({ top: offset, behavior: 'instant' });
}

document.addEventListener('click', event => {
  if (!(event.target instanceof Element) || event.defaultPrevented || event.button !== 0 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  if (event.target.closest('#article-sidebar a[aria-current="page"]')) {
    event.preventDefault();
    if (location.hash) history.replaceState(history.state, '', location.pathname + location.search);
    scrollToArticleTop();
    if (compact.matches) document.getElementById('article-sidebar-toggle')?.focus({ preventScroll: true });
    return;
  }

  const link = event.target.closest<HTMLAnchorElement>('#article-outline a');
  if (!link) return;
  const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
  if (!heading) return;

  // Prepare the target before the router follows the fragment.
  rememberArticleScroll();
  heading.tabIndex = -1;
  const outline = link.closest<HTMLElement>('#article-outline');
  if (compact.matches && outline) requestAnimationFrame(() => closePopover(outline));
  queueArticleScroll();
}, { capture: true });

document.addEventListener('click', event => {
  const target = event.target as Element | null;
  if (target?.closest('#article-back-to-top')) {
    scrollToArticleTop();
    document.getElementById('article-sidebar-toggle')?.focus({ preventScroll: true });
    return;
  }
  const panelId = target?.closest<HTMLButtonElement>('button[data-popover-target]')?.dataset.popoverTarget;

  if (!compact.matches && panelId === 'article-sidebar') {
    const sidebar = document.getElementById(panelId);
    if (sidebar) setDesktopSidebar(sidebar, sidebarCollapsed);
    return;
  }

  if (!compact.matches) return;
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
  if (event.key !== 'Escape') return;
  const panel = document.activeElement?.closest('#article-sidebar.is-open, #article-outline.is-open, #article-theme.is-open');
  if (panel) document.getElementById(panel.id + '-toggle')?.focus();
}, { capture: true });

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
    const scroller = articleScrollport() ?? document.scrollingElement;
    if (!button || !scroller) return;

    const distance = scroller.scrollHeight - scroller.clientHeight;
    const offset = Math.max(0, Math.min(scroller.scrollTop, distance));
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

const scrollSize = new ResizeObserver(queueArticleScroll);
function observeArticleScroll() {
  scrollSize.disconnect();
  currentOutlineLink?.removeAttribute('aria-current');
  currentOutlineLink = undefined;
  outlineItems = Array.from(document.querySelectorAll<HTMLAnchorElement>('#article-outline a')).flatMap(link => {
    const heading = document.getElementById(decodeURIComponent(link.hash.slice(1)));
    return heading ? [{ link, heading }] : [];
  });
  if (!document.getElementById('article-back-to-top')) return;
  scrollSize.observe(document.body);
  const layout = document.querySelector('.article-layout');
  if (layout) scrollSize.observe(layout);
  const outlineList = document.querySelector('#article-outline ul');
  if (outlineList) scrollSize.observe(outlineList);
  queueArticleScroll();
}

const cancelSidebarSwipe = bindSidebarSwipe('article-sidebar', {
  touchOnly: true,
  isOpen: sidebar => compact.matches ? isPopoverOpen(sidebar) : !sidebarCollapsed,
  width: sidebar => compact.matches ? sidebar.offsetWidth : sidebar.querySelector<HTMLElement>('.sidebar-navigation')?.offsetWidth ?? 0,
  onDragStart(sidebar) {
    if (!compact.matches) sidebar.closest('.article-layout')?.setAttribute('data-sidebar-animate', '');
  },
  setOpen(sidebar, open) {
    if (!compact.matches) setDesktopSidebar(sidebar, open);
    else if (open) openPopover(sidebar);
    else closePopover(sidebar);
  },
});

syncLayout();
observeArticleScroll();
compact.addEventListener('change', () => {
  cancelSidebarSwipe();
  syncLayout();
});
document.addEventListener('astro:after-swap', syncLayout);
document.addEventListener('astro:after-swap', observeArticleScroll);
document.addEventListener('astro:before-preparation', event => {
  clearTimeout(saveScrollTimer);
  if (event.navigationType !== 'traverse') rememberArticleScroll();
  cancelSidebarSwipe();
  const sidebar = document.getElementById('article-sidebar');
  if (compact.matches && sidebar && isPopoverOpen(sidebar)) closePopover(sidebar);
});
document.addEventListener('astro:page-load', restoreArticleScroll);
document.addEventListener('scroll', event => {
  if (event.target instanceof HTMLElement && event.target.matches('.article-scrollport')) {
    clearTimeout(saveScrollTimer);
    saveScrollTimer = window.setTimeout(rememberArticleScroll, 180);
  } else if (event.target !== document) return;
  queueArticleScroll();
}, { capture: true, passive: true });
window.addEventListener('popstate', () => {
  clearTimeout(saveScrollTimer);
  const current = document.querySelector<HTMLAnchorElement>('#article-sidebar a[aria-current="page"]');
  if (current?.pathname === location.pathname) requestAnimationFrame(restoreArticleScroll);
});
window.addEventListener('resize', queueArticleScroll);
window.addEventListener('hashchange', queueArticleScroll);
