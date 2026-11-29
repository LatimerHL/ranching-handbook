// A poke makes a slime wobble like jelly: it gives, it overshoots, it settles.
//
// The squash pivots on a horizontal line through the sprite -- the line through the eyes, or the
// chicken's claws -- which is why the animation runs on the `.home-key-art-jelly` layer instead of
// the piece: the piece carries the geometry, the portrait rotation and the idle breathing, and the
// jelly layer only ever scales around that line.
// The give is quick and the sway back is slower, so the easing sits on the segments instead of on
// the whole animation: a single global ease would warp the offsets below into a different dance.
// A piece that is still wobbling, or still answering, ignores the poke instead of restarting: both
// effects share the same one-poke-at-a-time rule in `./slime-poke`.
import { blocked, hold, release } from './slime-poke';

const give = 'cubic-bezier(.2, .85, .3, 1)';
const settle = [
  { transform: 'scale(1, 1)', offset: 0, easing: give },
  { transform: 'scale(1.12, 0.84)', offset: 0.12, easing: give },
  { transform: 'scale(0.94, 1.09)', offset: 0.3, easing: give },
  { transform: 'scale(1.05, 0.96)', offset: 0.5, easing: give },
  { transform: 'scale(0.98, 1.02)', offset: 0.72, easing: give },
  { transform: 'scale(1, 1)', offset: 1 },
];
const settleMs = 620;
const shake = [
  { transform: 'rotate(0deg)' },
  { transform: 'rotate(7deg)' },
  { transform: 'rotate(-6deg)' },
  { transform: 'rotate(4deg)' },
  { transform: 'rotate(-2deg)' },
  { transform: 'rotate(0deg)' },
];
const shakeMs = 320;

function playPartReaction(piece: Element): () => void {
  const defaultCycles = piece.matches('[data-rig="flutter"]') ? 2 : 1;
  const tracks = [...piece.querySelectorAll('[data-poke-motion]')]
    .flatMap(part => {
      const cycles = Number(part.getAttribute('data-poke-motion')) || defaultCycles;
      return part.getAnimations().flatMap(animation => {
        const period = animation.effect?.getTiming().duration;
        return animation instanceof CSSAnimation && animation.playState === 'running' && typeof period === 'number'
          ? [{ animation, rate: animation.playbackRate, boostRate: 2 * period * cycles / settleMs }]
          : [];
      });
    });

  // Add extra cycles to the existing animation while keeping its current pose. The sine-squared
  // boost starts and ends at the idle speed.
  let frame = 0;
  const start = performance.now();
  const speedUp = (now: number) => {
    const progress = Math.min(1, Math.max(0, (now - start) / settleMs));
    const boost = Math.sin(Math.PI * progress) ** 2;
    for (const { animation, rate, boostRate } of tracks) {
      animation.updatePlaybackRate(rate + boostRate * boost);
    }
    if (progress < 1) frame = requestAnimationFrame(speedUp);
  };
  if (tracks.length) frame = requestAnimationFrame(speedUp);

  const tongue = piece.querySelector('[data-tongue]');
  const restingTongue = tongue && getComputedStyle(tongue).translate;
  const tongueAnimation = tongue?.animate([
    { translate: restingTongue, easing: 'ease-out' },
    { translate: '0% 0%', offset: 90 / settleMs },
    { translate: '0% 0%', offset: 500 / settleMs, easing: 'ease-in' },
    { translate: restingTongue },
  ], { duration: settleMs });

  return () => {
    cancelAnimationFrame(frame);
    for (const { animation, rate } of tracks) animation.updatePlaybackRate(rate);
    tongueAnimation?.cancel();
  };
}

export function mountSlimeJelly(hero: HTMLElement): () => void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Map<Element, () => void>();

  const onClick = (event: MouseEvent) => {
    if (reducedMotion.matches) return;
    // The artwork only becomes clickable once the entrance has handed the scene over.
    if (hero.hasAttribute('data-loading')) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    const piece = target.closest('[data-jelly], [data-poke-rotate]');
    if (!piece) return;
    // Mid-wobble, or still answering: either way this poke is spent before it starts.
    if (blocked(event, piece)) return;
    const body = piece.querySelector<HTMLElement>('.home-key-art-jelly');
    if (!body) return;

    const pickup = piece.hasAttribute('data-poke-rotate');
    const animation = pickup
      ? body.animate(shake, { duration: shakeMs, easing: 'ease-in-out' })
      : body.animate(settle, { duration: settleMs, easing: 'linear' });
    const stopReaction = pickup ? undefined : playPartReaction(piece);
    hold(piece, 'jelly');
    const done = () => {
      if (running.get(body) !== cancel) return;
      running.delete(body);
      stopReaction?.();
      release(piece, 'jelly');
    };
    const cancel = () => {
      animation.cancel();
      done();
    };
    running.set(body, cancel);
    animation.addEventListener('finish', done);
    animation.addEventListener('cancel', done);
  };

  const stopAll = () => running.forEach(cancel => cancel());
  const onMotionChange = () => {
    if (reducedMotion.matches) stopAll();
  };
  hero.addEventListener('click', onClick);
  reducedMotion.addEventListener('change', onMotionChange);

  return () => {
    hero.removeEventListener('click', onClick);
    reducedMotion.removeEventListener('change', onMotionChange);
    stopAll();
  };
}
