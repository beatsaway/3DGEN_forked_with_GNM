# 3DGEN × GNM — an experimental fork

**3DGEN_forked_with_GNM** is an unofficial community fork of [Ara 3D Gen](https://github.com/olatunde85/3d-gen) by Joshua Olatunde and contributors. It is an attempt to combine **Google's GNM (Generative aNthropometric Model) Head** with **3D Gen's browser-based generated characters**, so those characters can be animated by GNM expressions and by real-time webcam motion capture.

This is an exploration, not a replacement for the upstream project or a production character pipeline. The body builder, rig, animation library, exports, Studio, Play and Educate remain Ara 3D Gen. The fork adds an optional GNM face-performance layer on top.

This fork is open source. If you'd like to support it: [Buy Me a Coffee](https://buymeacoffee.com/beatsaway).

![GNM Face driving a generated 3D Gen character](tests/artifacts/gnm-face-preset.png)

![Clean Go Live presentation mode with the top view bar](tests/artifacts/gnm-go-live.png)

## What this fork adds

- **GNM Face** — Google's GNM expression basis (21 φ components) and its published semantic face mapping drive the generated character's own MakeHuman-style facial blendshapes (`jawOpen`, `mouthSmile`, `eyeBlinkLeft`, `eyeSquintRight`, and so on). In live camera/manual input the five eyebrow shapes are also driven directly from MediaPipe's per-brow scores — inner raise, outer raise left/right and brow-down left/right — with a dead zone, smoothing, a 1.7× expressive boost and 1.35 overdrive caps (MakeHuman's normal maximum is 1.0); the expression-gain slider still scales it. This gives the dramatic high/low/asymmetric brow shapes users asked for, and restores outer-brow and brow-down motion that the compact GNM projection does not carry. The adapter lives in [`src/app/gnm/mapping.ts`](src/app/gnm/mapping.ts). Live independent left/right tracking now covers eye blink, eye wide, eye squint, nose sneer, outer brow raise and brow-down; eye wide/squint/nose-sneer use MediaPipe's per-side scores directly. Inner eyebrow raise and all mouth-corner shapes remain shared target shapes because the character has no separate targets for them. See GNM.md's left/right check for details.
- **Go Live webcam mocap + clean presentation mode** — a normal landing visit opens a simple two-button welcome screen: **Design a character** shows the editor immediately, while **Go Live** hides the editor behind a clean chroma-green **Starting Go Live…** loading stage, opens MediaPipe Face Landmarker and asks for camera permission. When ready, Go Live drives the character's face and head in real time. Clicking **Exit live** (or pressing Esc) returns to the editor; the toolbar button and the button inside the GNM Face panel can start it again. Add `?autolive=0` (or use an explicit `#demo`, `#export`, `#download`, `#face`, `#skeleton` or `#studioReturn` URL) to skip the welcome screen and keep the editor first. When the camera is ready, the green loading stage becomes the live view and the character fills the window beneath a compact top bar. Click its numbered buttons—or press **1 2 3 4 5 6 7 8 9 0**—for ten streamer-style camera views: **Chatting** (classic Just Chatting facecam, default), **Ring light**, **Reaction**, **Hot mic**, **Podcast**, **Cozy**, **Gamer**, **Side cam**, **IRL** and **Room** wide. Click **Hide bar** to collapse the header into a small **GO LIVE · Show bar** pill; click it again to expand. Press **Esc** (or the header's **Esc · Exit live** button) to stop the camera and restore the editor. A **GNM Face** panel also offers a demo loop, held performances, mirror, follow-head and expression gain.
- **Go Live controls + operator camera + Studio scenes** — the header's **Camera** dropdown lists all **16** views (the ten numbered defaults plus Desk cam, Selfie, Hero, Guest cam, Profile and Runway), **Animation** lists all 261 built-in clips grouped by category (plus Bind pose), **Scene** offers all 75 original Studio sets plus the chroma-green studio screen, and **Character** lists all 80 ready-made presets (with a custom/imported placeholder), showing the C shortcut pins. Plain **1…0** always choose camera views, **Shift+1…0** always choose animations (Idle, Talk, Talk with gestures, Wave, Cheer, Laugh, Clap, Dance (groove), Dance (party bounce), Model walk by default), pressing **S** then **1…0** chooses scenes (The portrait, White cyclorama, Art gallery, Photo loft, Morning bedroom, Living room, Executive office, Recording studio, City rooftop, Green screen by default), and pressing **C** then **1…0** switches ready-made characters (Night Out, Beach Boss, Resort Guest, Lifeguard, Paramedic, Nurse, Doctor, Lab Scientist, Chef, Photographer by default). A pill in the button row shows the legend, `Scene: press 1–0`, `Character: press 1–0`, or `Loading …` while a scene/character builds. The **Shortcuts** editor remaps all four categories with dropdowns; animation (261 clips), scene (76 choices) and character (80 presets) lists load per row only when opened, so changes apply immediately without a heavy panel. Choices save in this browser. Scenes are procedural Three.js rooms loaded on demand, with their own lighting and background, and the previous set is disposed. The camera is a softer operator: it eases slowly after the head's position, only pans with 22% of head yaw, and keeps a level horizon — still framed on the head, but more stable. Press **Tab** or **Self view** for a plain mirrored webcam box in the bottom-right corner; drag it to move, drag its corner to resize (140 px up to 960 px or half the window width), double-click to reset, and its position/size are remembered. Changing browser tabs no longer stops Go Live; background tabs may pause facial tracking, which resumes when you return. The Go Live bar can still be collapsed; its dropdowns and buttons hide together while the number, Shift, S and C shortcuts keep working.
- **Configurable Surprise me** — under Quick build's action buttons, **Surprise me includes** has checkboxes for **Body**, **Heritage**, **Outfit**, **Colours**, **Hair & face**, **Extras**, **Vehicle** and **Action**. Ticked groups are randomised on every click; unticked groups stay as they are. The default ticks Body, Heritage, Outfit, Colours, **Hair & face** (including a new face shape, brows, hair, eyes and expression) and **Extras** (glasses, hat, jewellery, earrings, tattoos, bag and held item). Vehicle and Action start off; **Defaults** restores the setup, and the choice is remembered in your browser. [Settings screenshot](tests/artifacts/gnm-surprise-settings.png).
- **Mouth-corner safety for GNM mocap** — automatic GNM retargeting caps the jaw opening (more when smiling or squinting), upper-lip raise and sideways mouth stretch so the generated MakeHuman mesh does not expose dark mouth-interior slits at the corners. The raw Detailed face sliders keep their original full ranges. See [`GNM.md`](GNM.md#mouth-corner-safety) for the exact limits and why the artifact happens.
- **On-device tracker** — MediaPipe Tasks Vision WASM and `face_landmarker.task` are bundled locally. Video never leaves the browser.
- **Local GNM runtime** — Google's official GNM browser bundle (`gnm_data.js`, `sec5_widget.js`) is included under `public/gnm/`.
- **A runnable checkout** — the CC0 MakeHuman-derived character data (`public/assets/`) is included, so after `npm install` the builder works without first downloading the large MakeHuman source packs.
- **Tests and notes** — [`GNM.md`](GNM.md) explains the pipeline, limitations and verification. The pure mapping checks run with `npm run test:gnm`; the browser integration check runs with `npm run test:gnm:browser`.

## Quick start

Requires Node.js 20+.

```powershell
git clone https://github.com/beatsaway/3DGEN_forked_with_GNM.git
cd 3DGEN_forked_with_GNM
npm install
npm run dev
```

Open `http://127.0.0.1:5173/app/`. On a normal landing visit choose **Design a character** to open the editor, or **Go Live** to start the camera/face tracking; allow camera access in the browser. Use keys **1–9/0** for camera views and **Esc** (or **Exit live**) to return to the editor. Add `?autolive=0` to skip the welcome screen. On Windows, double-click `run.bat` to do the same thing. The webcam requires localhost/127.0.0.1 or HTTPS.

## Scope and honest limits

- GNM here is an **expression and head-pose animation source**, not a replacement for the character's mesh, identity, rig, textures or body. It does not transfer GNM identity or generate MetaHuman DNA.
- Real-time capture is **facial mocap + head rotation**, not body mocap. Ara's existing clips keep driving the body.
- GNM's browser head exposes 21 localized expression components; this fork recovers 12 semantic classes and maps them with adjustable artistic gains. It is not a calibrated 1:1 full facial action rig, and some expressions are approximations. Live eyebrow input is a separate direct MediaPipe-brow layer, not part of GNM's 21-D mapping.
- Webcam detection accuracy depends on lighting, face size and camera quality. Automated checks use Chrome's fake webcam for startup/teardown and a synthetic tracker frame for driving; a real webcam face is the final manual check.

## Credits, licenses and provenance

- **Upstream:** [Ara 3D Gen](https://github.com/olatunde85/3d-gen) by Joshua Olatunde and contributors (MIT). The full upstream README follows below.
- **GNM Head:** [Google GNM](https://github.com/google/GNM), Apache-2.0. Its license text is in [`public/gnm/LICENSE.gnm.txt`](public/gnm/LICENSE.gnm.txt).
- **Face tracking:** [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) `@mediapipe/tasks-vision@0.10.18`, Apache-2.0; license text in [`public/mediapipe/LICENSE.apache-2.0.txt`](public/mediapipe/LICENSE.apache-2.0.txt).
- **Character assets:** MakeHuman-derived CC0 1.0 data and community CC0 outfits/hair; see [`public/assets/LICENSE.txt`](public/assets/LICENSE.txt). `public/assets` is the upstream project's prebuilt web distribution.
- The GNM integration, Go Live panel, mapping/tests and Windows helper fixes are additions in this fork under the repository's MIT license. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the short form.

---

## Upstream project — Ara 3D Gen

<p align="center">
  <a href="https://ara3dgen.com"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo.svg">
    <img src="public/logo-on-light.svg" alt="Ara 3D Gen" width="88">
  </picture></a>
</p>

<h1 align="center">Ara 3D Gen</h1>

<p align="center">
  <strong>Build it. Film it. Play it.</strong><br>
  Realistic 3D characters, short films and games, free in your browser and open source.
</p>

<p align="center">
  <a href="https://ara3dgen.com"><img src="https://img.shields.io/badge/try_it-ara3dgen.com-6d8dff" alt="Try it at ara3dgen.com"></a>
  <a href="https://www.npmjs.com/package/ara3d"><img src="https://img.shields.io/npm/v/ara3d?label=npm%20ara3d&color=6d8dff" alt="ara3d on npm"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-6d8dff" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/node-20%2B-6d8dff" alt="Node 20 or newer">
</p>

<p align="center">
  <a href="https://ara3dgen.com/app/">Builder</a> ·
  <a href="https://ara3dgen.com/studio/">Studio</a> ·
  <a href="https://ara3dgen.com/play/">Play</a> ·
  <a href="https://ara3dgen.com/educate/">Educate</a> ·
  <a href="https://ara3dgen.com/characters/">Characters</a> ·
  <a href="https://ara3dgen.com/docs/">Docs</a> ·
  <a href="https://github.com/olatunde85/3d-gen/discussions">Discussions</a>
</p>

![Presets: Female Executive, Miami Dealer, Gangster, Priest, Corporate High-Flier, Prison Escapee, Arabian Oil Tycoon, Adventurer](docs/media/presets.jpg)

*Ara* is Yoruba for "body". No accounts, credits or limits, and what you export is yours.

## Four apps, one cast

### The character builder

Shape a body, dress it, give it hair, tattoos and a weapon, pick from **261 animations** and export **GLB, FBX, OBJ or a ZIP bundle** for Unity, Unreal, Godot, Blender or the web. Start from 78 ready-made characters, or open your own.

<p align="center"><img src="docs/media/demo.gif" alt="Ara 3D Gen characters: a motion-captured walk and run, the Covert Spy smiling, looking surprised and talking, then the Clown on a motorcycle that turns into an SUV and then a jet" width="560"></p>

### Ara 3D Studio

Direct films of up to five scenes with up to five characters on **75 sets**, or on sets you build in Blender. Add dialogue with natural voices, subtitles, caption bands and title cards, sound effects and music, then export an MP4.

<p align="center"><a href="https://ara3dgen.com/studio/"><img src="docs/media/ara-studio-reel.gif" alt="The Ara 3D Studio reel: a tank and a helicopter, a jet takeoff, a parachute jump, a shootout, a highway race, a street café, a rooftop chase and a beach scene, ending in the Studio editor" width="640"></a><br><sub>Every shot made and exported in Studio · <a href="https://ara3dgen.com/media/ara-studio-reel.mp4">Watch with sound</a></sub></p>

### Ara Play

Build games from missions, arcade races and endless runs, string them into a campaign of up to ten chapters, and publish it online in about a minute. No code, no engine, no install.

<p align="center"><a href="https://ara3dgen.com/play/"><img src="docs/media/ara-play.gif" alt="Dead Drop, a game made in Ara Play: escaping with a rescued companion, a fight, then free roam in the city (a street race, a food delivery, a paramedic pickup, a speedboat race, outrunning the police), runner power-ups, an arcade race, then the game published and playing at its own address" width="640"></a><br><sub>Dead Drop, a ten-chapter game made in Ara Play · <a href="https://ara3dgen.com/media/ara-play-promo.mp4">Watch with sound</a></sub></p>

### Ara Educate

Make lesson videos of up to ten minutes. Write the steps and what to say, and an Ara teacher writes them on a whiteboard or chalkboard, points and explains, and shows code, terminals, slides and diagrams on a projector screen, with a voice that moves their lips and captions.

<p align="center"><a href="https://ara3dgen.com/educate/"><img src="docs/media/ara-educate.gif" alt="An Ara Educate lesson: a teacher writes an equation on a whiteboard, solves it step by step and circles the answer, then Python code types out on a projector screen, runs in a terminal, and a slide checks the answer" width="640"></a><br><sub>A lesson made and exported in Ara Educate · <a href="https://ara3dgen.com/media/ara-educate-lesson.mp4">Watch with sound</a></sub></p>

## Made anywhere, at home in Ara

| | What you bring | Guide |
| --- | --- | --- |
| **Your characters** | A rigged character from Mixamo, Ready Player Me, VRoid or Blender (FBX, GLB, VRM). Every Ara animation plays on it, and it exports with them baked in. | [Your own characters](docs/import-characters.md) |
| **Your animations** | Mixamo downloads, Blender actions, motion capture or a still pose (FBX, GLB, glTF, BVH), fitted to every character as a content pack. | [Content packs](docs/packs.md) |
| **Your sets** | A place modelled and lit in Blender, exported with the free *Export for Ara Studio* add-on and imported into Studio in one click. | [Your own sets](docs/studio-sets.md) |
| **Your AI and voices** | Your own Gemini, Claude, OpenAI, OpenRouter or ElevenLabs key. **Ask Ara** writes, builds, voices and scores, and keys never leave your browser. | [Your own AI and voices](docs/keys.md) |

No key? **Assist** gives you a guide to paste into any AI chat, and builds what it writes back.

## Free tools, one job each

Each runs in your browser, and your files stay on your computer. They also run in the ara3d command line and MCP server.

| Tool | What it does | Command line |
| --- | --- | --- |
| [**Rig your character**](https://ara3dgen.com/tools/rig-a-character/) | Gives a humanlike model without a skeleton Ara's: mark eight points, and Ara places its skeleton inside and copies its body's skin weights across. | `ara3d rig model.glb` |
| [**Animate your character**](https://ara3dgen.com/tools/animate-your-character/) | Plays Ara's 261 animations and props on your rigged character, and downloads it as GLB or FBX for Unity, Unreal, Godot or Blender. | `ara3d export --model hero.fbx` |
| [**Retarget animations**](https://ara3dgen.com/tools/retarget-animations/) | Puts Mixamo, motion capture and glTF animations on your own rigged character or one of Ara's. | `ara3d retarget` |
| [**Text to speech**](https://ara3dgen.com/tools/text-to-speech/) | Speaks a line in one of Ara's 10 voices, in any of 31 languages, as MP3 or WAV. | `ara3d speak "Hello"` |

## For developers

**Characters from the command line.** No clone needed, with Node 20+:

```bash
npx ara3d export --preset "The Soldier"            # GLB in ./ara3d-out
npx ara3d export --random 1-50 --formats glb,fbx  # 50 different characters
```

**In your three.js app or game:**

```js
import { createCharacter } from 'ara3d';
const hero = await createCharacter('The Soldier', { animations: ['walk', 'idle'] });
scene.add(hero.scene);
```

**On any web page,** with one tag:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/ara3d@0/dist/embed.js"></script>
<ara-character preset="The Soldier" animation="rifle_idle" weapon="rifle"></ara-character>
```

**In your AI assistant:** `claude mcp add ara3d -- npx -y ara3d mcp` lets Claude, Cursor, VS Code and others make characters for you.

Guides: [Command line](docs/cli.md) · [JavaScript library](docs/library.md) · [Embed](docs/embed.md) · [AI assistants (MCP)](docs/mcp.md) · [Using characters in your engine](docs/engines.md)

## Why own it?

Online character generators are convenient, but you rent them. Ara 3D Gen is yours:

| | Online platforms | Ara 3D Gen |
| --- | --- | --- |
| Cost | Subscriptions, credits or per-export fees | Free, MIT-licensed |
| Limits | Monthly export or generation caps | Unlimited |
| Privacy | Your projects live on someone's server | Self-hosted, nothing leaves your computer |
| Automation | Usually a web UI only, sometimes a paid API | A scriptable CLI, a TypeScript library and an MCP server |
| Ownership | Licence terms can change or restrict use | CC0 base assets and free motion capture: use exports commercially, no attribution |
| Customisation | What the vendor ships | Fork it: add garments, hairstyles, animations, presets, export rules |
| Longevity | The service can shut down or change pricing | The code and your pipeline stay with you |

## Features in detail

<details>
<summary><strong>Characters</strong></summary>

- **Realistic humans:** built on the CC0 MakeHuman dataset: 900+ morph targets, 219 detail sliders, 20 photo-based skins across age, ethnicity and sex, and three detail levels (about 5k to 120k triangles).
- **Quick build:** tap options (body, heritage, 44 outfit styles, colours, hair, extras, vehicles and an action) and watch the character update, with undo and *Surprise me*. *Detailed* has every slider.
- **80 presets:** the Chef, Footballer, Doctor, Airline Pilot, Getaway Driver, Female Executive, Yoruba Warrior and more, on the [characters page](https://ara3dgen.com/characters/) with search, filters and a one-click .glb download, plus reproducible random characters. The newest is **The Night Out** — a slim 35-year-old man with 360 waves, a black shirt and trousers and polished brown shoes. **The Beach Boss** remains the first-visit default for a browser with no saved character yet: a muscular 64-year-old African man with cornrows, gold hoops, a Cuban chain, keeper gloves and tropical beach shorts. A returning visitor's saved character is never overwritten. The builder opens on the neutral **Bind pose**, with Bind pose highlighted in the animation bar, instead of playing Idle.
- **Clothing:** MakeHuman outfits, or mix-and-match tops, bottoms, uniforms and 30+ accessories in recolourable fabrics, from denim, linen and leather to camo and printed patterns.
- **Hair and looks:** MakeHuman hairstyles plus skin cut, buzz cut, crop with taper, 360 waves, punk mohawk, cornrows and box braids; stubble, mustaches and beards; tattoos and earrings.
- **Faces that come alive:** blinking and glances, 9 expressions with teeth and tongue, a talking clip and lip-sync mouth shapes, exported as blend shapes.
- **Auto-rigging:** a game rig with Mixamo bone names (Unity Humanoid, Unreal and Mixamo compatible), lite or full skeleton, A- or T-pose, optional face bones and a `WeaponR` socket.
- **Props and vehicles:** rifles, pistols, a sword, knife and grenade, bags, a phone, a parachute and climbing props; fourteen vehicles fitted to the rider, from a bicycle and a horse to a helicopter, a tank and a jet, each with boarding and alighting.
- **Exports you can trust:** the export panel lists every file before you download: static, rigged, or rigged with animations; one file or one per clip; Unity `model@clip` and Godot loop naming.
- **Share:** an image of your character and a link that rebuilds it exactly, with no server or account.

</details>

<details>
<summary><strong>261 animations</strong></summary>

Motion-captured walks, a catwalk, runs and turns; jumps; unarmed and sword fighting; football (shots, passes, slide tackles, goalkeeping, throw-ins and the Siu celebration); gunshot reactions; a shooter set with cover, rifle hits and deaths; reactions and get-ups; picking up, pressing, opening doors, pushing and carrying (in the hands or on the head); everyday actions (talking, phone calls, texting, leaning, sweeping); emotes and dances; sitting and lying; swimming and diving; ladders, vaults and ledges; rolls and dodges; parachuting; and riding all fourteen vehicles. Optional root motion, and what you see in the preview is what you export. [Animations](docs/animations.md).

</details>

<details>
<summary><strong>Ara 3D Studio</strong></summary>

- **Films:** up to five scenes, each up to a minute, with up to five Ara or imported characters on 71 searchable sets or your own.
- **Directing:** shots and camera moves, characters that walk, drive and sit through the set, and staging checks for paths and seats.
- **Words on screen:** subtitles (and SRT import and export), outlined text, caption bands, title cards, and speech and thought bubbles that follow a character.
- **Sound:** typed, recorded or uploaded dialogue with natural voices (your Gemini or ElevenLabs voices, or free local voices) and lips that follow it, voice effects, timed sound effects and music.
- **Export:** a 720p or 1080p MP4 with sound. [Studio guide](docs/studio.md).

</details>

<details>
<summary><strong>Ara Play</strong></summary>

- **Missions:** escape, rescue and clear across eight locations: reach, download, defend, eliminate, survive, escort, chase and convoy.
- **Companions and vehicles:** free a companion who follows you and rides along; 14 drivable vehicles.
- **Combat:** pistols, rifles and grenades, cover, stealth takedowns, snipers, heavies and squad leaders.
- **A city between chapters:** free roam with traffic, pedestrians, police and a wanted level, side jobs and a car radio.
- **Arcade races:** 11 circuits, 14 vehicles from a keke to a city bus, drifting, nitro, items, ghosts, cups and expert rivals.
- **Endless runs:** 11 settings and 7 power-ups, including spring boots and a hoverboard.
- **Campaigns and story:** up to ten chapters in any mix of modes, with branching choices, dialogue, voices and opening and ending films.
- **Publish online:** live in about a minute with no sign-up, or download the game and host it anywhere. [Play guide](docs/play.md) · [Hosting your game](docs/hosting-games.md).

</details>

<details>
<summary><strong>Ara Educate</strong></summary>

- **The board:** handwriting on a whiteboard or chalkboard in three styles, with underlines, circles, ticks, crosses, arrows and graphs drawn from a formula.
- **The projector screen:** code typed out with its colours, highlighted lines, mistakes and fixes, and changes; terminals with their output; slides revealed point by point; images zoomed and highlighted.
- **The teacher:** any Ara character walks to the board, writes, points and talks to the class, with lips that follow the voice, in a classroom, laboratory, studio, office or home library.
- **Voices and captions:** free voices made on your device, or Gemini and ElevenLabs voices with your own key.
- **Starting points:** six ready-made lessons across maths, science, coding and English, Assist to write a lesson from a description, and MCP tools for AI assistants.
- **Export:** a 720p or 1080p MP4 of up to ten minutes. [Educate guide](docs/educate.md).

</details>

## Run it yourself

Works on **Windows, macOS and Linux**, with **Node 20+** and **git**.

```bash
git clone --depth 1 https://github.com/olatunde85/3d-gen.git
cd 3d-gen
npm install
npm run setup-assets   # one-time: downloads CC0 MakeHuman data (~420 MB), builds public/assets (~50 MB) and fetches the site videos
npm run dev            # open http://localhost:5173 (landing page; the app is at /app/)
```

`--depth 1` downloads only the current files (about 50 MB) instead of the full history. To update, run `git pull`, `npm install`, then `npm run setup-assets` (about a minute; it reuses your downloads). Building, deploying and testing are covered in [Self-hosting](docs/self-hosting.md): `npm test` builds 515 characters and checks every export format.

## Documentation

The full guides live in [`docs/`](docs/README.md), also at [ara3dgen.com/docs](https://ara3dgen.com/docs/):

- [Self-hosting](docs/self-hosting.md) · [Using characters in your engine](docs/engines.md) · [Architecture](docs/architecture.md)
- [Bodies, clothing and looks](docs/characters.md) · [Faces and lip-sync](docs/faces.md) · [Animations](docs/animations.md) · [Rigging](docs/rigging.md) · [Exporting](docs/exporting.md)
- [Ara Studio](docs/studio.md) · [Ara Play](docs/play.md) · [Ara Educate](docs/educate.md)
- [Your own characters](docs/import-characters.md) · [Content packs](docs/packs.md) · [Your own sets](docs/studio-sets.md) · [Your own AI and voices](docs/keys.md)

Questions and showcases: [Discussions](https://github.com/olatunde85/3d-gen/discussions). Bugs and ideas: [Issues](https://github.com/olatunde85/3d-gen/issues). What changed in each version: [Releases](https://github.com/olatunde85/3d-gen/releases).

## Licensing

- **Code:** [MIT](LICENSE).
- **Export for Ara Studio (the Blender add-on):** GPL-3.0, as Blender add-ons are; see [studio-sets/ara_set_export/LICENSE](studio-sets/ara_set_export/LICENSE). The set files you make with it are yours.
- **Character data:** MakeHuman assets, CC0 1.0 (public domain); see [scripts/ASSETS_LICENSE.txt](scripts/ASSETS_LICENSE.txt). They are downloaded by `setup-assets`, not stored in this repository.
- **Motion capture:** the captured clips come from the [CMU Graphics Lab Motion Capture Database](http://mocap.cs.cmu.edu): free to use, including in commercial products, but the data may not be resold on its own. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217. The retargeted clips are baked into `src/core/anim/clips/mocap-data.ts` by `npm run build-mocap` (takes are listed in `scripts/mocap-takes.ts`).
- **Studio music:** eleven recorded tracks supplied for Ara (Studio films and Educate lessons), compressed and loudness-matched with FFmpeg. Credits ship in `media/music/CREDITS.txt`; the music keeps its own rights and is not covered by the code licence.
- **Studio speech tools:** optional local Supertonic 3 voices use separately downloaded OpenRAIL-M model files (Ara's half-precision copy); ONNX Runtime Web is MIT. Notices ship in `third-party/speech/`; see the [Studio guide](docs/studio.md#assets-and-licences).
- **Studio video tools:** Mediabunny is MPL 2.0. Static builds include its licence and original source in `third-party/mediabunny/`.
- **Platform logos on the site:** from [Simple Icons](https://simpleicons.org) (CC0); the trademarks belong to their owners.
- **Your exports:** yours. Use them in commercial and non-commercial projects without attribution.

## Contributing

Garments, hairstyles, animations, presets, sets, engine notes, docs and bug reports are all welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Ideas in progress are in the open [issues](https://github.com/olatunde85/3d-gen/issues), such as more cultural dances ([#1](https://github.com/olatunde85/3d-gen/issues/1)) and face capture with Apple's 52 ARKit shapes ([#11](https://github.com/olatunde85/3d-gen/issues/11)).
