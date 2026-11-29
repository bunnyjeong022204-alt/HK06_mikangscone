import type { SpeciesAnimationDef, SpeciesConfig } from '../shared/speciesSchema';
import type { PetRenderer } from './PetRenderer';
import type { Vec2 } from './types';

export const turnDuration = 300;
const turnSheets = new Map<string, SpeciesAnimationDef>();
const turnFiles: Record<string, string> = {
    'mono-cat': 'cat-head-turn', 'block-dino': 'block-dino-pivot',
    'basic-memoring': 'basic-memoring-turn', 'pastel-octopus': 'pastel-octopus-turn',
    'vintage-teddy': 'vintage-teddy-turn', 'coral-otter': 'coral-otter-turn',
};
export function turnSheet(id: string): SpeciesAnimationDef | undefined {
  if (!Object.hasOwn(turnFiles, id)) return undefined;
  let sheet = turnSheets.get(id);
  if (!sheet) {
    sheet = { sheet: new URL(turnFiles[id] + '.png', document.baseURI).href, frameWidth: 192, frameHeight: 192,
      frameCount: id === 'block-dino' ? 25 : 13, fps: 40, loop: false };
    turnSheets.set(id, sheet);
  }
  return sheet;
}

export function paintTurn(renderer: PetRenderer, species: SpeciesConfig, entering: boolean,
  wasLeft: boolean, nowLeft: boolean, progress: number, position: Vec2, scale: number, size: number): boolean {
  const sheet = turnSheet(species.id);
  if (!sheet || !renderer.isReady(sheet)) return false;
  const pivot = species.id === 'block-dino';
  if (pivot && wasLeft === nowLeft) return false;
  const phase = pivot ? (wasLeft ? 1 - progress : progress) : (entering ? progress : 1 - progress);
  const left = !pivot && (entering ? wasLeft : nowLeft);
  const frame = { sx: 192 * Math.round((sheet.frameCount - 1) * phase), sy: left ? 192 : 0, sw: 192, sh: 192 };
  const idle = species.animations.idle;
  const idleBox = idle?.bodyBounds?.[0], walkBox = species.animations.walk?.bodyBounds?.[0];
  if (idle?.matchWalkHeight && idleBox && walkBox) {
    const ratio = (walkBox[3] - walkBox[1]) / (idleBox[3] - idleBox[1]);
    const weight = phase * phase * (3 - 2 * phase);
    const zoom = 1 + (ratio - 1) * weight;
    const lift = (size - walkBox[3] * scale) - (size - idleBox[3] * scale) * ratio;
    renderer.render(sheet, frame, position, scale, undefined, { scaleX: zoom, scaleY: zoom, tilt: 0, lift: weight * lift }, size);
  } else renderer.render(sheet, frame, position, scale);
  return true;
}

// Position follows a reversible arc. Takeoff and landing artwork always plays forward in time.
export function perchStep(phase: number, direction: number, jump: SpeciesAnimationDef | undefined,
  land: SpeciesAnimationDef | undefined, idle: SpeciesAnimationDef | undefined) {
  const returning = direction < 0;
  const preparing = returning ? phase >= .61 : phase < .18;
  const airborne = (returning ? phase > .18 : phase >= .18) && phase < .61;
  const clip = (preparing || airborne ? jump : land) ?? idle;
  if (!clip) return undefined;
  const travel = Math.max(0, Math.min(1, (phase - .18) / .43));
  const landingAge = returning ? .18 - phase : phase - .61;
  const index = preparing ? 0 : airborne ? 1 + Math.floor((returning ? 1 - travel : travel) * (clip.frameCount - 1))
    : Math.floor(Math.max(0, landingAge) * 1.2 * clip.fps);
  return { clip, index: Math.min(clip.frameCount - 1, index) };
}
