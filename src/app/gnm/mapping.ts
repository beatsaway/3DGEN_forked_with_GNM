/**
 * GNM face-mapping → deformation weights for Ara characters.
 *
 * The table is the semantic mapping published with Google's GNM head (the
 * 21-component browser expression basis).  A tracker's 52 ARKit-style scores
 * are first squeezed through GNM's 21-D expression space.  We then recover the
 * twelve semantic class amounts from that phi vector and translate those to
 * the MakeHuman-style blendshapes that Ara's generated characters actually
 * carry.  Nothing here writes to a character or requires an Unreal install.
 */

export type ShapeWeights = Record<string, number>;
export interface SemanticClass {
  cls: string;
  region: string;
  drivers: [string, number][];
  coeffs: number[];
}

export const SEMANTIC: SemanticClass[] = [
  { cls: 'SURPRISE', region: 'mouth', drivers: [['jawOpen', 1.7]], coeffs: [0,0,0,0,0,0,0,0,0,0,-1.118,0.549,0.058,-0.234,-0.058,0.003,-0.015,-0.066,0.066,-0.036,0] },
  { cls: 'HAPPY', region: 'mouth', drivers: [['mouthSmileLeft', 1], ['mouthSmileRight', 1]], coeffs: [0,0,0,0,0,0,0,0,0,0,-0.234,-1.193,-0.007,-1.456,-0.58,-0.029,-0.023,0.251,-0.345,-0.183,0] },
  { cls: 'PUCKER', region: 'mouth', drivers: [['mouthPucker', 1.5]], coeffs: [0,0,0,0,0,0,0,0,0,0,0.639,1.517,0.135,-1.132,-0.174,-0.033,-0.003,0.175,-0.145,-0.068,0] },
  { cls: 'FUNNELER', region: 'mouth', drivers: [['mouthFunnel', 1.3]], coeffs: [0,0,0,0,0,0,0,0,0,0,-0.153,1.695,0.176,-1.087,0.211,-0.053,-0.058,0.191,-0.008,-0.077,0] },
  { cls: 'MOUTH_LEFT', region: 'mouth', drivers: [['mouthLeft', 1.5]], coeffs: [0,0,0,0,0,0,0,0,0,0,0.248,0.049,3.668,-1.052,1.016,0.131,0.027,-0.338,0.027,-0.533,0] },
  { cls: 'MOUTH_RIGHT', region: 'mouth', drivers: [['mouthRight', 1.5]], coeffs: [0,0,0,0,0,0,0,0,0,0,0.298,0.601,-3.712,-0.726,0.291,0.04,0.011,-0.104,0.14,0.219,0] },
  { cls: 'CORNERS_DOWN', region: 'mouth', drivers: [['mouthFrownLeft', 1], ['mouthFrownRight', 1]], coeffs: [0,0,0,0,0,0,0,0,0,0,-0.204,-0.362,0.035,0.589,-0.667,-0.034,-0.028,0.214,-0.012,-0.033,0] },
  { cls: 'BLOW', region: 'mouth', drivers: [['cheekPuff', 1.3]], coeffs: [0,0,0,0,0,0,0,0,0,0,1.269,0.994,0.03,-0.988,-0.589,-0.072,-0.009,0.176,-0.14,-0.027,0] },
  { cls: 'EYE_SURPRISE', region: 'eye', drivers: [['browInnerUp', 0.8], ['eyeWideLeft', 0.5], ['eyeWideRight', 0.5]], coeffs: [0.581,-0.433,0.26,0.245,-0.114,0.49,-0.333,0.087,0.252,-0.103,0,0,0,0,0,0,0,0,0,0,0] },
  { cls: 'SQUINT', region: 'eye', drivers: [['eyeSquintLeft', 0.7], ['eyeSquintRight', 0.7]], coeffs: [-1.568,-0.662,0.855,0.755,-0.079,-1.573,-0.584,0.614,0.701,-0.236,0,0,0,0,0,0,0,0,0,0,0] },
  { cls: 'WINK_LEFT', region: 'eyeL', drivers: [['eyeBlinkLeft', 1.4]], coeffs: [-1.768,-1.266,0.997,1.192,0.925,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0] },
  { cls: 'WINK_RIGHT', region: 'eyeR', drivers: [['eyeBlinkRight', 1.4]], coeffs: [0,0,0,0,0,-1.774,-1.14,0.916,1.135,0.747,0,0,0,0,0,0,0,0,0,0,0] },
];

