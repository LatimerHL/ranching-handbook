import { closePopover, isPopoverOpen, openPopover } from './input-shim';

const edgeWidth = 120;
const intent = 8;
const commitDistance = 64;
const flickDistance = 24;
const flickVelocity = .4;
const velocityWindow = 100;

type Sample = { time: number; x: number };
type Gesture = {
  pointerId: number;
  drawer: HTMLElement;
  startX: number;
  startY: number;
  wasOpen: boolean;
  width: number;
  dragging: boolean;
  distance: number;
  samples: Sample[];
};

type SidebarSwipeOptions = {
  isOpen?: (drawer: HTMLElement) => boolean;
  setOpen?: (drawer: HTMLElement, open: boolean) => void;
  onDragStart?: (drawer: HTMLElement) => void;
  width?: (drawer: HTMLElement) => number;
  touchOnly?: boolean;
};

function velocity(samples: Sample[]) {
  const last = samples[samples.length - 1];
  let first = last;
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    first = samples[index];
    if (last.time - first.time >= velocityWindow) break;
  }
  const elapsed = last.time - first.time;
  return elapsed < 16 ? 0 : (last.x - first.x) / elapsed;
}

export function bindSidebarSwipe(id: string, {
  isOpen = isPopoverOpen,
  setOpen = (drawer, open) => open ? openPopover(drawer) : closePopover(drawer),
  onDragStart,
  width = drawer => drawer.offsetWidth,
  touchOnly = false,
}: SidebarSwipeOptions = {}) {
  const root = document.documentElement;
  let gesture: Gesture | undefined;
  let suppressClick = false;

  const reset = () => {
    if (gesture?.dragging) {
      root.removeAttribute('data-drawer-dragging');
      root.style.removeProperty('--drawer-offset');
      root.style.removeProperty('--drawer-progress');
      root.style.removeProperty('--drawer-visible-width');
    }
    gesture = undefined;
  };

  window.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    reset();
    suppressClick = false;
    if (touchOnly && event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('dialog[open]')) return;
    const drawer = document.getElementById(id);
    if (!drawer) return;
    const open = isOpen(drawer);
    const limit = open ? drawer.getBoundingClientRect().right + 8 : edgeWidth;
    if (event.clientX > limit) return;
    const scroller = target?.closest(
      'table, pre, .article-table-header-scroll, ul:has(> li > ul img[src*="/collectibles/chimes/"])',
    );
    if (scroller && scroller.scrollWidth > scroller.clientWidth) return;

    const drawerWidth = width(drawer);
    if (!drawerWidth) return;
    gesture = {
      pointerId: event.pointerId,
      drawer,
      startX: event.clientX,
      startY: event.clientY,
      wasOpen: open,
      width: drawerWidth,
      dragging: false,
      distance: 0,
      samples: [{ time: event.timeStamp, x: event.clientX }],
    };
  }, { passive: true, capture: true });

  window.addEventListener('pointermove', event => {
    const drag = gesture;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < intent) return;
      if (Math.abs(dy) >= Math.abs(dx) || (drag.wasOpen ? dx >= 0 : dx <= 0)) {
        reset();
        return;
      }
      drag.dragging = true;
      suppressClick = true;
      root.setAttribute('data-drawer-dragging', id);
      onDragStart?.(drag.drawer);
    }
    drag.distance = dx;
    drag.samples.push({ time: event.timeStamp, x: event.clientX });
    if (drag.samples.length > 24) drag.samples.shift();

    const visibleWidth = Math.max(0, Math.min(drag.width, (drag.wasOpen ? drag.width : 0) + dx));
    root.style.setProperty('--drawer-offset', `${visibleWidth - drag.width}px`);
    root.style.setProperty('--drawer-progress', String(visibleWidth / drag.width));
    root.style.setProperty('--drawer-visible-width', `${visibleWidth}px`);
  }, { passive: true, capture: true });

  const finish = (event: PointerEvent, cancelled: boolean) => {
    const drag = gesture;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.dragging && drag.drawer.isConnected) {
      // Commit the current dragged position before switching back to the CSS transition.
      drag.drawer.getBoundingClientRect();
      const direction = drag.wasOpen ? -1 : 1;
      const distance = direction * drag.distance;
      const flick = distance >= flickDistance && direction * velocity(drag.samples) >= flickVelocity;
      if (!cancelled && (distance >= commitDistance || flick)) setOpen(drag.drawer, !drag.wasOpen);
    }
    reset();
  };

  window.addEventListener('pointerup', event => finish(event, false), { passive: true, capture: true });
  window.addEventListener('pointercancel', event => finish(event, true), { passive: true, capture: true });
  window.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.addEventListener('blur', reset);
  document.addEventListener('astro:before-swap', reset);

  return reset;
}
