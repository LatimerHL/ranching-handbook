import { iconStackLayout } from '../article-icon-layout.mjs';

const stackSizes = new WeakMap<Element, number>();

function packIcons(stack: HTMLElement, width: number) {
  if (!stack.isConnected || width <= 0 || stackSizes.get(stack) === width) return;
  stackSizes.set(stack, width);

  const style = getComputedStyle(stack);
  const baseSize = parseFloat(style.fontSize);
  const gap = parseFloat(style.rowGap);
  const minSize = baseSize * .8;
  const capacity = Math.max(1, Math.floor((width + gap) / (minSize + gap)));
  const { columns, positions } = iconStackLayout(stack.children.length, capacity);
  const size = Math.min(baseSize, (width - gap * (columns - 1)) / columns);

  stack.style.setProperty('--stack-icon-size', `${size}px`);
  stack.style.setProperty('--stack-tracks', String(2 * columns));
  stack.toggleAttribute('data-icons-shrunk', size < baseSize);

  positions.forEach(({ row, column }, index) => {
    const icon = stack.children[index] as HTMLElement;
    icon.style.gridRowStart = String(row);
    icon.style.gridColumnStart = String(column);
  });
}

const observer = new ResizeObserver(entries => {
  // Reflow from a new row count belongs in the next frame, outside resize delivery.
  requestAnimationFrame(() => {
    for (const { target, contentRect: { width } } of entries) {
      if (target instanceof HTMLElement) packIcons(target, width);
    }
  });
});

function observeStacks() {
  for (const stack of document.querySelectorAll('.article-icon-stack')) observer.observe(stack);
}

observeStacks();
document.addEventListener('astro:after-swap', observeStacks);
document.addEventListener('astro:before-swap', () => observer.disconnect());
