/**
 * Headless integration check for GNM Face inside the real Ara builder.
 *   npm run test:gnm:browser
 * Requires the local public/assets (npm run setup-assets) and installs nothing.
 * A temporary Vite dev server and headless Chrome are used.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = process.env.CHROME_EXE || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
async function waitJson(url, timeout = 30000) { const t = Date.now(); while (Date.now() - t < timeout) { try { const r = await fetch(url); if (r.ok) return await r.json(); } catch { /* retry */ } await sleep(150); } throw new Error(`Timed out: ${url}`); }
class CDP {
  constructor(ws) { this.ws = new WebSocket(ws); this.id = 1; this.pending = new Map(); this.logs = []; }
  async connect() {
    await new Promise((res, rej) => { this.ws.addEventListener('open', res, { once: true }); this.ws.addEventListener('error', rej, { once: true }); });
    this.ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error('CDP WebSocket closed (browser tab exited or crashed)'));
      this.pending.clear();
    });
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (m.id) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
      if (m.method === 'Runtime.consoleAPICalled') this.logs.push({ type: m.params.type, text: m.params.args.map((a) => a.value ?? a.description ?? '').join(' ') });
      if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; this.logs.push({ type: 'exception', text: (d.text || '') + ' ' + (d.exception?.description || '') }); }
    });
    await this.send('Runtime.enable'); await this.send('Page.enable');
  }
  send(method, params = {}) { const id = this.id++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; }
  async waitFor(expression, timeout = 60000) { const t = Date.now(); let last; while (Date.now() - t < timeout) { try { if (await this.eval(expression)) return true; } catch (e) { last = e; } await sleep(200); } throw new Error(`waitFor timeout: ${expression}${last ? ' â€” ' + last.message : ''}`); }
  async shot(file) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); }
}

