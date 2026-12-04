import { slimeVoiceFiles, type VoiceClips } from './home-slime-voice';

type PreparedMedia = {
  graphicsReady: boolean;
  images: { placeholder: HTMLImageElement; ready: HTMLImageElement }[];
  voices: VoiceClips;
  controller: AbortController;
  detach: () => void;
};

const preparedMedia = new WeakMap<HTMLElement, PreparedMedia>();
export const homeGraphicsReady = 'home:graphics-ready';

async function readCachedMedia(url: string, signal: AbortSignal): Promise<Blob | undefined> {
  try {
    const response = await fetch(url, { cache: 'only-if-cached', mode: 'same-origin', signal });
    if (response.status !== 200) return;

    // Cache-only fetch can return stale data. Let the normal request revalidate it instead.
    const control = response.headers.get('cache-control') ?? '';
    if (/(?:^|,)\s*(?:no-cache|no-store)\b/i.test(control)) return;
    const maxAge = control.match(/(?:^|,)\s*max-age=(\d+)/i);
    const date = Date.parse(response.headers.get('date') ?? '');
    const age = Math.max(Number(response.headers.get('age') ?? 0) * 1000, Date.now() - date);
    const lifetime = maxAge ? Number(maxAge[1]) * 1000 : Date.parse(response.headers.get('expires') ?? '') - date;
    if (!(age < lifetime)) return;
    return await response.blob();
  } catch {
    // A cache miss or a browser without cache-only fetch follows the normal loading path.
  }
}

export async function prepareCachedHomeMedia(hero: HTMLElement, base: URL, navigation: AbortSignal) {
  if (navigation.aborted) return;

  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  const detach = () => navigation.removeEventListener('abort', cancel);
  navigation.addEventListener('abort', cancel, { once: true });
  const imageUrls = new Map<string, Promise<Blob | undefined>>();
  const objectUrls = new Map<string, string>();
  const voices: VoiceClips = new Map();
  signal.addEventListener('abort', () => {
    for (const url of objectUrls.values()) URL.revokeObjectURL(url);
    for (const url of voices.values()) URL.revokeObjectURL(url);
  }, { once: true });

  const prepareImage = async (image: HTMLImageElement) => {
    const url = new URL(image.getAttribute('src')!, base).href;
    let cached = imageUrls.get(url);
    if (!cached) {
      cached = readCachedMedia(url, signal);
      imageUrls.set(url, cached);
    }
    const blob = await cached;
    if (!blob || signal.aborted) return;

    let source = objectUrls.get(url);
    if (!source) {
      source = URL.createObjectURL(blob);
      objectUrls.set(url, source);
    }
    const ready = new Image();
    for (const { name, value } of image.attributes) {
      if (name !== 'src') ready.setAttribute(name, value);
    }
    ready.dataset.originalSrc = url;
    ready.src = source;
    try {
      await ready.decode();
    } catch {
      return;
    }
    if (!signal.aborted) return { placeholder: image, ready };
  };

  const images = [...hero.querySelectorAll<HTMLImageElement>('.home-key-art img[src]')];
  const prepareGraphics = async () => {
    const sky = hero.querySelector<HTMLImageElement>('.home-key-art-preview-sky[src]');
    if (!sky) return [];
    const skyUrl = new URL(sky.getAttribute('src')!, base).href;
    // The preview sky is requested on every visit. A miss avoids probing the rest of the artwork.
    const skyBlob = await readCachedMedia(skyUrl, signal);
    if (!skyBlob || signal.aborted) return [];
    imageUrls.set(skyUrl, Promise.resolve(skyBlob));
    return Promise.all(images.map(prepareImage));
  };

  // Audio has its own cache hits, even when the artwork misses or needs revalidation.
  const voiceSrc = hero.querySelector<HTMLElement>('.home-key-art')?.dataset.voiceSrc;
  const voiceBase = voiceSrc ? new URL(voiceSrc, base) : undefined;
  const clips = voiceBase ? slimeVoiceFiles().map(async file => {
    const clip = await readCachedMedia(new URL(file, voiceBase).href, signal);
    if (clip && !signal.aborted) voices.set(file, URL.createObjectURL(clip));
  }) : [];
  const [decoded] = await Promise.all([
    prepareGraphics(),
    Promise.all(clips),
  ]);
  if (signal.aborted) return;
  const readyImages = decoded.filter(image => image !== undefined);
  if (!readyImages.length && !voices.size) {
    detach();
    controller.abort();
    return;
  }
  // Keep the decoded nodes in the active document until Astro swaps in the new hero.
  for (const { placeholder } of readyImages) placeholder.removeAttribute('src');
  preparedMedia.set(hero, { graphicsReady: readyImages.length === images.length, images: readyImages, voices, controller, detach });
}

export function takePreparedHomeMedia(hero: HTMLElement) {
  const prepared = preparedMedia.get(hero);
  if (!prepared) return;
  applyPreparedHomeGraphics(hero);
  preparedMedia.delete(hero);
  prepared.detach();
  if (prepared.controller.signal.aborted) return;
  return prepared;
}

export function revealHomeGraphics(hero: HTMLElement) {
  const wasLoading = hero.hasAttribute('data-loading');
  for (const rig of hero.querySelectorAll('[data-rig-pending]')) rig.removeAttribute('data-rig-pending');
  hero.removeAttribute('data-loading');
  hero.removeAttribute('data-show-loading');
  if (wasLoading) hero.dispatchEvent(new Event(homeGraphicsReady));
}

export function applyPreparedHomeGraphics(hero: HTMLElement) {
  const prepared = preparedMedia.get(hero);
  if (!prepared || prepared.controller.signal.aborted) return;
  for (const { placeholder, ready } of prepared.images) placeholder.replaceWith(ready);
  prepared.images.length = 0;
  if (prepared.graphicsReady) revealHomeGraphics(hero);
}
