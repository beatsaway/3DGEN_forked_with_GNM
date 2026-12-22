/**
 * Small bridge to the real, official GNM Head browser solver.
 *
 * The face deformation applied to the generated Ara character is derived from
 * the solver's 21-D expression vector.  We also evaluate the real GNM mesh on
 * a throttled clock so the UI can truthfully report the source-head loudness
 * (RMS vertex displacement in mm) while tracking.  No GNM geometry replaces
 * the Ara character; this is a motion/retarget source, not an identity swap.
 */

interface GnmSolver {
  posedVerts: Float32Array;
  vertexNormals: Float32Array;
  evaluate(identity: Float32Array, expression: Float32Array, rotations: Float32Array, translation: Float32Array | null): Float32Array;
  computeVertexNormals(): Float32Array;
}
interface GnmApi {
  GNMSolver: new (data: unknown) => GnmSolver;
  unpackModelData(raw: unknown): unknown;
  eulerYXZToAxisAngle(rx: number, ry: number, rz: number, out: Float32Array, offset: number): void;
}
type GnmWindow = Window & { GNMSec5Demo?: GnmApi; GNM_DATA?: unknown };
const w = window as GnmWindow;
let apiPromise: Promise<GnmApi> | undefined;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-gnm-src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') resolve();
      else {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(`Could not load ${src}`)), { once: true });
      }
      return;
    }
    const s = document.createElement('script');
    s.src = src; s.async = true; s.dataset.gnmSrc = src;
    s.addEventListener('load', () => { s.dataset.loaded = '1'; resolve(); }, { once: true });
    s.addEventListener('error', () => reject(new Error(`Could not load ${src}`)), { once: true });
    document.head.append(s);
  });
}

export function loadGnmBundle(): Promise<GnmApi> {
  if (w.GNMSec5Demo && w.GNM_DATA) return Promise.resolve(w.GNMSec5Demo);
  apiPromise ??= (async () => {
    const base = new URL(`${import.meta.env.BASE_URL}gnm/`, location.origin);
    await Promise.all([loadScript(new URL('gnm_data.js', base).href), loadScript(new URL('sec5_widget.js', base).href)]);
    if (!w.GNMSec5Demo || !w.GNM_DATA) throw new Error('The GNM bundle did not expose GNMSec5Demo / GNM_DATA.');
    return w.GNMSec5Demo;
  })();
  return apiPromise;
}

export class GnmHeadTheatre {
  private constructor(private api: GnmApi, private solver: GnmSolver, private rest: Float32Array) {}
  private identity = new Float32Array(10);
  private rotations = new Float32Array(12);
  private translation = new Float32Array(3);
  private lastEval = -Infinity;
  rmsMm = 0;
  peakMm = 0;
  activePhi = 0;
  live = false;

  static async create(): Promise<GnmHeadTheatre> {
    const api = await loadGnmBundle();
    const solver = new api.GNMSolver(api.unpackModelData(w.GNM_DATA));
    solver.evaluate(new Float32Array(10), new Float32Array(21), new Float32Array(12), null);
    const rest = new Float32Array(solver.posedVerts);
    return new GnmHeadTheatre(api, solver, rest);
  }

  /**
   * Evaluate the official GNM mesh with phi.  Throttled to ~12 fps because the
   * target character's face is already being driven on every tracker frame.
   */
  evaluate(phi: ArrayLike<number>, poseDeg: readonly [number, number, number] = [0, 0, 0], now = performance.now()) {
    if (now - this.lastEval < 80) return;
    this.lastEval = now;
    const [pitch, yaw, roll] = poseDeg, d = Math.PI / 180;
    this.api.eulerYXZToAxisAngle(pitch * d / 3, yaw * d / 3, roll * d / 3, this.rotations, 0);
    this.api.eulerYXZToAxisAngle(pitch * d * 2 / 3, yaw * d * 2 / 3, roll * d * 2 / 3, this.rotations, 3);
    this.rotations.fill(0, 6);
    const expr = Float32Array.from({ length: 21 }, (_, i) => Number(phi[i] ?? 0));
    this.solver.evaluate(this.identity, expr, this.rotations, this.translation);
    this.solver.computeVertexNormals();
    const p = this.solver.posedVerts, r = this.rest;
    let sum = 0, peak = 0, active = 0;
    for (let i = 0; i < p.length; i += 3) {
      const dx = p[i] - r[i], dy = p[i + 1] - r[i + 1], dz = p[i + 2] - r[i + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      sum += d2; if (d2 > peak) peak = d2;
    }
    for (let i = 0; i < 21; i++) if (Math.abs(expr[i]) > 0.025) active++;
    this.rmsMm = Math.sqrt(sum / (p.length / 3)) * 1000;
    this.peakMm = Math.sqrt(peak) * 1000;
    this.activePhi = active;
    this.live = true;
  }
}
