# GNM Face + real-time mocap for Ara 3D characters

This fork adds an optional **GNM Face** panel to the Ara 3D Gen character builder. It drives the generated character's own MakeHuman-style facial blendshapes through a **GNM head expression layer**, and can drive them in real time from a webcam with MediaPipe Face Landmarker. The body generator, rig, 261-clip animation library, sharing and GLB/FBX/OBJ exports are left intact.

The fork introduction and the upstream README are in [`README.md`](README.md); this page covers only the GNM addition in detail.

![GNM Face driving the generated character](tests/artifacts/gnm-face-preset.png)

![Clean Go Live mode with the top view bar and portrait framing](tests/artifacts/gnm-go-live.png)

## Run

The fork already includes the built `public/assets` and local face-mocap files in this workspace. On a fresh checkout:

On Windows, double-click **`run.bat`** in this folder: it checks dependencies and assets, starts the server, and opens `http://127.0.0.1:5173/app/`. Close its window to stop the server.

```powershell
npm install
npm run setup-assets       # downloads CC0 MakeHuman data, builds public/assets
npm run dev                # http://127.0.0.1:5173/app/
```

Open `/app/` normally: a two-button welcome screen covers the editor from the first paint, offering **Design a character** and **Go Live**. **Design a character** opens the editor immediately. **Go Live** hides the editor behind a clean chroma-green **Starting Go Live…** loading stage, opens MediaPipe, requests camera permission and, once ready, enters **clean Go Live presentation mode**: the loading stage becomes the live character view plus a compact top view bar. Click **Exit live** or press **Esc** to return to the editor. `?autolive=0`, or an explicit `#demo`, `#export`, `#download`, `#face`, `#skeleton` or `#studioReturn` URL, skips the welcome screen and keeps the builder first. **GNM Face** opens the learning/performance panel without starting the camera. The webcam needs `http://127.0.0.1`/localhost or HTTPS. Nothing is uploaded: MediaPipe WASM and `face_landmarker.task` are served locally from this folder.

## Use

1. **Go Live** loads MediaPipe Face Landmarker (GPU delegate with CPU fallback), asks for the webcam, and switches the character to live inference. Choose **Go Live** from the welcome screen to start it with a clean green loading stage; after choosing **Design a character**, the toolbar button and the GNM Face panel button start it manually from the editor. If automatic camera startup fails after the welcome Go Live choice, the loading stage clears and the editor appears with the error. Exiting Go Live always restores the editor. The character's face and, when enabled, its head follow you in real time.
2. Once the camera starts, the app enters the clean Go Live presentation described below. Press **Esc** (or click **Esc · Exit live** in the header) to stop the camera, restore the normal editor UI and return the camera to the exact view you had before Go Live. The character returns to Ara's own animation fills and resting expression. Closing the panel or using **Stop** in the normal editor also ends the live override.
3. **Demo loop** exercises the same GNM path with no camera: a timed sequence of ARKit-style performances fades through GNM φ into the face.
4. **Quick performances** (Rest, Smile, Surprise, Pucker, Funnel, Frown, Wink L, Wink R) hold a synthetic GNM performance. Useful for comparing face-shape behaviour on different generated characters.
5. **Mirror** swaps left/right scores and flips the yaw/roll signs for the selfie view while live. **Follow head** applies the MediaPipe facial transform matrix to the character's `Head` bone. **Face close-up** toggles the existing close-up camera while the panel stays open.
6. **Expression gain** scales the GNM φ layer; close the panel (× or Escape) to release the camera and return control to Ara.

While GNM Face is active, GNM weights replace facial morph influences each animation frame, but the body clip keeps playing underneath. Turning the panel off restores normal facial animation exactly (the override then does nothing). Export is not blocked by the panel; face drivers are a live-view feature, not baked into exported animations.

### Clean Go Live presentation mode

As soon as the webcam starts, the editor chrome is hidden: the left builder panel, GNM Face panel, view HUD, animation bar, export buttons and Ask Ara all disappear. The 3D viewport fills the window, and the only remaining UI is a slim translucent header at the top.