export const CLASS_INDEX = Object.fromEntries(SEMANTIC.map((s, i) => [s.cls, i])) as Record<string, number>;
export const SEMANTIC_SHORT = ['SURP', 'HAPPY', 'PUCK', 'FUNL', 'M·L', 'M·R', 'DOWN', 'BLOW', 'EYES', 'SQNT', 'WINK L', 'WINK R'];
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const SIDE_SWAP: Record<string, string> = {
  eyeBlinkLeft: 'eyeBlinkRight', eyeBlinkRight: 'eyeBlinkLeft',
  eyeWideLeft: 'eyeWideRight', eyeWideRight: 'eyeWideLeft',
  eyeSquintLeft: 'eyeSquintRight', eyeSquintRight: 'eyeSquintLeft',
  mouthSmileLeft: 'mouthSmileRight', mouthSmileRight: 'mouthSmileLeft',
  mouthFrownLeft: 'mouthFrownRight', mouthFrownRight: 'mouthFrownLeft',
  noseSneerLeft: 'noseSneerRight', noseSneerRight: 'noseSneerLeft',
  browDownLeft: 'browDownRight', browDownRight: 'browDownLeft',
  browOuterUpLeft: 'browOuterUpRight', browOuterUpRight: 'browOuterUpLeft',
};

export function readShape(bs: ShapeWeights, name: string, mirror = false): number {
  const key = mirror ? SIDE_SWAP[name] ?? name : name;
  return bs[key] ?? 0;
}

/** The five MakeHuman brow targets driven directly from MediaPipe's brow scores in live input. */
export const LIVE_BROW_SHAPES = ['browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'browDownLeft', 'browDownRight'] as const;
const BROW_DEADZONE = 0.025;
const BROW_BOOST = 1.7;
const BROW_OVERDRIVE = 1.35;

/**
 * Direct brow layer for live input. GNM's 21-D projection does not carry the outer-brow
 * raise or brow-down signals separately, so use the tracker's named brow scores instead
 * of borrowing eyelid components. Inner-up is shared; outer-up and brow-down are per side.
 * The panel smooths these targets over time before writing them to the character.
 * BROW_BOOST and the 1.35 overdrive caps give the broad, high/low and asymmetric brow
 * shapes streamers ask for; the expression-gain slider still scales everything down or up.
 */
export function gnmLiveBrowWeights(bs: ShapeWeights, mirror = false, gain = 1): ShapeWeights {
  const brow = (name: string, cap: number) => clamp((readShape(bs, name, mirror) - BROW_DEADZONE) * gain * BROW_BOOST, 0, cap);
  return {
    browInnerUp: brow('browInnerUp', BROW_OVERDRIVE),
    browOuterUpLeft: brow('browOuterUpLeft', BROW_OVERDRIVE), browOuterUpRight: brow('browOuterUpRight', BROW_OVERDRIVE),
    browDownLeft: brow('browDownLeft', BROW_OVERDRIVE), browDownRight: brow('browDownRight', BROW_OVERDRIVE),
  };
}

/** Paired eye-widen, eye-squint and nose-sneer shapes available for raw, independent live tracking. */
export const LIVE_SIDE_SHAPES = ['eyeWideLeft', 'eyeWideRight', 'eyeSquintLeft', 'eyeSquintRight', 'noseSneerLeft', 'noseSneerRight'] as const;
const SIDE_DEADZONE = 0.02;

/**
 * Direct left/right layer for eye wide, eye squint and nose sneer in live input.
 * GNM's 21-D classes currently collapse these paired signals into one shared value.
 * MediaPipe's raw scores are independent per side, so use them directly and keep
 * the normal 0..1 range. The panel smooths these targets over time.
 */
export function gnmLiveSideWeights(bs: ShapeWeights, mirror = false, gain = 1): ShapeWeights {
  const side = (name: string) => clamp((readShape(bs, name, mirror) - SIDE_DEADZONE) * gain, 0, 1);
  return {
    eyeWideLeft: side('eyeWideLeft'), eyeWideRight: side('eyeWideRight'),
    eyeSquintLeft: side('eyeSquintLeft'), eyeSquintRight: side('eyeSquintRight'),
    noseSneerLeft: side('noseSneerLeft'), noseSneerRight: side('noseSneerRight'),
  };
}

/** 52 MediaPipe ARKit scores → GNM's 21 expression components. */
export function gnmExpression(bs: ShapeWeights, mirror = false, gain = 1.15, out = new Float32Array(21)): Float32Array {
  out.fill(0);
  for (const row of SEMANTIC) {
    let w = 0;
    for (const [name, g] of row.drivers) w += g * readShape(bs, name, mirror);
    if (w <= 1e-4) continue;
    w = Math.min(w, 1.5);
    for (let i = 0; i < 21; i++) out[i] += w * row.coeffs[i];
  }
  for (let i = 0; i < 21; i++) out[i] = clamp(out[i] * gain, -3, 3);
  return out;
}

// Ridge-regularized left inverse of the 12 semantic columns (12x12 solve).
let inverseGram: number[][] | undefined;
const NC = SEMANTIC.length, NP = 21;
function invert(m: number[][]): number[][] {
  const n = m.length;
  const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const p = a[col][col] || 1e-12;
    for (let j = 0; j < n * 2; j++) a[col][j] /= p;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r][col];
      if (!f) continue;
      for (let j = 0; j < n * 2; j++) a[r][j] -= f * a[col][j];
    }
  }
  return a.map((row) => row.slice(n));
}
function getInverseGram(): number[][] {
  if (inverseGram) return inverseGram;
  const gram = Array.from({ length: NC }, () => new Array<number>(NC).fill(0));
  let trace = 0;
  for (let i = 0; i < NC; i++) {
    for (let j = 0; j < NC; j++) {
      let v = 0;
      for (let k = 0; k < NP; k++) v += SEMANTIC[i].coeffs[k] * SEMANTIC[j].coeffs[k];
      gram[i][j] = v;
    }
    trace += gram[i][i];
  }
  const ridge = 1e-5 * trace / NC;
  for (let i = 0; i < NC; i++) gram[i][i] += ridge;
  inverseGram = invert(gram);
  return inverseGram;
}

