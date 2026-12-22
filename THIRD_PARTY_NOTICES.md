# Third-party notices

This repository is an unofficial fork of **Ara 3D Gen** (<https://github.com/olatunde85/3d-gen>), Copyright (c) 2026 Joshua Olatunde and Ara 3D Gen contributors, licensed under the MIT License (see `LICENSE`).

The GNM Face integration, Go Live mocap panel, mapping/tests and Windows helper fixes are additions to that fork and are distributed under the same MIT License.

## Bundled at runtime

| Component | Location | License / source |
|---|---|---|
| GNM Head browser data and solver (`gnm_data.js`, `sec5_widget.js`) | `public/gnm/` | Apache-2.0 — Google GNM, <https://github.com/google/GNM>; full text in `public/gnm/LICENSE.gnm.txt` |
| MediaPipe Tasks Vision WASM (`@mediapipe/tasks-vision@0.10.18`) | `public/mediapipe/wasm/` | Apache-2.0 — Google MediaPipe; full license text in `public/mediapipe/LICENSE.apache-2.0.txt` |
| MediaPipe Face Landmarker model (`face_landmarker.task`) | `public/models/face_landmarker.task` | Google MediaPipe model, distributed under the Apache-2.0 terms of the Face Landmarker task — <https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker> |
| MakeHuman-derived character data (meshes, targets, textures, proxies) and community outfits/hair | `public/assets/` | CC0 1.0 — MakeHuman and named community contributors; see `public/assets/LICENSE.txt` |
| Three.js, fflate, protobufjs and other npm dependencies | installed by `npm install` from `package-lock.json` | listed in their packages; not vendored in this repository's source tree |

## Not committed

`vendor/` (upstream source downloads used by `npm run setup-assets`), `node_modules/` and `dist/` are ignored because they are generated or locally downloadable. The runtime pieces needed to run the fork are in `public/` as listed above.

MetaHuman, Google, MediaPipe, MakeHuman and Ara 3D Gen are names of their respective projects/owners. This fork is unofficial and is not endorsed by the upstream author or Google.