- The header shows **GO LIVE** with a live face-lock indicator (`SEARCHING` / `FACE LOCKED`) on the left.
- The ten numbered buttons are camera views. Plain **1 2 3 4 5 6 7 8 9 0** always select views, **Shift+1…0** always selects animations, pressing **S** then **1…0** selects a scene, and pressing **C** then **1…0** selects a ready-made character. **Tab** toggles Self view. A pill in that row shows the complete legend; after S it briefly reads `Scene: press 1–0`, after C it reads `Character: press 1–0`, and while a scene or character builds it shows `Loading …`. The shortcuts also work while the bar is collapsed.
- Four dropdowns in the header offer every option: **Camera** lists all **16** views; **Animation** lists all **261** built-in clips grouped by category (plus Bind pose); **Scene** lists all **75** Studio sets plus the chroma-green studio screen; **Character** lists all **80** ready-made presets plus a **Custom / imported character** placeholder. Pinned entries show their key, such as `Shift+1 · Idle`, `S→3 · Art gallery` and `C→2 · The Beach Boss`. Choosing a character in this dropdown behaves like the C shortcut and stays active through the in-place rebuild.
- **Shortcuts** opens a four-column editor: **Camera · 1–0**, **Animation · Shift+1–0**, **Scene · S then 1–0** and **Character · C then 1–0**, with one dropdown per key. Animation rows load their 261-clip list only when opened, scene rows load all 76 choices, and character rows load all 80 presets the same way; all return to one option when the editor closes, so the panel stays light. A change applies on the next key press and is saved in this browser; **Reset to defaults** restores all four rows. While the editor is open, Go Live shortcut keys are paused, and Escape closes only the editor.
- **Self view** — or pressing **Tab** — toggles a plain, muted, mirrored webcam box at the bottom-right. Drag the box to move it; drag its corner grip to resize it within a **140 px minimum and up to 960 px or half the window width, whichever is smaller** (always 16:9 and kept inside the window); double-click resets it to the bottom-right default. Position and size are remembered in this browser. It has no caption bar, and leaving Go Live clears its stream. The header **Tab · Self view** button exposes the same toggle for mouse or touch. C is now free for the character prefix.
- Click **Hide bar** at the right end (or the chevron on narrower screens) to collapse the header into a small **GO LIVE · Show bar** pill. Click **Show bar** or anywhere on the collapsed pill to expand it again; the number, Shift, S, C and Tab shortcuts and **Esc** keep working while collapsed.
- Changing browser tabs no longer stops Go Live or releases the camera. While the tab is hidden, browsers throttle animation frames, so facial tracking may pause and resume on return; clean-up still happens when you press Esc or End live.
- **Esc** or the **Esc · Exit live** button leaves live mode and releases the camera.

| Key | View | Streamer-style framing |
|---:|---|---|
| 1 | Chatting | **Just Chatting** — classic monitor-top facecam, straight-on with head, shoulders and upper chest (default) |
| 2 | Ring light | Elevated three-quarter beauty portrait with soft ring-light energy |
| 3 | Reaction | Tight reaction-cam close-up, slightly off-axis |
| 4 | Hot mic | Leaning-in podcast close-up from a slightly low three-quarter angle |
| 5 | Podcast | Three-quarter side bust for interview / podcast vibes |
| 6 | Cozy | Relaxed late-night stream portrait from the other side, slightly elevated |
| 7 | Gamer | Low gamer-cam angle, as if the webcam sits below the monitor and you are looking down at chat |
| 8 | Side cam | Steep second-camera three-quarter close-up |
| 9 | IRL | Full-body standing streamer shot with floor |
| 0 | Room | Wide creator-room shot with negative space for overlays |

Six more views are available in the Camera dropdown and the shortcut editor: **Desk cam** (high-angle monitor view), **Selfie** (wide-angle arm’s-length shot), **Hero** (dramatic low angle), **Guest cam** (off-centre shot with side space), **Profile** (true side close-up) and **Runway** (straight-on full-body outfit shot).

| Shift+number | Pinned animation | | Shift+number | Pinned animation |
|---:|---|---|---:|---|
| 1 | Idle | | 6 | Laugh |
| 2 | Talk | | 7 | Clap |
| 3 | Talk with gestures | | 8 | Dance (groove) |
| 4 | Wave | | 9 | Dance (party bounce) |
| 5 | Cheer | | 0 | Model walk (catwalk) |

| S then number | Default Studio scene | | S then number | Default Studio scene |
|---:|---|---|---:|---|
| 1 | The portrait | | 6 | Living room |
| 2 | White cyclorama | | 7 | Executive office |
| 3 | Art gallery | | 8 | Recording studio |
| 4 | Photo loft | | 9 | City rooftop |
| 5 | Morning bedroom | | 0 | Green screen |