/** Recover how strongly each of GNM's twelve semantic classes is present in phi. */
export function decodeSemantic(phi: ArrayLike<number>, out = new Float32Array(NC)): Float32Array {
  const inv = getInverseGram();
  const ct = new Float32Array(NC);
  for (let i = 0; i < NC; i++) {
    let v = 0;
    for (let k = 0; k < NP; k++) v += SEMANTIC[i].coeffs[k] * (phi[k] ?? 0);
    ct[i] = v;
  }
  for (let i = 0; i < NC; i++) {
    let v = 0;
    for (let j = 0; j < NC; j++) v += inv[i][j] * ct[j];
    out[i] = clamp(v, 0, 1.6);
  }
  return out;
}

/**
 * 21 GNM components → a weight vector in `names` order (the character's own
 * blendshape order).  Only named shapes present on the generated character
 * are written.  These gains are artistic and deliberately conservative.
 */
export function gnmFaceWeights(phi: ArrayLike<number>, names: readonly string[], semantic?: Float32Array, includeBrows = true): Float32Array {
  const s = semantic ?? decodeSemantic(phi);
  const W = (name: string) => s[CLASS_INDEX[name]] ?? 0;
  const w: ShapeWeights = {};
  const add = (name: string, value: number) => {
    if (value > 1e-5) w[name] = (w[name] ?? 0) + value;
  };
  const addSide = (base: string, left: number, right = left) => { add(`${base}Left`, left); add(`${base}Right`, right); };

  const surprise = W('SURPRISE'), happy = W('HAPPY'), pucker = W('PUCKER'), funnel = W('FUNNELER');
  const ml = W('MOUTH_LEFT'), mr = W('MOUTH_RIGHT'), frown = W('CORNERS_DOWN'), blow = W('BLOW');
  const eyeSurprise = W('EYE_SURPRISE'), squint = W('SQUINT');

  add('jawOpen', 0.98 * surprise);
  add('mouthUpperUp', 0.32 * surprise);
  add('mouthSmile', 1.02 * happy);
  add('mouthSmile', 0.18 * W('WINK_LEFT') + 0.18 * W('WINK_RIGHT'));
  add('mouthFrown', 0.95 * frown);
  add('mouthPucker', 1.0 * pucker + 0.60 * funnel + 0.24 * blow);
  add('mouthPress', 0.16 * pucker + 0.14 * blow + 0.22 * frown);
  add('mouthStretch', 0.52 * (ml + mr));
  add('mouthStretch', 0.20 * blow);
  addSide('eyeWide', 0.78 * eyeSurprise);
  if (includeBrows) {
    addSide('browOuterUp', 0.58 * eyeSurprise);
    add('browInnerUp', 0.82 * eyeSurprise);
  }
  addSide('eyeSquint', 0.88 * squint + 0.22 * happy);
  addSide('eyeBlink', 1.04 * W('WINK_LEFT'), 1.04 * W('WINK_RIGHT'));
  addSide('noseSneer', 0.26 * squint + 0.18 * surprise);
  // MakeHuman also has cheek / brow-down targets; GNM's 21-D browser mapping does not
  // recover those from phi. Live camera/manual input supplies the brows directly through
  // gnmLiveBrowWeights(); authored GNM presets/demo leave them at zero rather than invent them.

  // Protective limits for the generated MakeHuman mouth: its jaw-open, upper-lip
  // and mouth-stretch targets are not independent at full strength. Beyond these
  // limits the mouth corners pull apart and expose a dark slit of the mouth interior.
  // These caps only apply to automatic GNM output; Detailed's raw face sliders still
  // expose the underlying blendshapes at their original ranges.
  const stress = Math.max(
    w.mouthSmile ?? 0, w.mouthStretch ?? 0, w.mouthPucker ?? 0, w.mouthPress ?? 0, w.mouthFrown ?? 0, w.mouthFunnel ?? 0,
    (w.eyeSquintLeft ?? 0) / 1.5, (w.eyeSquintRight ?? 0) / 1.5,
  );
  if (w.jawOpen !== undefined) w.jawOpen = Math.min(w.jawOpen, stress > 0.2 ? 0.65 : 0.86);
  if (w.mouthUpperUp !== undefined) w.mouthUpperUp = Math.min(w.mouthUpperUp, 0.24);
  if (w.mouthStretch !== undefined) w.mouthStretch = Math.min(w.mouthStretch, 0.4);

  const out = new Float32Array(names.length);
  for (let i = 0; i < names.length; i++) {
    const value = w[names[i]];
    if (value !== undefined) out[i] = clamp(value, 0, 1);
  }
  return out;
}

