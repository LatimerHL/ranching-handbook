// A click plays a random clip for the piece, avoiding consecutive repeats. Each piece has its own
// player, so clips from different pieces can overlap. The lock in `./slime-poke` ignores further
// clicks on the same piece until its clip and motion have both finished.
//
// The clips start downloading during the loading preview and are kept as object URLs. If a clip
// is still missing when a slime is poked, the player can fetch it on demand.

import { slimeVoices } from '../data/slime-voice';
import { blocked, hold, release } from './slime-poke';

// Relative library path (`cotton/vo_cotton_hop_01.m4a`, `shared/...`) -> object URL for the bytes in hand.
export type VoiceClips = Map<string, string>;

export type VoiceLibrary = {
  clips: VoiceClips;
  // Resolves once every clip has settled, so a caller can keep the page loading until the audio is in hand.
  ready: Promise<void>;
};

export const slimeVoiceFiles = (): string[] => [...new Set(Object.values(slimeVoices).flat())];

// The clips must not crowd out the artwork that the entrance is waiting for: a handful of requests at
// a time, and low priority where the browser honours it.
const fetchConcurrency = 4;

export function preloadSlimeVoices(base: string | URL, signal: AbortSignal, cached?: ReadonlyMap<string, string>): VoiceLibrary {
  if (signal.aborted) return { clips: new Map(), ready: Promise.resolve() };
  const clips: VoiceClips = new Map(cached);

  const created: string[] = [];
  let disposed = false;

  const dispose = () => {
    disposed = true;
    for (const url of created) URL.revokeObjectURL(url);
    created.length = 0;
    clips.clear();
  };

  const pending = slimeVoiceFiles().filter(file => !clips.has(file));
  const load = async (file: string) => {
    try {
      const response = await fetch(new URL(file, base).href, { signal, priority: 'low' } as RequestInit);
      if (!response.ok || disposed) return;
      const url = URL.createObjectURL(await response.blob());
      if (disposed) {
        URL.revokeObjectURL(url);
        return;
      }
      created.push(url);
      clips.set(file, url);
    } catch {
      // A clip that fails to load stays on the network, and the poke that wants it fetches then.
    }
  };

  const ready = Promise.all(
    Array.from({ length: Math.min(fetchConcurrency, pending.length) }, async () => {
      while (!disposed && pending.length) await load(pending.shift()!);
    }),
  ).then(() => undefined);

  signal.addEventListener('abort', dispose, { once: true });

  return { clips, ready };
}

const pick = (item: string, key: string, last: Map<string, string>): string | undefined => {
  const clips = slimeVoices[item];
  if (!clips?.length) return undefined;
  if (clips.length === 1) return clips[0];
  let index = Math.floor(Math.random() * clips.length);
  // Re-roll the one clip that would repeat: a loop over a two-clip library is still random.
  if (clips[index] === last.get(key)) index = (index + 1) % clips.length;
  last.set(key, clips[index]);
  return clips[index];
};

export function mountSlimeVoice(hero: HTMLElement, preloaded?: VoiceClips): () => void {
  const players = new Map<string, HTMLAudioElement>();
  const last = new Map<string, string>();
  const speaking = new Map<string, () => void>();

  const playerFor = (item: string): HTMLAudioElement => {
    let player = players.get(item);
    if (!player) {
      player = new Audio();
      player.preload = 'none';
      players.set(item, player);
    }
    return player;
  };

  const onClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const piece = target.closest<HTMLElement>('[data-voice]');
    if (!piece) return;
    const item = piece.dataset.voice;
    const base = piece.closest<HTMLElement>('.home-key-art')?.dataset.voiceSrc;
    if (!item || !base) return;
    const pickup = piece.hasAttribute('data-poke-rotate');
    const key = pickup ? piece.dataset.pieceId ?? item : item;
    if (blocked(event, piece) || speaking.has(key)) return;
    const file = pick(item, key, last);
    if (!file) return;

    // The library entry is already relative to the voice root: `cotton/...` for the slime's own
    // clips, `shared/...` for the ones two slimes both use. The load step usually holds the bytes
    // already, so the click only has to start the element.
    const url = preloaded?.get(file) ?? `${base}${file}`;
    const player = playerFor(key);
    // Re-assigning the same source is treated as no change, so a repeat click only rewinds it.
    if (player.src !== url) player.src = url;
    else player.currentTime = 0;
    hold(piece, 'voice');
    const done = () => {
      if (speaking.get(key) !== done) return;
      speaking.delete(key);
      player.removeEventListener('ended', done);
      player.removeEventListener('error', done);
      release(piece, 'voice');
    };
    speaking.set(key, done);
    player.addEventListener('ended', done);
    player.addEventListener('error', done);
    void player.play().catch(done);
    // Let the rest of the page react to the same poke (a mouth, a squash) without knowing about audio.
    if (!pickup) piece.dispatchEvent(new CustomEvent('slime-voice', { bubbles: true, detail: { item, file, piece } }));
  };

  hero.addEventListener('click', onClick);

  return () => {
    hero.removeEventListener('click', onClick);
    for (const done of speaking.values()) done();
    for (const player of players.values()) {
      player.pause();
      player.removeAttribute('src');
    }
    players.clear();
  };
}