The Scene dropdown offers all **75** original Studio sets, grouped into Studios, Workplaces, Homes, Leisure, City, Outdoors and Travel. They are procedural Three.js rooms built on demand rather than downloaded images or videos. Selecting a scene hides the builder floor and grid, applies that set's background, fog, exposure and light colours, and disposes the previous set when you change scenes. Scene code is lazy-loaded on first use, so it adds no initial builder download; the first scene can take a few seconds to fetch and build, so the pill shows `Loading …` until it is ready. The selection is remembered for the next Go Live. Selecting **Green screen** (S then 0) shows a flat chroma-green stage (#00b140) with the builder floor and grid hidden, so the avatar can be keyed over another background in OBS or a video editor; leaving Go Live restores the dark builder stage and floor immediately.

| Character key after C | Default preset | | Character key after C | Default preset |
|---:|---|---|---:|---|
| 1 | Night Out | | 6 | Nurse |
| 2 | Beach Boss | | 7 | Doctor |
| 3 | Resort Guest | | 8 | Lab Scientist |
| 4 | Lifeguard | | 9 | Chef |
| 5 | Paramedic | | 0 | Photographer |

Pressing C arms the character shortcut for three seconds; the next number loads that preset through the normal generator while Go Live stays on with the same camera view, scene and camera stream. The pill shows `Loading Night Out…` during a rebuild. All 80 presets can be assigned to any character slot in the Shortcuts editor. The chosen character becomes the browser's current saved character.

Every view is built around the **animated eye midpoint**, using a gentle operator-style follow rather than a head-mounted one. The camera eases slowly after the head's position (3.0/s, so it trails fast motion slightly), only pans with **22% of the head's yaw** at a slower 2.2/s response, ignores head roll, and keeps a level world-up horizon. It still moves with sitting, crouching or lying clips because it tracks head position, but it does not snap around with every head rotation. The camera pulls back automatically when the window is narrow and restores the pre-live camera, target, field of view, up axis and controls exactly when you leave. Mouse orbit is disabled in clean mode so the numbered shots stay deterministic. **Chatting** is the default because it is the closest to a standard Twitch facecam framing; the zoomed-in Reaction/Hot mic, high Ring light and low Gamer views give you the usual creator-cam variations. On a touch device, tap the numbered header buttons or open a dropdown; the header's exit button replaces Esc.

**About the moving bar in the normal editor:** the thin bar inside the animation bar is *animation-clip playback progress*, not a download. The builder opens on the neutral **Bind pose**; once you choose Idle or another looping clip, the bar fills and resets repeatedly. The actual loading indicator is the blue shimmer at the very top of the page and only appears during character regeneration. Both bars are hidden in clean Go Live mode.

### Mouth-corner safety

At maximum input, the generated MakeHuman-style face can pull its mouth corners beyond the mesh's mouth-corner topology when `jawOpen` is combined with a strong upper-lip raise, smile, pucker or cheek squint. That shows as a thin dark shape at the corner of the mouth — it is the dark mouth interior showing through the stretched corner, not a tracking failure or a missing image. The automatic GNM mapping now keeps those shapes inside tested limits: `jawOpen` up to **0.86** for a plain wide opening, falling to **0.65** when a smile/squint or another mouth shape is active; `mouthUpperUp` is capped at **0.24** and `mouthStretch` at **0.40**. The raw Detailed face sliders still expose the original blendshape ranges, so deliberately combining every slider at maximum can still reproduce the mesh limit.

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
  gnmFaceWeights() — artistic gains into the character's face.names (MakeHuman-style), with mouth-safety caps
          ▼
  Viewer.setFaceOverride(weights, headPose) — applied after Ara's clip mixer
                                          ▼
  the generated character's existing GLB/export-visible facial morph targets
