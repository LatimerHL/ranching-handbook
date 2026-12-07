import { navigate } from 'astro:transitions/client';
import { closePopover, isPopoverOpen, openPopover } from './input-shim';
import { bindSidebarSwipe } from './sidebar-swipe';

// Keep in sync with the compact article layout in assets/style.css.
const compact = matchMedia('(orientation: portrait)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let sidebarCollapsed = false;
let outlineScroll: AbortController | undefined;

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

function cancelOutlineScroll() {
  outlineScroll?.abort();
  outlineScroll = undefined;
}

async function scrollToOutline(link: HTMLAnchorElement, heading: HTMLElement) {
  cancelOutlineScroll();
  const controller = new AbortController();
  outlineScroll = controller;
  const { signal } = controller;
  const from = window.scrollY;
  heading.tabIndex = -1;

  // Let Astro record the previous scroll position and update the fragment before animating.
  if (location.hash !== link.hash) await navigate(link.href, { sourceElement: link });
  if (signal.aborted || !heading.isConnected) return;

  const root = document.documentElement;
  const scroller = document.scrollingElement ?? root;
  const inset = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  const destination = heading.getBoundingClientRect().top + window.scrollY - inset;
  const to = Math.max(0, Math.min(destination, scroller.scrollHeight - scroller.clientHeight));
  const distance = to - from;
  const scroll = (top: number) => window.scrollTo({ top, behavior: 'instant' });
  const finish = () => {
    heading.scrollIntoView({ block: 'start', behavior: 'instant' });
    heading.focus({ preventScroll: true });
    outlineScroll = undefined;
  };

  if (reduceMotion.matches || Math.abs(distance) < 2) {
    finish();
    return;
  }

  scroll(from);
  const duration = Math.min(760, 300 + Math.abs(distance) * .08);
  let start: number | undefined;
  const draw = (now: number) => {
    if (signal.aborted) return;
    if (location.href !== link.href) {
      cancelOutlineScroll();
      return;
    }
    start ??= now;
    const time = (now - start) / duration;
    if (time >= 1) {
      finish();
      return;
    }
    const eased = time < .5 ? 4 * time ** 3 : 1 - (-2 * time + 2) ** 3 / 2;
    scroll(from + distance * eased);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

document.addEventListener('click', event => {
  const target = event.target as Element | null;
  if (target?.closest('#article-back-to-top')) {
    cancelOutlineScroll();
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    document.getElementById('article-sidebar-toggle')?.focus({ preventScroll: true });
    return;
  }
  const panelId = target?.closest<HTMLButtonElement>('button[data-popover-target]')?.dataset.popoverTarget;

  if (!compact.matches && panelId === 'article-sidebar') {
    const sidebar = document.getElementById(panelId);
    if (sidebar) setDesktopSidebar(sidebar, sidebarCollapsed);
    return;
  }

  const outlineLink = target?.closest<HTMLAnchorElement>('#article-outline a');
  if (outlineLink && !event.defaultPrevented && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    const heading = document.getElementById(decodeURIComponent(outlineLink.hash.slice(1)));
    if (!heading) return;
    event.preventDefault();
    const outline = document.getElementById('article-outline');
    if (compact.matches && outline) closePopover(outline);
    void scrollToOutline(outlineLink, heading);
    return;
  }

  if (!compact.matches) return;
  if (event.detail === 0 && (panelId === 'article-sidebar' || panelId === 'article-outline')) {
    const panel = document.getElementById(panelId);
    if (panel && isPopoverOpen(panel)) panel.querySelector<HTMLElement>('input:checked, a')?.focus();
  }

  const link = target?.closest<HTMLAnchorElement>('#article-sidebar a');
  const panel = link?.closest<HTMLElement>('[data-popover-panel]');
  if (panel) closePopover(panel);
});

document.addEventListener('keydown', event => {
  cancelOutlineScroll();
  if (event.key !== 'Escape') return;
  const panel = document.activeElement?.closest('#article-sidebar.is-open, #article-outline.is-open, #article-theme.is-open');
  if (panel) document.getElementById(panel.id + '-toggle')?.focus();
}, { capture: true });

let scrollFrame = 0;
function queueScrollProgress() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    const button = document.getElementById('article-back-to-top');
    const scroller = document.scrollingElement;
    if (!button || !scroller) return;

    const distance = scroller.scrollHeight - scroller.clientHeight;
    const offset = scroller.scrollTop;
    button.hidden = distance <= 0 || offset < Math.min(320, distance / 2);
    if (button.hidden) return;

    const percent = distance - offset < 1 ? 100 : 100 * offset / distance;
    button.style.setProperty('--article-progress', `${percent}%`);
    const description = document.getElementById('article-scroll-progress');
    const label = `已滚动 ${Math.round(percent)}%`;
    if (description && description.textContent !== label) description.textContent = label;
  });
}

const scrollSize = new ResizeObserver(queueScrollProgress);
function observeArticleScroll() {
  scrollSize.disconnect();
  if (!document.getElementById('article-back-to-top')) return;
  scrollSize.observe(document.body);
  queueScrollProgress();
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
document.addEventListener('astro:before-preparation', () => {
  cancelSidebarSwipe();
  cancelOutlineScroll();
  const sidebar = document.getElementById('article-sidebar');
  if (compact.matches && sidebar && isPopoverOpen(sidebar)) closePopover(sidebar);
});
window.addEventListener('pointerdown', cancelOutlineScroll, { passive: true });
window.addEventListener('wheel', cancelOutlineScroll, { passive: true });
window.addEventListener('scroll', queueScrollProgress, { passive: true });
window.addEventListener('resize', queueScrollProgress);
