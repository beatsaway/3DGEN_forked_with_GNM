/**
 * Fast Node checks for the GNM → Ara face retarget (no browser or assets needed).
 * Run: npm run test:gnm
 */
import assert from 'node:assert/strict';
import { FACE_SHAPE_NAMES } from '../src/core/face';
import {
  SEMANTIC, DEMO_PERFORMANCES, gnmExpression, decodeSemantic, gnmFaceWeights, gnmLiveBrowWeights, gnmLiveSideWeights, CLASS_INDEX,
} from '../src/app/gnm/mapping';
import { eulerFromMatrix } from '../src/app/gnm/tracker';

let checks = 0;
function ok(value: unknown, message: string): asserts value {
  assert.ok(value, message); checks++; console.log(`  ✓ ${message}`);
}
const names = FACE_SHAPE_NAMES as string[];

console.log('GNM → 3D Gen face mapping');
ok(names.includes('jawOpen') && names.includes('mouthSmile') && names.includes('eyeWink') === false, 'target uses Ara/MakeHuman facial blendshape names');
ok(SEMANTIC.length === 12 && SEMANTIC.every((s) => s.coeffs.length === 21), 'GNM semantic table has 12 classes × 21 expression components');

for (const perf of DEMO_PERFORMANCES) {
  const phi = gnmExpression(perf.weights, false, 1.15);
  const sem = decodeSemantic(phi);
  const weights = gnmFaceWeights(phi, names, sem);
  ok(weights.length === names.length && Array.from(weights).every((v) => Number.isFinite(v) && v >= 0 && v <= 1), `${perf.label}: finite clamped weights`);
  if (perf.id === 'rest') ok(Array.from(weights).every((v) => v < 1e-4), 'rest produces zero facial motion');
}
const perf = (id: string) => DEMO_PERFORMANCES.find((p) => p.id === id)!;
const wOf = (id: string) => {
  const phi = gnmExpression(perf(id).weights, false, 1.15);
  const sem = decodeSemantic(phi);
  return { phi, sem, w: gnmFaceWeights(phi, names, sem), at: (name: string) => gnmFaceWeights(phi, names, sem)[names.indexOf(name)] };
};
{
  const s = wOf('smile');
  ok(s.at('mouthSmile') > 0.55, `smile drives mouthSmile (${s.at('mouthSmile').toFixed(2)})`);
  ok(s.at('eyeSquintLeft') > 0.03 && s.at('eyeSquintRight') > 0.03, 'smile also adds a little eye squint');
  ok(s.at('jawOpen') < 0.02, 'smile leaves the jaw closed');
  const x = wOf('surprise');
  ok(x.at('jawOpen') > 0.25 && x.at('eyeWideLeft') > 0.2 && x.at('browInnerUp') > 0.2, 'surprise opens jaw, widens eyes and raises inner brows');
  const p = wOf('pucker');
  ok(p.at('mouthPucker') > 0.5, `pucker drives mouthPucker (${p.at('mouthPucker').toFixed(2)})`);
  const f = wOf('frown');
  ok(f.at('mouthFrown') > 0.4, `frown drives mouthFrown (${f.at('mouthFrown').toFixed(2)})`);
  const l = wOf('wink-l'), r = wOf('wink-r');
  ok(l.at('eyeBlinkLeft') > 0.5 && l.at('eyeBlinkRight') < 0.08, 'left wink closes left eyelid only');
  ok(r.at('eyeBlinkRight') > 0.5 && r.at('eyeBlinkLeft') < 0.08, 'right wink closes right eyelid only');
  const mirrored = gnmExpression(perf('wink-l').weights, true, 1.15);
  const mw = gnmFaceWeights(mirrored, names, decodeSemantic(mirrored));
  ok(mw[names.indexOf('eyeBlinkRight')] > 0.5 && mw[names.indexOf('eyeBlinkLeft')] < 0.08, 'mirror swaps left/right before the GNM mapping');
  const subset = gnmFaceWeights(s.phi, ['jawOpen', 'mouthSmile', 'notARealShape'], s.sem);
  ok(subset.length === 3 && subset[1] === s.w[names.indexOf('mouthSmile')] && subset[2] === 0, 'output follows the character face.names order and ignores unknown names');
}
{
  const fromShapes = (bs: Record<string, number>) => {
    const phi = gnmExpression(bs, false, 1.15);
    return gnmFaceWeights(phi, names, decodeSemantic(phi));
  };
  const at = (w: Float32Array, name: string) => w[names.indexOf(name)];
  const open = fromShapes({ jawOpen: 1 });
  ok(at(open, 'jawOpen') > 0.5 && at(open, 'jawOpen') <= 0.86 + 1e-6, 'very wide jaw opening is capped safely');
  ok(at(open, 'mouthUpperUp') > 0.1 && at(open, 'mouthUpperUp') <= 0.24 + 1e-6, 'the upper lip is capped with the jaw so the mouth corners do not tear');
  const smilingOpen = fromShapes({ jawOpen: 1, mouthSmileLeft: 0.9, mouthSmileRight: 0.9 });
  ok(at(smilingOpen, 'mouthSmile') > 0.3 && at(smilingOpen, 'jawOpen') <= 0.65 + 1e-6, 'an open-mouth smile uses the lower safe jaw limit');
  const stretched = fromShapes({ jawOpen: 1, mouthLeft: 1, mouthRight: 1 });
  ok(at(stretched, 'mouthStretch') > 0.05 && at(stretched, 'mouthStretch') <= 0.4 + 1e-6, 'sideways mouth stretch is capped');
  ok(at(stretched, 'jawOpen') <= 0.65 + 1e-6, 'jaw opening is reduced when the mouth corners are pulled sideways');
  const squintingOpen = fromShapes({ jawOpen: 1, eyeSquintLeft: 1, eyeSquintRight: 1 });
  ok(at(squintingOpen, 'jawOpen') <= 0.65 + 1e-6, 'squinting while open also uses the lower safe jaw limit');
}
{
  const acts = new Float32Array(12); acts[CLASS_INDEX.HAPPY] = 0.8; acts[CLASS_INDEX.EYE_SURPRISE] = 0.6; acts[CLASS_INDEX.WINK_LEFT] = 0.45;
  const phi = new Float32Array(21);
  for (let k = 0; k < 12; k++) for (let i = 0; i < 21; i++) phi[i] += acts[k] * SEMANTIC[k].coeffs[i];
  const got = decodeSemantic(phi);
  let maxErr = 0; for (let k = 0; k < 12; k++) maxErr = Math.max(maxErr, Math.abs(got[k] - acts[k]));
  ok(maxErr < 0.02, `semantic decode round trip (max error ${maxErr.toFixed(4)})`);
}
{
  const direct = (bs: Record<string, number>, mirror = false, gain = 1.15) => {
    const phi = gnmExpression(bs, mirror, gain);
    const w = gnmFaceWeights(phi, names, decodeSemantic(phi), false);
    const brows = gnmLiveBrowWeights(bs, mirror, gain);
    for (const [name, value] of Object.entries(brows)) { const i = names.indexOf(name); if (i >= 0) w[i] = value; }
    const sides = gnmLiveSideWeights(bs, mirror, gain);
    for (const [name, value] of Object.entries(sides)) { const i = names.indexOf(name); if (i >= 0) w[i] = value; }
    return w;
  };
  const at = (w: Float32Array, name: string) => w[names.indexOf(name)];
  const outer = direct({ browOuterUpLeft: 1 });
  ok(at(outer, 'browOuterUpLeft') > 0.7 && at(outer, 'browOuterUpRight') < 0.01 && at(outer, 'browInnerUp') < 0.01, 'direct outer brow raise follows only that side');
  const down = direct({ browDownRight: 1 });
  ok(at(down, 'browDownRight') > 0.7 && at(down, 'browDownLeft') < 0.01, 'direct brow-down follows the tracker side');
  const inner = direct({ browInnerUp: 1 });
  ok(at(inner, 'browInnerUp') > 0.7 && at(inner, 'browOuterUpLeft') < 0.01, 'direct inner brow raise is separate from outer brow');
  const wide = direct({ eyeWideLeft: 1, eyeWideRight: 1 });
  ok(at(wide, 'eyeWideLeft') > 0.5 && at(wide, 'browInnerUp') < 0.01 && at(wide, 'browOuterUpLeft') < 0.01, 'eye widening no longer raises brows in direct-brow mode');
  const mirrored = gnmLiveBrowWeights({ browOuterUpLeft: 1 }, true, 1.15);
  ok((mirrored.browOuterUpRight ?? 0) > 0.7 && (mirrored.browOuterUpLeft ?? 0) < 0.01, 'direct brow mirroring swaps the side-specific targets');
  const capped = gnmLiveBrowWeights({ browInnerUp: 1, browOuterUpLeft: 1, browOuterUpRight: 1, browDownLeft: 1, browDownRight: 1 }, false, 3);
  ok((capped.browInnerUp ?? 0) > 1.34 && (capped.browInnerUp ?? 0) <= 1.3500001 && (capped.browOuterUpLeft ?? 0) <= 1.3500001 && (capped.browDownLeft ?? 0) <= 1.3500001, 'direct brow targets use the 1.35 expressive overdrive cap');
  ok((gnmLiveBrowWeights({ browInnerUp: 0.5 }, false, 1).browInnerUp ?? 0) > 0.6, 'moderate brow input gets the expressive eyebrow boost');
  const authored = gnmFaceWeights(gnmExpression({ eyeWideLeft: 1, eyeWideRight: 1 }, false, 1.15), names);
  ok(at(authored, 'browInnerUp') > 0.2, 'preset/demo GNM brow coupling remains when direct brows are not used');
  const wideLeft = direct({ eyeWideLeft: 1 });
  ok(at(wideLeft, 'eyeWideLeft') > 0.9 && at(wideLeft, 'eyeWideRight') < 0.01, 'direct eye-wide follows only its own side');
  const sidePair = direct({ eyeSquintRight: 1, noseSneerLeft: 1 });
  ok(at(sidePair, 'eyeSquintRight') > 0.9 && at(sidePair, 'eyeSquintLeft') < 0.01 && at(sidePair, 'noseSneerLeft') > 0.9 && at(sidePair, 'noseSneerRight') < 0.01, 'direct eye-squint and nose-sneer follow only their own sides');
  const sideMirror = gnmLiveSideWeights({ eyeWideLeft: 1, noseSneerRight: 1 }, true, 1.15);
  ok((sideMirror.eyeWideRight ?? 0) > 0.9 && (sideMirror.eyeWideLeft ?? 0) < 0.01 && (sideMirror.noseSneerLeft ?? 0) > 0.9 && (sideMirror.noseSneerRight ?? 0) < 0.01, 'direct side eye/nose weights swap sides when mirrored');
  const sideCapped = gnmLiveSideWeights({ eyeWideLeft: 1, eyeSquintRight: 1, noseSneerLeft: 1 }, false, 3);
  ok((sideCapped.eyeWideLeft ?? 0) <= 1.0000001 && (sideCapped.eyeSquintRight ?? 0) <= 1.0000001 && (sideCapped.noseSneerLeft ?? 0) <= 1.0000001, 'direct side eye/nose weights stay within the normal 0..1 range');
}
{
  const identity = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  const e = eulerFromMatrix(identity)!;
  ok(e && Math.abs(e.pitch) + Math.abs(e.yaw) + Math.abs(e.roll) < 1e-9, 'identity face matrix gives zero head pose');
  const yaw30 = Math.cos(30 * Math.PI / 180), sy = Math.sin(30 * Math.PI / 180);
  // column-major Ry(+30°)
  const m = [yaw30,0,-sy,0, 0,1,0,0, sy,0,yaw30,0, 0,0,0,1];
  const e2 = eulerFromMatrix(m)!;
  ok(Math.abs(e2.yaw - Math.PI / 6) < 1e-5, 'column-major rotation matrix recovers a 30° yaw');
  ok(eulerFromMatrix(null) === null, 'missing pose matrix is handled');
}
console.log(`\nAll ${checks} GNM mapping checks passed.`);