```

For live camera/manual input there is one deliberate branch: `gnmFaceWeights(..., false)` leaves the brow targets out, and `gnmLiveBrowWeights(bs, useMirror, gain)` writes five separate MakeHuman brow shapes directly from MediaPipe's `browInnerUp`, `browOuterUpLeft/Right` and `browDownLeft/Right` scores. Inner raise is shared; outer raise and brow-down are per side. After feedback asking for more expressive brows, the direct layer now uses a 0.025 dead zone, a 1.7× boost on top of the expression-gain slider, 16/s smoothed targets in the panel, and 1.35 overdrive caps for inner raise, outer raise and brow-down. The 1.35 cap pushes the linear blendshape slightly beyond MakeHuman's normal 1.0 maximum for the extreme Emilia Clarke-style high arches users requested; it is still capped, and the expression-gain slider lets each user dial the drama down. The inner raise is shared between both brows because MediaPipe exposes only one `browInnerUp` score and the character blends one shared inner-brow shape; outer raise and brow-down are separate for left and right. This avoids borrowing eyelid motion and makes eyebrow tracking independent of eye widening. Presets and Demo loop keep the authored GNM brow coupling.

**Left/right check:** the characters have separate MakeHuman targets for `eyeBlinkLeft/Right`, `eyeWideLeft/Right`, `eyeSquintLeft/Right`, `noseSneerLeft/Right`, `browOuterUpLeft/Right` and `browDownLeft/Right`. Live input now uses independent values for **eye blink (WINK_LEFT/WINK_RIGHT)**, **eye wide**, **eye squint**, **nose sneer**, **outer brow raise** and **brow-down**. `gnmLiveSideWeights()` writes the left/right eye-wide, eye-squint and nose-sneer targets directly from MediaPipe's raw scores in the live camera/manual path, mirror-aware and smoothed like the brow layer. Presets and Demo loop continue to use the compact GNM mapping, where those three classes drive both sides from one value.

Eyebrow inner raise is still shared (`browInnerUp`), and the mouth corner shapes (`mouthSmile`, `mouthFrown`, `mouthPucker`, `mouthPress`, `mouthStretch`) are single shared MakeHuman targets — there are no per-side mouth-corner targets in the character assets. MediaPipe supplies some left/right blendshape scores (for example mouthSmileLeft/Right), but the mesh cannot render those independently without new per-side mouth shapes. Fully independent inner brows would likewise need landmark-derived left/right inner measurements plus new per-side targets. This is a model/rig limitation, not a wiring issue.

The generated character is a MakeHuman/CC0-derived mesh with shape names such as `jawOpen`, `mouthSmile`, `mouthPucker`, `eyeBlinkLeft`, `eyeBlinkRight`, `eyeWideLeft`, `browInnerUp` and `eyeSquintLeft`. It is **not** a MetaHuman, so the MetaHuman faceboard mapping in the sibling `metahuman_gnm` project is not used here. Both projects share the same GNM semantic table and 21-D decoder, then each maps into its target's native controls.

### Files added

| Path | Purpose |
|---|---|
| `src/app/gnm/mapping.ts` | GNM semantic table, ARKit→φ, semantic decode, φ→Ara face weights, demo performances |
| `src/app/gnm/solver.ts` | Loads official GNM bundle locally and runs its solver (source-head RMS + sanity) on a throttle |
| `src/app/gnm/tracker.ts` | MediaPipe Face Landmarker wrapper, getUserMedia capture, matrix→Euler pose |
| `src/app/gnm/panel.ts` | GNM Face HUD, smoothing, demo loop, camera, head pose, debug hooks |
| `src/app/viewer.ts` | optional `setFaceOverride()` after the clip mixer; `setLiveCamera()` Go Live camera rig with 10 anchored views |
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

- a first visit with no saved character opened **The Beach Boss** — the first shared character as a built-in preset (seed 234769, **34 face shapes**, 92,998 triangles) — on the neutral **Bind pose** (`viewer.playing` was null and the Bind pose quick button was highlighted). The Quick build ready-made row showed **Night Out**, **Beach Boss**, … and `Show all 80`; the header preset picker offered both. The Night Out preset is the second shared character: a slim 35-year-old man, 196 cm, with 360 waves, a black shirt/trousers outfit and polished brown shoes; screenshot `tests/artifacts/gnm-default-character.png`;
- GNM **Smile** set its own `mouthSmile` influence to 1 and other face weights in `ara.viewer.mesh.morphTargetInfluences` (screenshot above);
- GNM **Wink L** drove `eyeBlinkLeft` to 1 and `eyeBlinkRight` to 0; Viewer's actual influence followed the asymmetric wink (0.86 at the sample instant);
- a synthetic tracker frame (ARKit scores + yaw matrix) produced active GNM face targets, the actual GNM head evaluated (RMS > 0), and the character's head rotated by about 25–28°;
- **Stop** set Viewer's face override back to null and returned control to Ara;
- **Demo loop** produced active face targets, head sway and GNM head RMS displacement;
- The toolbar **Go Live** button started live inference in Chrome's built-in fake webcam test: MediaPipe loaded its local WASM/model (GPU backend) and video capture was live. While Go Live was active, a simulated hidden tab fired `visibilitychange`; Go Live, the camera source and MediaPipe running state all remained on and carried on after the tab became visible again. The app then entered clean presentation mode: the body had `gnm-live-mode`, the viewport filled the window, the editor panel, animation bar, HUD, export controls, GNM panel and Ask Ara all reported `display:none`, and the new header showed 10 view buttons. Keys 1–9 and 0 produced 10 distinct camera positions (checked via real keyboard events); view 1 (Just Chatting) was active by default. **Esc** stopped the webcam, restored the editor UI and exact pre-live camera, and returned the button to **Go Live**. The fake test pattern contains no face, so it validates startup/inference plumbing, clean mode and view controls, not face-lock accuracy on a real person.
- The Go Live header collapsed from 1320 px to a 170 px **GO LIVE · Show bar** pill, hid its view/picker/Shortcuts/Self view/exit controls, still accepted number-key views, and expanded back to the full bar on the second click. The collapsed screenshot is in `tests/artifacts/gnm-go-live-collapsed.png`.
- In Go Live, the Camera dropdown offered all 16 views, the Animation dropdown listed all 261 built-in clips in category groups plus Bind pose, and the Scene dropdown listed all 75 Studio sets plus the chroma-green studio screen; the Character dropdown also listed all 80 presets (plus the custom/imported placeholder) with `C→1`…`C→0` pins. The ten pinned animation defaults were `idle, talk, talk_gestures, wave, cheer, laugh, clap, dance_groove, dance_bounce, model_walk`, labelled `Shift+1`…`Shift+0`; the scene pins were labelled `S→1`…`S→0`. Plain digit 4 selected camera view 4, and the number row kept its camera labels throughout. Real Shift+digit events selected all ten animation defaults without changing the camera view. Tapping S changed the hint pill to `Scene: press 1–0`; the next digit began loading the scene and the pill showed `Loading Art gallery…`; on completion the procedural gallery appeared around the avatar (background `#ece9e2`, fog on, builder floor hidden, set group present). The hint then returned to the legend and S then 0 returned to the chroma-green screen (`#00b140`, floor and grid hidden, green flag true, exposure 1.1). The more stable operator-style check with `turn_left_90` showed the camera look-at point easing roughly 0.2 m with the head while the camera panned only about 21° (previously about 34°) for the 90° turn, with its up axis still (0,1,0). Leaving Go Live restored the pre-live camera and scene state.
- The **Shortcuts** editor showed ten rows in each of four columns: Camera (16 options), Animation, Scene and Character. The ten animation rows held only 10 options in total while closed; focusing one expanded it to 262. The ten scene rows held only 10 options while closed; focusing one expanded it to 76. The ten character rows held only 10 options while closed; focusing one expanded it to 80. Remapping 1 to Desk cam, Shift+1 to Sit idle, S then 1 to Beach and C then 1 to The Doctor immediately updated the button labels and saved local JSON; Escape closed the editor without leaving Go Live. **Reset to defaults** restored all four mappings and their dropdown values. Pressing **Tab** showed a muted, control-free mirrored video box 18 px from the bottom-right corner (screenshot `tests/artifacts/gnm-go-live-selfview.png`). Real mouse drags moved it; the corner grip resized it down to the 140 px minimum, then up to the half-window cap of 750 px on the 1500 px display while staying inside the window and keeping its 16:9 shape; position/size persisted locally and double-click restored the default. Pressing Tab again hid it. After reset, pressing C showed the `Character: press 1–0` hint and did not toggle self view; then 1 loaded **The Night Out** (196 cm, 35 years, 54,754 triangles) while presentation stayed true, the camera source and MediaPipe stayed running, the view stayed on 1 and the scene stayed off. The Character dropdown followed that switch, and choosing **The Doctor** from the same dropdown rebuilt in place with Go Live, camera, MediaPipe and view 1 all still active. Leaving Go Live cleared the stream and both armed prefixes. The editor screenshot is `tests/artifacts/gnm-go-live-shortcuts.png`; the scene screenshot is `tests/artifacts/gnm-go-live-scene.png`.
- The browser check injected a full `jawOpen: 1` frame and a wide-open smile frame. The character's final weights were **jaw 0.86 / upper lip 0.24** and **jaw 0.65**, respectively, and the Viewer received the safe values. Side-by-side manual screenshots after the fix show the mouth corners intact. After the expressiveness boost, a direct-brow frame with `browOuterUpLeft: 1` gave outer-left **1.339** (overdrive), outer-right **0**, inner **0** and eye-wide **0**; a frame with `browDownRight: .9` plus wide eyes gave brow-down-right **1.077** (overdrive), brow-down-left **0**, inner **0** and eye-wide **0.798** — brow motion is now side-specific, much stronger, and wide eyes no longer raise brows in live/direct mode. A later live injection with `{eyeWideLeft: 1, eyeSquintRight: 1, noseSneerLeft: 1}` produced eye-wide L/R **0.992 / 0.033**, eye-squint L/R **0 / 0.959** and nose-sneer L/R **0.959 / 0** at the sample instant, confirming independent left/right eye-wide, eye-squint and nose-sneer targets.

