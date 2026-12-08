const iconSelector = '.article-table-icon';
let unbind: (() => void) | undefined;

function bindTooltips() {
  unbind?.();
  const prose = document.querySelector('.prose');
  const tooltip = document.querySelector<HTMLElement>('.article-icon-tooltip');
  const header = document.querySelector('.article-page .top');
  if (!prose?.querySelector(iconSelector) || !tooltip) return;

  const events = new AbortController();
  const { signal } = events;
  let active: HTMLElement | null = null;
  let pinned = false;

  const dismiss = () => {
    active?.removeAttribute('data-tooltip-open');
    active = null;
    pinned = false;
    tooltip.removeAttribute('data-visible');
  };

  const position = () => {
    if (!active) return;
    const bounds = active.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportRight = viewportLeft + (viewport?.width ?? document.documentElement.clientWidth);
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const table = active.closest('table')?.getBoundingClientRect();
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    const left = Math.max(viewportLeft, table?.left ?? viewportLeft);
    const right = Math.min(viewportRight, table?.right ?? viewportRight);
    const top = Math.max(viewportTop, headerBottom);
    if (bounds.right <= left || bounds.left >= right || bounds.bottom <= top || bounds.top >= viewportBottom) {
      tooltip.removeAttribute('data-visible');
      return;
    }

    const gap = 6;
    tooltip.style.maxWidth = `${viewportRight - viewportLeft - 2 * gap}px`;
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const center = (Math.max(bounds.left, left) + Math.min(bounds.right, right)) / 2;
    const above = bounds.top - height - gap;
    const below = bounds.bottom + gap;
    const y = above >= top ? above : Math.min(below, viewportBottom - height - gap);
    tooltip.style.left = `${Math.max(viewportLeft + gap, Math.min(center - width / 2, viewportRight - width - gap))}px`;
    tooltip.style.top = `${y}px`;
    tooltip.setAttribute('data-visible', '');
  };

  const show = (icon: HTMLElement, pin = false) => {
    if (active !== icon) dismiss();
    active = icon;
    pinned = pin;
    icon.setAttribute('data-tooltip-open', '');
    tooltip.textContent = icon.getAttribute('aria-label');
    position();
  };

  // Use the shared mouse state so compatibility events from touch don't trigger hover.
  const hover = new MutationObserver(() => {
    const icon = prose.querySelector<HTMLElement>(`${iconSelector}[data-hover]`);
    if (icon && icon !== active) show(icon);
    else if (!icon && !pinned && !active?.matches(':focus-visible')) dismiss();
  });
  hover.observe(prose, { subtree: true, attributes: true, attributeFilter: ['data-hover'] });

  const iconFor = (target: EventTarget | null) => target instanceof Element
    ? target.closest<HTMLElement>(iconSelector)
    : null;

  prose.addEventListener('focusin', event => {
    const icon = iconFor(event.target);
    if (icon?.matches(':focus-visible') && icon !== active) show(icon);
  }, { signal });
  prose.addEventListener('focusout', event => {
    if (active && iconFor(event.target) === active && !active.hasAttribute('data-hover')) dismiss();
  }, { signal });

  document.addEventListener('click', event => {
    const icon = iconFor(event.target);
    const pin = event.detail === 0 || (event as PointerEvent).pointerType === 'touch' ||
      document.documentElement.dataset.input === 'touch';
    if (!icon || (pin && active === icon && pinned)) dismiss();
    else show(icon, pin);
  }, { signal });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss();
  }, { signal });
  const onScroll = () => {
    if (!pinned && active?.matches(':focus-visible')) position();
    else dismiss();
  };
  document.addEventListener('scroll', onScroll, { signal, passive: true, capture: true });
  window.visualViewport?.addEventListener('scroll', onScroll, { signal, passive: true });
  window.visualViewport?.addEventListener('resize', position, { signal });
  window.addEventListener('resize', position, { signal });
  window.addEventListener('blur', dismiss, { signal });

  unbind = () => {
    events.abort();
    hover.disconnect();
    dismiss();
    unbind = undefined;
  };
}

bindTooltips();
document.addEventListener('astro:before-swap', () => unbind?.());
document.addEventListener('astro:after-swap', bindTooltips);
