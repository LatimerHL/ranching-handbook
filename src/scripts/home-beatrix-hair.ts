import { beatrixTipMotions, partMotions, type BeatrixStrandCurve, type BeatrixTipMotion } from '../data/slime-motion';
import { slimeRigs } from '../data/slime-parts';

type Point = { x: number; y: number };
type SourceMap = (x: number, y: number, index: number, source: Point) => boolean;

function smoothstep(value: number) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

function strandSwing(image: HTMLImageElement, tip: BeatrixTipMotion) {
  const sway = partMotions['beatrix.webp'].find(motion => motion.part === (tip.driver ?? tip.part));
  if (!sway) return () => 0;
  const driver = tip.driver === undefined ? image
    : image.closest('[data-rig="beatrix"]')?.querySelector(`[data-part="${tip.driver}"]`);
  const animation = driver?.closest('[data-motion]')?.getAnimations()[0];
  const radiansPerMs = 2 * Math.PI / sway.period;
  const lag = tip.lag * radiansPerMs;
  const follow = 0.62;
  // Bend relative to the current pose. The delayed pose keeps the tip travelling through
  // each reversal, and the normalization keeps the result inside the canvas padding.
  const amplitude = Math.hypot(Math.cos(lag) - follow, Math.sin(lag));
  return (now: number) => {
    const time = animation?.currentTime;
    const elapsed = typeof time === 'number' ? time : now;
    const phase = (elapsed - sway.offset) * radiansPerMs;
    const current = -Math.cos(phase);
    const delayed = -Math.cos(phase - lag);
    return (delayed - follow * current) / amplitude;
  };
}

function mountWarp(image: HTMLImageElement, canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  if (!context || !image.naturalWidth) return;

  const pad = Number(canvas.dataset.tipPad ?? 0);
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  context.drawImage(image, pad, pad);
  const frame = context.getImageData(0, 0, width, height);
  const source = new Float32Array(frame.data);
  // Interpolate premultiplied colors so transparent edge pixels do not introduce a halo.
  for (let i = 0; i < source.length; i += 4) {
    const alpha = source[i + 3] / 255;
    for (let channel = 0; channel < 3; channel++) source[i + channel] *= alpha;
  }

  canvas.hidden = false;
  image.dataset.tipActive = '';
  const point = { x: 0, y: 0 };
  function paint(sourceAt: SourceMap) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x;
        if (!sourceAt(x, y, index, point)) continue;
        const offset = index * 4;
        const { x: u, y: v } = point;
        const left = Math.floor(u);
        const top = Math.floor(v);
        if (left < 0 || top < 0 || left + 1 >= width || top + 1 >= height) {
          frame.data[offset + 3] = 0;
          continue;
        }
        const fx = u - left;
        const fy = v - top;
        const upper = (top * width + left) * 4;
        const lower = upper + width * 4;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const sample = (c: number) => source[upper + c] * w00 + source[upper + 4 + c] * w10
          + source[lower + c] * w01 + source[lower + 4 + c] * w11;
        const alpha = sample(3);
        frame.data[offset + 3] = alpha;
        if (alpha > 0) {
          for (let c = 0; c < 3; c++) frame.data[offset + c] = sample(c) * 255 / alpha;
        }
      }
    }
    context.putImageData(frame, 0, 0);
  }
  return {
    width, height, pad, paint,
    unmount() {
      canvas.hidden = true;
      delete image.dataset.tipActive;
    },
  };
}

function mountBend(image: HTMLImageElement, canvas: HTMLCanvasElement, bendAt: (x: number, y: number) => number) {
  const warp = mountWarp(image, canvas);
  if (!warp) return;
  const { width, height, pad } = warp;
  const bend = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) bend[y * width + x] = bendAt(x - pad, y - pad);
  }
  return {
    paint(swingX: number, swingY: number) {
      warp.paint((x, y, index, source) => {
        const amount = bend[index];
        if (!amount) return false;
        source.x = x - amount * swingX;
        source.y = y - amount * swingY;
        return true;
      });
    },
    unmount: warp.unmount,
  };
}

