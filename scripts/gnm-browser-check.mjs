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
  async waitFor(expression, timeout = 60000) { const t = Date.now(); let last; while (Date.now() - t < timeout) { try { if (await this.eval(expression)) return true; } catch (e) { last = e; } await sleep(200); } throw new Error(`waitFor timeout: ${expression}${last ? ' — ' + last.message : ''}`); }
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
  const start = JSON.parse(await c.eval("JSON.stringify({names:ara.store.current.face.names.length,tris:ara.store.current.mesh.groups.length,gnm:!!document.getElementById('gnm-toggle'),stats:document.getElementById('stats').textContent})"));
  console.log('Character loaded:', JSON.stringify(start));
  assert.ok(start.names > 20, 'character has facial blendshapes');
  assert.ok(start.gnm, 'GNM Face toolbar button exists');

  await c.eval("__gnmMocap.setOpen(true); true"); await c.waitFor('window.__gnmMocap.engine', 35000);
  await c.eval("document.getElementById('face').click(); true"); await sleep(400);
  await c.eval("__gnmMocap.startPreset('wink-l'); true"); await c.waitFor("__gnmMocap.source==='preset'", 5000); await sleep(700);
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
  await c.eval("__gnmMocap.stop(); true"); await sleep(450);
  const stopped = JSON.parse(await c.eval("JSON.stringify({source:__gnmMocap.source,overrideNull:ara.viewer.faceOverride===null,active:__gnmMocap.activeTargets})"));
  console.log('Stopped:', JSON.stringify(stopped));
  assert.ok(stopped.source === 'idle' && stopped.overrideNull, 'Stop removes the Viewer override and releases facial control');

  await c.eval("__gnmMocap.startDemo(); true"); await c.waitFor("__gnmMocap.source==='demo' && __gnmMocap.activeTargets>0", 6000);
  console.log('Demo loop:', await c.eval("JSON.stringify({active:__gnmMocap.activeTargets,pose:__gnmMocap.pose,rms:+__gnmMocap.engine.rmsMm.toFixed(2)})"));
  await c.eval("__gnmMocap.stop(); __gnmMocap.setOpen(false); true"); await sleep(350);
  assert.equal(await c.eval("__gnmMocap.open"), false, 'GNM panel closes cleanly');

  // Real camera permission path via the toolbar Go Live button, exercised with
  // Chrome's built-in test video. The synthetic pattern contains no face, so this
  // checks startup/teardown, the clean presentation shell and view controls,
  // not face-lock accuracy.
  await c.eval("document.getElementById('gnm-go-live').click(); true");
  await c.waitFor("__gnmMocap.open && __gnmMocap.tracker?.running===true && __gnmMocap.source==='camera' && __gnmMocap.presentation===true && !document.getElementById('gnm-go-live').disabled", 45000); await sleep(800);
  const cam = JSON.parse(await c.eval("JSON.stringify({running:__gnmMocap.tracker.running,open:__gnmMocap.open,presentation:__gnmMocap.presentation,backend:__gnmMocap.tracker.backend,error:__gnmMocap.tracker.lastError||'',video:document.getElementById('gnm-video').readyState,cls:document.getElementById('gnm-panel').className,topText:document.getElementById('gnm-go-live').textContent.trim(),topPressed:document.getElementById('gnm-go-live').getAttribute('aria-pressed'),panelText:document.getElementById('gnm-camera').textContent.trim()})"));
  console.log('Fake webcam startup:', JSON.stringify(cam));
  assert.ok(cam.running && cam.open && cam.backend && cam.video >= 2 && cam.cls.includes('gnm-camera-on'), 'Go Live opens the panel; camera capture, MediaPipe setup and preview are live');
  assert.ok(cam.topPressed === 'true' && /End live/.test(cam.topText) && /End live/.test(cam.panelText), 'both Go Live buttons switch to End live');
  assert.equal(cam.error, '', 'no tracker runtime error during startup');

  const clean = JSON.parse(await c.eval("JSON.stringify({body:document.body.classList.contains('gnm-live-mode'),liveDisplay:getComputedStyle(document.getElementById('gnm-live-ui')).display,views:document.querySelectorAll('.gnm-live-view').length,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view,hidden:['panel','anim-bar','view-hud','export','gnm-panel','ask-ara'].map(id=>{const e=document.getElementById(id);return !e||getComputedStyle(e).display==='none'}),rect:(()=>{const r=document.getElementById('viewport').getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)];})(),win:[innerWidth,innerHeight],controls:ara.viewer.controls.enabled,viewerLive:ara.viewer.liveView})"));
  console.log('Clean Go Live shell:', JSON.stringify(clean));
  assert.equal(clean.body, true, 'Go Live adds the clean presentation body mode');
  assert.notEqual(clean.liveDisplay, 'none', 'the new Go Live header is visible');
  assert.equal(clean.views, 10, 'view header has keys 1–9 and 0');
  assert.equal(clean.active, '1', 'Go Live opens on the Just Chatting facecam view');
  assert.ok(clean.hidden.every(Boolean), 'editor panel, animation bar, progress bar, HUD, export and Ask Ara are all hidden');
  assert.deepEqual(clean.rect, [0, 0, clean.win[0], clean.win[1]], 'viewport fills the window in Go Live');
  assert.equal(clean.controls, false); assert.equal(clean.viewerLive, '1');

  const pressKey = async (key, code, vk, text) => {
    await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(text ? { text } : {}) });
    await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  const positions = [];
  for (const [i, key] of [...'1234567890'].entries()) {
    await pressKey(key, `Digit${key}`, 48 + i, key); await sleep(130);
    const v = JSON.parse(await c.eval("JSON.stringify({key:__gnmMocap.liveView,active:document.querySelector('.gnm-live-view.is-active')?.dataset.view,viewer:ara.viewer.liveView,cam:ara.viewer.camera.position.toArray().map(v=>+v.toFixed(3)),fov:ara.viewer.camera.fov})"));
    assert.equal(v.key, key); assert.equal(v.active, key); assert.equal(v.viewer, key);
    positions.push(v.cam.join(','));
  }
  console.log('View keys:', positions.join(' | '));
  assert.equal(new Set(positions).size, 10, 'keys 1–9 and 0 each select a distinct camera position');
  await pressKey('1', 'Digit1', 49, '1'); await sleep(250);
  await c.shot(path.join(root, 'tests/artifacts/gnm-go-live.png'));
  console.log('Screenshot: tests/artifacts/gnm-go-live.png');
  assert.equal(await c.eval("__gnmMocap.tracker.running === true && __gnmMocap.source === 'camera'"), true, 'the webcam stays live while switching camera views');

  await pressKey('Escape', 'Escape', 27, ''); await sleep(550);
  await c.waitFor("__gnmMocap.source==='idle' && __gnmMocap.presentation===false && !document.body.classList.contains('gnm-live-mode')", 5000);
  const escaped = JSON.parse(await c.eval("JSON.stringify({open:__gnmMocap.open,presentation:__gnmMocap.presentation,body:document.body.classList.contains('gnm-live-mode'),liveDisplay:getComputedStyle(document.getElementById('gnm-live-ui')).display,anim:getComputedStyle(document.getElementById('anim-bar')).display,panel:getComputedStyle(document.getElementById('panel')).display,viewerLive:ara.viewer.liveView,controls:ara.viewer.controls.enabled,topPressed:document.getElementById('gnm-go-live').getAttribute('aria-pressed'),topText:document.getElementById('gnm-go-live').textContent.trim()})"));
  console.log('Escape / leave Go Live:', JSON.stringify(escaped));
  assert.equal(escaped.presentation, false); assert.equal(escaped.body, false);
  assert.equal(escaped.liveDisplay, 'none'); assert.notEqual(escaped.anim, 'none'); assert.notEqual(escaped.panel, 'none');
  assert.equal(escaped.open, false); assert.equal(escaped.viewerLive, null); assert.equal(escaped.controls, true);
  assert.equal(escaped.topPressed, 'false'); assert.match(escaped.topText, /Go Live/);
  await sleep(300);
  assert.equal(await c.eval("__gnmMocap.tracker.running"), false, 'Stop releases the webcam');
  assert.equal(await c.eval("ara.viewer.faceOverride === null"), true, 'Stop returns face control to Ara');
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
