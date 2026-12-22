/**
 * Real-time webcam facial capture, entirely local after the page loads.
 * MediaPipe Tasks Vision runs Face Landmarker in VIDEO mode and returns the
 * 52 ARKit-style blendshape scores plus the 4×4 facial transform matrix.
 * The WASM, model and faces are bundled in public/ by this fork.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { ShapeWeights } from './mapping';

export interface FaceFrame {
  bs: ShapeWeights;
  matrix: number[] | null;
  hasFace: boolean;
  at: number;
}
export const EMPTY_FRAME: FaceFrame = { bs: {}, matrix: null, hasFace: false, at: 0 };

const ABS = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, location.origin).href;

export class FaceMocap {
  landmarker: FaceLandmarker | null = null;
  private initPromise: Promise<void> | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private lastVideoTime = -1;
  running = false;
  mode: 'idle' | 'camera' = 'idle';
  backend = '';
  lastError = '';

  /** Load the local WASM runtime and bundled face_landmarker.task model. */
  async init(): Promise<void> {
    if (this.landmarker) return;
    this.initPromise ??= (async () => {
      const mod = await import('@mediapipe/tasks-vision');
      const fileset = await mod.FilesetResolver.forVisionTasks(ABS('mediapipe/wasm'));
      const options = (delegate: 'GPU' | 'CPU') => ({
        baseOptions: { modelAssetPath: ABS('models/face_landmarker.task'), delegate },
        runningMode: 'VIDEO' as const,
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
      try {
        this.landmarker = await mod.FaceLandmarker.createFromOptions(fileset, options('GPU'));
        this.backend = 'GPU';
      } catch (e) {
        console.warn('[GNM] MediaPipe GPU delegate unavailable; using CPU.', e);
        this.landmarker = await mod.FaceLandmarker.createFromOptions(fileset, options('CPU'));
        this.backend = 'CPU';
      }
    })();
    return this.initPromise;
  }

  async startCamera(video: HTMLVideoElement): Promise<void> {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser exposes no camera API. Open the app at localhost/HTTPS, or use Demo loop.');
    await this.init();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user', frameRate: { ideal: 30, max: 60 } },
        audio: false,
      });
    } catch (e) {
      const err = e as DOMException;
      throw new Error(err.name === 'NotAllowedError' ? 'Camera permission was declined. Allow it in the address bar or use Demo loop.' : `Camera could not start: ${err.message || err.name}`);
    }
    this.video = video;
    video.srcObject = this.stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    this.lastVideoTime = -1;
    this.running = true;
    this.mode = 'camera';
    this.lastError = '';
  }

  /** One inference per new video frame. Safe to call at RAF speed. */
  detect(now = performance.now()): FaceFrame | null {
    const video = this.video;
    if (!this.running || !this.landmarker || !video || video.readyState < 2) return null;
    if (video.currentTime === this.lastVideoTime) return null;
    this.lastVideoTime = video.currentTime;
    try {
      const res = this.landmarker.detectForVideo(video, now);
      const out: FaceFrame = { bs: {}, matrix: null, hasFace: !!(res.faceLandmarks?.length), at: now };
      if (res.faceBlendshapes?.length) {
        for (const c of res.faceBlendshapes[0].categories) out.bs[c.categoryName] = c.score;
      }
      if (res.facialTransformationMatrixes?.length) out.matrix = Array.from(res.facialTransformationMatrixes[0].data);
      return out;
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      return null;
    }
  }

  stop(): void {
    this.running = false;
    this.mode = 'idle';
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.lastVideoTime = -1;
  }

  dispose(): void {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
  }
}

/** MediaPipe's column-major face transform matrix → pitch/yaw/roll in radians. */
export function eulerFromMatrix(m: ArrayLike<number> | null): { pitch: number; yaw: number; roll: number } | null {
  if (!m || m.length !== 16) return null;
  const r02 = m[8], r12 = m[9], r22 = m[10], r10 = m[1], r11 = m[5];
  return {
    pitch: Math.asin(Math.max(-1, Math.min(1, -r12))),
    yaw: Math.atan2(r02, r22),
    roll: Math.atan2(r10, r11),
  };
}
