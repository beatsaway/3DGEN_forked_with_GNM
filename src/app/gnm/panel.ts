/**
 * The "GNM Face" HUD panel for the 3D Gen builder.
 *
 * It is deliberately additive: when the panel is closed or stopped nothing in
 * the generator, animation bar, sharing or export paths changes. While active
 * it sets Viewer.setFaceOverride with GNM-derived morph weights and an optional
 * head pose each animation frame.
 */
import { FACE_SHAPE_NAMES } from '../../core/face';
import { CLIPS, clipById, onClipsChange } from '../../core/anim/clips';
import { DEFAULT_PARAMS, PRESETS } from '../../core/params';
import { SETS } from '../../studio/catalog';
import type { Ctx } from '../ui/context';
import { LIVE_CAMERA_VIEWS, DEFAULT_LIVE_VIEW } from '../viewer';
import {
  DEMO_PERFORMANCES, SEMANTIC, SEMANTIC_SHORT, clamp, decodeSemantic,
  gnmExpression, gnmFaceWeights, gnmLiveBrowWeights, gnmLiveSideWeights, LIVE_BROW_SHAPES, LIVE_SIDE_SHAPES, type ShapeWeights,
} from './mapping';
import { GnmHeadTheatre } from './solver';
import { FaceMocap, eulerFromMatrix, type FaceFrame } from './tracker';

type Source = 'idle' | 'camera' | 'demo' | 'preset' | 'manual';
type HeadPose = { pitch: number; yaw: number; roll: number };
const DEG = Math.PI / 180;
const $id = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ZERO_POSE: HeadPose = { pitch: 0, yaw: 0, roll: 0 };
const DEMO_SEQUENCE = [0, 1, 0, 2, 0, 3, 0, 6, 0, 7, 0, 8, 0, 5, 0, 4, 0];
const LIVE_SHORTCUT_KEYS = [...'1234567890'];
const DEFAULT_LIVE_CAMERA_SHORTCUTS = [...LIVE_SHORTCUT_KEYS];
/** The ten default animation slots; the full 261-clip list is in the Animation dropdown. */
const DEFAULT_LIVE_ANIMATION_SHORTCUTS = ['idle', 'talk', 'talk_gestures', 'wave', 'cheer', 'laugh', 'clap', 'dance_groove', 'dance_bounce', 'model_walk'] as const;
/** Ten lightweight Studio backdrops; 0 is the chroma-green studio screen. The Scene dropdown has all 75 sets. */
const DEFAULT_LIVE_SCENE_SHORTCUTS = ['portrait', 'cyclorama', 'art-gallery', 'photo-loft', 'bedroom', 'living-room', 'office', 'recording-studio', 'city-rooftop', ''] as const;
/** The first ten ready-made characters, in the same order as Quick build's list. */
const LIVE_CHARACTER_NAMES = Object.keys(PRESETS);
const DEFAULT_LIVE_CHARACTER_SHORTCUTS = LIVE_CHARACTER_NAMES.slice(0, 10);
const LIVE_SHORTCUTS_KEY = '3dgen.goLiveShortcuts.v1';
const SCENE_PREFIX_MS = 3000;
const LIVE_SCENE_IDS = new Set<string>(SETS.map((scene) => scene.id));
const LIVE_SCENE_NAMES = new Map<string, string>(SETS.map((scene) => [scene.id, scene.name]));
const LIVE_DIRECT_SHAPES = [...LIVE_BROW_SHAPES, ...LIVE_SIDE_SHAPES] as const;

function liveShortcutDigit(e: KeyboardEvent): string | null {
  const byCode = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (byCode) return byCode[1];
  return e.key.length === 1 && e.key >= '0' && e.key <= '9' ? e.key : null;
}

