// Batty and ringtail flick one ear at irregular intervals and both ears on a click.
import { blocked } from './slime-poke';

const firstDelayMs = 2600;
const gapMs: [number, number] = [4200, 9000];
const flickMs = 520;
const ringtailClickStrength = 2.5;
const ease = 'cubic-bezier(.3, .7, .4, 1)';

const between = ([min, max]: [number, number]) => min + Math.random() * (max - min);

export function mountSlimeTwitch(hero: HTMLElement): () => void {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const timers = new Set<number>();
  const running = new Map<HTMLElement, Animation>();

  const flick = (ear: HTMLElement, strength = 1) => {
    const style = getComputedStyle(ear);
    const swing = parseFloat(style.getPropertyValue('--swing'));
    const angle = (Number.isFinite(swing) ? swing : 10) * strength;
    const start = style.rotate === 'none' ? '0deg' : style.rotate;
    running.get(ear)?.cancel();
    const animation = ear.animate([
      { rotate: start, offset: 0, easing: ease },
      { rotate: `${-angle}deg`, offset: 0.18, easing: ease },
      { rotate: `${angle * 0.45}deg`, offset: 0.46, easing: ease },
      { rotate: `${-angle * 0.2}deg`, offset: 0.7, easing: ease },
      { rotate: '0deg', offset: 1 },
    ], { duration: flickMs, easing: 'linear' });
    running.set(ear, animation);
    const done = () => {
      if (running.get(ear) === animation) running.delete(ear);
    };
    animation.addEventListener('finish', done);
    animation.addEventListener('cancel', done);
  };

  // One slime, one loop: pick an ear from the pieces that are actually on screen, flick it, then wait
  // a random while. A hidden scene (the other orientation) or a loading page skips the flick but
  // keeps the slot, so nothing piles up behind a hidden page.
  const schedule = (ears: HTMLElement[], owner: HTMLElement, delay: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      const scene = owner.closest('.home-key-art');
      const skipped = reducedMotion.matches
        || document.visibilityState !== 'visible'
        || ears.some(ear => running.has(ear))
        || !scene
        || getComputedStyle(scene).visibility !== 'visible';
      if (!skipped) flick(ears[Math.floor(Math.random() * ears.length)]);
      schedule(ears, owner, between(gapMs));
    }, delay);
    timers.add(id);
  };

  const groups = new Map<HTMLElement, HTMLElement[]>();
  hero.querySelectorAll<HTMLElement>('.home-key-art-piece[data-jelly] [data-motion="twitch"]')
    .forEach(ear => {
      const piece = ear.closest<HTMLElement>('.home-key-art-piece');
      if (!piece) return;
      const ears = groups.get(piece) ?? [];
      ears.push(ear);
      groups.set(piece, ears);
    });

  groups.forEach((ears, piece) => schedule(ears, piece, firstDelayMs + between([0, gapMs[1]])));

  const onClick = (event: MouseEvent) => {
    if (reducedMotion.matches || hero.hasAttribute('data-loading') || !(event.target instanceof Element)) return;
    const piece = event.target.closest<HTMLElement>('.home-key-art-piece');
    const ears = piece && groups.get(piece);
    if (!piece || !ears || blocked(event, piece)) return;
    const strength = piece.dataset.rig === 'ringtail' ? ringtailClickStrength : 1;
    for (const ear of ears) flick(ear, strength);
  };

  const stopFlicks = () => {
    running.forEach(animation => animation.cancel());
    running.clear();
  };
  const onMotionChange = () => {
    if (reducedMotion.matches) stopFlicks();
  };
  hero.addEventListener('click', onClick);
  reducedMotion.addEventListener('change', onMotionChange);

  return () => {
    hero.removeEventListener('click', onClick);
    reducedMotion.removeEventListener('change', onMotionChange);
    timers.forEach(id => window.clearTimeout(id));
    timers.clear();
    stopFlicks();
    groups.clear();
  };
}