function mountCurvedStrand(image: HTMLImageElement, canvas: HTMLCanvasElement, curve: BeatrixStrandCurve, swingAt: (now: number) => number) {
  const warp = mountWarp(image, canvas);
  if (!warp) return;
  const { axis, points, anchoredLength } = curve;
  const [[rootX, rootY]] = points;
  const rest = [{ x: rootX, y: rootY }];
  const segments = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1];
    const [nextX, nextY] = points[i];
    const distance = Math.hypot(nextX - x, nextY - y);
    const steps = Math.ceil(distance / 4);
    const dx = (nextX - x) / steps;
    const dy = (nextY - y) / steps;
    for (let step = 1; step <= steps; step++) {
      segments.push({ dx, dy, midpoint: length + distance * (step - 0.5) / steps });
      rest.push({ x: x + dx * step, y: y + dy * step });
    }
    length += distance;
  }

  const angles = segments.map(segment => curve.angle * Math.PI / 180
    * smoothstep((segment.midpoint - anchoredLength) / (length - anchoredLength)));
  const bent = rest.map(point => ({ ...point }));
  const direction = Math.sign(rest[rest.length - 1][axis] - rest[0][axis]);
  const fixedEnd = rest[angles.findIndex(angle => angle !== 0)][axis];
  const extent = axis === 'x' ? warp.width : warp.height;
  const offsetX = new Float32Array(extent);
  const offsetY = new Float32Array(extent);
  return {
    paint(now: number) {
      const swing = swingAt(now);
      // Rotate each local tangent and carry its length forward from the fixed root.
      for (let i = 0; i < segments.length; i++) {
        const angle = angles[i] * swing;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const { dx, dy } = segments[i];
        bent[i + 1].x = bent[i].x + dx * cos - dy * sin;
        bent[i + 1].y = bent[i].y + dx * sin + dy * cos;
      }

      // Sample the original cross-sections in order along the bent centerline.
      let segment = 0;
      for (let i = 0; i < extent; i++) {
        const pixel = direction > 0 ? i : extent - 1 - i;
        const at = pixel - warp.pad;
        if ((at - fixedEnd) * direction <= 0) continue;
        while (segment < segments.length - 1 && (at - bent[segment + 1][axis]) * direction > 0) segment++;
        const first = bent[segment];
        const last = bent[segment + 1];
        const t = Math.min(1, Math.max(0, (at - first[axis]) / (last[axis] - first[axis])));
        const base = rest[segment];
        const step = segments[segment];
        offsetX[pixel] = base.x - first.x + t * (step.dx - (last.x - first.x));
        offsetY[pixel] = base.y - first.y + t * (step.dy - (last.y - first.y));
      }
      warp.paint((x, y, _index, source) => {
        const pixel = axis === 'x' ? x : y;
        if ((pixel - warp.pad - fixedEnd) * direction <= 0) return false;
        source.x = x + offsetX[pixel];
        source.y = y + offsetY[pixel];
        return true;
      });
    },
    unmount: warp.unmount,
  };
}

function mountRightBangsShadow(bang: HTMLImageElement, bendAt: (x: number, y: number) => number) {
  const shadow = bang.closest('[data-rig="beatrix"]')?.querySelector<HTMLImageElement>('img[data-part="right-bangs-shadow"]');
  const canvas = shadow?.nextElementSibling;
  const parts = slimeRigs['beatrix.webp'].frames?.parts;
  if (!shadow || !(canvas instanceof HTMLCanvasElement) || !parts) return;

  const shadowFrame = parts['right-bangs-shadow'];
  const bangFrame = parts['right-bangs'];
  return mountBend(shadow, canvas, (x, y) => {
    const spriteX = shadowFrame.x + x;
    const spriteY = shadowFrame.y + y;
    // The exposed lower edge and the contact at the cheek swing as a whole. Bend only the inner shadow.
    const cheek = 1 - smoothstep((spriteX - 284) / (297 - 284));
    const lowerEdge = 1 - smoothstep((spriteY - 166) / (178 - 166));
    return bendAt(spriteX - bangFrame.x, spriteY - bangFrame.y) * cheek * lowerEdge;
  });
}

function mountStrand(image: HTMLImageElement, canvas: HTMLCanvasElement, tip: BeatrixTipMotion) {
  const { naturalWidth, naturalHeight } = image;
  if (!naturalWidth) return;
  const swingAt = strandSwing(image, tip);
  if ('curve' in tip) return mountCurvedStrand(image, canvas, tip.curve, swingAt);
  const dx = tip.to[0] - tip.from[0];
  const dy = tip.to[1] - tip.from[1];
  const length = Math.hypot(dx, dy);
  const travelX = -dy / length * tip.travel * naturalWidth;
  const travelY = dx / length * tip.travel * naturalHeight;
  function bendAt(x: number, y: number) {
    const along = (x / naturalWidth - tip.from[0]) * dx + (y / naturalHeight - tip.from[1]) * dy;
    return smoothstep(along / (length * length));
  }

  const strand = mountBend(image, canvas, bendAt);
  if (!strand) return;
  const shadow = tip.part === 'right-bangs' ? mountRightBangsShadow(image, bendAt) : undefined;
  return {
    paint(now: number) {
      const swing = swingAt(now);
      strand.paint(travelX * swing, travelY * swing);
      shadow?.paint(travelX * swing, travelY * swing);
    },
    unmount() {
      strand.unmount();
      shadow?.unmount();
    },
  };
}

export function mountBeatrixHair(hero: HTMLElement) {
  const strands = [...hero.querySelectorAll<HTMLImageElement>('img[data-tip-motion]')].flatMap(image => {
    const tip = beatrixTipMotions.find(motion => motion.part === image.dataset.part);
    const scene = image.closest<HTMLElement>('.home-key-art');
    const canvas = image.nextElementSibling;
    if (!tip || !scene || !(canvas instanceof HTMLCanvasElement)) return [];
    const strand = mountStrand(image, canvas, tip);
    return strand ? [{ scene, ...strand }] : [];
  });
  if (!strands.length) return;

  const scenes = [...new Set(strands.map(strand => strand.scene))];
  const startedAt = performance.now();
  let frame = requestAnimationFrame(tick);
  function tick(now: number) {
    const visibleScenes = new Set(scenes.filter(scene => getComputedStyle(scene).visibility === 'visible'));
    for (const strand of strands) {
      if (visibleScenes.has(strand.scene)) strand.paint(now - startedAt);
    }
    frame = requestAnimationFrame(tick);
  }
  return () => {
    cancelAnimationFrame(frame);
    for (const strand of strands) strand.unmount();
  };
}