- A normal landing visit showed a two-button welcome chooser with **Design a character** first and **Go Live** second; `document.elementFromPoint(10,10)` was the welcome overlay, the green loading cover was hidden and no camera or presentation had started. Clicking **Design a character** dismissed the welcome, showed the editor and did not start the camera. Reloading and clicking **Go Live** showed the chroma-green **Starting Go Live…** stage (cover `display:flex`, background `rgb(0, 177, 64)`, `elementFromPoint(10,10)` = cover) until the tracker was running on the GPU backend, presentation was active, and the header's **Exit live** button was visible. Clicking **Exit live** stopped the camera, hid the cover, left the GNM panel closed, kept the welcome dismissed and restored the normal editor with the **Go Live** button. Explicit `#demo` and task hashes kept the builder first for the rest of the browser test.
- Quick build's **Surprise me includes** checkboxes showed all eight groups and defaulted to Body, Heritage, Outfit, Colours, Hair & face and Extras. With deterministic randomness, a default click changed the face shape and the extras; unticking Hair & face and Extras kept those fields unchanged on the next click while Body still randomised; unticking every group disabled Surprise me; **Defaults** restored the six defaults and saved the preference. The extras screenshot is in `tests/artifacts/gnm-surprise-settings.png`.
- No application errors were reported in the browser console (the TensorFlow Lite informational XNNPACK line is ignored by the check).

