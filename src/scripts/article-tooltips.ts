const noteSelector = '.article-table-note';
const triggerSelector = `:is(.article-table-icon, ${noteSelector})`;
let unbind: (() => void) | undefined;

function bindTooltips() {
  unbind?.();
  const prose = document.querySelector('.prose');
  const tooltip = document.querySelector<HTMLElement>('.article-icon-tooltip');
  const message = tooltip?.querySelector('.article-tooltip-message');
  const header = document.querySelector('.article-page .top');
  if (!prose?.querySelector(triggerSelector) || !tooltip || !message) return;

  const events = new AbortController();
  const { signal } = events;
  let active: HTMLElement | null = null;
  let anchor: HTMLElement | null = null;
  let pinned = false;
  let closeFrame = 0;

  const dismiss = () => {
    cancelAnimationFrame(closeFrame);
    closeFrame = 0;
    anchor?.removeAttribute('data-tooltip-open');
    active = null;
    anchor = null;
    pinned = false;
    tooltip.removeAttribute('data-visible');
  };

  const position = () => {
    if (!anchor) return;
    const bounds = anchor.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportRight = viewportLeft + (viewport?.width ?? document.documentElement.clientWidth);
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const table = (anchor.closest('.article-table-header-scroll') ?? anchor.closest('table'))?.getBoundingClientRect();
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    const left = Math.max(viewportLeft, table?.left ?? viewportLeft);
    const right = Math.min(viewportRight, table?.right ?? viewportRight);
    const top = Math.max(viewportTop, headerBottom);
    if (bounds.right <= left || bounds.left >= right || bounds.bottom <= top || bounds.top >= viewportBottom) {
      tooltip.removeAttribute('data-visible');
      return;
    }

    const gap = 6;
    tooltip.style.setProperty('--tooltip-available-width', `${viewportRight - viewportLeft - 2 * gap}px`);
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const center = (Math.max(bounds.left, left) + Math.min(bounds.right, right)) / 2;
    const above = bounds.top - height - gap;
    const below = bounds.bottom + gap;
    const y = above >= top ? above : Math.min(below, viewportBottom - height - gap);
    tooltip.style.left = `${Math.max(viewportLeft + gap, Math.min(center - width / 2, viewportRight - width - gap))}px`;
    tooltip.style.top = `${y}px`;
    tooltip.setAttribute('data-visible', '');
  };

  const show = (trigger: HTMLElement, pin = false) => {
    if (active !== trigger) dismiss();
    active = trigger;
    pinned = pin;
    const note = trigger.dataset.tableNote;
    const cell = note && trigger.closest('button') ? trigger.closest('th') : null;
    const headerCopy = cell?.closest('.article-table-frame')?.querySelector<HTMLElement>(
      `.article-table-header-copy th:nth-child(${cell.cellIndex + 1}) ${noteSelector}`,
    );
    anchor = headerCopy ?? trigger;
    anchor.setAttribute('data-tooltip-open', '');
    tooltip.toggleAttribute('data-annotation', note !== undefined);
    const template = trigger.querySelector('template');
    if (template) message.replaceChildren(template.content.cloneNode(true));
    else message.textContent = note ?? trigger.getAttribute('aria-label');
    position();
  };

  const canDismiss = () => active && !pinned && !active.matches(':focus-visible') &&
    !anchor?.hasAttribute('data-hover') && !tooltip.hasAttribute('data-hover');

  // Use the shared mouse state so compatibility events from touch don't trigger hover.
  const hover = new MutationObserver(() => {
    const trigger = prose.querySelector<HTMLElement>(`${triggerSelector}[data-hover]`);
    if (trigger && trigger !== active && trigger !== anchor) {
      show(trigger);
    } else if (!trigger && canDismiss()) {
      if (!active?.matches(noteSelector)) dismiss();
      // The pointer can leave the heading before the floating annotation receives hover.
      else if (!closeFrame) closeFrame = requestAnimationFrame(() => {
        closeFrame = 0;
        if (canDismiss()) dismiss();
      });
    }
  });
  const hoverOptions = { attributes: true, attributeFilter: ['data-hover'] };
  hover.observe(prose, { ...hoverOptions, subtree: true });
  hover.observe(tooltip, hoverOptions);

  const triggerFor = (target: EventTarget | null) => target instanceof Element
    ? target.closest<HTMLElement>(triggerSelector)
    : null;

  prose.addEventListener('focusin', event => {
    const trigger = triggerFor(event.target);
    if (trigger?.matches(':focus-visible') && trigger !== active) show(trigger);
  }, { signal });
  prose.addEventListener('focusout', event => {
    // A tap inside a pinned note can blur its button without focusing another control.
    if (pinned && active?.matches(noteSelector) && !event.relatedTarget) return;
    if (active && triggerFor(event.target) === active &&
        !anchor?.hasAttribute('data-hover') && !tooltip.hasAttribute('data-hover')) dismiss();
  }, { signal });

  document.addEventListener('pointerdown', event => {
    if (!active?.matches(noteSelector) || !(event.target instanceof Node) || tooltip.contains(event.target)) return;
    const trigger = triggerFor(event.target);
    if (trigger !== active && trigger !== anchor) dismiss();
  }, { signal, capture: true });

  document.addEventListener('click', event => {
    if (event.target instanceof Node && tooltip.contains(event.target)) return;
    const trigger = triggerFor(event.target);
    const pin = event.detail === 0 || (event as PointerEvent).pointerType === 'touch' ||
      document.documentElement.dataset.input === 'touch';
    if (!trigger || (pin && (active === trigger || anchor === trigger) && pinned)) dismiss();
    else show(trigger, pin);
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
