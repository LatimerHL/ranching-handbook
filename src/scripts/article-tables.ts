let unbind: (() => void) | undefined;

function bindArticleTables() {
  unbind?.();
  const tables = document.querySelectorAll<HTMLTableElement>('.prose table');
  if (!tables.length) return;

  const events = new AbortController();
  const measurements = new Map<Element, () => void>();
  const observe = new ResizeObserver(entries => {
    for (const measure of new Set(entries.map(entry => measurements.get(entry.target)))) measure?.();
  });
  const finePointer = matchMedia('(any-pointer: fine)');
  const nativeClipping = CSS.supports('animation-timeline', '--article-table-scroll') &&
    CSS.supports('timeline-scope', '--article-table-scroll') &&
    CSS.supports('view-timeline-inset', '1px 0px') &&
    CSS.supports('animation-range', 'exit-crossing 0% exit-crossing calc(100% - 1px)');
  const scrollbarUpdates: (() => void)[] = [];
  const controlPositions: (() => void)[] = [];
  const usesPointer = () => {
    const input = document.documentElement.dataset.input;
    return input === 'mouse' || (input !== 'touch' && (finePointer.matches || navigator.maxTouchPoints === 0));
  };
  let showScrollbar = usesPointer();
  const updateInput = () => {
    const next = usesPointer();
    if (showScrollbar === next) return;
    showScrollbar = next;
    for (const update of scrollbarUpdates) update();
  };
  const inputObserver = new MutationObserver(updateInput);
  inputObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-input'] });
  finePointer.addEventListener('change', updateInput, { signal: events.signal });

  const positionTableControls = () => {
    for (const position of controlPositions) position();
  };
  document.addEventListener('scroll', event => {
    if (event.target !== document && !(event.target instanceof HTMLElement && event.target.matches('.article-scrollport'))) return;
    positionTableControls();
  }, { signal: events.signal, passive: true, capture: true });
  let headerFrame = 0;
  const root = document.documentElement;
  const syncFallbackClip = () => {
    headerFrame = 0;
    positionTableControls();
    const moving = root.getAnimations().some(animation =>
      'transitionProperty' in animation && animation.transitionProperty === '--article-header-reveal');
    if (moving) headerFrame = requestAnimationFrame(syncFallbackClip);
  };
  const headerObserver = nativeClipping ? undefined : new MutationObserver(() => {
    if (!headerFrame) headerFrame = requestAnimationFrame(syncFallbackClip);
  });
  headerObserver?.observe(root, { attributes: true, attributeFilter: ['data-article-header-hidden'] });

  for (const table of tables) {
    const frame = document.createElement('div');
    frame.className = 'article-table-frame';
    const clip = document.createElement('div');
    clip.className = 'article-table-clip';
    const body = document.createElement('div');
    body.className = 'article-table-body';
    table.before(frame);
    frame.append(clip);
    clip.append(body);
    body.append(table);

    const head = table.tHead;
    const lastRow = table.querySelector<HTMLTableRowElement>('tbody:last-of-type > tr:last-child');
    const cells = Array.from(head?.rows[0]?.cells ?? []);
    const columns = cells.map(() => document.createElement('col'));
    let stickyHeader: HTMLDivElement | undefined;
    let headerScroll: HTMLDivElement | undefined;
    let headerTable: HTMLTableElement | undefined;
    if (head && cells.length) {
      const headerArea = document.createElement('div');
      headerArea.className = 'article-table-header-area';
      stickyHeader = document.createElement('div');
      stickyHeader.className = 'article-table-sticky-header';
      headerScroll = document.createElement('div');
      headerScroll.className = 'article-table-header-scroll';
      headerScroll.tabIndex = -1;
      headerTable = document.createElement('table');
      headerTable.className = 'article-table-header-copy';
      headerTable.setAttribute('aria-hidden', 'true');
      headerTable.inert = true;
      const colgroup = document.createElement('colgroup');
      colgroup.append(...columns);
      headerTable.append(colgroup, head.cloneNode(true));
      headerScroll.append(headerTable);
      stickyHeader.append(headerScroll);
      headerArea.append(stickyHeader);
      frame.prepend(headerArea);
    }

    const scrollbar = document.createElement('input');
    scrollbar.className = 'article-table-scrollbar';
    scrollbar.type = 'range';
    scrollbar.min = '0';
    scrollbar.hidden = true;
    scrollbar.setAttribute('aria-label', '横向滚动表格');
    frame.append(scrollbar);

    let headerOffset = 0;
    const syncScroll = () => {
      const offset = table.scrollLeft;
      const end = table.scrollWidth - table.clientWidth;
      frame.toggleAttribute('data-can-scroll-left', offset > 1);
      frame.toggleAttribute('data-can-scroll-right', offset < end - 1);
      if (headerScroll) {
        if (headerScroll.scrollLeft !== offset) headerScroll.scrollLeft = offset;
        headerOffset = headerScroll.scrollLeft;
      }
      if (!scrollbar.hidden && end > 1) {
        scrollbar.valueAsNumber = Math.round(offset);
        scrollbar.setAttribute('aria-valuetext', `${Math.round(offset / end * 100)}%`);
      }
    };

    let previousCoveredHeight = 0;
    const positionControls = () => {
      if (!nativeClipping && stickyHeader) {
        const top = table.getBoundingClientRect().top;
        const header = stickyHeader.getBoundingClientRect();
        const coveredHeight = header.top > top + .5 ? header.bottom - top : 0;
        if (coveredHeight !== previousCoveredHeight) {
          if (coveredHeight > 0) body.style.setProperty('--table-covered-height', `${coveredHeight}px`);
          else body.style.removeProperty('--table-covered-height');
          previousCoveredHeight = coveredHeight;
        }
      }
      scrollbar.toggleAttribute('data-floating', !scrollbar.hidden && scrollbar.getBoundingClientRect().top < table.getBoundingClientRect().bottom - .5);
    };
    controlPositions.push(positionControls);

    const updateScrollbar = () => {
      const width = table.clientWidth;
      const content = table.scrollWidth;
      scrollbar.hidden = !showScrollbar || content <= width + 1;
      frame.toggleAttribute('data-desktop-scrollbar', !scrollbar.hidden);
      if (!scrollbar.hidden) {
        const trackWidth = Math.max(1, width - 6);
        scrollbar.max = String(content - width);
        const thumbWidth = Math.min(trackWidth, Math.max(26, trackWidth * width / content));
        scrollbar.style.setProperty('--article-scrollbar-thumb', `${thumbWidth}px`);
      }
      syncScroll();
      positionControls();
    };
    scrollbarUpdates.push(updateScrollbar);

    const measure = () => {
      if (head && stickyHeader && headerTable) {
        const bounds = head.getBoundingClientRect();
        const end = lastRow?.getBoundingClientRect().top ?? bounds.bottom;
        const span = Math.max(bounds.height, end - bounds.top);
        frame.style.setProperty('--table-header-height', `${bounds.height}px`);
        frame.style.setProperty('--table-header-span', `${span}px`);
        if (nativeClipping) frame.toggleAttribute('data-scroll-clip', span > bounds.height);
        headerTable.style.inlineSize = `${bounds.width}px`;
        cells.forEach((cell, index) => {
          columns[index].style.inlineSize = `${cell.getBoundingClientRect().width}px`;
          const copy = headerTable?.tHead?.rows[0].cells[index];
          if (copy) copy.style.whiteSpace = getComputedStyle(cell).whiteSpace;
        });
      }
      updateScrollbar();
    };

    for (const target of [table, ...cells, ...(lastRow ? [lastRow] : [])]) {
      measurements.set(target, measure);
      observe.observe(target);
    }
    table.addEventListener('scroll', syncScroll, { signal: events.signal, passive: true });
    headerScroll?.addEventListener('scroll', () => {
      if (!headerScroll || headerScroll.scrollLeft === headerOffset) return;
      table.scrollLeft = headerScroll.scrollLeft;
      syncScroll();
    }, { signal: events.signal, passive: true });
    scrollbar.addEventListener('input', () => {
      table.scrollLeft = scrollbar.valueAsNumber;
      syncScroll();
    }, { signal: events.signal });
    scrollbar.addEventListener('wheel', event => {
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta) return;
      event.preventDefault();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? table.clientWidth : 1;
      table.scrollLeft += delta * units;
      syncScroll();
    }, { signal: events.signal, passive: false });
    measure();
  }

  unbind = () => {
    events.abort();
    observe.disconnect();
    inputObserver.disconnect();
    headerObserver?.disconnect();
    cancelAnimationFrame(headerFrame);
    unbind = undefined;
  };
}

bindArticleTables();
document.addEventListener('astro:before-swap', () => unbind?.());
document.addEventListener('astro:after-swap', bindArticleTables);
