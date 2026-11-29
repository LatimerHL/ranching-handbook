/**
 * Layered cut-outs for the characters on the home key art. Every layer was authored on the same canvas as
 * the flat sprite it replaces, so a rig can stand in for that sprite without touching its placement,
 * scale or rotation -- the layers stay registered to each other, which is what lets one of them move
 * without tearing away from the rest.
 *
 * `layers` runs bottom to top: side fins and tails sit behind the body, ears and crowns in front of it.
 * Swappable faces are drawn last by default. `faceParts` places them within the stack.
 */
export type SlimeRig = {
  /** Folder under `assets/home-scene/parts/`. */
  item: string;
  /** Layer file stems, bottom to top, without the face layers. */
  layers: string[];
  /**
   * Layers that stay in the document but out of sight until something animates them in. A rig's
   * layers are still drawn in the order above, so a hidden layer keeps its place in the stack: the
   * ringtail's tongue is tucked behind its lips and only slides out when the mouth opens.
   */
  hidden?: string[];
  /** Face state shown at rest. Defaults to `eyes`; false omits the default face pair. */
  face?: 'eyes' | 'wink' | false;
  /** Parts in `layers` that show together in each face state. */
  faceParts?: Record<string, 'eyes' | 'wink'>;
  /** Original sprite canvas and the positions of trimmed files within it, in pixels. */
  frames?: {
    canvas: { width: number; height: number };
    parts: Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

/**
 * Keyed by the flat sprite a rig replaces, i.e. the `file` field in home-scene*.json.
 *
 * `batty` deliberately rests on its open eyes: the flat artwork has it winking, and that wink is an
 * expression it can hold whenever it blinks -- not the face it needs to advertise all the time.
 */
export const slimeRigs: Record<string, SlimeRig> = {
  'beatrix.webp': {
    item: 'beatrix',
    // Left fringe (2) sits over the main bang (3). The inner side lock (11) covers the left bang
    // shadow and sits below the outer strand (10). The right back lock (12) covers the right bang shadow.
    layers: [
      'ponytail', 'body', 'right-flyaway', 'eye-base', 'left-bangs-shadow', 'left-side-lock', 'left-outer-strand',
      'right-bangs-shadow', 'right-back-lock', 'face-details', 'wink', 'right-bangs', 'left-bangs', 'left-fringe', 'tuft',
    ],
    faceParts: { 'eye-base': 'eyes', 'face-details': 'eyes', wink: 'wink' },
    frames: {
      canvas: { width: 760, height: 1124 },
      parts: {
        'ponytail': { x: 36, y: 91, width: 139, height: 214 },
        'body': { x: 30, y: 55, width: 697, height: 1054 },
        'right-flyaway': { x: 265, y: 51, width: 64, height: 68 },
        'right-back-lock': { x: 215, y: 46, width: 103, height: 148 },
        'left-side-lock': { x: 118, y: 52, width: 102, height: 201 },
        'left-outer-strand': { x: 111, y: 70, width: 71, height: 124 },
        'eye-base': { x: 172, y: 141, width: 118, height: 54 },
        'right-bangs-shadow': { x: 261, y: 124, width: 45, height: 76 },
        'left-bangs-shadow': { x: 151, y: 84, width: 95, height: 145 },
        'face-details': { x: 172, y: 129, width: 118, height: 68 },
        'wink': { x: 172, y: 129, width: 110, height: 68 },
        'right-bangs': { x: 224, y: 54, width: 104, height: 126 },
        'left-bangs': { x: 145, y: 53, width: 97, height: 163 },
        'left-fringe': { x: 127, y: 78, width: 114, height: 81 },
        'tuft': { x: 165, y: 6, width: 61, height: 57 },
      },
    },
  },
  'background-slimes/angler-slime.webp': {
    item: 'angler',
    layers: ['sidefin1', 'body', 'sidefin2', 'upperfin', 'light_stick', 'light'],
  },
  'background-slimes/honey-slime.webp': {
    item: 'honey',
    // The two drip blobs are not part of the stack: the home script sheds them from the underside as
    // falling drops, so a static blob stuck to the body would double up with them.
    layers: ['body', 'crown'],
  },
  'background-slimes/ringtail-slime.webp': {
    item: 'ringtail',
    // The muzzle layer is the lips; the nose layer is the tongue that pokes out of them. The lips
    // have to paint over the tongue so it can be drawn out from under them, and the tongue itself
    // stays retracted until the mouth opens, which is why the flat face shows no tongue.
    layers: ['tail', 'ear_left', 'ear_top', 'body', 'nose', 'muzzle'],
    hidden: ['nose'],
  },
  'foreground/slimes/batty-slime.webp': {
    item: 'batty',
    // wing1 is the small left wing: the redrawn art carries it further down the flank so it can tuck
    // under the body and swing there without the seam showing, so it paints below the body, not above.
    layers: ['wing1', 'ear1', 'ear2', 'body', 'wing2'],
    face: 'eyes',
  },
  'foreground/slimes/flutter-slime.webp': {
    item: 'flutter',
    layers: ['wing1', 'wing2', 'body', 'antenna1', 'antenna2'],
  },
  'foreground/slimes/pink-slime.webp': {
    item: 'pink',
    layers: ['body'],
  },
  'foreground/slimes/cotton-slime.webp': {
    item: 'cotton',
    layers: ['ear2', 'body', 'ear1', 'tentacle1', 'tentacle2', 'tentacle3', 'tentacle4'],
  },
};