if (!fs.existsSync(path.join(root, 'public/assets/catalog.json'))) {
  console.error('public/assets is missing. Run npm run setup-assets first.');
  process.exit(1);
}
const devPort = await freePort();
const dev = await createServer({ root, logLevel: 'silent', server: { host: '127.0.0.1', port: devPort, strictPort: true } });
await dev.listen();
const appUrl = `http://127.0.0.1:${devPort}/app/`;
const port = await freePort(), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-gnm-check-'));
const child = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--window-size=1500,960', '--hide-scrollbars', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
let c, failed = false;
try {
  await waitJson(`http://127.0.0.1:${port}/json/version`);
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  c = new CDP(target.webSocketDebuggerUrl); await c.connect();
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 960, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: `${appUrl}#demo` }); await sleep(1200);
  await c.waitFor("document.readyState==='complete' && window.ara?.store.current && window.__gnmMocap && document.getElementById('loading').hidden", 90000);
  await sleep(800);
  const start = JSON.parse(await c.eval("JSON.stringify({names:ara.store.current.face.names.length,tris:ara.store.current.mesh.groups.length,gnm:!!document.getElementById('gnm-toggle'),stats:document.getElementById('stats').textContent,preset:ara.store.params.name,seed:ara.store.params.seed,playing:ara.viewer.playing?.id??'bind',activeAnim:document.querySelector('#anim-bar .anim-quick button.on')?.textContent??'',ready:[...document.querySelectorAll('.qb-ready .qb-opt')].map(b=>b.textContent),presetOption:[...document.querySelectorAll('#preset option')].some(o=>o.value==='The Beach Boss'),nightOutOption:[...document.querySelectorAll('#preset option')].some(o=>o.value==='The Night Out')})"));
  console.log('Character loaded:', JSON.stringify(start));
  assert.ok(start.names > 20, 'character has facial blendshapes');
  assert.ok(start.gnm, 'GNM Face toolbar button exists');
  assert.equal(start.preset, 'The Beach Boss', 'the first visit opens the user-made Beach Boss character');
  assert.equal(start.seed, 234769, 'the preset keeps the shared character seed'); assert.equal(start.presetOption, true, 'the preset is available in the header preset picker');
  assert.equal(start.playing, 'bind', 'the first visit opens on Bind pose instead of playing Idle'); assert.equal(start.activeAnim, 'Bind pose', 'the Bind pose quick button is highlighted');
  assert.equal(start.ready[0], 'Night Out', 'the newest user-made character is first in the ready-made row');
  assert.equal(start.ready[1], 'Beach Boss', 'the previous first-visit character is still present');
  assert.equal(start.nightOutOption, true, 'The Night Out is available in the header preset picker');
  assert.ok(start.ready.includes('Show all 80'), 'the preset count includes both new characters');
  await c.shot(path.join(root, 'tests/artifacts/gnm-default-character.png'));
  console.log('Screenshot: tests/artifacts/gnm-default-character.png');

  await c.eval("__gnmMocap.setOpen(true); true"); await c.waitFor('window.__gnmMocap.engine', 35000);
  await c.eval("document.getElementById('face').click(); true"); await sleep(400);
  await c.eval("__gnmMocap.startPreset('wink-l'); true"); await c.waitFor("__gnmMocap.source==='preset'", 5000);
  // Give the Viewer a frame to receive the first preset weights; the exact timing varies with headless GPU speed.
  // The bind pose has its own natural blinks, so wait until BOTH eyelids show the asymmetric GNM wink.
  await c.waitFor("(()=>{const g=__gnmMocap,n=g.faceNames,i=n.indexOf('eyeBlinkLeft'),r=n.indexOf('eyeBlinkRight'),inf=ara.viewer.mesh.morphTargetInfluences;return g.weights[i]>.8 && g.weights[r]<.05 && inf[i]>.8 && inf[r]<.05;})()", 10000);
  const wink = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,i=x=>n.indexOf(x),inf=ara.viewer.mesh.morphTargetInfluences;return {left:g.weights[i('eyeBlinkLeft')],right:g.weights[i('eyeBlinkRight')],infLeft:inf[i('eyeBlinkLeft')],infRight:inf[i('eyeBlinkRight')],active:g.activeTargets,override:!!ara.viewer.faceOverride};})())"));
  console.log('GNM left wink:', JSON.stringify(wink));
  assert.ok(wink.left > 0.8 && wink.right < 0.05, 'preset left wink uses the character\'s left eyelid');
  assert.ok(wink.infLeft > 0.8 && wink.infRight < 0.05, 'Viewer morph influences receive the GNM weights');
  await c.eval("__gnmMocap.startPreset('smile'); true"); await sleep(650);
  await c.shot(path.join(root, 'tests/artifacts/gnm-face-preset.png'));

  // A synthetic "tracker frame" goes through exactly the same GNM path as MediaPipe output.
  await c.eval("document.getElementById('gnm-mirror').click(); const co=Math.cos(Math.PI/6),si=Math.sin(Math.PI/6); __gnmMocap.inject({mouthSmileLeft:.9,mouthSmileRight:.9,mouthPucker:.4}, [co,0,-si,0, 0,1,0,0, si,0,co,0, 0,0,0,1], true); true"); await sleep(950);
  const inj = JSON.parse(await c.eval("JSON.stringify({source:__gnmMocap.source,active:__gnmMocap.activeTargets,pose:__gnmMocap.pose,rms:__gnmMocap.engine.rmsMm,inf:ara.viewer.mesh.morphTargetInfluences[__gnmMocap.faceNames.indexOf('mouthSmile')]})"));
  console.log('Synthetic tracker frame:', JSON.stringify(inj));
  assert.equal(inj.source, 'manual'); assert.ok(inj.active >= 4 && inj.pose.yaw > 20, 'GNM morphs and head yaw follow the synthetic frame');
  assert.ok(inj.rms > 0.5, 'the actual GNM mesh was evaluated');

  // Extreme open-mouth retargeting stays inside the safe range for the generated
  // MakeHuman mouth, so the corners cannot tear open into a black slit.
  await c.eval("__gnmMocap.inject({jawOpen:1}, null, true); true");
  await c.waitFor("(()=>{const g=__gnmMocap,n=g.faceNames,j=g.weights[n.indexOf('jawOpen')];return j>.7 && ara.viewer.mesh.morphTargetInfluences[n.indexOf('jawOpen')]>.7;})()", 5000);
  const mouthWide = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,at=x=>+g.weights[n.indexOf(x)].toFixed(3);return {jaw:at('jawOpen'),upper:at('mouthUpperUp'),inf:+ara.viewer.mesh.morphTargetInfluences[n.indexOf('jawOpen')].toFixed(3)};})())"));
  console.log('Wide jaw safety:', JSON.stringify(mouthWide));
  assert.ok(mouthWide.jaw > 0.7 && mouthWide.jaw <= 0.861, 'a fully open jaw is capped at the safe limit');
  assert.ok(mouthWide.upper > 0.1 && mouthWide.upper <= 0.241, 'the upper lip contribution is capped with it');
  assert.ok(mouthWide.inf <= 0.861, 'the Viewer receives the safe jaw weight');
  await c.eval("__gnmMocap.inject({jawOpen:1,mouthSmileLeft:.9,mouthSmileRight:.9}, null, true); true");
  await c.waitFor("__gnmMocap.weights[__gnmMocap.faceNames.indexOf('mouthSmile')]>.25", 5000);
  const mouthSmile = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,at=x=>+g.weights[n.indexOf(x)].toFixed(3);return {jaw:at('jawOpen'),smile:at('mouthSmile')};})())"));
  console.log('Open smile safety:', JSON.stringify(mouthSmile));
  assert.ok(mouthSmile.smile > 0.25 && mouthSmile.jaw <= 0.651, 'a smile while the mouth is open lowers the jaw limit to protect the corners');
  await c.eval("__gnmMocap.inject({browOuterUpLeft:1}, null, true); true");
  await c.waitFor("(()=>{const g=__gnmMocap,n=g.faceNames,i=n.indexOf('browOuterUpLeft'),r=n.indexOf('browOuterUpRight');return g.weights[i]>.5 && g.weights[r]<.02 && Math.abs(ara.viewer.mesh.morphTargetInfluences[i]-g.weights[i])<.15;})()", 8000);
  const browUp = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,at=x=>+g.weights[n.indexOf(x)].toFixed(3);return {left:at('browOuterUpLeft'),right:at('browOuterUpRight'),inner:at('browInnerUp'),wide:at('eyeWideLeft')};})())"));
  console.log('Direct brow outer-up:', JSON.stringify(browUp));
  assert.ok(browUp.left > 0.5 && browUp.right < 0.02, 'live brow raise follows the tracker side'); assert.ok(browUp.inner < 0.02 && browUp.wide < 0.02, 'outer brow raise does not borrow the inner brow or eyelid');
  await c.eval("__gnmMocap.inject({browDownRight:.9,eyeWideLeft:1,eyeWideRight:1}, null, true); true");
  await c.waitFor("(()=>{const g=__gnmMocap,n=g.faceNames,l=n.indexOf('browDownLeft'),r=n.indexOf('browDownRight'),u=n.indexOf('browInnerUp'),e=n.indexOf('eyeWideLeft');return g.weights[r]>.4 && g.weights[l]<.02 && g.weights[u]<.02 && g.weights[e]>.4;})()", 8000);
  const browDown = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,at=x=>+g.weights[n.indexOf(x)].toFixed(3);return {left:at('browDownLeft'),right:at('browDownRight'),inner:at('browInnerUp'),wide:at('eyeWideLeft')};})())"));
  console.log('Direct brow down + eye wide:', JSON.stringify(browDown));
  assert.ok(browDown.right > 0.4 && browDown.left < 0.02, 'live brow-down follows the right side only'); assert.ok(browDown.inner < 0.02 && browDown.wide > 0.4, 'wide eyes no longer raise the brows in direct-brow mode');
  await c.eval("__gnmMocap.inject({eyeWideLeft:1,eyeSquintRight:1,noseSneerLeft:1}, null, true); true");
  await c.waitFor("(()=>{const g=__gnmMocap,n=g.faceNames,at=x=>g.weights[n.indexOf(x)];return at('eyeWideLeft')>.6 && at('eyeWideRight')<.1 && at('eyeSquintRight')>.6 && at('eyeSquintLeft')<.05 && at('noseSneerLeft')>.6 && at('noseSneerRight')<.05;})()", 8000);
  const sideEyes = JSON.parse(await c.eval("JSON.stringify((()=>{const g=__gnmMocap,n=g.faceNames,at=x=>+g.weights[n.indexOf(x)].toFixed(3);return {eyeWideL:at('eyeWideLeft'),eyeWideR:at('eyeWideRight'),eyeSquintL:at('eyeSquintLeft'),eyeSquintR:at('eyeSquintRight'),noseL:at('noseSneerLeft'),noseR:at('noseSneerRight')};})())"));
  console.log('Direct side eye/nose:', JSON.stringify(sideEyes));
  assert.ok(sideEyes.eyeWideL > 0.6 && sideEyes.eyeWideR < 0.1, 'eye-wide is driven independently on the left');
  assert.ok(sideEyes.eyeSquintR > 0.6 && sideEyes.eyeSquintL < 0.05 && sideEyes.noseL > 0.6 && sideEyes.noseR < 0.05, 'eye-squint and nose-sneer follow their own sides');

  await c.eval("__gnmMocap.stop(); true"); await sleep(450);
  const stopped = JSON.parse(await c.eval("JSON.stringify({source:__gnmMocap.source,overrideNull:ara.viewer.faceOverride===null,active:__gnmMocap.activeTargets})"));
  console.log('Stopped:', JSON.stringify(stopped));
  assert.ok(stopped.source === 'idle' && stopped.overrideNull, 'Stop removes the Viewer override and releases facial control');

  await c.eval("__gnmMocap.startDemo(); true"); await c.waitFor("__gnmMocap.source==='demo' && __gnmMocap.activeTargets>0", 30000);
  console.log('Demo loop:', await c.eval("JSON.stringify({active:__gnmMocap.activeTargets,pose:__gnmMocap.pose,rms:+__gnmMocap.engine.rmsMm.toFixed(2)})"));
  await c.eval("__gnmMocap.stop(); __gnmMocap.setOpen(false); true"); await sleep(350);
  assert.equal(await c.eval("__gnmMocap.open"), false, 'GNM panel closes cleanly');

  // Real camera permission path via the toolbar Go Live button, exercised with
  // Chrome's built-in test video. The synthetic pattern contains no face, so this
  // checks startup/teardown, the clean presentation shell and view controls,
  // not face-lock accuracy.
  if (!(await c.eval("document.getElementById('gnm-mirror').checked"))) {
    await c.eval("document.getElementById('gnm-mirror').click(); true"); await sleep(120);
  }
  await c.eval("document.getElementById('gnm-go-live').click(); true");
  await c.waitFor("__gnmMocap.open && __gnmMocap.tracker?.running===true && __gnmMocap.source==='camera' && __gnmMocap.presentation===true && !document.getElementById('gnm-go-live').disabled", 45000); await sleep(800);
  const cam = JSON.parse(await c.eval("JSON.stringify({running:__gnmMocap.tracker.running,open:__gnmMocap.open,presentation:__gnmMocap.presentation,backend:__gnmMocap.tracker.backend,error:__gnmMocap.tracker.lastError||'',video:document.getElementById('gnm-video').readyState,cls:document.getElementById('gnm-panel').className,topText:document.getElementById('gnm-go-live').textContent.trim(),topPressed:document.getElementById('gnm-go-live').getAttribute('aria-pressed'),panelText:document.getElementById('gnm-camera').textContent.trim()})"));
  console.log('Fake webcam startup:', JSON.stringify(cam));
  assert.ok(cam.running && cam.open && cam.backend && cam.video >= 2 && cam.cls.includes('gnm-camera-on'), 'Go Live opens the panel; camera capture, MediaPipe setup and preview are live');
  assert.ok(cam.topPressed === 'true' && /End live/.test(cam.topText) && /End live/.test(cam.panelText), 'both Go Live buttons switch to End live');
  assert.equal(cam.error, '', 'no tracker runtime error during startup');
  await c.eval("Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));true"); await sleep(700);
  const afterTabHidden = JSON.parse(await c.eval("JSON.stringify({hidden:document.hidden,presentation:__gnmMocap.presentation,source:__gnmMocap.source,running:__gnmMocap.tracker.running,liveMode:document.body.classList.contains('gnm-live-mode'),topText:document.getElementById('gnm-go-live').textContent.trim()})"));
  console.log('Tab hidden:', JSON.stringify(afterTabHidden));
  assert.equal(afterTabHidden.hidden, true); assert.equal(afterTabHidden.presentation, true); assert.equal(afterTabHidden.source, 'camera'); assert.equal(afterTabHidden.running, true); assert.equal(afterTabHidden.liveMode, true); assert.match(afterTabHidden.topText, /End live/);
  await c.eval("delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); true"); await sleep(500);
  assert.equal(await c.eval("__gnmMocap.presentation === true && __gnmMocap.source === 'camera' && __gnmMocap.tracker.running === true"), true, 'Go Live survives a tab switch and remains live on return');

  const clean = JSON.parse(await c.eval("JSON.stringify({body:document.body.classList.contains('gnm-live-mode'),liveDisplay:getComputedStyle(document.getElementById('gnm-live-ui')).display,views:document.querySelectorAll('.gnm-live-view').length,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view,hidden:['panel','anim-bar','view-hud','export','gnm-panel','ask-ara'].map(id=>{const e=document.getElementById(id);return !e||getComputedStyle(e).display==='none'}),rect:(()=>{const r=document.getElementById('viewport').getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];})(),win:[innerWidth,innerHeight],controls:ara.viewer.controls.enabled,viewerLive:ara.viewer.liveView})"));
  console.log('Clean Go Live shell:', JSON.stringify(clean));
  assert.equal(clean.body, true, 'Go Live adds the clean presentation body mode');
  assert.notEqual(clean.liveDisplay, 'none', 'the new Go Live header is visible');
  assert.equal(clean.views, 10, 'view header has keys 1â€“9 and 0');
  assert.equal(clean.active, '1', 'Go Live opens on the Just Chatting facecam view');
  assert.ok(clean.hidden.every(Boolean), 'editor panel, animation bar, progress bar, HUD, export and Ask Ara are all hidden');
  assert.deepEqual(clean.rect, [0, 0, clean.win[0], clean.win[1]], 'viewport fills the window in Go Live');
  assert.equal(clean.controls, false); assert.equal(clean.viewerLive, '1');

  const pressKey = async (key, code, vk, text, modifiers = 0) => {
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers, ...(text ? { text } : {}) });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  };
  const mouse = async (type, x, y, extra = {}) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra });
  const dragMouse = async (x0, y0, x1, y1) => {
    await mouse('mouseMoved', x0, y0); await mouse('mousePressed', x0, y0);
    for (let i = 1; i <= 5; i++) { await mouse('mouseMoved', x0 + (x1 - x0) * i / 5, y0 + (y1 - y0) * i / 5, { button: 'left', buttons: 1 }); await sleep(30); }
    await mouse('mouseReleased', x1, y1); await sleep(150);
  };

  // Both dropdowns live in the header; camera views still have their quick buttons.
  const choiceData = JSON.parse(await c.eval("JSON.stringify({camera:[...document.getElementById('gnm-live-camera-select').options].map(o=>[o.value,o.textContent]),animation:[...document.getElementById('gnm-live-animation-select').options].map(o=>({value:o.value,label:o.textContent,group:o.parentElement?.label??''})),scene:[...document.getElementById('gnm-live-scene-select').options].map(o=>({value:o.value,label:o.textContent,group:o.parentElement?.label??''})),character:[...document.getElementById('gnm-live-character-select').options].map(o=>({value:o.value,label:o.textContent}))})"));
  const clipOptions = choiceData.animation.filter((o) => o.value !== 'bind');
  console.log('Go Live dropdowns:', JSON.stringify({ camera: choiceData.camera.map(([v])=>v), clips: clipOptions.length, pinned: clipOptions.filter((o)=>/^Shift\+/.test(o.label)).map((o)=>o.label), scenes: choiceData.scene.length, characters: choiceData.character.length, characterPinned: choiceData.character.filter((o)=>/^C→/.test(o.label)).map((o)=>o.label) }));
  const cameraChoices = [...'1234567890', 'desk', 'selfie', 'hero', 'guest', 'profile', 'runway'];
  assert.deepEqual(choiceData.camera.map(([v]) => v), cameraChoices, 'the camera dropdown offers the ten shortcut views plus six extra views');
  assert.equal(clipOptions.length, 261, 'the animation dropdown lists all 261 built-in animations');
  assert.ok(choiceData.animation[0].value === 'bind' && clipOptions.every((o) => o.group), 'the all-animations list is categorised, with Bind pose as an extra utility choice');
  assert.equal(choiceData.scene.length, 76, 'the scene dropdown lists all 75 Studio scenes plus the green screen');
  assert.equal(choiceData.scene[0].value, ''); assert.match(choiceData.scene[0].label, /Green screen$/); assert.ok(choiceData.scene.slice(1).every((o) => o.group));
  const shortcutIds = ['idle', 'talk', 'talk_gestures', 'wave', 'cheer', 'laugh', 'clap', 'dance_groove', 'dance_bounce', 'model_walk'];
  const sceneShortcutIds = ['portrait', 'cyclorama', 'art-gallery', 'photo-loft', 'bedroom', 'living-room', 'office', 'recording-studio', 'city-rooftop', ''];
  const defaultCharacterShortcuts = ['The Night Out', 'The Beach Boss', 'The Resort Guest', 'The Lifeguard', 'The Paramedic', 'The Nurse', 'The Doctor', 'The Lab Scientist', 'The Chef', 'The Photographer'];
  assert.equal(choiceData.character.length, 81, 'the Character dropdown offers all 80 presets plus the custom-character placeholder');
  assert.equal(choiceData.character[0].value, '');
  assert.equal(choiceData.character.find((o) => o.value === 'The Beach Boss').label, 'C→2 · The Beach Boss');
  const pinnedCharacters = Object.fromEntries(choiceData.character.filter((o) => /^C→/.test(o.label)).map((o) => [o.value, /^C→(\d)/.exec(o.label)[1]]));
  assert.deepEqual(pinnedCharacters, Object.fromEntries(defaultCharacterShortcuts.map((name, i) => [name, String((i + 1) % 10)])), 'the ten C-then-number character shortcuts are pinned in the dropdown');
  assert.equal(await c.eval("document.getElementById('gnm-live-character-select').value"), 'The Beach Boss', 'the Character dropdown shows the current character');
  const pinned = Object.fromEntries(clipOptions.filter((o) => /^Shift\+/.test(o.label)).map((o) => [o.value, /^Shift\+(\d)/.exec(o.label)[1]]));
  assert.deepEqual(pinned, Object.fromEntries(shortcutIds.map((id, i) => [id, String((i + 1) % 10)])), 'the ten Shift+number animation shortcuts are pinned in the dropdown');
  const pinnedScenes = Object.fromEntries(choiceData.scene.filter((o) => /^S→/.test(o.label)).map((o) => [o.value, /^S→(\d)/.exec(o.label)[1]]));
  assert.deepEqual(pinnedScenes, Object.fromEntries(sceneShortcutIds.map((id, i) => [id, String((i + 1) % 10)])), 'the ten S-then-number shortcuts are pinned in the scene dropdown');

  const pickAnimation = async (id) => {
    await c.eval(`(()=>{const s=document.getElementById('gnm-live-animation-select');s.value=${JSON.stringify(id)};s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
    await c.waitFor(`__gnmMocap.liveAnimation===${JSON.stringify(id)} ${id === 'bind' ? '' : `&& ara.viewer.playing?.id===${JSON.stringify(id)}`}`, 5000);
  };
  await c.eval("(()=>{const s=document.getElementById('gnm-live-camera-select');s.value='3';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  assert.deepEqual(JSON.parse(await c.eval("JSON.stringify({view:__gnmMocap.liveView,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view,select:document.getElementById('gnm-live-camera-select').value})")), { view: '3', active: '3', select: '3' }, 'choosing in the camera dropdown updates the camera and highlighted key');
  await c.eval("(()=>{const s=document.getElementById('gnm-live-camera-select');s.value='desk';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  assert.equal(await c.eval("__gnmMocap.liveView"), 'desk', 'extra camera presets are selectable from the camera dropdown');
  await c.eval("(()=>{const s=document.getElementById('gnm-live-camera-select');s.value='1';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  await pickAnimation('wave'); await sleep(250);
  assert.equal(await c.eval("document.getElementById('gnm-live-animation-select').value"), 'wave', 'choosing any animation in the full dropdown updates the header select');
  await pickAnimation('idle'); await sleep(250);

  const shiftSymbols = { '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')' };
  const pressShiftDigit = async (key, index) => { await pressKey(shiftSymbols[key], `Digit${key}`, 48 + index, '', 8); await sleep(150); };
  await pressKey('4', 'Digit4', 52, '4'); await sleep(180);
  assert.equal(await c.eval("__gnmMocap.liveView"), '4', 'plain digits select a camera view by default');
  const viewBeforeAnimations = await c.eval("__gnmMocap.liveView");
  assert.equal(await c.eval("document.querySelector('.gnm-live-view span').textContent"), 'Chatting', 'number buttons stay camera views');
  assert.match(await c.eval("document.getElementById('gnm-live-number-mode').textContent"), /^1–0 Views · Shift\+1–0 Animations · S→1–0 Scenes · C→1–0 Characters$/);
  for (const [i, key] of [...'1234567890'].entries()) {
    await pressShiftDigit(key, i);
    const got = JSON.parse(await c.eval("JSON.stringify({id:__gnmMocap.liveAnimation,select:document.getElementById('gnm-live-animation-select').value,playing:ara.viewer.playing?.id??'bind',view:__gnmMocap.liveView})"));
    assert.equal(got.id, shortcutIds[i], `Shift+${key} selects ${shortcutIds[i]}`);
    assert.equal(got.select, shortcutIds[i]); assert.equal(got.playing, shortcutIds[i]);
  }
  assert.equal(await c.eval("__gnmMocap.liveView"), viewBeforeAnimations, 'Shift+number animations never change the camera view');
  assert.equal(await c.eval("document.querySelector('.gnm-live-view span').textContent"), 'Chatting', 'Shift+number animations do not relabel the camera buttons');
  console.log('Shift+number animation shortcuts:', shortcutIds.join(' | '));
  await pickAnimation('idle'); await sleep(350);
  await pressKey('1', 'Digit1', 49, '1'); await sleep(180);

  // Operator-style follow: eases with the head's position and pans only partway with its yaw.
  const eyeMid = `(()=>{const l=ara.viewer.mesh.getObjectByName('LeftEye')?.matrixWorld?.elements,r=ara.viewer.mesh.getObjectByName('RightEye')?.matrixWorld?.elements;return l&&r?[(l[12]+r[12])/2,(l[13]+r[13])/2,(l[14]+r[14])/2]:null;})()`;
  const probeCamera = async () => JSON.parse(await c.eval(`JSON.stringify((()=>{const v=ara.viewer;return {target:v.controls.target.toArray().map(x=>+x.toFixed(3)),cam:v.camera.position.toArray().map(x=>+x.toFixed(3)),eye:${eyeMid},up:v.camera.up.toArray().map(x=>+x.toFixed(3)),anim:__gnmMocap.liveAnimation};})())`));
  const idleCam = await probeCamera();
  await pickAnimation('turn_left_90'); await sleep(1500);
  const turnedCam = await probeCamera();
  const moved = Math.hypot(turnedCam.target[0] - idleCam.target[0], turnedCam.target[1] - idleCam.target[1], turnedCam.target[2] - idleCam.target[2]);
  const turnOffset = [turnedCam.cam[0] - turnedCam.target[0], turnedCam.cam[1] - turnedCam.target[1], turnedCam.cam[2] - turnedCam.target[2]];
  const turnYawDeg = Math.atan2(turnOffset[0], turnOffset[2]) * 180 / Math.PI;
  console.log('Operator-style camera after Turn left 90:', JSON.stringify({ moved: +moved.toFixed(3), lookYaw: +turnYawDeg.toFixed(1), offset: turnOffset.map(x => +x.toFixed(3)), up: turnedCam.up }));
  assert.ok(moved > 0.05, 'the camera look-at point eases toward the animated head position');
  assert.ok(turnYawDeg > 8 && turnYawDeg < 55, 'a 90Â° head turn only partially pans the camera (operator-style, not helmet-mounted)');
  assert.deepEqual(turnedCam.up, [0, 1, 0], 'the camera horizon stays upright while the head turns');
  await pickAnimation('idle'); await sleep(450);

  // Shortcut editor: remap all four columns, save locally, close with Escape without leaving Go Live.
  await c.eval("document.getElementById('gnm-live-shortcuts').click(); true"); await sleep(200);
  const collapsedAnimationOptions = await c.eval("document.querySelectorAll('#gnm-live-animation-shortcuts option').length");
  const collapsedSceneOptions = await c.eval("document.querySelectorAll('#gnm-live-scene-shortcuts option').length");
  const collapsedCharacterOptions = await c.eval("document.querySelectorAll('#gnm-live-character-shortcuts option').length");
  await c.eval("document.querySelector('#gnm-live-animation-shortcuts select').focus(); true"); await sleep(80);
  const editorInitial = JSON.parse(await c.eval("JSON.stringify({open:document.getElementById('gnm-live-shortcuts-dialog').open,pointerEvents:getComputedStyle(document.getElementById('gnm-live-shortcuts-dialog')).pointerEvents,cam:[...document.querySelectorAll('#gnm-live-camera-shortcuts select')].map(s=>s.value),anim:[...document.querySelectorAll('#gnm-live-animation-shortcuts select')].map(s=>s.value),scene:[...document.querySelectorAll('#gnm-live-scene-shortcuts select')].map(s=>s.value),character:[...document.querySelectorAll('#gnm-live-character-shortcuts select')].map(s=>s.value),camCount:document.querySelector('#gnm-live-camera-shortcuts select').options.length,animCount:document.querySelector('#gnm-live-animation-shortcuts select').options.length,sceneCount:document.querySelector('#gnm-live-scene-shortcuts select').options.length,characterCount:document.querySelector('#gnm-live-character-shortcuts select').options.length})"));
  console.log('Shortcut editor:', JSON.stringify({ open: editorInitial.open, cameraRows: editorInitial.cam.length, animationRows: editorInitial.anim.length, sceneRows: editorInitial.scene.length, characterRows: editorInitial.character.length, collapsedAnimationOptions, collapsedSceneOptions, collapsedCharacterOptions, cameraOptions: editorInitial.camCount, expandedAnimationOptions: editorInitial.animCount, collapsedSceneOptionsPerRow: editorInitial.sceneCount, collapsedCharacterOptionsPerRow: editorInitial.characterCount }));
  assert.equal(editorInitial.open, true, 'the Shortcuts button opens the shortcut editor');
  assert.equal(editorInitial.pointerEvents, 'auto', 'shortcut editor controls accept real mouse/touch input');
  assert.ok(collapsedAnimationOptions <= 20, 'animation shortcut selects stay lightweight until the user opens one');
  assert.ok(collapsedSceneOptions <= 20, 'scene shortcut selects stay lightweight until the user opens one');
  assert.ok(collapsedCharacterOptions <= 20, 'character shortcut selects stay lightweight until the user opens one');
  assert.deepEqual(editorInitial.cam, [...'1234567890']); assert.deepEqual(editorInitial.anim, shortcutIds); assert.deepEqual(editorInitial.scene, sceneShortcutIds); assert.deepEqual(editorInitial.character, defaultCharacterShortcuts);
  assert.equal(editorInitial.camCount, 16); assert.equal(editorInitial.animCount, 262, 'each animation shortcut row offers Bind pose plus all 261 clips');
  assert.equal(editorInitial.sceneCount, 1, 'scene rows hold only their current choice while collapsed');
  assert.equal(editorInitial.characterCount, 1, 'character rows hold only their current choice while collapsed');
  await c.eval("document.querySelector('#gnm-live-scene-shortcuts select').focus(); true"); await sleep(80);
  assert.equal(await c.eval("document.querySelector('#gnm-live-scene-shortcuts select').options.length"), 76, 'a scene shortcut row offers all 75 scenes plus the plain stage');
  await c.eval("document.querySelector('#gnm-live-character-shortcuts select').focus(); true"); await sleep(80);
  assert.equal(await c.eval("document.querySelector('#gnm-live-character-shortcuts select').options.length"), 80, 'a character shortcut row offers all 80 presets');
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live-shortcuts.png'));
  await pressKey('2', 'Digit2', 50, '2'); await sleep(120);
  assert.equal(await c.eval("__gnmMocap.liveView"), '1', 'the open shortcut editor shields Go Live digit shortcuts');
  await c.eval("(()=>{const s=document.querySelector('#gnm-live-camera-shortcuts select');s.value='desk';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  await c.eval("(()=>{const s=document.querySelector('#gnm-live-animation-shortcuts select');s.value='sit_idle';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  await c.eval("(()=>{const s=document.querySelector('#gnm-live-scene-shortcuts select');s.value='beach';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  await c.eval("(()=>{const s=document.querySelector('#gnm-live-character-shortcuts select');s.value='The Doctor';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"); await sleep(180);
  const remapped = JSON.parse(await c.eval("JSON.stringify({camera:__gnmMocap.liveCameraShortcuts,animation:__gnmMocap.liveAnimationShortcuts,scene:__gnmMocap.liveSceneShortcuts,character:__gnmMocap.liveCharacterShortcuts,stored:JSON.parse(localStorage.getItem('3dgen.goLiveShortcuts.v1')),button:{view:document.querySelector('.gnm-live-view').dataset.view,label:document.querySelector('.gnm-live-view span').textContent}})"));
  console.log('Remapped shortcuts:', JSON.stringify({ camera1: remapped.camera[0], animation1: remapped.animation[0], scene1: remapped.scene[0], character1: remapped.character[0], button: remapped.button }));
  assert.equal(remapped.camera[0], 'desk'); assert.equal(remapped.button.view, 'desk'); assert.equal(remapped.button.label, 'Desk cam');
  assert.equal(remapped.animation[0], 'sit_idle');
  assert.equal(remapped.scene[0], 'beach');
  assert.equal(remapped.character[0], 'The Doctor');
  assert.equal(remapped.stored.camera[0], 'desk'); assert.equal(remapped.stored.animation[0], 'sit_idle'); assert.equal(remapped.stored.scene[0], 'beach'); assert.equal(remapped.stored.character[0], 'The Doctor');
  await pressKey('Escape', 'Escape', 27, ''); await sleep(250);
  assert.equal(await c.eval("document.getElementById('gnm-live-shortcuts-dialog').open"), false, 'Escape closes the shortcut editor');
  assert.equal(await c.eval("__gnmMocap.presentation"), true, 'closing the editor with Escape stays in Go Live');
  await pressKey('1', 'Digit1', 49, '1'); await sleep(180);
  await pressShiftDigit('1', 0); await sleep(180);
  const remappedPlay = JSON.parse(await c.eval("JSON.stringify({view:__gnmMocap.liveView,animation:__gnmMocap.liveAnimation})"));
  assert.deepEqual(remappedPlay, { view: 'desk', animation: 'sit_idle' }, 'the remapped 1 and Shift+1 shortcuts take effect immediately');
  await pressKey('s', 'KeyS', 83, 's'); await sleep(100);
  assert.equal(await c.eval("__gnmMocap.sceneArmed"), true); assert.equal(await c.eval("document.getElementById('gnm-live-number-mode').textContent"), 'Scene: press 1–0');
  await pressKey('1', 'Digit1', 49, '1');
  await c.waitFor("__gnmMocap.liveScene==='beach' && ara.viewer.liveScene==='beach'", 30000); await sleep(250);
  const remappedScene = JSON.parse(await c.eval("JSON.stringify({scene:__gnmMocap.liveScene,viewer:ara.viewer.liveScene,background:'#'+ara.viewer.scene.background.getHexString(),sets:ara.viewer.scene.children.filter(c=>String(c.name).startsWith('go-live:')).map(c=>c.name),floor:ara.viewer.floor.ground.visible})"));
  console.log('Scene shortcut (beach):', JSON.stringify(remappedScene));
  assert.equal(remappedScene.viewer, 'beach'); assert.notEqual(remappedScene.background, '#18181b'); assert.deepEqual(remappedScene.sets, ['go-live:beach']); assert.equal(remappedScene.floor, false);
  assert.equal(await c.eval("__gnmMocap.sceneArmed === false && __gnmMocap.sceneLoading === false"), true, 'S+number resolves one scene and returns the digits to camera views');
  await pressKey('s', 'KeyS', 83, 's'); await sleep(100);
  await pressKey('0', 'Digit0', 48, '0');
  await c.waitFor("__gnmMocap.liveScene==='' && ara.viewer.liveScene===null", 10000); await sleep(200);
  await c.eval("document.getElementById('gnm-live-shortcuts').click(); true"); await sleep(160);
  await c.eval("document.getElementById('gnm-live-shortcuts-defaults').click(); true"); await sleep(220);
  const restored = JSON.parse(await c.eval("JSON.stringify({camera:__gnmMocap.liveCameraShortcuts,animation:__gnmMocap.liveAnimationShortcuts,scene:__gnmMocap.liveSceneShortcuts,character:__gnmMocap.liveCharacterShortcuts,stored:JSON.parse(localStorage.getItem('3dgen.goLiveShortcuts.v1')),cameraSelects:[...document.querySelectorAll('#gnm-live-camera-shortcuts select')].map(s=>s.value),animationSelects:[...document.querySelectorAll('#gnm-live-animation-shortcuts select')].map(s=>s.value),sceneSelects:[...document.querySelectorAll('#gnm-live-scene-shortcuts select')].map(s=>s.value),characterSelects:[...document.querySelectorAll('#gnm-live-character-shortcuts select')].map(s=>s.value)})"));
  assert.deepEqual(restored.camera, [...'1234567890']); assert.deepEqual(restored.animation, shortcutIds); assert.deepEqual(restored.scene, sceneShortcutIds); assert.deepEqual(restored.character, defaultCharacterShortcuts);
  assert.deepEqual(restored.cameraSelects, restored.camera); assert.deepEqual(restored.animationSelects, restored.animation); assert.deepEqual(restored.sceneSelects, restored.scene); assert.deepEqual(restored.characterSelects, restored.character);
  assert.deepEqual(restored.stored, { camera: restored.camera, animation: restored.animation, scene: restored.scene, character: restored.character }, 'Reset to defaults also saves the restored mappings');
  await c.eval("document.querySelector('.gnm-live-shortcuts-done').click(); true"); await sleep(180);
  assert.equal(await c.eval("document.getElementById('gnm-live-shortcuts-dialog').open"), false, 'Done closes the shortcut editor');
  await pressKey('1', 'Digit1', 49, '1'); await pickAnimation('idle'); await sleep(1000);
  assert.deepEqual(JSON.parse(await c.eval("JSON.stringify({view:__gnmMocap.liveView,animation:__gnmMocap.liveAnimation})")), { view: '1', animation: 'idle' });

  // Tab toggles a plain, mirrored camera-feed box that can be dragged and resized.
  await c.eval("document.activeElement instanceof HTMLElement && document.activeElement.blur(); true");
  await pressKey('Tab', 'Tab', 9, ''); await sleep(250);
  await c.waitFor("!document.getElementById('gnm-live-selfview-box').hidden && document.getElementById('gnm-live-selfview-video').readyState>=2", 5000);
  const selfView = JSON.parse(await c.eval("JSON.stringify((()=>{const v=document.getElementById('gnm-live-selfview-video'),box=document.getElementById('gnm-live-selfview-box'),b=document.getElementById('gnm-live-selfview'),r=box.getBoundingClientRect();return {hidden:box.hidden,stream:!!v.srcObject,ready:v.readyState,controls:v.controls,muted:v.muted,pressed:b.getAttribute('aria-pressed'),active:b.classList.contains('is-active'),right:Math.round(innerWidth-r.right),bottom:Math.round(innerHeight-r.bottom),width:Math.round(r.width),height:Math.round(r.height),left:Math.round(r.left),top:Math.round(r.top),transform:v.style.transform,pointerEvents:getComputedStyle(box).pointerEvents};})())"));
  console.log('Self-view box:', JSON.stringify(selfView));
  assert.equal(selfView.hidden, false); assert.equal(selfView.stream, true); assert.ok(selfView.ready >= 2);
  assert.equal(selfView.controls, false); assert.equal(selfView.muted, true); assert.equal(selfView.pressed, 'true'); assert.equal(selfView.active, true);
  assert.ok(selfView.right >= 10 && selfView.right <= 24 && selfView.bottom >= 10 && selfView.bottom <= 24, 'the camera box sits in the bottom-right corner');
  assert.equal(selfView.transform, 'scaleX(-1)', 'the self-view is mirrored like a webcam preview'); assert.equal(selfView.pointerEvents, 'auto');
  await dragMouse(selfView.left + selfView.width / 2, selfView.top + selfView.height / 2, selfView.left + selfView.width / 2 - 160, selfView.top + selfView.height / 2 - 100);
  const movedSelfView = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-box').getBoundingClientRect();return {left:Math.round(r.left),top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height),stored:localStorage.getItem('3dgen.goLiveSelfView.v1')};})())"));
  assert.ok(Math.abs(movedSelfView.left - (selfView.left - 160)) <= 2 && Math.abs(movedSelfView.top - (selfView.top - 100)) <= 2, 'dragging the self-view moves it');
  assert.equal(movedSelfView.width, selfView.width); assert.ok(movedSelfView.stored && JSON.parse(movedSelfView.stored).left === movedSelfView.left, 'the moved self-view position is remembered');
  let selfieHandle = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-resize').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())"));
  await dragMouse(selfieHandle.x, selfieHandle.y, selfieHandle.x + 70, selfieHandle.y + 12);
  const resizedSelfView = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-box').getBoundingClientRect();return {width:Math.round(r.width),height:Math.round(r.height),left:Math.round(r.left),top:Math.round(r.top),stored:localStorage.getItem('3dgen.goLiveSelfView.v1')};})())"));
  assert.ok(Math.abs(resizedSelfView.width - (movedSelfView.width + 70)) <= 2, 'dragging the corner resizes the self-view width');
  assert.ok(Math.abs(resizedSelfView.width / resizedSelfView.height - 16 / 9) < 0.03, 'the self-view keeps its 16:9 shape');
  assert.ok(resizedSelfView.stored && JSON.parse(resizedSelfView.stored).width === resizedSelfView.width, 'the resized dimensions are remembered');
  const selfViewBeforeMax = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-box').getBoundingClientRect();return {left:Math.round(r.left),top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)};})())"));
  await dragMouse(selfViewBeforeMax.left + selfViewBeforeMax.width / 2, selfViewBeforeMax.top + selfViewBeforeMax.height / 2, selfViewBeforeMax.left + selfViewBeforeMax.width / 2 - 600, selfViewBeforeMax.top + selfViewBeforeMax.height / 2);
  selfieHandle = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-resize').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())"));
  await dragMouse(selfieHandle.x, selfieHandle.y, 1498, selfieHandle.y);
  const maxSelfView = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-box').getBoundingClientRect();return {width:Math.round(r.width),height:Math.round(r.height),right:Math.round(r.right),bottom:Math.round(r.bottom)};})())"));
  assert.equal(maxSelfView.width, 750, 'the self-view can grow to half the window width on a 1500px display');
  assert.ok(maxSelfView.right <= 1500 && maxSelfView.bottom <= 960 && Math.abs(maxSelfView.width / maxSelfView.height - 16 / 9) < 0.03, 'the larger self-view stays inside the window with its 16:9 shape');
  selfieHandle = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-resize').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};})())"));
  await dragMouse(selfieHandle.x, selfieHandle.y, 5, selfieHandle.y);
  assert.equal(Math.round(await c.eval("document.getElementById('gnm-live-selfview-box').getBoundingClientRect().width")), 140, 'the self-view has a minimum size');
  await c.eval("document.getElementById('gnm-live-selfview-box').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})); true"); await sleep(200);
  const resetSelfView = JSON.parse(await c.eval("JSON.stringify((()=>{const r=document.getElementById('gnm-live-selfview-box').getBoundingClientRect();return {right:Math.round(innerWidth-r.right),bottom:Math.round(innerHeight-r.bottom),width:Math.round(r.width),stored:localStorage.getItem('3dgen.goLiveSelfView.v1')};})())"));
  assert.deepEqual(resetSelfView, { right: 18, bottom: 18, width: 250, stored: null }, 'double-click resets the self-view position and size');
  await pressKey('Tab', 'Tab', 9, ''); await sleep(200);
  assert.equal(await c.eval("document.getElementById('gnm-live-selfview-box').hidden"), true, 'pressing Tab again hides the camera feed');
  assert.equal(await c.eval("document.getElementById('gnm-live-selfview').getAttribute('aria-pressed')"), 'false');
  await c.eval("document.getElementById('gnm-live-selfview').click(); true"); await sleep(250);
  assert.equal(await c.eval("document.getElementById('gnm-live-selfview-box').hidden"), false, 'the header self-view button toggles the same box');
  await pressKey('Tab', 'Tab', 9, ''); await sleep(180);
  assert.equal(await c.eval("document.getElementById('gnm-live-selfview-box').hidden"), true);

  const expandedWidth = await c.eval("Math.round(document.querySelector('.gnm-live-header').getBoundingClientRect().width)");
  await c.eval("document.getElementById('gnm-live-collapse').click(); true"); await sleep(250);
  const collapsed = JSON.parse(await c.eval("JSON.stringify({collapsed:document.querySelector('.gnm-live-header').classList.contains('is-collapsed'),expanded:document.getElementById('gnm-live-collapse').getAttribute('aria-expanded'),label:document.querySelector('.gnm-live-collapse-label').textContent,views:getComputedStyle(document.getElementById('gnm-live-views')).display,pickers:getComputedStyle(document.querySelector('.gnm-live-pickers')).display,shortcuts:getComputedStyle(document.getElementById('gnm-live-shortcuts')).display,selfview:getComputedStyle(document.getElementById('gnm-live-selfview')).display,exit:getComputedStyle(document.getElementById('gnm-live-exit')).display,width:Math.round(document.querySelector('.gnm-live-header').getBoundingClientRect().width),live:getComputedStyle(document.getElementById('gnm-live-ui')).display})"));
  console.log('Collapsed Go Live bar:', JSON.stringify({ expandedWidth, ...collapsed }));
  assert.equal(collapsed.collapsed, true, 'the Go Live bar collapses to a compact pill');
  assert.equal(collapsed.expanded, 'false'); assert.equal(collapsed.label, 'Show bar');
  assert.equal(collapsed.views, 'none'); assert.equal(collapsed.pickers, 'none'); assert.equal(collapsed.shortcuts, 'none'); assert.equal(collapsed.selfview, 'none'); assert.equal(collapsed.exit, 'none'); assert.notEqual(collapsed.live, 'none');
  assert.ok(collapsed.width < expandedWidth - 100, 'the bar noticeably shrinks when collapsed');
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live-collapsed.png'));
  await pressKey('4', 'Digit4', 52, '4'); await sleep(160);
  assert.equal(await c.eval("__gnmMocap.liveView"), '4', 'number-key views keep working while the bar is collapsed');
  await c.eval("document.getElementById('gnm-live-collapse').click(); true"); await sleep(250);
  const reopened = JSON.parse(await c.eval("JSON.stringify({collapsed:document.querySelector('.gnm-live-header').classList.contains('is-collapsed'),expanded:document.getElementById('gnm-live-collapse').getAttribute('aria-expanded'),label:document.querySelector('.gnm-live-collapse-label').textContent,views:getComputedStyle(document.getElementById('gnm-live-views')).display,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view})"));
  assert.deepEqual(reopened, { collapsed: false, expanded: 'true', label: 'Hide bar', views: 'flex', active: '4' }, 'clicking again restores the full bar and keeps the selected view');

  const positions = [];
  for (const [i, key] of [...'1234567890'].entries()) {
    await pressKey(key, `Digit${key}`, 48 + i, key); await sleep(130);
    const v = JSON.parse(await c.eval("JSON.stringify({key:__gnmMocap.liveView,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view,viewer:ara.viewer.liveView,cam:ara.viewer.camera.position.toArray().map(v=>+v.toFixed(3)),fov:ara.viewer.camera.fov})"));
    assert.equal(v.key, key); assert.equal(v.active, key); assert.equal(v.viewer, key);
    positions.push(v.cam.join(','));
  }
  console.log('View keys:', positions.join(' | '));
  assert.equal(new Set(positions).size, 10, 'keys 1â€“9 and 0 each select a distinct camera position');
  await pressKey('1', 'Digit1', 49, '1'); await sleep(250);
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live.png'));
  console.log('Screenshot: tests/artifacts/gnm-go-live.png');
  assert.equal(await c.eval("__gnmMocap.tracker.running === true && __gnmMocap.source === 'camera'"), true, 'the webcam stays live while switching camera views');
  await pressKey('0', 'Digit0', 48, '0'); await sleep(200);
  await pressKey('s', 'KeyS', 83, 's'); await sleep(100);
  assert.equal(await c.eval("document.getElementById('gnm-live-number-mode').textContent"), 'Scene: press 1–0');
  await pressKey('3', 'Digit3', 51, '3');
  await c.waitFor("__gnmMocap.liveScene==='art-gallery' && __gnmMocap.sceneLoading===true", 5000);
  assert.match(await c.eval("document.getElementById('gnm-live-number-mode').textContent"), /^Loading Art gallery/);
  await c.waitFor("ara.viewer.liveScene==='art-gallery' && __gnmMocap.sceneLoading===false", 30000); await sleep(900);
  const sceneShot = JSON.parse(await c.eval("JSON.stringify({scene:__gnmMocap.liveScene,select:document.getElementById('gnm-live-scene-select').value,button:document.querySelector('.gnm-live-view.is-active span')?.textContent||'',background:'#'+ara.viewer.scene.background.getHexString(),fog:!!ara.viewer.scene.fog,floor:ara.viewer.floor.ground.visible,sets:ara.viewer.scene.children.filter(c=>String(c.name).startsWith('go-live:')).map(c=>c.name),view:__gnmMocap.liveView,anim:__gnmMocap.liveAnimation})"));
  console.log('Scene active:', JSON.stringify(sceneShot));
  assert.equal(sceneShot.select, 'art-gallery'); assert.equal(sceneShot.floor, false); assert.equal(sceneShot.fog, true); assert.deepEqual(sceneShot.sets, ['go-live:art-gallery']);
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live-scene.png'));
  console.log('Screenshot: tests/artifacts/gnm-go-live-scene.png');
  await pressKey('s', 'KeyS', 83, 's'); await sleep(100);
  await pressKey('0', 'Digit0', 48, '0');
  await c.waitFor("__gnmMocap.liveScene==='' && ara.viewer.liveScene===null && ara.viewer.liveGreenScreen===true", 10000); await sleep(400);
  const sceneOff = JSON.parse(await c.eval("JSON.stringify({background:'#'+ara.viewer.scene.background.getHexString(),fog:!!ara.viewer.scene.fog,floor:ara.viewer.floor.ground.visible,grid:ara.viewer.floor.grid.visible,exposure:ara.viewer.renderer.toneMappingExposure,scene:__gnmMocap.liveScene,green:ara.viewer.liveGreenScreen})"));
  assert.deepEqual(sceneOff, { background: '#00b140', fog: false, floor: false, grid: false, exposure: 1.1, scene: '', green: true }, 'S then 0 shows the chroma-green studio screen');
  await pressKey('1', 'Digit1', 49, '1'); await sleep(350);
  await pressKey('Tab', 'Tab', 9, ''); await sleep(450);
  await c.waitFor("!document.getElementById('gnm-live-selfview-box').hidden && document.getElementById('gnm-live-selfview-video').readyState>=2", 5000);
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live-selfview.png'));
  console.log('Screenshot: tests/artifacts/gnm-go-live-selfview.png');
  await pressKey('Tab', 'Tab', 9, ''); await sleep(150);

  // C is now a prefix: press C, then a number, to switch ready-made character during Go Live.
  await pressKey('c', 'KeyC', 67, 'c'); await sleep(100);
  assert.equal(await c.eval("__gnmMocap.characterArmed"), true); assert.equal(await c.eval("document.getElementById('gnm-live-number-mode').textContent"), 'Character: press 1–0');
  assert.equal(await c.eval("document.getElementById('gnm-live-selfview').getAttribute('aria-pressed')"), 'false', 'C no longer toggles self view');
  await pressKey('1', 'Digit1', 49, '1');
  await c.waitFor("__gnmMocap.characterLoading==='The Night Out' && document.getElementById('gnm-live-number-mode').textContent === 'Loading Night Out…'", 10000);
  await c.waitFor("ara.store.current?.params?.name==='The Night Out' && __gnmMocap.characterLoading===null && document.getElementById('loading').hidden", 120000); await sleep(900);
  const characterSwitch = JSON.parse(await c.eval("JSON.stringify({character:__gnmMocap.liveCharacter,built:ara.store.current.params.name,select:document.getElementById('gnm-live-character-select').value,stats:document.getElementById('stats').textContent,presentation:__gnmMocap.presentation,source:__gnmMocap.source,running:__gnmMocap.tracker.running,view:__gnmMocap.liveView,scene:__gnmMocap.liveScene,selfie:document.getElementById('gnm-live-selfview').getAttribute('aria-pressed'),hint:document.getElementById('gnm-live-number-mode').textContent})"));
  console.log('Character shortcut (C then 1):', JSON.stringify(characterSwitch));
  assert.equal(characterSwitch.built, 'The Night Out'); assert.match(characterSwitch.stats, /196 cm .* 35 yrs/);
  assert.equal(characterSwitch.select, 'The Night Out'); assert.equal(characterSwitch.presentation, true); assert.equal(characterSwitch.source, 'camera'); assert.equal(characterSwitch.running, true); assert.equal(characterSwitch.view, '1'); assert.equal(characterSwitch.scene, ''); assert.equal(characterSwitch.selfie, 'false');
  assert.match(characterSwitch.hint, /1–0 Views .* C→1–0 Characters$/);

  // The Character picker in the Go Live header changes the same current character as the C shortcuts.
  await c.eval("(()=>{const s=document.getElementById('gnm-live-character-select');s.value='The Doctor';s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
  await c.waitFor("ara.store.current?.params?.name==='The Doctor' && __gnmMocap.characterLoading===null && document.getElementById('loading').hidden", 120000); await sleep(900);
  const pickerSwitch = JSON.parse(await c.eval("JSON.stringify({character:__gnmMocap.liveCharacter,built:ara.store.current.params.name,select:document.getElementById('gnm-live-character-select').value,presentation:__gnmMocap.presentation,source:__gnmMocap.source,running:__gnmMocap.tracker.running,view:__gnmMocap.liveView,hint:document.getElementById('gnm-live-number-mode').textContent})"));
  console.log('Character picker:', JSON.stringify(pickerSwitch));
  assert.equal(pickerSwitch.built, 'The Doctor'); assert.equal(pickerSwitch.select, 'The Doctor'); assert.equal(pickerSwitch.character, 'The Doctor');
  assert.equal(pickerSwitch.presentation, true); assert.equal(pickerSwitch.source, 'camera'); assert.equal(pickerSwitch.running, true); assert.equal(pickerSwitch.view, '1');
  assert.match(pickerSwitch.hint, /C→1–0 Characters$/);

  await pressKey('Escape', 'Escape', 27, ''); await sleep(550);
  await c.waitFor("__gnmMocap.source==='idle' && __gnmMocap.presentation===false && !document.body.classList.contains('gnm-live-mode')", 5000);
  const escaped = JSON.parse(await c.eval("JSON.stringify({open:__gnmMocap.open,presentation:__gnmMocap.presentation,body:document.body.classList.contains('gnm-live-mode'),liveDisplay:getComputedStyle(document.getElementById('gnm-live-ui')).display,anim:getComputedStyle(document.getElementById('anim-bar')).display,panel:getComputedStyle(document.getElementById('panel')).display,viewerLive:ara.viewer.liveView,controls:ara.viewer.controls.enabled,up:ara.viewer.camera.up.toArray().map(v=>+v.toFixed(3)),selfieHidden:document.getElementById('gnm-live-selfview-box').hidden,selfieStream:!!document.getElementById('gnm-live-selfview-video').srcObject,selfiePressed:document.getElementById('gnm-live-selfview').getAttribute('aria-pressed'),topPressed:document.getElementById('gnm-go-live').getAttribute('aria-pressed'),topText:document.getElementById('gnm-go-live').textContent.trim(),viewerScene:ara.viewer.liveScene,scene:__gnmMocap.liveScene,sceneArmed:__gnmMocap.sceneArmed,characterArmed:__gnmMocap.characterArmed,background:'#'+ara.viewer.scene.background.getHexString(),green:ara.viewer.liveGreenScreen,floor:ara.viewer.floor.ground.visible,grid:ara.viewer.floor.grid.visible})"));
  console.log('Escape / leave Go Live:', JSON.stringify(escaped));
  assert.equal(escaped.presentation, false); assert.equal(escaped.body, false);
  assert.equal(escaped.liveDisplay, 'none'); assert.notEqual(escaped.anim, 'none'); assert.notEqual(escaped.panel, 'none');
  assert.equal(escaped.open, false); assert.equal(escaped.viewerLive, null); assert.equal(escaped.controls, true);
  assert.deepEqual(escaped.up, [0, 1, 0], 'leaving Go Live restores the camera up axis for OrbitControls');
  assert.equal(escaped.selfieHidden, true); assert.equal(escaped.selfieStream, false); assert.equal(escaped.selfiePressed, 'false');
  assert.equal(escaped.viewerScene, null); assert.equal(escaped.scene, ''); assert.equal(escaped.sceneArmed, false); assert.equal(escaped.characterArmed, false);
  assert.equal(escaped.background, '#18181b'); assert.equal(escaped.green, false); assert.equal(escaped.floor, true); assert.equal(escaped.grid, true);
  assert.equal(escaped.topPressed, 'false'); assert.match(escaped.topText, /Go Live/);
  await sleep(300);
  assert.equal(await c.eval("__gnmMocap.tracker.running"), false, 'Stop releases the webcam');
  assert.equal(await c.eval("ara.viewer.faceOverride === null"), true, 'Stop returns face control to Ara');

  // Surprise me is configurable, and its default includes a new face plus extras.
  if (await c.eval("document.getElementById('face').checked")) {
    await c.eval("document.getElementById('face').click(); true"); await sleep(500);
  }
  if (await c.eval("document.body.dataset.mode !== 'quick'")) {
    await c.eval("document.querySelector('.mode-switch button').click(); true"); await sleep(600);
  }
  await c.waitFor("document.querySelectorAll('.qb-scope-list input').length===8", 5000);
  const scopeState = async () => JSON.parse(await c.eval("JSON.stringify([...document.querySelectorAll('.qb-scope-list input')].map(e=>({id:e.dataset.scope,checked:e.checked})))"));
  const scopeLabels = JSON.parse(await c.eval("JSON.stringify([...document.querySelectorAll('.qb-scope-chip span')].map(e=>e.textContent))"));
  const scopeRows = await scopeState();
  const defaultScopes = scopeRows.filter((r) => r.checked).map((r) => r.id);
  console.log('Surprise settings:', JSON.stringify({ labels: scopeLabels, defaults: defaultScopes, note: await c.eval("document.querySelector('.qb-surprise-note').textContent") }));
  assert.deepEqual(scopeLabels, ['Body', 'Heritage', 'Outfit', 'Colours', 'Hair & face', 'Extras', 'Vehicle', 'Action'], 'every randomisable group is named in the settings');
  assert.deepEqual(defaultScopes, ['body', 'heritage', 'outfit', 'colours', 'hairFace', 'extras'], 'defaults include face and extras');
  assert.match(await c.eval("document.querySelector('.qb-surprise-note').textContent"), /Defaults include a new face and extras/, 'the UI states that face and extras are on by default');

  const readSurprise = async () => JSON.parse(await c.eval("JSON.stringify((()=>{const q=ara.store.params;const gs=['sunglasses','aviators','sunglasses_sleek'];const jw=['watch_gold','watch_silver','gold_necklace','fine_pendant','gold_chains','cuban_chain','pearl_necklace','silver_cross','gold_ring','bangles','wrist_beads','gloves','sport_gloves','keeper_gloves','earpiece'];const hs=['baseball_cap','fedora01','fedora_cocked','cowboy_hat','beret','hard_hat'];return {face:{modifiers:q.modifiers,eyebrows:q.eyebrows,hair:q.hair,hairColor:q.hairColor,hairSides:q.hairSides,hairline:q.hairline,facialHair:q.facialHair,eyes:q.eyes,expression:q.expression,seed:q.seed},extras:{accessories:q.accessories.filter(a=>gs.includes(a)||jw.includes(a)||hs.includes(a)),hat:q.hat,earrings:q.earrings,earringMetal:q.earringMetal,tattoos:q.tattoos,carry:q.carry,weapon:q.weapon},other:{age:q.age,outfit:q.outfit,outfitTint:q.outfitTint,garmentStyles:q.garmentStyles}};})())"));
  const randomClick = async (value) => {
    await c.eval(`(()=>{const old=Math.random; Math.random=()=>${value}; document.querySelector('[data-k="act:surprise"]').click(); Math.random=old; return true;})()`);
  };
  await c.eval("document.querySelector('[data-k=\"act:restart\"]').click(); true");
  await c.waitFor("document.getElementById('loading').hidden", 20000); await sleep(3600);
  const before = await readSurprise();
  await c.shot(path.join(root, 'tests/artifacts/gnm-surprise-settings.png'));
  await randomClick(0.999);
  await c.waitFor(`document.getElementById('loading').hidden && ara.store.params.seed !== ${before.face.seed}`, 30000); await sleep(400);
  const afterDefault = await readSurprise();
  assert.notDeepEqual(afterDefault.face.modifiers, before.face.modifiers, 'a default Surprise click generates a new face shape');
  assert.ok(afterDefault.extras.accessories.length > before.extras.accessories.length || afterDefault.extras.hat !== before.extras.hat || afterDefault.extras.earrings !== before.extras.earrings || afterDefault.extras.carry !== before.extras.carry, 'a default Surprise click randomises extras as well');
  const surpriseToast = await c.eval("document.querySelector('.qb-toast').textContent");
  assert.match(surpriseToast, /Hair & face/); assert.match(surpriseToast, /Extras/);

  for (const id of ['extras', 'hairFace']) {
    await c.eval(`document.querySelector('input[data-k="surprise:${id}"]').click(); true`); await sleep(160);
  }
  assert.deepEqual((await scopeState()).filter((r) => r.checked).map((r) => r.id), ['body', 'heritage', 'outfit', 'colours'], 'unticking Extras and Hair & face leaves the other four groups on');
  await randomClick(0.5);
  await c.waitFor(`document.getElementById('loading').hidden && Math.abs(ara.store.params.age - ${afterDefault.other.age}) > 1e-6`, 30000); await sleep(400);
  const afterKeep = await readSurprise();
  assert.deepEqual(afterKeep.face, afterDefault.face, 'with Hair & face unticked, hair, expression, eyes and face shape stay unchanged');
  assert.deepEqual(afterKeep.extras, afterDefault.extras, 'with Extras unticked, glasses, jewellery, hat, earrings, tattoos, carry and held item stay unchanged');
  assert.notEqual(afterKeep.other.age, afterDefault.other.age, 'the ticked Body group still randomises');

  for (const id of ['body', 'heritage', 'outfit', 'colours']) {
    await c.eval(`document.querySelector('input[data-k="surprise:${id}"]').click(); true`); await sleep(140);
  }
  assert.equal((await scopeState()).filter((r) => r.checked).length, 0, 'all groups can be unticked');
  assert.equal(await c.eval("document.querySelector('[data-k=\"act:surprise\"]').disabled"), true, 'Surprise me is disabled when no group is ticked');
  await c.eval("document.querySelector('[data-k=\"surprise:defaults\"]').click(); true"); await sleep(250);
  assert.deepEqual((await scopeState()).filter((r) => r.checked).map((r) => r.id), defaultScopes, 'Defaults restores the full face + extras setup');
  assert.deepEqual(JSON.parse(await c.eval("localStorage.getItem('3dgen.surpriseScopes.v1')")), defaultScopes, 'the chosen groups are remembered');

  // A normal landing visit shows a simple welcome chooser first. Explicit task/debug
  // hashes (such as #demo used above) and ?autolive=0 skip it and keep the editor first.
  await c.send('Page.navigate', { url: `${appUrl}?welcome=${Date.now()}` });
  await c.waitFor("document.body.classList.contains('gnm-welcome') && getComputedStyle(document.getElementById('gnm-welcome')).display==='flex' && window.__gnmMocap", 15000);
  const welcome = JSON.parse(await c.eval("JSON.stringify({welcomeClass:document.body.classList.contains('gnm-welcome'),display:getComputedStyle(document.getElementById('gnm-welcome')).display,topElement:document.elementFromPoint(10,10)?.id,buttons:[...document.querySelectorAll('#gnm-welcome button')].map(b=>({id:b.id,text:b.querySelector('strong').textContent})),cover:getComputedStyle(document.getElementById('gnm-autolive-cover')).display,presentation:__gnmMocap.presentation})"));
  console.log('Landing welcome chooser:', JSON.stringify(welcome));
  assert.equal(welcome.welcomeClass, true); assert.equal(welcome.display, 'flex'); assert.equal(welcome.topElement, 'gnm-welcome', 'the welcome chooser covers the editor on a normal landing visit');
  assert.deepEqual(welcome.buttons, [{ id: 'gnm-welcome-edit', text: 'Design a character' }, { id: 'gnm-welcome-live', text: 'Go Live' }], 'the welcome chooser offers Design first and Go Live second');
  assert.equal(welcome.cover, 'none'); assert.equal(welcome.presentation, false, 'no camera request starts until Go Live is chosen');
  await c.eval("document.getElementById('gnm-welcome-edit').click(); true"); await sleep(450);
  const welcomeEdit = JSON.parse(await c.eval("JSON.stringify({welcome:document.body.classList.contains('gnm-welcome'),welcomeDisplay:getComputedStyle(document.getElementById('gnm-welcome')).display,cover:getComputedStyle(document.getElementById('gnm-autolive-cover')).display,panel:getComputedStyle(document.getElementById('panel')).display,presentation:__gnmMocap.presentation,autoClass:document.body.classList.contains('gnm-auto-live')})"));
  console.log('Welcome → Design a character:', JSON.stringify(welcomeEdit));
  assert.equal(welcomeEdit.welcome, false); assert.equal(welcomeEdit.welcomeDisplay, 'none'); assert.notEqual(welcomeEdit.panel, 'none'); assert.equal(welcomeEdit.cover, 'none'); assert.equal(welcomeEdit.autoClass, false); assert.equal(welcomeEdit.presentation, false, 'Design opens the editor without starting the camera');

  await c.send('Page.navigate', { url: `${appUrl}?welcomelive=${Date.now()}` });
  await c.waitFor("document.body.classList.contains('gnm-welcome') && getComputedStyle(document.getElementById('gnm-welcome')).display==='flex' && window.__gnmMocap", 15000);
  await c.eval("document.getElementById('gnm-welcome-live').click(); true");
  await c.waitFor("document.body.classList.contains('gnm-auto-live') && getComputedStyle(document.getElementById('gnm-autolive-cover')).display==='flex'", 15000);
  const autoLoading = JSON.parse(await c.eval("JSON.stringify({autoClass:document.body.classList.contains('gnm-auto-live'),coverDisplay:getComputedStyle(document.getElementById('gnm-autolive-cover')).display,coverBackground:getComputedStyle(document.getElementById('gnm-autolive-cover')).backgroundColor,topElement:document.elementFromPoint(10,10)?.id,text:document.getElementById('gnm-autolive-cover').textContent.trim()})"));
  console.log('Go Live loading stage:', JSON.stringify(autoLoading));
  assert.equal(autoLoading.autoClass, true); assert.equal(autoLoading.coverDisplay, 'flex'); assert.equal(autoLoading.coverBackground, 'rgb(0, 177, 64)'); assert.equal(autoLoading.topElement, 'gnm-autolive-cover', 'only the green loading stage is visible after choosing Go Live and until it is ready');
  await c.waitFor("document.readyState==='complete' && window.__gnmMocap && __gnmMocap.presentation===true && __gnmMocap.tracker?.running===true && document.body.classList.contains('gnm-live-mode')", 150000);
  const autoLive = JSON.parse(await c.eval("JSON.stringify({presentation:__gnmMocap.presentation,source:__gnmMocap.source,running:__gnmMocap.tracker.running,view:__gnmMocap.liveView,body:document.body.classList.contains('gnm-live-mode'),exit:!!document.getElementById('gnm-live-exit'),exitVisible:getComputedStyle(document.getElementById('gnm-live-exit')).display!=='none',camera:document.querySelector('#gnm-live-camera-select')?.value,character:document.getElementById('gnm-live-character-select')?.value})"));
  console.log('Default landing auto Go Live:', JSON.stringify(autoLive));
  assert.equal(autoLive.presentation, true); assert.equal(autoLive.source, 'camera'); assert.equal(autoLive.running, true); assert.equal(autoLive.body, true); assert.equal(autoLive.exit, true); assert.equal(autoLive.exitVisible, true);
  await c.eval("document.getElementById('gnm-live-exit').click(); true"); await sleep(500);
  await c.waitFor("__gnmMocap.presentation===false && __gnmMocap.source==='idle' && !document.body.classList.contains('gnm-live-mode')", 5000);
  assert.equal(await c.eval("__gnmMocap.tracker.running"), false, 'Exit live after the welcome Go Live path releases the camera');
  assert.match(await c.eval("document.getElementById('gnm-go-live').textContent.trim()"), /Go Live/);
  const autoExited = JSON.parse(await c.eval("JSON.stringify({cover:getComputedStyle(document.getElementById('gnm-autolive-cover')).display,panel:getComputedStyle(document.getElementById('panel')).display,welcome:document.body.classList.contains('gnm-welcome'),gnmOpen:__gnmMocap.open,autoClass:document.body.classList.contains('gnm-auto-live')})"));
  console.log('After auto Go Live exit:', JSON.stringify(autoExited));
  assert.equal(autoExited.cover, 'none'); assert.notEqual(autoExited.panel, 'none'); assert.equal(autoExited.welcome, false); assert.equal(autoExited.gnmOpen, false); assert.equal(autoExited.autoClass, false);

  const hard = c.logs.filter((l) => (l.type === 'error' || l.type === 'exception') && !/XNNPACK|favicon|GL Driver Message/i.test(l.text));
  assert.deepEqual(hard, [], 'no application errors in browser console');
  console.log('GNM browser integration passed.');
} catch (e) {
  failed = true; console.error('GNM BROWSER CHECK FAILED:', e);
  if (c) console.error('Recent logs:', JSON.stringify(c.logs.filter((l) => l.type === 'error' || l.type === 'exception').slice(-12), null, 2));
} finally {
  if (c) { try { await c.send('Browser.close'); c.ws.close(); } catch { /* ignore */ } }
  try { child.kill(); } catch { /* ignore */ }
  await dev.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exitCode = failed ? 1 : 0;
}
