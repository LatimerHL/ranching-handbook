type Point = { x: number; y: number };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clampZoom = (scale: number) => Math.max(.5, Math.min(scale, 8));
const panKeys = new Map<string, Point>([
  ['ArrowLeft', { x: -28, y: 0 }],
  ['ArrowRight', { x: 28, y: 0 }],
  ['ArrowUp', { x: 0, y: -28 }],
  ['ArrowDown', { x: 0, y: 28 }],
]);
let unbind: (() => void) | undefined;

function bindImagePreview() {
  unbind?.();
  const prose = document.querySelector('.prose');
  const preview = document.querySelector<HTMLDialogElement>('.article-image-preview');
  const stage = preview?.querySelector<HTMLElement>('.article-image-preview-stage');
  const image = stage?.querySelector('img');
  const readout = preview?.querySelector('output');
  if (!prose || !preview || !stage || !image || !readout) return;

  const events = new AbortController();
  const { signal } = events;
  const pointers = new Map<number, Point>();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let x = 0;
  let y = 0;
  let scale = 1;
  let fitScale = 1;
  let zoomTarget = 1;
  let zoomFrame = 0;
  let sourceThumbnail: HTMLImageElement | undefined;
  let thumbnailBounds: DOMRect | undefined;
  let stageMotion: Animation | undefined;
  let dragging = false;
  let startedOnBackdrop = false;
  let pinchStartDistance = 1;
  let pinchStartScale = 1;

  const positionOf = ({ clientX, clientY }: PointerEvent) => ({ x: clientX, y: clientY });

  const render = () => {
    if (image.hidden) return;
    const displayedScale = fitScale * scale;
    image.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${displayedScale})`;
    const percentage = `${Math.round(displayedScale * 100)}%`;
    if (readout.value !== percentage) readout.value = percentage;
  };

  const panBy = (dx: number, dy: number) => {
    if (image.hidden) return;
    const limit = (viewport: number, size: number) => Math.max(0, viewport / 2 - 24, (size * fitScale * scale - viewport) / 2);
    const maxX = limit(preview.clientWidth, image.naturalWidth);
    const maxY = limit(preview.clientHeight, image.naturalHeight);
    // Zoom can move the image beyond the pan limits. Let it be dragged back without jumping.
    x = Math.max(Math.min(x, -maxX), Math.min(x + dx, Math.max(x, maxX)));
    y = Math.max(Math.min(y, -maxY), Math.min(y + dy, Math.max(y, maxY)));
    render();
  };

  const transformTo = (base: DOMRect, target: DOMRect) => {
    const viewport = preview.getBoundingClientRect();
    const centerX = viewport.left + viewport.width / 2;
    const centerY = viewport.top + viewport.height / 2;
    const scaleX = target.width / base.width;
    const scaleY = target.height / base.height;
    const dx = target.left + target.width / 2 - centerX - (base.left + base.width / 2 - centerX) * scaleX;
    const dy = target.top + target.height / 2 - centerY - (base.top + base.height / 2 - centerY) * scaleY;
    return `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`;
  };

  const fitToViewport = () => {
    if (!preview.hasAttribute('data-visible') || !image.complete || !image.naturalWidth || !image.naturalHeight ||
        image.currentSrc !== image.src) return;
    fitScale = Math.min(1, preview.clientWidth / image.naturalWidth, preview.clientHeight / image.naturalHeight);
    image.hidden = false;
    render();

    const origin = thumbnailBounds;
    thumbnailBounds = undefined;
    if (!origin?.width || !origin.height || reduceMotion.matches) return;

    const target = image.getBoundingClientRect();
    if (!target.width || !target.height) return;
    sourceThumbnail?.setAttribute('data-preview-source', '');
    stageMotion = stage.animate([{ transform: transformTo(target, origin) }, { transform: 'none' }], {
      duration: 320,
      easing: 'cubic-bezier(.3, .05, .23, 1)',
      fill: 'backwards',
    });
  };

  const setZoom = (nextScale: number) => {
    if (image.hidden) return;
    const oldScale = scale;
    scale = clampZoom(nextScale);
    const ratio = scale / oldScale;
    // x and y are measured from the viewport center, which stays fixed during zoom.
    x *= ratio;
    y *= ratio;
    render();
  };

  const stopZoom = () => {
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    zoomTarget = scale;
  };

  const zoomBy = (factor: number) => {
    if (image.hidden || !preview.hasAttribute('data-visible')) return;
    const nextScale = clampZoom(zoomTarget * factor);
    if (nextScale === zoomTarget) return;
    stopZoom();
    zoomTarget = nextScale;
    if (reduceMotion.matches) {
      setZoom(zoomTarget);
      return;
    }

    const initial = scale;
    const requested = performance.now();
    let started: number | undefined;
    const step = (now: number) => {
      started ??= Math.max(requested, now - 16);
      const progress = Math.max(0, Math.min((now - started) / 220, 1));
      const eased = 1 - (1 - progress) ** 3;
      setZoom(initial + (zoomTarget - initial) * eased);
      zoomFrame = progress < 1 ? requestAnimationFrame(step) : 0;
    };
    zoomFrame = requestAnimationFrame(step);
  };

  const returnToThumbnail = () => {
    if (!sourceThumbnail?.isConnected || image.hidden || reduceMotion.matches) return;
    const target = sourceThumbnail.getBoundingClientRect();
    const viewport = preview.getBoundingClientRect();
    if (!target.width || !target.height || target.right <= viewport.left || target.left >= viewport.right ||
        target.bottom <= viewport.top || target.top >= viewport.bottom) return;

    // Sample the current image before cancelling a reveal that may still be in flight.
    const current = image.getBoundingClientRect();
    stageMotion?.cancel();
    const base = image.getBoundingClientRect();
    sourceThumbnail.setAttribute('data-preview-source', '');
    return stage.animate([
      { transform: transformTo(base, current) },
      { transform: transformTo(base, target) },
    ], { duration: 280, easing: 'cubic-bezier(.3, .05, .23, 1)', fill: 'both' });
  };

  const finishClose = () => {
    if (preview.open) preview.close();
    preview.removeAttribute('data-visible');
    preview.removeAttribute('data-returning');
    stageMotion?.cancel();
    stageMotion = undefined;
    sourceThumbnail?.removeAttribute('data-preview-source');
    sourceThumbnail = undefined;
  };

  const closePreview = () => {
    if (!preview.hasAttribute('data-visible')) return;
    stopZoom();
    pointers.clear();
    thumbnailBounds = undefined;
    const returning = returnToThumbnail();
    if (returning) {
      stageMotion = returning;
      preview.setAttribute('data-returning', '');
    }
    preview.removeAttribute('data-visible');
    const actions = preview.getAnimations();
    if (returning) actions.push(returning);
    if (!actions.length) {
      finishClose();
      return;
    }
    void Promise.allSettled(actions.map(action => action.finished)).then(finishClose);
  };

  prose.addEventListener('click', event => {
    if (!(event.target instanceof Element) || preview.open) return;
    const button = event.target.closest<HTMLButtonElement>('.article-image-zoom');
    const thumbnail = button?.querySelector('img');
    if (!button || !thumbnail) return;

    x = y = 0;
    scale = zoomTarget = 1;
    pointers.clear();
    dragging = startedOnBackdrop = false;
    preview.removeAttribute('data-dragging');
    image.hidden = true;
    readout.value = '';
    image.src = thumbnail.currentSrc || thumbnail.src;
    image.alt = thumbnail.alt;
    button.focus({ preventScroll: true });
    sourceThumbnail = thumbnail;
    thumbnailBounds = thumbnail.getBoundingClientRect();
    preview.showModal();
    // Establish the transparent frame before starting the reveal.
    void preview.offsetWidth;
    preview.setAttribute('data-visible', '');
    fitToViewport();
  }, { signal });

  const requestClose = (event: Event) => {
    event.preventDefault();
    closePreview();
  };
  preview.addEventListener('cancel', requestClose, { signal });
  preview.addEventListener('submit', requestClose, { signal });
  preview.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const direction = event.target.closest<HTMLElement>('[data-preview-zoom]')?.dataset.previewZoom;
    if (direction) zoomBy(direction === 'in' ? 1.25 : 0.8);
  }, { signal });

  preview.addEventListener('wheel', event => {
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? preview.clientHeight : 1;
    zoomBy(Math.exp(-event.deltaY * units * .002));
  }, { signal, passive: false });

  preview.addEventListener('keydown', event => {
    const offset = panKeys.get(event.key);
    if (!offset || !preview.hasAttribute('data-visible')) return;
    event.preventDefault();
    stopZoom();
    panBy(offset.x, offset.y);
  }, { signal });

  preview.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2 || (event.target as Element).closest('.article-image-preview-controls')) return;
    const current = positionOf(event);
    const other = pointers.values().next().value;
    if (other) {
      dragging = true;
      pinchStartDistance = Math.max(1, distance(current, other));
      pinchStartScale = scale;
    } else {
      stopZoom();
      dragging = false;
      startedOnBackdrop = event.target === preview;
    }
    pointers.set(event.pointerId, current);
    preview.setPointerCapture(event.pointerId);
  }, { signal });

  preview.addEventListener('pointermove', event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const current = positionOf(event);
    if (!dragging && distance(previous, current) < 5) return;
    dragging = true;
    preview.setAttribute('data-dragging', '');

    pointers.set(event.pointerId, current);
    if (pointers.size === 2) {
      const [first, second] = pointers.values();
      setZoom(pinchStartScale * distance(first, second) / pinchStartDistance);
      zoomTarget = scale;
    } else {
      panBy(current.x - previous.x, current.y - previous.y);
    }
  }, { signal });

  const releasePointer = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    preview.removeAttribute('data-dragging');
    if (event.type === 'pointerup' && !dragging && startedOnBackdrop &&
        document.elementFromPoint(event.clientX, event.clientY) === preview) closePreview();
  };
  preview.addEventListener('pointerup', releasePointer, { signal });
  preview.addEventListener('pointercancel', releasePointer, { signal });
  preview.addEventListener('lostpointercapture', releasePointer, { signal });
  image.addEventListener('load', fitToViewport, { signal });
  window.addEventListener('resize', fitToViewport, { signal });
  window.visualViewport?.addEventListener('resize', fitToViewport, { signal });
  reduceMotion.addEventListener('change', () => {
    if (!reduceMotion.matches) return;
    stageMotion?.cancel();
    if (zoomFrame) setZoom(zoomTarget);
    stopZoom();
  }, { signal });

  unbind = () => {
    events.abort();
    stopZoom();
    finishClose();
    unbind = undefined;
  };
}

bindImagePreview();
document.addEventListener('astro:after-swap', bindImagePreview);
document.addEventListener('astro:before-swap', () => unbind?.());