function interpolate(a: ShapeWeights, b: ShapeWeights, t: number): ShapeWeights {
  const out: ShapeWeights = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = (a[key] ?? 0) + ((b[key] ?? 0) - (a[key] ?? 0)) * t;
  return out;
}
const ease = (t: number) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const angleLerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function gnmMocapPanel(ctx: Ctx): void {
  const panel = $id('gnm-panel');
  const toggle = $id<HTMLButtonElement>('gnm-toggle');
  const video = $id<HTMLVideoElement>('gnm-video');
  const trackerStat = $id('gnm-tracker-stat');
  const targetStat = $id('gnm-target-stat');
  const status = $id('gnm-status');
  const sourceEl = $id('gnm-source-stat');
  const phiCount = $id('gnm-phi-count');
  const captureTag = $id('gnm-capture-tag');
  const captureEmpty = $id('gnm-capture-empty');
  const semanticEl = $id('gnm-semantic');
  const presetEl = $id('gnm-presets');
  const cameraBtn = $id<HTMLButtonElement>('gnm-camera');
  const goLiveBtn = $id<HTMLButtonElement>('gnm-go-live');
  const liveUi = $id('gnm-live-ui');
  const liveHeader = liveUi.querySelector<HTMLElement>('.gnm-live-header')!;
  const liveViewsEl = $id('gnm-live-views');
  const liveCameraSelect = $id<HTMLSelectElement>('gnm-live-camera-select');
  const liveAnimationSelect = $id<HTMLSelectElement>('gnm-live-animation-select');
  const liveSceneSelect = $id<HTMLSelectElement>('gnm-live-scene-select');
  const liveCharacterSelect = $id<HTMLSelectElement>('gnm-live-character-select');
  const liveNumberModeEl = $id('gnm-live-number-mode');
  const liveShortcutsBtn = $id<HTMLButtonElement>('gnm-live-shortcuts');
  const liveSelfViewBtn = $id<HTMLButtonElement>('gnm-live-selfview');
  const liveSelfViewBox = $id('gnm-live-selfview-box');
  const liveSelfView = $id<HTMLVideoElement>('gnm-live-selfview-video');
  const liveSelfViewResize = $id<HTMLButtonElement>('gnm-live-selfview-resize');
  const shortcutsDialog = $id<HTMLDialogElement>('gnm-live-shortcuts-dialog');
  const shortcutCameraRows = $id('gnm-live-camera-shortcuts');
  const shortcutAnimationRows = $id('gnm-live-animation-shortcuts');
  const shortcutSceneRows = $id('gnm-live-scene-shortcuts');
  const shortcutCharacterRows = $id('gnm-live-character-shortcuts');
  const shortcutDefaultsBtn = $id<HTMLButtonElement>('gnm-live-shortcuts-defaults');
  const liveCollapseBtn = $id<HTMLButtonElement>('gnm-live-collapse');
  const liveCollapseLabel = liveCollapseBtn.querySelector<HTMLElement>('.gnm-live-collapse-label');
  const liveExitBtn = $id<HTMLButtonElement>('gnm-live-exit');
  const liveStateEl = $id('gnm-live-state');
  const gainInput = $id<HTMLInputElement>('gnm-gain');
  const mirrorInput = $id<HTMLInputElement>('gnm-mirror');
  const headInput = $id<HTMLInputElement>('gnm-head');
  let engine: GnmHeadTheatre | undefined;
  let engineLoad: Promise<GnmHeadTheatre> | undefined;
  let tracker: FaceMocap | undefined;
  let isOpen = false;
  let presentation = false;
  let liveBarCollapsed = false;
  let liveView = DEFAULT_LIVE_VIEW;
  let liveCameraShortcuts: string[] = [...DEFAULT_LIVE_CAMERA_SHORTCUTS];
  let liveAnimationShortcuts: string[] = [...DEFAULT_LIVE_ANIMATION_SHORTCUTS];
  let liveSceneShortcuts: string[] = [...DEFAULT_LIVE_SCENE_SHORTCUTS];
  let liveCharacterShortcuts: string[] = [...DEFAULT_LIVE_CHARACTER_SHORTCUTS];
  let liveSceneKey = '';
  let sceneArmed = false;
  let scenePrefixTimer = 0;
  let sceneLoading = false;
  let characterLoading: string | null = null;
  let characterArmed = false;
  let characterPrefixTimer = 0;
  let liveSelfViewVisible = false;
  let source: Source = 'idle';
  let presetWeights: ShapeWeights = {};
  let manualWeights: ShapeWeights = {};
  let manualMatrix: number[] | null = null;
  let manualHasFace = false;
  let lastFrame: FaceFrame | null = null;
  let activePreset = '';
  let gain = 1.15;
  let mirror = true;
  let followHead = true;
  let faceNames: string[] = [];
  let autoLivePending = false;

  const phi = new Float32Array(21);
  const smoothPhi = new Float32Array(21);
  const semantic = new Float32Array(12);
  const directSmooth: Record<string, number> = Object.fromEntries(LIVE_DIRECT_SHAPES.map((name) => [name, 0]));
  let faceWeights: Float32Array = new Float32Array(0);
  let activeTargets = 0, activePhi = 0;
  let pose: HeadPose = { ...ZERO_POSE };
  let targetPose: HeadPose = { ...ZERO_POSE };
  let poseDeg: [number, number, number] = [0, 0, 0];
  let demoStep = 0, demoT = 0;
  let demoFrom: ShapeWeights = {};
  let detectorFps = 0, detectFrames = 0, detectWindow = performance.now();
  let lastTime = performance.now();
  let statusSerial = 0;

  const shortcutCameraSelects: HTMLSelectElement[] = [];
  const shortcutAnimationSelects: HTMLSelectElement[] = [];
  const shortcutSceneSelects: HTMLSelectElement[] = [];
  const shortcutCharacterSelects: HTMLSelectElement[] = [];
  loadLiveShortcuts();
  function loadLiveShortcuts() {
    const camera = [...DEFAULT_LIVE_CAMERA_SHORTCUTS];
    const animation: string[] = [...DEFAULT_LIVE_ANIMATION_SHORTCUTS];
    const scene: string[] = [...DEFAULT_LIVE_SCENE_SHORTCUTS];
    const character: string[] = [...DEFAULT_LIVE_CHARACTER_SHORTCUTS];
    try {
      const saved = JSON.parse(localStorage.getItem(LIVE_SHORTCUTS_KEY) ?? 'null') as { camera?: unknown; animation?: unknown; scene?: unknown; character?: unknown } | null;
      if (saved && typeof saved === 'object') {
        if (Array.isArray(saved.camera)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const key = saved.camera[i];
          if (typeof key === 'string' && LIVE_CAMERA_VIEWS.some((view) => view.key === key)) camera[i] = key;
        }
        if (Array.isArray(saved.animation)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const id = saved.animation[i];
          if (typeof id === 'string' && (id === 'bind' || clipById.has(id))) animation[i] = id;
        }
        if (Array.isArray(saved.scene)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const key = saved.scene[i];
          if (typeof key === 'string' && (key === '' || LIVE_SCENE_IDS.has(key))) scene[i] = key;
        }
        if (Array.isArray(saved.character)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const name = saved.character[i];
          if (typeof name === 'string' && Object.hasOwn(PRESETS, name)) character[i] = name;
        }
      }
    } catch { /* optional local preference */ }
    liveCameraShortcuts = camera; liveAnimationShortcuts = animation; liveSceneShortcuts = scene; liveCharacterShortcuts = character;
  }
  function saveLiveShortcuts() {
    try { localStorage.setItem(LIVE_SHORTCUTS_KEY, JSON.stringify({ camera: liveCameraShortcuts, animation: liveAnimationShortcuts, scene: liveSceneShortcuts, character: liveCharacterShortcuts })); } catch { /* optional local preference */ }
  }

  const semBars: HTMLElement[] = [];
  for (let i = 0; i < SEMANTIC.length; i++) {
    const d = document.createElement('div'); d.className = 'gnm-sem'; d.title = SEMANTIC[i].cls;
    const track = document.createElement('div'); track.className = 'gnm-sem-track'; const fill = document.createElement('i'); track.append(fill);
    const label = document.createElement('span'); label.textContent = SEMANTIC_SHORT[i];
    d.append(track, label); semanticEl.append(d); semBars.push(fill);
  }
  const presetButtons: HTMLButtonElement[] = [];
  for (const demo of DEMO_PERFORMANCES) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.preset = demo.id; b.textContent = demo.label; b.title = `GNM performance: ${demo.label}`;
    b.addEventListener('click', () => { void startPreset(demo.id); });
    presetEl.append(b); presetButtons.push(b);
  }
  const liveButtons: HTMLButtonElement[] = [];
  for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'gnm-live-view';
    const num = document.createElement('b'); num.textContent = LIVE_SHORTCUT_KEYS[i];
    const label = document.createElement('span');
    b.append(num, label); b.addEventListener('click', () => setLiveView(liveCameraShortcuts[i]));
    liveViewsEl.append(b); liveButtons.push(b);
  }
  const liveCameraOptionByView = new Map<string, HTMLOptionElement>();
  const liveAnimationOptionByClip = new Map<string, HTMLOptionElement>();
  const liveSceneOptionByKey = new Map<string, HTMLOptionElement>();
  const liveCharacterOptionByName = new Map<string, HTMLOptionElement>();
  for (const view of LIVE_CAMERA_VIEWS) {
    const option = new Option(view.label, view.key);
    liveCameraSelect.append(option); liveCameraOptionByView.set(view.key, option);
  }
  liveCameraSelect.addEventListener('change', () => setLiveView(liveCameraSelect.value));
  liveCameraSelect.title = 'Camera view — choose any view, or press its number shortcut';
  liveAnimationSelect.addEventListener('change', () => {
    const id = liveAnimationSelect.value;
    if (id === 'bind' || clipById.has(id)) {
      ctx.playClip(id);
      syncLiveSelectors();
    }
  });
  liveSceneSelect.append(new Option('Green screen', ''));
  const liveSceneGroups = new Map<string, HTMLOptGroupElement>();
  for (const scene of SETS) {
    let group = liveSceneGroups.get(scene.category);
    if (!group) {
      group = document.createElement('optgroup'); group.label = scene.category;
      liveSceneGroups.set(scene.category, group); liveSceneSelect.append(group);
    }
    const option = new Option(scene.name, scene.id);
    group.append(option); liveSceneOptionByKey.set(scene.id, option);
  }
  liveSceneSelect.title = 'Background scene — choose any Studio set, or press S, then its number shortcut';
  liveSceneSelect.addEventListener('change', () => setLiveScene(liveSceneSelect.value));
  liveCharacterSelect.append(new Option('Custom / imported character', ''));
  for (const name of LIVE_CHARACTER_NAMES) {
    const option = new Option(name, name);
    liveCharacterSelect.append(option); liveCharacterOptionByName.set(name, option);
  }
  liveCharacterSelect.title = 'Character — choose any of the 80 presets, or press C, then its number shortcut';
  liveCharacterSelect.addEventListener('change', () => { if (liveCharacterSelect.value) setLiveCharacter(liveCharacterSelect.value); });
  onClipsChange(() => { fillLiveAnimationOptions(); rebuildAnimationShortcutSelects(); syncLiveShortcutBindings(); syncLiveSelectors(); });
  fillLiveAnimationOptions();
  addShortcutsDialog();

  function currentLiveAnimation(): string {
    return ctx.viewer.playing?.id ?? 'bind';
  }
  function liveSceneLabel(key: string): string {
    return key ? LIVE_SCENE_NAMES.get(key) ?? key : 'Green screen';
  }
  function syncLiveShortcutHint(): void {
    const busy = sceneLoading || !!characterLoading;
    liveNumberModeEl.textContent = sceneLoading ? `Loading ${liveSceneLabel(liveSceneKey)}…`
      : characterLoading ? `Loading ${liveCharacterLabel(characterLoading)}…`
        : sceneArmed ? 'Scene: press 1–0'
          : characterArmed ? 'Character: press 1–0'
            : '1–0 Views · Shift+1–0 Animations · S→1–0 Scenes · C→1–0 Characters';
    liveNumberModeEl.dataset.mode = busy ? 'loading' : sceneArmed || characterArmed ? 'scene' : 'guide';
    liveSceneSelect.setAttribute('aria-busy', String(sceneLoading));
    liveViewsEl.setAttribute('aria-label', 'Go Live shortcuts; press 1–0 for camera views, Shift+1–0 for animations, S then 1–0 for scenes, C then 1–0 for characters, or Tab for self view.');
  }
  function syncLiveNumberButtons(): void {
    for (let i = 0; i < liveButtons.length; i++) {
      const b = liveButtons[i], digit = LIVE_SHORTCUT_KEYS[i];
      const view = LIVE_CAMERA_VIEWS.find((v) => v.key === liveCameraShortcuts[i]) ?? LIVE_CAMERA_VIEWS[0];
      const active = liveCameraShortcuts[i] === liveView;
      const labelEl = b.querySelector('span')!;
      labelEl.textContent = view.label;
      b.dataset.view = view.key; delete b.dataset.animation; delete b.dataset.scene;
      b.title = `${digit} · ${view.title} (press ${digit})`;
      b.setAttribute('aria-label', `${digit}: ${view.label}`);
      b.classList.toggle('is-active', active); b.setAttribute('aria-pressed', String(active));
    }
    syncLiveShortcutHint();
  }
  function clearScenePrefix(): void {
    if (!sceneArmed) return;
    sceneArmed = false; window.clearTimeout(scenePrefixTimer); syncLiveShortcutHint();
  }
  function armSceneNumbers(): void {
    clearCharacterPrefix();
    sceneArmed = true;
    window.clearTimeout(scenePrefixTimer);
    scenePrefixTimer = window.setTimeout(() => { sceneArmed = false; syncLiveShortcutHint(); }, SCENE_PREFIX_MS);
    syncLiveShortcutHint();
  }
  function clearCharacterPrefix(): void {
    if (!characterArmed) return;
    characterArmed = false; window.clearTimeout(characterPrefixTimer); syncLiveShortcutHint();
  }
  function armCharacterNumbers(): void {
    clearScenePrefix();
    characterArmed = true;
    window.clearTimeout(characterPrefixTimer);
    characterPrefixTimer = window.setTimeout(() => { characterArmed = false; syncLiveShortcutHint(); }, SCENE_PREFIX_MS);
    syncLiveShortcutHint();
  }
  function syncLiveShortcutBindings() {
    for (const view of LIVE_CAMERA_VIEWS) {
      const digits = LIVE_SHORTCUT_KEYS.filter((_, i) => liveCameraShortcuts[i] === view.key);
      const option = liveCameraOptionByView.get(view.key)!;
      option.textContent = digits.length ? `${digits.join('/')} · ${view.label}` : view.label;
    }
    for (const scene of SETS) {
      const digits = LIVE_SHORTCUT_KEYS.filter((_, i) => liveSceneShortcuts[i] === scene.id);
      const option = liveSceneOptionByKey.get(scene.id)!;
      option.textContent = digits.length ? `S→${digits.join('/')} · ${scene.name}` : scene.name;
    }
    const offDigits = LIVE_SHORTCUT_KEYS.filter((_, i) => liveSceneShortcuts[i] === '');
    liveSceneSelect.options[0].textContent = offDigits.length ? `S→${offDigits.join('/')} · Green screen` : 'Green screen';
    for (const name of LIVE_CHARACTER_NAMES) {
      const digits = LIVE_SHORTCUT_KEYS.filter((_, i) => liveCharacterShortcuts[i] === name);
      const option = liveCharacterOptionByName.get(name)!;
      option.textContent = digits.length ? `C→${digits.join('/')} · ${name}` : name;
    }
    updateLiveAnimationOptionLabels();
    syncLiveNumberButtons();
    syncShortcutDialogValues();
  }
  function updateLiveAnimationOptionLabels() {
    const pins = new Map<string, string[]>();
    for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
      const list = pins.get(liveAnimationShortcuts[i]) ?? []; list.push(LIVE_SHORTCUT_KEYS[i]); pins.set(liveAnimationShortcuts[i], list);
    }
    for (const c of CLIPS) {
      const option = liveAnimationOptionByClip.get(c.id); if (!option) continue;
      const shortcuts = pins.get(c.id);
      option.textContent = shortcuts?.length ? `Shift+${shortcuts.join('/Shift+')} · ${c.name}` : c.name;
    }
  }
  function fillLiveAnimationOptions() {
    liveAnimationOptionByClip.clear();
    liveAnimationSelect.replaceChildren(new Option('Bind pose (no animation)', 'bind'));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const c of CLIPS) {
      let group = groups.get(c.category);
      if (!group) {
        group = document.createElement('optgroup'); group.label = c.category;
        groups.set(c.category, group); liveAnimationSelect.append(group);
      }
      const option = new Option(c.name, c.id);
      group.append(option); liveAnimationOptionByClip.set(c.id, option);
    }
    liveAnimationSelect.title = `All ${CLIPS.length} animations — press Shift+1…0 for the ten pinned shortcuts`;
    updateLiveAnimationOptionLabels();
    const wanted = currentLiveAnimation();
    liveAnimationSelect.value = [...liveAnimationSelect.options].some((o) => o.value === wanted) ? wanted : 'bind';
  }
  function syncLiveSelectors() {
    if (liveCameraSelect.value !== liveView) liveCameraSelect.value = liveView;
    if (liveSceneSelect.value !== liveSceneKey) liveSceneSelect.value = liveSceneKey;
    const wantedCharacter = !ctx.store.imported && Object.hasOwn(PRESETS, ctx.store.params.name) ? ctx.store.params.name : '';
    if (liveCharacterSelect.value !== wantedCharacter) liveCharacterSelect.value = wantedCharacter;
    const wanted = currentLiveAnimation();
    if (liveAnimationSelect.value !== wanted && [...liveAnimationSelect.options].some((o) => o.value === wanted)) liveAnimationSelect.value = wanted;
    syncLiveNumberButtons();
  }
  function playLiveShortcut(key: string) {
    const index = key === '0' ? 9 : Number(key) - 1;
    const id = liveAnimationShortcuts[index];
    if (!id || !(id === 'bind' || clipById.has(id))) return;
    ctx.playClip(id);
    syncLiveSelectors();
  }
  function fillShortcutClipSelect(select: HTMLSelectElement, selected: string) {
    select.replaceChildren(new Option('Bind pose (no animation)', 'bind'));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const c of CLIPS) {
      let group = groups.get(c.category);
      if (!group) {
        group = document.createElement('optgroup'); group.label = c.category;
        groups.set(c.category, group); select.append(group);
      }
      group.append(new Option(c.name, c.id));
    }
    select.value = [...select.options].some((o) => o.value === selected) ? selected : 'bind';
  }
  function setAnimationShortcutSelect(select: HTMLSelectElement, value: string) {
    const safe = value === 'bind' || clipById.has(value) ? value : 'bind';
    select.replaceChildren(new Option(safe === 'bind' ? 'Bind pose (no animation)' : clipById.get(safe)!.name, safe));
    select.dataset.expanded = 'false';
    select.value = safe;
  }
  function expandAnimationShortcutSelect(select: HTMLSelectElement, value: string) {
    if (select.dataset.expanded === 'true') return;
    fillShortcutClipSelect(select, value);
    select.dataset.expanded = 'true';
  }
  function fillShortcutSceneSelect(select: HTMLSelectElement, selected: string) {
    select.replaceChildren(new Option('Green screen', ''));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const scene of SETS) {
      let group = groups.get(scene.category);
      if (!group) {
        group = document.createElement('optgroup'); group.label = scene.category;
        groups.set(scene.category, group); select.append(group);
      }
      group.append(new Option(scene.name, scene.id));
    }
    select.value = selected === '' || LIVE_SCENE_IDS.has(selected) ? selected : '';
  }
  function setSceneShortcutSelect(select: HTMLSelectElement, value: string) {
    const safe = value === '' || LIVE_SCENE_IDS.has(value) ? value : '';
    select.replaceChildren(new Option(liveSceneLabel(safe), safe));
    select.dataset.expanded = 'false';
    select.value = safe;
  }
  function expandSceneShortcutSelect(select: HTMLSelectElement, value: string) {
    if (select.dataset.expanded === 'true') return;
    fillShortcutSceneSelect(select, value);
    select.dataset.expanded = 'true';
  }
  function fillShortcutCharacterSelect(select: HTMLSelectElement, selected: string) {
    select.replaceChildren(...LIVE_CHARACTER_NAMES.map((name) => new Option(name, name)));
    select.value = Object.hasOwn(PRESETS, selected) ? selected : LIVE_CHARACTER_NAMES[0];
  }
  function setCharacterShortcutSelect(select: HTMLSelectElement, value: string) {
    const safe = Object.hasOwn(PRESETS, value) ? value : LIVE_CHARACTER_NAMES[0];
    select.replaceChildren(new Option(safe, safe));
    select.dataset.expanded = 'false';
    select.value = safe;
  }
  function expandCharacterShortcutSelect(select: HTMLSelectElement, value: string) {
    if (select.dataset.expanded === 'true') return;
    fillShortcutCharacterSelect(select, value);
    select.dataset.expanded = 'true';
  }
  function syncShortcutDialogValues() {
    for (let i = 0; i < shortcutCameraSelects.length; i++) shortcutCameraSelects[i].value = liveCameraShortcuts[i];
    for (let i = 0; i < shortcutAnimationSelects.length; i++) {
      const select = shortcutAnimationSelects[i], value = liveAnimationShortcuts[i];
      if (select.dataset.expanded === 'true' && [...select.options].some((o) => o.value === value)) select.value = value;
      else setAnimationShortcutSelect(select, value);
    }
    for (let i = 0; i < shortcutSceneSelects.length; i++) {
      const select = shortcutSceneSelects[i], value = liveSceneShortcuts[i];
      if (select.dataset.expanded === 'true' && [...select.options].some((o) => o.value === value)) select.value = value;
      else setSceneShortcutSelect(select, value);
    }
    for (let i = 0; i < shortcutCharacterSelects.length; i++) {
      const select = shortcutCharacterSelects[i], value = liveCharacterShortcuts[i];
      if (select.dataset.expanded === 'true' && [...select.options].some((o) => o.value === value)) select.value = value;
      else setCharacterShortcutSelect(select, value);
    }
  }
  function rebuildAnimationShortcutSelects() {
    let changed = false;
    for (let i = 0; i < shortcutAnimationSelects.length; i++) {
      const select = shortcutAnimationSelects[i], old = liveAnimationShortcuts[i];
      if (select.dataset.expanded === 'true') fillShortcutClipSelect(select, old);
      else setAnimationShortcutSelect(select, old);
      if (select.value !== old) { liveAnimationShortcuts[i] = select.value; changed = true; }
    }
    if (changed) saveLiveShortcuts();
  }
  function addShortcutsDialog() {
    const addRow = (keyLabel: string, select: HTMLSelectElement, host: HTMLElement) => {
      const row = document.createElement('label'); row.className = 'gnm-live-shortcut-row';
      const kbd = document.createElement('kbd'); kbd.textContent = keyLabel;
      row.append(kbd, select); host.append(row);
    };
    for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
      const digit = LIVE_SHORTCUT_KEYS[i];
      const cameraSelect = document.createElement('select'); cameraSelect.className = 'gnm-live-shortcut-select';
      cameraSelect.setAttribute('aria-label', `Camera shortcut ${digit}`);
      for (const view of LIVE_CAMERA_VIEWS) cameraSelect.append(new Option(view.label, view.key));
      cameraSelect.value = liveCameraShortcuts[i];
      cameraSelect.addEventListener('change', () => {
        liveCameraShortcuts[i] = cameraSelect.value; saveLiveShortcuts(); syncLiveShortcutBindings();
      });
      addRow(digit, cameraSelect, shortcutCameraRows); shortcutCameraSelects.push(cameraSelect);

      const animationSelect = document.createElement('select'); animationSelect.className = 'gnm-live-shortcut-select';
      animationSelect.setAttribute('aria-label', `Animation shortcut Shift+${digit}`);
      setAnimationShortcutSelect(animationSelect, liveAnimationShortcuts[i]);
      animationSelect.addEventListener('pointerdown', () => expandAnimationShortcutSelect(animationSelect, liveAnimationShortcuts[i]));
      animationSelect.addEventListener('focus', () => expandAnimationShortcutSelect(animationSelect, liveAnimationShortcuts[i]));
      animationSelect.addEventListener('change', () => {
        liveAnimationShortcuts[i] = animationSelect.value; saveLiveShortcuts(); syncLiveShortcutBindings();
      });
      addRow(`Shift+${digit}`, animationSelect, shortcutAnimationRows); shortcutAnimationSelects.push(animationSelect);

      const sceneSelect = document.createElement('select'); sceneSelect.className = 'gnm-live-shortcut-select';
      sceneSelect.setAttribute('aria-label', `Scene shortcut S then ${digit}`);
      setSceneShortcutSelect(sceneSelect, liveSceneShortcuts[i]);
      sceneSelect.addEventListener('pointerdown', () => expandSceneShortcutSelect(sceneSelect, liveSceneShortcuts[i]));
      sceneSelect.addEventListener('focus', () => expandSceneShortcutSelect(sceneSelect, liveSceneShortcuts[i]));
      sceneSelect.addEventListener('change', () => {
        liveSceneShortcuts[i] = sceneSelect.value; saveLiveShortcuts(); syncLiveShortcutBindings();
      });
      addRow(`S→${digit}`, sceneSelect, shortcutSceneRows); shortcutSceneSelects.push(sceneSelect);

      const characterSelect = document.createElement('select'); characterSelect.className = 'gnm-live-shortcut-select';
      characterSelect.setAttribute('aria-label', `Character shortcut C then ${digit}`);
      setCharacterShortcutSelect(characterSelect, liveCharacterShortcuts[i]);
      characterSelect.addEventListener('pointerdown', () => expandCharacterShortcutSelect(characterSelect, liveCharacterShortcuts[i]));
      characterSelect.addEventListener('focus', () => expandCharacterShortcutSelect(characterSelect, liveCharacterShortcuts[i]));
      characterSelect.addEventListener('change', () => {
        liveCharacterShortcuts[i] = characterSelect.value; saveLiveShortcuts(); syncLiveShortcutBindings();
      });
      addRow(`C→${digit}`, characterSelect, shortcutCharacterRows); shortcutCharacterSelects.push(characterSelect);
    }
    shortcutDefaultsBtn.addEventListener('click', () => {
      liveCameraShortcuts = [...DEFAULT_LIVE_CAMERA_SHORTCUTS];
      liveAnimationShortcuts = [...DEFAULT_LIVE_ANIMATION_SHORTCUTS];
      liveSceneShortcuts = [...DEFAULT_LIVE_SCENE_SHORTCUTS];
      liveCharacterShortcuts = [...DEFAULT_LIVE_CHARACTER_SHORTCUTS];
      saveLiveShortcuts(); syncLiveShortcutBindings();
    });
    liveShortcutsBtn.addEventListener('click', () => {
      syncShortcutDialogValues();
      if (!shortcutsDialog.open) shortcutsDialog.showModal();
    });
    shortcutsDialog.addEventListener('close', () => {
      for (let i = 0; i < shortcutAnimationSelects.length; i++) setAnimationShortcutSelect(shortcutAnimationSelects[i], liveAnimationShortcuts[i]);
      for (let i = 0; i < shortcutSceneSelects.length; i++) setSceneShortcutSelect(shortcutSceneSelects[i], liveSceneShortcuts[i]);
      for (let i = 0; i < shortcutCharacterSelects.length; i++) setCharacterShortcutSelect(shortcutCharacterSelects[i], liveCharacterShortcuts[i]);
      liveShortcutsBtn.focus();
    });
    syncLiveShortcutBindings();
  }
  function markPreset(id: string) {
    for (const b of presetButtons) b.setAttribute('aria-pressed', b.dataset.preset === id ? 'true' : 'false');
  }
  function say(text: string, error = false, sticky = false) {
    status.textContent = text;
    status.classList.toggle('gnm-error', error);
    if (!sticky) { const serial = ++statusSerial; window.setTimeout(() => { if (statusSerial === serial && source !== 'idle') status.textContent = status.dataset.base ?? text; }, 4800); }
  }
  function setBase(text: string) { status.dataset.base = text; }
  function syncLiveButtons() {
    const live = tracker?.running === true && source === 'camera';
    cameraBtn.textContent = cameraBtn.disabled ? 'Starting…' : live ? 'End live' : 'Go Live';
    cameraBtn.classList.toggle('gnm-live-on', live);
    goLiveBtn.innerHTML = `<span class="gnm-live-dot"></span> ${live ? 'End live' : 'Go Live'}`;
    goLiveBtn.classList.toggle('gnm-live-on', live);
    goLiveBtn.setAttribute('aria-pressed', String(live));
  }
  function setLiveView(key: string) {
    if (!LIVE_CAMERA_VIEWS.some((view) => view.key === key)) return;
    clearScenePrefix();
    clearCharacterPrefix();
    liveView = key;
    syncLiveNumberButtons();
    if (liveCameraSelect.value !== key) liveCameraSelect.value = key;
    if (presentation) ctx.viewer.setLiveCamera(key);
  }
  function setLiveScene(key: string) {
    const safe = key === '' || LIVE_SCENE_IDS.has(key) ? key : '';
    clearScenePrefix();
    clearCharacterPrefix();
    liveSceneKey = safe;
    if (liveSceneSelect.value !== safe) liveSceneSelect.value = safe;
    if (!presentation) { sceneLoading = false; syncLiveNumberButtons(); return; }
    sceneLoading = true;
    syncLiveNumberButtons();
    ctx.viewer.setLiveBackdrop(false);
    void ctx.viewer.setLiveScene(safe || null).then(() => {
      if (presentation && liveSceneKey === safe) {
        if (!safe) ctx.viewer.setLiveBackdrop(true);
        sceneLoading = false; syncLiveNumberButtons();
      }
    }).catch(() => {
      if (liveSceneKey === safe) { liveSceneKey = ''; liveSceneSelect.value = ''; sceneLoading = false; syncLiveNumberButtons(); }
      say('That background scene could not be loaded.', true, true);
    });
  }
  function liveCharacterLabel(name: string): string {
    return name.replace(/^The /, '');
  }
  function setLiveCharacter(name: string) {
    if (!Object.hasOwn(PRESETS, name)) return;
    if (liveCharacterSelect.value !== name) liveCharacterSelect.value = name;
    if (!ctx.store.imported && ctx.store.params.name === name && ctx.store.current?.params.name === name) return;
    clearScenePrefix();
    clearCharacterPrefix();
    if (ctx.store.imported) ctx.store.leaveImported();
    characterLoading = name;
    syncLiveShortcutHint();
    ctx.store.replaceAll({ ...DEFAULT_PARAMS, ...PRESETS[name], name, detail: ctx.store.params.detail });
  }
  function setLiveBarCollapsed(collapsed: boolean) {
    liveBarCollapsed = collapsed;
    liveHeader.classList.toggle('is-collapsed', collapsed);
    liveCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
    liveCollapseBtn.setAttribute('aria-label', collapsed ? 'Expand Go Live controls' : 'Collapse Go Live controls');
    liveCollapseBtn.title = collapsed ? 'Expand the Go Live bar' : 'Collapse the Go Live bar';
    if (liveCollapseLabel) liveCollapseLabel.textContent = collapsed ? 'Show bar' : 'Hide bar';
  }
  const SELF_VIEW_RECT_KEY = '3dgen.goLiveSelfView.v1';
  type SelfViewRect = { left: number; top: number; width: number; height: number };
  let selfViewRect: SelfViewRect | null = null;
  let selfViewDrag: { pointerId: number; mode: 'move' | 'resize'; startX: number; startY: number; rect: SelfViewRect } | null = null;
  try {
    const saved = JSON.parse(localStorage.getItem(SELF_VIEW_RECT_KEY) ?? 'null') as Partial<SelfViewRect> | null;
    if (saved && ['left', 'top', 'width', 'height'].every((key) => Number.isFinite(saved[key as keyof SelfViewRect])) && (saved.width ?? 0) > 0) {
      selfViewRect = { left: saved.left!, top: saved.top!, width: saved.width!, height: saved.height! };
    }
  } catch { /* optional local preference */ }
  function selfViewWidthLimits(): { min: number; max: number } {
    const available = Math.max(80, window.innerWidth - 24);
    const min = Math.min(140, available);
    const heightCap = Math.max(120, window.innerHeight - 24) * 16 / 9;
    const max = Math.max(min, Math.min(960, window.innerWidth * 0.5, available, heightCap));
    return { min, max };
  }
  function clampSelfViewRect(rect: SelfViewRect): SelfViewRect {
    const { min, max } = selfViewWidthLimits();
    const width = Math.min(max, Math.max(min, rect.width));
    const height = width * 9 / 16;
    return {
      width, height,
      left: Math.min(Math.max(6, rect.left), Math.max(6, window.innerWidth - width - 6)),
      top: Math.min(Math.max(6, rect.top), Math.max(6, window.innerHeight - height - 6)),
    };
  }
  function renderSelfViewRect(rect: SelfViewRect | null): void {
    if (!rect) {
      liveSelfViewBox.classList.remove('is-positioned');
      liveSelfViewBox.style.left = liveSelfViewBox.style.top = liveSelfViewBox.style.width = liveSelfViewBox.style.height = '';
      return;
    }
    const next = clampSelfViewRect(rect); selfViewRect = next;
    liveSelfViewBox.classList.add('is-positioned');
    liveSelfViewBox.style.left = `${next.left}px`; liveSelfViewBox.style.top = `${next.top}px`;
    liveSelfViewBox.style.width = `${next.width}px`; liveSelfViewBox.style.height = `${next.height}px`;
  }
  function saveSelfViewRect(): void {
    try {
      if (selfViewRect) localStorage.setItem(SELF_VIEW_RECT_KEY, JSON.stringify(selfViewRect));
      else localStorage.removeItem(SELF_VIEW_RECT_KEY);
    } catch { /* optional local preference */ }
  }
  function resetSelfViewRect(): void {
    selfViewRect = null; renderSelfViewRect(null); saveSelfViewRect();
  }
  function selfViewBounds(): SelfViewRect {
    const r = liveSelfViewBox.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function beginSelfViewDrag(event: PointerEvent, mode: 'move' | 'resize'): void {
    if (!liveSelfViewVisible || event.button !== 0) return;
    selfViewDrag = { pointerId: event.pointerId, mode, startX: event.clientX, startY: event.clientY, rect: selfViewBounds() };
    liveSelfViewBox.classList.toggle('is-dragging', mode === 'move');
    liveSelfViewBox.classList.toggle('is-resizing', mode === 'resize');
    try { liveSelfViewBox.setPointerCapture(event.pointerId); } catch { /* pointer capture is optional */ }
    event.preventDefault(); event.stopPropagation();
  }
  liveSelfViewBox.addEventListener('pointerdown', (event) => {
    if ((event.target as HTMLElement).closest('#gnm-live-selfview-resize')) return;
    beginSelfViewDrag(event, 'move');
  });
  liveSelfViewResize.addEventListener('pointerdown', (event) => beginSelfViewDrag(event, 'resize'));
  liveSelfViewBox.addEventListener('pointermove', (event) => {
    const drag = selfViewDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX, dy = event.clientY - drag.startY;
    renderSelfViewRect(drag.mode === 'resize'
      ? { ...drag.rect, width: drag.rect.width + dx, height: 0 }
      : { ...drag.rect, left: drag.rect.left + dx, top: drag.rect.top + dy });
    event.preventDefault();
  });
  const endSelfViewDrag = (event: PointerEvent) => {
    if (!selfViewDrag || selfViewDrag.pointerId !== event.pointerId) return;
    selfViewDrag = null; liveSelfViewBox.classList.remove('is-dragging', 'is-resizing');
    try { liveSelfViewBox.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    saveSelfViewRect();
  };
  liveSelfViewBox.addEventListener('pointerup', endSelfViewDrag);
  liveSelfViewBox.addEventListener('pointercancel', endSelfViewDrag);
  liveSelfViewBox.addEventListener('lostpointercapture', endSelfViewDrag);
  liveSelfViewBox.addEventListener('dblclick', (event) => { event.preventDefault(); resetSelfViewRect(); });
  window.addEventListener('resize', () => { if (selfViewRect) renderSelfViewRect(selfViewRect); });
  function setLiveSelfView(show: boolean) {
    liveSelfViewVisible = show;
    liveSelfViewBtn.classList.toggle('is-active', show);
    liveSelfViewBtn.setAttribute('aria-pressed', String(show));
    if (!show) {
      selfViewDrag = null; liveSelfViewBox.classList.remove('is-dragging', 'is-resizing');
      liveSelfViewBox.hidden = true; liveSelfView.pause();
      return;
    }
    if (liveSelfView.srcObject !== video.srcObject) liveSelfView.srcObject = video.srcObject;
    liveSelfView.style.transform = mirror ? 'scaleX(-1)' : 'none';
    renderSelfViewRect(selfViewRect);
    liveSelfViewBox.hidden = false;
    void liveSelfView.play().catch(() => { /* the shared stream starts with the main preview */ });
  }
  function enterPresentation() {
    if (presentation) return;
    presentation = true;
    document.body.classList.remove('gnm-welcome');
    document.body.classList.remove('gnm-auto-live');
    document.body.classList.add('gnm-live-mode');
    liveUi.hidden = false;
    liveStateEl.textContent = 'CAMERA LIVE';
    setLiveBarCollapsed(false);
    setLiveSelfView(false);
    characterArmed = false; window.clearTimeout(characterPrefixTimer);
    setLiveView(liveView);
    fillLiveAnimationOptions();
    syncLiveSelectors();
    setLiveScene(liveSceneKey);
  }
  function exitPresentation() {
    if (!presentation) return;
    presentation = false;
    document.body.classList.remove('gnm-auto-live');
    document.body.classList.remove('gnm-live-mode');
    liveUi.hidden = true;
    setLiveBarCollapsed(false);
    if (shortcutsDialog.open) shortcutsDialog.close();
    setLiveSelfView(false);
    liveSelfView.srcObject = null;
    characterArmed = false; window.clearTimeout(characterPrefixTimer); characterLoading = null;
    sceneArmed = false; sceneLoading = false; window.clearTimeout(scenePrefixTimer); syncLiveNumberButtons();
    void ctx.viewer.setLiveScene(null);
    ctx.viewer.setLiveCamera(null);
  }
  function getFaceNames(): string[] {
    const ch = ctx.store.current;
    if (!ch) return [...(FACE_SHAPE_NAMES as string[])];
    return [...(ch.face?.names ?? [])];
  }
  function refreshFaceNames() {
    faceNames = getFaceNames();
    faceWeights = new Float32Array(faceNames.length);
  }
  refreshFaceNames();
  ctx.store.on('character', () => {
    refreshFaceNames();
    syncLiveSelectors();
    if (characterLoading && ctx.store.current?.params.name === characterLoading) {
      characterLoading = null; syncLiveShortcutHint();
    }
    startAutoLive();
  });
  ctx.store.on('imported', () => syncLiveSelectors());
  ctx.store.on('clip', () => syncLiveSelectors());

  function ensureEngine(): Promise<GnmHeadTheatre> {
    if (engine) return Promise.resolve(engine);
    engineLoad ??= (async () => {
      setBase('Opening official GNM Head bundle…');
      try {
        engine = await GnmHeadTheatre.create();
        return engine;
      } catch (e) {
        engineLoad = undefined;
        throw e;
      }
    })();
    return engineLoad!;
  }
  async function prepareEngine(): Promise<boolean> {
    if (engine) return true;
    status.classList.remove('gnm-error');
    status.textContent = 'Loading the official GNM Head solver from local files…';
    try { await ensureEngine(); return true; }
    catch (e) {
      setBase(''); say(`GNM failed to load: ${e instanceof Error ? e.message : String(e)}`, true, true); source = 'idle'; return false;
    }
  }
  function setCaptureState(kind: Source) {
    panel.classList.toggle('gnm-camera-on', tracker?.running === true && source === 'camera');
    captureEmpty.style.display = kind === 'camera' || kind === 'idle' ? '' : 'grid';
    if (kind === 'demo') { captureEmpty.innerHTML = '<span>DEMO LOOP</span><small>GNM φ animating the real character</small>'; }
    else if (kind === 'preset' || kind === 'manual') { captureEmpty.innerHTML = '<span>GNM PERFORMANCE</span><small>Synthetic ARKit-style scores · no camera needed</small>'; }
    else { captureEmpty.innerHTML = '<span>CAMERA OFF</span><small>Start your camera or use a performance below.</small>'; }
  }
  function wake(kind: Exclude<Source, 'idle'>) {
    source = kind;
    panel.classList.add('gnm-running');
    setCaptureState(kind);
    captureTag.textContent = `GNM · ${kind}`;
    lastTime = performance.now();
  }
  function stopAll(message = 'Stopped. The character’s own animations and resting face are active again.') {
    statusSerial++;
    exitPresentation();
    tracker?.stop();
    source = 'idle';
    activePreset = '';
    markPreset('');
    panel.classList.remove('gnm-running', 'gnm-camera-on');
    panel.classList.remove('gnm-mirror'); // restored by the mirror checkbox handler
    panel.classList.toggle('gnm-mirror', mirror);
    captureTag.textContent = 'GNM · idle';
    captureEmpty.style.display = '';
    captureEmpty.innerHTML = '<span>CAMERA OFF</span><small>Start your camera or use a performance below.</small>';
    cameraBtn.disabled = false;
    syncLiveButtons();
    smoothPhi.fill(0); semantic.fill(0); pose = { ...ZERO_POSE }; targetPose = { ...ZERO_POSE }; poseDeg = [0, 0, 0];
    ctx.viewer.setFaceOverride(null, null);
    activeTargets = 0; activePhi = 0;
    trackerStat.textContent = 'Idle';
    updateReadouts();
    setBase(message); status.classList.remove('gnm-error'); status.textContent = message;
  }
  function setOpen(open: boolean) {
    if (open === isOpen) return;
    isOpen = open;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      refreshFaceNames();
      panel.classList.toggle('gnm-mirror', mirror);
      if (!engine) void prepareEngine().then((ok) => { if (ok && source === 'idle') status.textContent = 'Ready. Press Go Live for webcam mocap, or try a performance below.'; });
      if (source === 'idle') status.textContent = engine ? 'Ready. Press Go Live for webcam mocap, or try a performance below.' : 'Loading the official GNM Head solver from local files…';
    } else stopAll('Closed. Face control returned to Ara.');
  }
  async function startPreset(id: string) {
    if (!await prepareEngine()) return;
    const demo = DEMO_PERFORMANCES.find((d) => d.id === id);
    if (!demo) return;
    exitPresentation();
    tracker?.stop(); panel.classList.remove('gnm-camera-on'); cameraBtn.disabled = false; syncLiveButtons();
    activePreset = id; presetWeights = demo.weights; source = 'preset'; wake('preset'); markPreset(id);
    captureEmpty.innerHTML = `<span>${demo.label.toUpperCase()}</span><small>GNM φ → this character’s face targets</small>`;
    setBase(`${demo.label}: GNM is driving ${faceNames.length} character face shapes.`); say(status.dataset.base ?? '');
  }
  async function startCamera() {
    if (tracker?.running) { stopAll(); return; }
    cameraBtn.disabled = true; syncLiveButtons();
    try {
      if (!await prepareEngine()) { cameraBtn.disabled = false; syncLiveButtons(); return; }
      tracker ??= new FaceMocap();
      setBase('Starting MediaPipe Face Landmarker and requesting the camera…'); say(status.dataset.base ?? '', false, true);
      await tracker.startCamera(video);
      activePreset = ''; markPreset('');
      wake('camera');
      panel.classList.add('gnm-camera-on');
      cameraBtn.disabled = false; syncLiveButtons();
      lastFrame = null;
      setBase(`Camera live · MediaPipe ${tracker.backend} · 52 face scores → GNM.`); say(status.dataset.base ?? '');
      panel.classList.toggle('gnm-mirror', mirror);
      enterPresentation();
    } catch (e) {
      cameraBtn.disabled = false; syncLiveButtons();
      panel.classList.remove('gnm-camera-on');
      setBase(''); say(e instanceof Error ? e.message : String(e), true, true);
    }
  }
  function startAutoLive(): void {
    if (!autoLivePending) return;
    if (!ctx.store.current) return;
    autoLivePending = false;
    if (presentation || tracker?.running || cameraBtn.disabled) {
      document.body.classList.remove('gnm-auto-live');
      return;
    }
    goLiveBtn.disabled = true;
    void startCamera().finally(() => {
      goLiveBtn.disabled = false;
      if (document.body.classList.contains('gnm-auto-live') && !presentation) {
        const message = status.classList.contains('gnm-error') ? status.textContent : '';
        document.body.classList.remove('gnm-auto-live');
        setOpen(true);
        if (message) { status.textContent = message; status.classList.add('gnm-error'); }
      }
    });
  }
  async function startDemo() {
    if (!await prepareEngine()) return;
    exitPresentation();
    tracker?.stop(); panel.classList.remove('gnm-camera-on'); cameraBtn.disabled = false; syncLiveButtons();
    activePreset = ''; markPreset('');
    demoStep = 0; demoT = 0; demoFrom = {};
    wake('demo'); setCaptureState('demo');
    setBase('Demo loop: GNM performances drive this character. No camera is used.'); say(status.dataset.base ?? '');
  }
  function setDemoTargets(dt: number): ShapeWeights {
    demoT += dt;
    let current = DEMO_PERFORMANCES[DEMO_SEQUENCE[demoStep]];
    const hold = current.id === 'rest' ? 0.85 : 1.65;
    if (demoT >= hold) {
      demoFrom = current.weights;
      demoStep = (demoStep + 1) % DEMO_SEQUENCE.length;
      demoT = 0;
      current = DEMO_PERFORMANCES[DEMO_SEQUENCE[demoStep]];
    }
    const transition = 0.28;
    return interpolate(demoFrom, current.weights, ease(clamp(demoT / transition, 0, 1)));
  }
  function targetCameraPose(frame: FaceFrame | null): HeadPose {
    if (!followHead || !frame?.hasFace || !frame.matrix) return { ...ZERO_POSE };
    const e = eulerFromMatrix(frame.matrix);
    if (!e) return { ...ZERO_POSE };
    return {
      pitch: clamp(e.pitch / DEG, -24, 24),
      yaw: clamp(e.yaw / DEG * (mirror ? -1 : 1), -36, 36),
      roll: clamp(e.roll / DEG * (mirror ? -1 : 1), -22, 22),
    };
  }
  function updateReadouts() {
    sourceEl.innerHTML = `${(engine?.rmsMm ?? 0).toFixed(1)} mm <small>RMS</small>`;
    targetStat.textContent = `${activeTargets} / ${faceNames.length}`;
    phiCount.textContent = `${activePhi}/21 φ active`;
    semBars.forEach((fill, i) => { fill.style.width = `${Math.min(100, (semantic[i] / 1.5) * 100)}%`; });
  }

  toggle.addEventListener('click', () => setOpen(!isOpen));
  $id('gnm-close').addEventListener('click', () => setOpen(false));
  $id<HTMLButtonElement>('gnm-welcome-edit').addEventListener('click', () => {
    autoLivePending = false;
    document.body.classList.remove('gnm-welcome');
  });
  $id<HTMLButtonElement>('gnm-welcome-live').addEventListener('click', () => {
    document.body.classList.remove('gnm-welcome');
    document.body.classList.add('gnm-auto-live');
    autoLivePending = true;
    startAutoLive();
  });
  cameraBtn.addEventListener('click', () => void startCamera());
  goLiveBtn.addEventListener('click', () => {
    const live = tracker?.running === true && source === 'camera';
    if (live) { stopAll(); setBase('Ready. Press Go Live for webcam mocap, or try a performance below.'); return; }
    if (cameraBtn.disabled) return;
    goLiveBtn.disabled = true;
    setOpen(true);
    void startCamera().finally(() => { goLiveBtn.disabled = false; });
  });
  liveExitBtn.addEventListener('click', () => { if (isOpen) setOpen(false); else stopAll(); });
  liveSelfViewBtn.addEventListener('click', () => setLiveSelfView(!liveSelfViewVisible));
  liveCollapseBtn.addEventListener('click', () => setLiveBarCollapsed(!liveBarCollapsed));
  liveHeader.addEventListener('click', (e) => {
    // When the bar is collapsed, its remaining pill is one big expand target.
    if (liveBarCollapsed && !(e.target as HTMLElement).closest('button')) setLiveBarCollapsed(false);
  });
  $id('gnm-demo').addEventListener('click', () => void startDemo());
  $id('gnm-stop').addEventListener('click', () => { stopAll(); setBase('Ready. Press Go Live for webcam mocap, or try a performance below.'); });
  mirrorInput.addEventListener('change', () => {
    mirror = mirrorInput.checked; panel.classList.toggle('gnm-mirror', mirror);
    if (liveSelfViewVisible) liveSelfView.style.transform = mirror ? 'scaleX(-1)' : 'none';
  });
  headInput.addEventListener('change', () => { followHead = headInput.checked; if (!followHead) targetPose = { ...ZERO_POSE }; });
  gainInput.addEventListener('input', () => { gain = Number(gainInput.value); $id('gnm-gain-out').textContent = `${gain.toFixed(2)}×`; });
  $id('gnm-faceview').addEventListener('click', () => {
    const cb = $id<HTMLInputElement>('face');
    cb.checked = !cb.checked;
    cb.dispatchEvent(new Event('change', { bubbles: true }));
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) setOpen(false);
  });
  // Clean Go Live mode owns digits and Escape while it is on screen.
  window.addEventListener('keydown', (e) => {
    if (!presentation || e.ctrlKey || e.metaKey || e.altKey) return;
    if (shortcutsDialog.open) {
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        shortcutsDialog.close();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (isOpen) setOpen(false); else stopAll();
      return;
    }
    if (e.key === 'Tab' || e.code === 'Tab') {
      e.preventDefault(); e.stopPropagation();
      clearScenePrefix(); clearCharacterPrefix();
      if (!e.repeat) setLiveSelfView(!liveSelfViewVisible);
      return;
    }
    const digit = liveShortcutDigit(e);
    if (digit) {
      e.preventDefault(); e.stopPropagation();
      const index = digit === '0' ? 9 : Number(digit) - 1;
      if (e.shiftKey) { clearScenePrefix(); clearCharacterPrefix(); playLiveShortcut(digit); }
      else if (characterArmed) { clearCharacterPrefix(); setLiveCharacter(liveCharacterShortcuts[index]); }
      else if (sceneArmed) setLiveScene(liveSceneShortcuts[index]);
      else setLiveView(liveCameraShortcuts[index]);
      return;
    }
    if (!e.shiftKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')) {
      e.preventDefault(); e.stopPropagation();
      armSceneNumbers();
      return;
    }
    if (!e.shiftKey && (e.code === 'KeyC' || e.key.toLowerCase() === 'c')) {
      e.preventDefault(); e.stopPropagation();
      armCharacterNumbers();
    }
  }, true);
  window.addEventListener('pointerdown', () => { if (presentation) { clearScenePrefix(); clearCharacterPrefix(); } }, true);
  // Keep Go Live through tab switches. Background tabs throttle animation frames, so face
  // tracking may pause while hidden and resumes on return; the capture and live UI stay on.

  function tick(now: number) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (source === 'idle') return;
    if (faceNames.length === 0 || ctx.store.current?.face === undefined) refreshFaceNames();

    let bs: ShapeWeights = {};
    let detected = false;
    if (source === 'preset') bs = presetWeights;
    else if (source === 'demo') bs = setDemoTargets(dt);
    else if (source === 'manual') { bs = manualWeights; detected = manualHasFace; }
    else if (source === 'camera') {
      tracker ??= new FaceMocap();
      const frame = tracker.detect(now);
      if (frame) {
        lastFrame = frame;
        detectFrames++;
        if (now - detectWindow > 1000) { detectorFps = detectFrames * 1000 / (now - detectWindow); detectFrames = 0; detectWindow = now; }
      }
      detected = !!lastFrame?.hasFace;
      bs = detected ? lastFrame!.bs : {};
    }

    // Mirroring is a selfie-camera convention. Held performances and the demo
    // loop name the character's own left/right unambiguously.
    const useMirror = mirror && (source === 'camera' || source === 'manual');
    gnmExpression(bs, useMirror, gain, phi);
    const alpha = 1 - Math.exp(-dt * (source === 'camera' ? 22 : 15));
    let active = 0;
    for (let i = 0; i < 21; i++) {
      smoothPhi[i] += (phi[i] - smoothPhi[i]) * alpha;
      if (Math.abs(smoothPhi[i]) > 0.025) active++;
    }
    activePhi = active;
    decodeSemantic(smoothPhi, semantic);

    let nextPose: HeadPose = { ...ZERO_POSE };
    if (source === 'camera') nextPose = detected ? targetCameraPose(lastFrame) : { ...ZERO_POSE };
    else if (source === 'demo' && followHead) {
      const t = now / 1000;
      nextPose = { pitch: Math.sin(t * 0.62) * 3.2, yaw: Math.sin(t * 0.77) * 10, roll: Math.sin(t * 0.51) * 3.5 };
    } else if (source === 'manual') nextPose = targetCameraPose({ bs: manualWeights, matrix: manualMatrix, hasFace: manualHasFace, at: now });
    targetPose = nextPose;
    const pk = 1 - Math.exp(-dt * 12);
    pose = { pitch: angleLerp(pose.pitch, targetPose.pitch, pk), yaw: angleLerp(pose.yaw, targetPose.yaw, pk), roll: angleLerp(pose.roll, targetPose.roll, pk) };
    poseDeg = [pose.pitch, pose.yaw, pose.roll];

    // Refresh names for every character build (and start neutral if no face targets).
    const names = faceNames.length ? faceNames : getFaceNames();
    if (names !== faceNames) faceNames = names;
    if (faceWeights.length !== faceNames.length) faceWeights = new Float32Array(faceNames.length);
    const liveInput = source === 'camera' || source === 'manual';
    faceWeights = gnmFaceWeights(smoothPhi, faceNames, semantic, !liveInput);
    if (liveInput) {
      // GNM's compact 21-D projection loses outer-brow, brow-down and left/right eye/nose
      // detail. Live input therefore writes those targets from the raw tracker scores.
      const directTargets = { ...gnmLiveBrowWeights(bs, useMirror, gain), ...gnmLiveSideWeights(bs, useMirror, gain) };
      const directAlpha = 1 - Math.exp(-dt * 16);
      for (const name of LIVE_DIRECT_SHAPES) {
        const index = faceNames.indexOf(name); if (index < 0) continue;
        directSmooth[name] += ((directTargets[name] ?? 0) - directSmooth[name]) * directAlpha;
        faceWeights[index] = directSmooth[name];
      }
    } else {
      for (const name of LIVE_DIRECT_SHAPES) directSmooth[name] = 0;
    }
    activeTargets = 0; for (let i = 0; i < faceWeights.length; i++) if (faceWeights[i] > 0.008) activeTargets++;
    const hasHead = Math.abs(pose.pitch) + Math.abs(pose.yaw) + Math.abs(pose.roll) > 0.03;
    ctx.viewer.setFaceOverride(faceNames.length ? faceWeights : null, hasHead ? { pitch: pose.pitch * DEG, yaw: pose.yaw * DEG, roll: pose.roll * DEG } : null);
    engine?.evaluate(smoothPhi, poseDeg, now);

    if (source === 'camera' && tracker) {
      if (tracker.lastError) {
        const msg = tracker.lastError; tracker.lastError = ''; setBase(''); stopAll();
        say(`Tracking error: ${msg}`, true, true); return;
      }
      trackerStat.textContent = tracker.lastError ? 'Tracker error' : detected ? `${tracker.backend} · ${detectorFps.toFixed(0)} fps` : 'Searching…';
      if (tracker.lastError) { const msg = tracker.lastError; tracker.lastError = ''; setBase(''); say(`Tracking error: ${msg}`, true, true); }
    } else if (source === 'demo') trackerStat.textContent = 'Demo loop';
    else if (source === 'preset') trackerStat.textContent = `GNM preset${activePreset ? ': ' + activePreset : ''}`;
    else if (source === 'manual') trackerStat.textContent = 'External frame';
    captureTag.textContent = `GNM · ${source === 'demo' ? 'demo' : source === 'camera' ? (detected ? 'face locked' : 'searching') : source === 'manual' ? 'input' : 'preset'}`;
    if (presentation) liveStateEl.textContent = detected ? 'FACE LOCKED' : 'SEARCHING';
    updateReadouts();
  }

  // Developer / automated-verification hooks (not needed for normal use).
  (window as unknown as { __gnmMocap: unknown }).__gnmMocap = {
    get open() { return isOpen; }, get source() { return source; }, get faceNames() { return [...faceNames]; }, get semantic() { return Array.from(semantic); },
    get phi() { return Array.from(smoothPhi); }, get weights() { return Array.from(faceWeights); }, get activeTargets() { return activeTargets; },
    get pose() { return { ...pose }; }, get engine() { return engine; }, get tracker() { return tracker; },
    get presentation() { return presentation; }, get liveView() { return liveView; },
    get liveAnimation() { return currentLiveAnimation(); }, get liveAnimationShortcuts() { return [...liveAnimationShortcuts]; },
    get liveCameraShortcuts() { return [...liveCameraShortcuts]; },
    get liveScene() { return liveSceneKey; }, get liveSceneShortcuts() { return [...liveSceneShortcuts]; },
    get liveCharacterShortcuts() { return [...liveCharacterShortcuts]; }, get liveCharacter() { return ctx.store.params.name; },
    get characterLoading() { return characterLoading; }, get characterArmed() { return characterArmed; },
    get sceneArmed() { return sceneArmed; }, get sceneLoading() { return sceneLoading; },
    setOpen, startDemo: () => void startDemo(), startPreset: (id: string) => void startPreset(id), stop: () => stopAll(),
    setLiveView, setLiveScene, setLiveCharacter,
    inject(weights: ShapeWeights, matrix: number[] | null = null, hasFace = true) {
      exitPresentation();
      tracker?.stop(); panel.classList.remove('gnm-camera-on');
      manualWeights = weights; manualMatrix = matrix; manualHasFace = hasFace; activePreset = ''; markPreset('');
      source = 'manual'; wake('manual'); setCaptureState('manual'); setBase('External frame input (debug).'); status.textContent = status.dataset.base ?? '';
    },
  };

  requestAnimationFrame(tick);
}
