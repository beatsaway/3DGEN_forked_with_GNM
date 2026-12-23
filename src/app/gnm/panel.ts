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
import type { Ctx } from '../ui/context';
import { LIVE_CAMERA_VIEWS, DEFAULT_LIVE_VIEW } from '../viewer';
import {
  DEMO_PERFORMANCES, SEMANTIC, SEMANTIC_SHORT, clamp, decodeSemantic,
  gnmExpression, gnmFaceWeights, type ShapeWeights,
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
/** The ten Shift+number defaults; the full 261-clip list is in the Animation dropdown. */
const DEFAULT_LIVE_ANIMATION_SHORTCUTS = ['idle', 'talk', 'talk_gestures', 'wave', 'cheer', 'laugh', 'clap', 'dance_groove', 'dance_bounce', 'model_walk'] as const;
const LIVE_SHORTCUTS_KEY = '3dgen.goLiveShortcuts.v1';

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
  const liveShortcutsBtn = $id<HTMLButtonElement>('gnm-live-shortcuts');
  const liveSelfViewBtn = $id<HTMLButtonElement>('gnm-live-selfview');
  const liveSelfView = $id<HTMLVideoElement>('gnm-live-selfview-video');
  const shortcutsDialog = $id<HTMLDialogElement>('gnm-live-shortcuts-dialog');
  const shortcutCameraRows = $id('gnm-live-camera-shortcuts');
  const shortcutAnimationRows = $id('gnm-live-animation-shortcuts');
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

  const phi = new Float32Array(21);
  const smoothPhi = new Float32Array(21);
  const semantic = new Float32Array(12);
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
  loadLiveShortcuts();
  function loadLiveShortcuts() {
    const camera = [...DEFAULT_LIVE_CAMERA_SHORTCUTS];
    const animation: string[] = [...DEFAULT_LIVE_ANIMATION_SHORTCUTS];
    try {
      const saved = JSON.parse(localStorage.getItem(LIVE_SHORTCUTS_KEY) ?? 'null') as { camera?: unknown; animation?: unknown } | null;
      if (saved && typeof saved === 'object') {
        if (Array.isArray(saved.camera)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const key = saved.camera[i];
          if (typeof key === 'string' && LIVE_CAMERA_VIEWS.some((view) => view.key === key)) camera[i] = key;
        }
        if (Array.isArray(saved.animation)) for (let i = 0; i < LIVE_SHORTCUT_KEYS.length; i++) {
          const id = saved.animation[i];
          if (typeof id === 'string' && (id === 'bind' || clipById.has(id))) animation[i] = id;
        }
      }
    } catch { /* optional local preference */ }
    liveCameraShortcuts = camera; liveAnimationShortcuts = animation;
  }
  function saveLiveShortcuts() {
    try { localStorage.setItem(LIVE_SHORTCUTS_KEY, JSON.stringify({ camera: liveCameraShortcuts, animation: liveAnimationShortcuts })); } catch { /* optional local preference */ }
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
  onClipsChange(() => { fillLiveAnimationOptions(); rebuildAnimationShortcutSelects(); syncLiveShortcutBindings(); syncLiveSelectors(); });
  fillLiveAnimationOptions();
  addShortcutsDialog();

  function currentLiveAnimation(): string {
    return ctx.viewer.playing?.id ?? 'bind';
  }
  function syncLiveViewButtonStates() {
    for (let i = 0; i < liveButtons.length; i++) {
      const on = liveCameraShortcuts[i] === liveView, b = liveButtons[i];
      b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', String(on));
    }
  }
  function syncLiveShortcutBindings() {
    for (let i = 0; i < liveButtons.length; i++) {
      const digit = LIVE_SHORTCUT_KEYS[i], b = liveButtons[i];
      const view = LIVE_CAMERA_VIEWS.find((v) => v.key === liveCameraShortcuts[i]) ?? LIVE_CAMERA_VIEWS[0];
      const label = b.querySelector('span')!;
      label.textContent = view.label; b.dataset.view = view.key;
      b.title = `${digit} · ${view.title} (press ${digit})`;
      b.setAttribute('aria-label', `${digit}: ${view.title}`);
    }
    syncLiveViewButtonStates();
    for (const view of LIVE_CAMERA_VIEWS) {
      const digits = LIVE_SHORTCUT_KEYS.filter((_, i) => liveCameraShortcuts[i] === view.key);
      const option = liveCameraOptionByView.get(view.key)!;
      option.textContent = digits.length ? `${digits.join('/')} · ${view.label}` : view.label;
    }
    updateLiveAnimationOptionLabels();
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
    const wanted = currentLiveAnimation();
    if (liveAnimationSelect.value !== wanted && [...liveAnimationSelect.options].some((o) => o.value === wanted)) liveAnimationSelect.value = wanted;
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
  function syncShortcutDialogValues() {
    for (let i = 0; i < shortcutCameraSelects.length; i++) shortcutCameraSelects[i].value = liveCameraShortcuts[i];
    for (let i = 0; i < shortcutAnimationSelects.length; i++) {
      const select = shortcutAnimationSelects[i], value = liveAnimationShortcuts[i];
      if (select.dataset.expanded === 'true' && [...select.options].some((o) => o.value === value)) select.value = value;
      else setAnimationShortcutSelect(select, value);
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
    }
    shortcutDefaultsBtn.addEventListener('click', () => {
      liveCameraShortcuts = [...DEFAULT_LIVE_CAMERA_SHORTCUTS];
      liveAnimationShortcuts = [...DEFAULT_LIVE_ANIMATION_SHORTCUTS];
      saveLiveShortcuts(); syncLiveShortcutBindings();
    });
    liveShortcutsBtn.addEventListener('click', () => {
      syncShortcutDialogValues();
      if (!shortcutsDialog.open) shortcutsDialog.showModal();
    });
    shortcutsDialog.addEventListener('close', () => {
      for (let i = 0; i < shortcutAnimationSelects.length; i++) setAnimationShortcutSelect(shortcutAnimationSelects[i], liveAnimationShortcuts[i]);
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
    liveView = key;
    syncLiveViewButtonStates();
    if (liveCameraSelect.value !== key) liveCameraSelect.value = key;
    if (presentation) ctx.viewer.setLiveCamera(key);
  }
  function setLiveBarCollapsed(collapsed: boolean) {
    liveBarCollapsed = collapsed;
    liveHeader.classList.toggle('is-collapsed', collapsed);
    liveCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
    liveCollapseBtn.setAttribute('aria-label', collapsed ? 'Expand Go Live controls' : 'Collapse Go Live controls');
    liveCollapseBtn.title = collapsed ? 'Expand the Go Live bar' : 'Collapse the Go Live bar';
    if (liveCollapseLabel) liveCollapseLabel.textContent = collapsed ? 'Show bar' : 'Hide bar';
  }
  function setLiveSelfView(show: boolean) {
    liveSelfViewVisible = show;
    liveSelfViewBtn.classList.toggle('is-active', show);
    liveSelfViewBtn.setAttribute('aria-pressed', String(show));
    if (!show) {
      liveSelfView.hidden = true; liveSelfView.pause();
      return;
    }
    if (liveSelfView.srcObject !== video.srcObject) liveSelfView.srcObject = video.srcObject;
    liveSelfView.style.transform = mirror ? 'scaleX(-1)' : 'none';
    liveSelfView.hidden = false;
    void liveSelfView.play().catch(() => { /* the shared stream starts with the main preview */ });
  }
  function enterPresentation() {
    if (presentation) return;
    presentation = true;
    document.body.classList.add('gnm-live-mode');
    liveUi.hidden = false;
    liveStateEl.textContent = 'CAMERA LIVE';
    setLiveBarCollapsed(false);
    setLiveSelfView(false);
    setLiveView(liveView);
    fillLiveAnimationOptions();
    syncLiveSelectors();
  }
  function exitPresentation() {
    if (!presentation) return;
    presentation = false;
    document.body.classList.remove('gnm-live-mode');
    liveUi.hidden = true;
    setLiveBarCollapsed(false);
    if (shortcutsDialog.open) shortcutsDialog.close();
    setLiveSelfView(false);
    liveSelfView.srcObject = null;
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
  ctx.store.on('character', () => { refreshFaceNames(); });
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
  cameraBtn.addEventListener('click', () => void startCamera());
  goLiveBtn.addEventListener('click', () => {
    const live = tracker?.running === true && source === 'camera';
    if (live) { stopAll(); setBase('Ready. Press Go Live for webcam mocap, or try a performance below.'); return; }
    if (cameraBtn.disabled) return;
    goLiveBtn.disabled = true;
    setOpen(true);
    void startCamera().finally(() => { goLiveBtn.disabled = false; });
  });
  liveExitBtn.addEventListener('click', () => setOpen(false));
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
    const digit = liveShortcutDigit(e);
    if (digit) {
      e.preventDefault(); e.stopPropagation();
      if (e.shiftKey) playLiveShortcut(digit);
      else setLiveView(liveCameraShortcuts[digit === '0' ? 9 : Number(digit) - 1]);
      return;
    }
    if (e.code === 'KeyC' || e.key.toLowerCase() === 'c') {
      e.preventDefault(); e.stopPropagation();
      setLiveSelfView(!liveSelfViewVisible);
    }
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && (source === 'camera')) stopAll('Camera paused because the tab is in the background.');
  });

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
    faceWeights = gnmFaceWeights(smoothPhi, faceNames, semantic);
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
    setOpen, startDemo: () => void startDemo(), startPreset: (id: string) => void startPreset(id), stop: () => stopAll(),
    setLiveView,
    inject(weights: ShapeWeights, matrix: number[] | null = null, hasFace = true) {
      exitPresentation();
      tracker?.stop(); panel.classList.remove('gnm-camera-on');
      manualWeights = weights; manualMatrix = matrix; manualHasFace = hasFace; activePreset = ''; markPreset('');
      source = 'manual'; wake('manual'); setCaptureState('manual'); setBase('External frame input (debug).'); status.textContent = status.dataset.base ?? '';
    },
  };

  requestAnimationFrame(tick);
}
