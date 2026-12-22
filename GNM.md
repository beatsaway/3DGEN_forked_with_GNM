# GNM Face + real-time mocap for Ara 3D characters

This fork adds an optional **GNM Face** panel to the Ara 3D Gen character builder. It drives the generated character's own MakeHuman-style facial blendshapes through a **GNM head expression layer**, and can drive them in real time from a webcam with MediaPipe Face Landmarker. The body generator, rig, 261-clip animation library, sharing and GLB/FBX/OBJ exports are left intact.

The fork introduction and the upstream README are in [`README.md`](README.md); this page covers only the GNM addition in detail.

![GNM Face driving the generated character](tests/artifacts/gnm-face-preset.png)

## Run

The fork already includes the built `public/assets` and local face-mocap files in this workspace. On a fresh checkout:

On Windows, double-click **`run.bat`** in this folder: it checks dependencies and assets, starts the server, and opens `http://127.0.0.1:5173/app/`. Close its window to stop the server.

```powershell
npm install
npm run setup-assets       # downloads CC0 MakeHuman data, builds public/assets
npm run dev                # http://127.0.0.1:5173/app/
```

Open `/app/`, wait for a character to build, then press the amber **Go Live** button in the top-right view toolbar. It opens the GNM Face panel and starts real-time webcam mocap immediately. **GNM Face** opens the panel without starting the camera. The webcam needs `http://127.0.0.1`/localhost or HTTPS. Nothing is uploaded: MediaPipe WASM and `face_landmarker.task` are served locally from this folder.

## Use

1. **Go Live** (toolbar button, or the primary button inside the GNM Face panel) loads MediaPipe Face Landmarker (GPU delegate with CPU fallback), asks for the webcam, and switches the character to live inference. Both buttons become **End live** with a pulsing red indicator; the mirrored preview, tracker backend/fps and "Face locked" status appear in the panel. The character's face and, when enabled, its head follow you in real time.
2. Press **End live** (either button) or **Stop** to immediately remove the override and release the camera. The character returns to Ara's own animation fills and resting expression.
3. **Demo loop** exercises the same GNM path with no camera: a timed sequence of ARKit-style performances fades through GNM φ into the face.
4. **Quick performances** (Rest, Smile, Surprise, Pucker, Funnel, Frown, Wink L, Wink R) hold a synthetic GNM performance. Useful for comparing face-shape behaviour on different generated characters.
5. **Mirror** swaps left/right scores and flips the yaw/roll signs for the selfie view while live. **Follow head** applies the MediaPipe facial transform matrix to the character's `Head` bone. **Face close-up** toggles the existing close-up camera while the panel stays open.
6. **Expression gain** scales the GNM φ layer; close the panel (× or Escape) to release the camera and return control to Ara.

While GNM Face is active, GNM weights replace facial morph influences each animation frame, but the body clip keeps playing underneath. Turning the panel off restores normal facial animation exactly (the override then does nothing). Export is not blocked by the panel; face drivers are a live-view feature, not baked into exported animations.

## Data path

```text
webcam ─ MediaPipe Face Landmarker (52 ARKit scores + 4×4 head matrix)
          │
prompt / demo / preset ARKit-style scores
          ▼
  gnmExpression()  ── GNM's published 12 semantic classes × 21-D browser basis
          ▼
       φ (21 GNM expression components) ──► official GNMSolver (throttled) ──► GNM head RMS
          ▼
  decodeSemantic() — ridge-regularised left inverse of the semantic table
          ▼
  gnmFaceWeights() — artistic gains into the character's face.names (MakeHuman-style)
          ▼
  Viewer.setFaceOverride(weights, headPose) — applied after Ara's clip mixer
          ▼
  the generated character's existing GLB/export-visible facial morph targets
```

The generated character is a MakeHuman/CC0-derived mesh with shape names such as `jawOpen`, `mouthSmile`, `mouthPucker`, `eyeBlinkLeft`, `eyeBlinkRight`, `eyeWideLeft`, `browInnerUp` and `eyeSquintLeft`. It is **not** a MetaHuman, so the MetaHuman faceboard mapping in the sibling `metahuman_gnm` project is not used here. Both projects share the same GNM semantic table and 21-D decoder, then each maps into its target's native controls.

### Files added