/** Named demo performances in ARKit-style input space, used by the camera-less demo loop. */
export const DEMO_PERFORMANCES: { id: string; label: string; weights: ShapeWeights }[] = [
  { id: 'rest', label: 'Rest', weights: {} },
  { id: 'smile', label: 'Smile', weights: { mouthSmileLeft: 0.96, mouthSmileRight: 0.96, eyeSquintLeft: 0.22, eyeSquintRight: 0.22 } },
  { id: 'surprise', label: 'Surprise', weights: { jawOpen: 0.58, browInnerUp: 0.7, browOuterUpLeft: 0.45, browOuterUpRight: 0.45, eyeWideLeft: 0.65, eyeWideRight: 0.65 } },
  { id: 'pucker', label: 'Pucker', weights: { mouthPucker: 0.95 } },
  { id: 'funnel', label: 'Funnel', weights: { mouthFunnel: 0.92, jawOpen: 0.14 } },
  { id: 'frown', label: 'Frown', weights: { mouthFrownLeft: 0.9, mouthFrownRight: 0.9, browInnerUp: 0.3 } },
  { id: 'wink-l', label: 'Wink L', weights: { eyeBlinkLeft: 0.9, mouthSmileLeft: 0.35, mouthSmileRight: 0.15 } },
  { id: 'wink-r', label: 'Wink R', weights: { eyeBlinkRight: 0.9, mouthSmileLeft: 0.15, mouthSmileRight: 0.35 } },
];
