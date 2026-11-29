// A click can start several effects on the same piece. The piece stays busy until its effects
// finish, while other pieces can react independently.
//
// The effects share a decision for each click. The first listener records whether the piece was
// busy, and the rest read that same answer even after one effect has claimed the piece.
const held = new WeakMap<Element, Set<string>>();
const decided = new WeakMap<Event, boolean>();

// Both layouts show the same pickup, so they share one click lock during an orientation change.
function pokeTarget(piece: Element): Element {
  const id = piece.getAttribute('data-piece-id');
  if (!id || !piece.hasAttribute('data-poke-rotate')) return piece;
  return piece.closest('.home-hero')?.querySelector(`[data-poke-rotate][data-piece-id="${CSS.escape(id)}"]`) ?? piece;
}

/** Claim a piece for one of its effects until that effect finishes. */
export function hold(piece: Element, effect: string): void {
  const target = pokeTarget(piece);
  const effects = held.get(target) ?? new Set<string>();
  effects.add(effect);
  held.set(target, effects);
}

/** Give the piece back once that effect is over, whether it finished or was torn down. */
export function release(piece: Element, effect: string): void {
  held.get(pokeTarget(piece))?.delete(effect);
}

/**
 * True when the piece was busy before this click. Each effect gets the same answer.
 */
export function blocked(event: Event, piece: Element): boolean {
  let value = decided.get(event);
  if (value === undefined) {
    value = (held.get(pokeTarget(piece))?.size ?? 0) > 0;
    decided.set(event, value);
  }
  return value;
}