| Path | Purpose |
|---|---|
| `src/app/gnm/mapping.ts` | GNM semantic table, ARKit→φ, semantic decode, φ→Ara face weights, demo performances |
| `src/app/gnm/solver.ts` | Loads official GNM bundle locally and runs its solver (source-head RMS + sanity) on a throttle |
| `src/app/gnm/tracker.ts` | MediaPipe Face Landmarker wrapper, getUserMedia capture, matrix→Euler pose |
| `src/app/gnm/panel.ts` | GNM Face HUD, smoothing, demo loop, camera, head pose, debug hooks |
| `src/app/viewer.ts` (small change) | optional `setFaceOverride()` applied after the clip mixer |
| `app/index.html`, `src/app/style.css`, `src/app/main.ts` | button, panel markup and mounting |
| `public/gnm/` | official Google GNM browser data + solver bundle (also used by `metahuman_gnm`) |
| `public/mediapipe/wasm/` | local WASM runtime from `@mediapipe/tasks-vision@0.10.18` |
| `public/models/face_landmarker.task` | local MediaPipe face model (~3.8 MB) |
| `scripts/gnm-check.ts` | pure Node mapping tests (`npm run test:gnm`) |

## Verification and limits

Run the pure checks without loading assets:

```powershell
npm run test:gnm
npx tsc --noEmit
npm run test:gnm:browser     # real character + GNM panel in headless Chrome
npx vite build               # production bundle
```

`npm run test:gnm:browser` starts a temporary Vite dev server and Chrome. It passed in this workspace:

- generated character loaded with **34 face shapes** and 48,988 triangles;
- GNM **Smile** set its own `mouthSmile` influence to 1 and other face weights in `ara.viewer.mesh.morphTargetInfluences` (screenshot above);
- GNM **Wink L** drove `eyeBlinkLeft` to 1 and `eyeBlinkRight` to 0; Viewer's actual influence followed (0.90 at the sample instant);
- a synthetic tracker frame (ARKit scores + yaw matrix) produced active GNM face targets, the actual GNM head evaluated (RMS > 0), and the character's head rotated by about 25–28°;
- **Stop** set Viewer's face override back to null and returned control to Ara;
- **Demo loop** produced active face targets, head sway and GNM head RMS displacement;
- The toolbar **Go Live** button opened the GNM Face panel and started live inference in Chrome's built-in fake webcam test: MediaPipe loaded its local WASM/model (GPU backend), video capture was live, the mirrored preview appeared, both toolbar and panel buttons switched to **End live**, zero runtime tracker error occurred, and Stop returned them to **Go Live**. The fake test pattern contains no face, so it validates startup/inference plumbing and live state, not face-lock accuracy on a real person.
- No application errors were reported in the browser console (the TensorFlow Lite informational XNNPACK line is ignored by the check).

The pure mapping tests cover 25 assertions: rest is zero; smile drives mouthSmile + light squint without opening the jaw; surprise opens jaw/widens eyes/raises brows; pucker/frown/winks drive the expected shapes; mirror swaps sides; semantic decode recovers planted activities; head-matrix Euler extraction works.

`npm run typecheck` (TypeScript plus the core-layer check), `npm run test:gnm`, and `npx vite build` all pass. This fork also fixes two Windows path-separator bugs in upstream tooling: `scripts/build-assets.ts` now normalises MakeHuman target keys to `/`, and `scripts/layers-check.ts` checks the core directory with the platform separator. The `public/assets` in this folder came from the upstream project's prebuilt web distribution; `public/gnm`, `public/mediapipe`, `public/models` are the files added by this work.

**Limits.**

- This is facial animation/motion capture, not body mocap. Ara's baked clips still drive the body and residual defaults.
- GNM's browser mapping is narrower than full facial action coding: it has no separate brow-down class, so some expressions are deliberately approximations.
- Webcam accuracy depends on lighting, face size and frames per second; MediaPipe and GNM are smoothed with a short exponential filter. There is no face-scan identity fitting here.
- When no camera is available, use **Demo loop** or a quick performance. Real face-lock inference is best verified in a normal desktop browser with camera permission.
- Head pose is an artistic root-space rotation of the generated `Head` bone; it does not re-solve the body rig.

## Provenance

- GNM: Google GNM Head browser bundle (<https://github.com/google/GNM>, Apache-2.0).
- Face Landmarker: `@mediapipe/tasks-vision@0.10.18`, Apache-2.0; model from Google's public MediaPipe model storage.
- Existing Ara 3D Gen code and CC0 MakeHuman assets: see the upstream `README.md`, `LICENSE` and `scripts/ASSETS_LICENSE.txt`.