The pure mapping tests cover 43 assertions: rest is zero; smile drives mouthSmile + light squint without opening the jaw; surprise opens jaw/widens eyes/raises brows; pucker/frown/winks drive the expected shapes; mirror swaps sides; semantic decode recovers planted activities; head-matrix Euler extraction works; the mouth-safety limits hold for wide jaw opening, open smiles, sideways stretch and squint combinations; the direct-brow layer follows inner/outer/down inputs per side, mirrors correctly, gets the expressiveness boost, caps at 1.35 overdrive, and leaves eye widening uncoupled while preset/demo coupling remains; and the new direct side layer drives eye-wide, eye-squint and nose-sneer only on the tracked side, mirrors them, and stays within 0..1.

`npm run typecheck` (TypeScript plus the core-layer check), `npm run test:gnm`, and `npx vite build` all pass. This fork also fixes two Windows path-separator bugs in upstream tooling: `scripts/build-assets.ts` now normalises MakeHuman target keys to `/`, and `scripts/layers-check.ts` checks the core directory with the platform separator. The `public/assets` in this folder came from the upstream project's prebuilt web distribution; `public/gnm`, `public/mediapipe`, `public/models` are the files added by this work.

**Limits.**

- This is facial animation/motion capture, not body mocap. Ara's baked clips still drive the body and residual defaults.
- GNM's browser mapping is narrower than full facial action coding: its 21-D projection has no separate brow-down or outer-brow class, so authored GNM presets and Demo loop still approximate those. Live camera/manual input now restores five eyebrow targets through the direct MediaPipe-brow layer described above; other expressions remain artistic approximations.
- Webcam accuracy depends on lighting, face size and frames per second; MediaPipe and GNM are smoothed with a short exponential filter. There is no face-scan identity fitting here.
- When no camera is available, use **Demo loop** or a quick performance. Real face-lock inference is best verified in a normal desktop browser with camera permission.
- Head pose is an artistic root-space rotation of the generated `Head` bone; it does not re-solve the body rig.

## Provenance

- GNM: Google GNM Head browser bundle (<https://github.com/google/GNM>, Apache-2.0).
- Face Landmarker: `@mediapipe/tasks-vision@0.10.18`, Apache-2.0; model from Google's public MediaPipe model storage.
- Existing Ara 3D Gen code and CC0 MakeHuman assets: see the upstream `README.md`, `LICENSE` and `scripts/ASSETS_LICENSE.txt`.
