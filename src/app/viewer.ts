import { stagePropFor, stageScenery, placeStageProp } from '../three/props/stage-props';
import { Blood } from '../three/props/blood';
import * as THREE from 'three';
import {Vehicle} from '../three/props/vehicle';
import {DEFAULT_VEHICLE_STYLE,vehicleFor,vehicleLift,type VehicleChoice,type VehicleStyle} from '../core/props/vehicles';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Character } from '../core/human';
import { Animator, type Frame } from '../core/anim/evaluate';
import type { Clip } from '../core/anim/clips';
import { localTransform, quatOf } from '../core/rig/rig';
import type { StudioSet } from '../studio/sets';
import type { SetId } from '../studio/catalog';

export interface LiveCameraView {
  key: string;
  label: string;
  title: string;
  fov: number;
  /** Offset from the live face/eye anchor to the look-at point, at character height 1.75 m. */
  target: [number, number, number];
  /** Camera offset from the look-at point, at character height 1.75 m. */
  offset: [number, number, number];
  /** Minimum horizontal framing in metres; the camera pulls back on narrow viewports. */
  minWidth: number;
}

/**
 * Go Live presentation camera views, styled after the facecams creators use
 * while streaming: Just Chatting, ring-light, reaction cam, hot-mic low angle,
 * podcast side, cozy, side cam, gamer cam, IRL and room wide. Keys 1-9 and 0
 * select them in the live header. Every view is anchored to the animated eye
 * midpoint, so the framing follows facial mocap and head rotation; offsets
 * are scaled to character height.
 */
export const LIVE_CAMERA_VIEWS: readonly LiveCameraView[] = [
  { key: '1', label: 'Chatting', title: 'Just Chatting — classic monitor-top facecam', fov: 30, target: [0, -0.075, 0], offset: [0.075, 0.075, 1.15], minWidth: 0.42 },
  { key: '2', label: 'Ring light', title: 'Ring-light beauty portrait — elevated three-quarter', fov: 28, target: [0, -0.05, 0], offset: [-0.33, 0.135, 0.82], minWidth: 0.38 },
  { key: '3', label: 'Reaction', title: 'Reaction cam — tight, slightly off-axis close-up', fov: 28, target: [0, -0.028, 0.012], offset: [0.16, 0.04, 0.68], minWidth: 0.25 },
  { key: '4', label: 'Hot mic', title: 'Hot-mic lean-in — intimate low three-quarter close-up', fov: 28, target: [0, -0.032, 0.006], offset: [0.25, -0.075, 0.58], minWidth: 0.22 },
  { key: '5', label: 'Podcast', title: 'Podcast camera — three-quarter side bust', fov: 30, target: [0, -0.12, 0], offset: [0.62, 0.02, 0.98], minWidth: 0.45 },
  { key: '6', label: 'Cozy', title: 'Cozy late-night stream — relaxed side close portrait', fov: 30, target: [0, -0.095, 0], offset: [-0.43, 0.07, 0.90], minWidth: 0.42 },
  { key: '7', label: 'Gamer', title: 'Gamer cam — low angle, looking down toward the monitor', fov: 30, target: [0, -0.02, 0], offset: [0.06, -0.12, 0.74], minWidth: 0.26 },
  { key: '8', label: 'Side cam', title: 'Second side cam — steep three-quarter close-up', fov: 28, target: [0, -0.04, 0], offset: [0.76, 0.03, 0.35], minWidth: 0.32 },
  { key: '9', label: 'IRL', title: 'IRL stream — full-body standing shot', fov: 30, target: [0, -0.76, 0], offset: [0.85, 0.55, 4.65], minWidth: 0.82 },
  { key: '0', label: 'Room', title: 'Room wide — full scene with space for overlays', fov: 30, target: [0, -0.75, 0], offset: [2.35, 0.8, 5.9], minWidth: 0.82 },
  { key: 'desk', label: 'Desk cam', title: 'Desk cam — high-angle monitor-top view looking down', fov: 30, target: [0, -0.075, 0], offset: [0.14, 0.52, 0.96], minWidth: 0.44 },
  { key: 'selfie', label: 'Selfie', title: 'Selfie cam — wide-angle arm’s-length vlog view', fov: 42, target: [0, -0.04, 0], offset: [0.26, 0.06, 0.62], minWidth: 0.36 },
  { key: 'hero', label: 'Hero', title: 'Hero shot — low-angle dramatic bust', fov: 30, target: [0, -0.10, 0], offset: [0.30, -0.18, 1.12], minWidth: 0.46 },
  { key: 'guest', label: 'Guest cam', title: 'Guest cam — off-centre medium shot with room for a second stream', fov: 30, target: [0.17, -0.06, 0], offset: [0.16, 0.02, 1.08], minWidth: 0.50 },
  { key: 'profile', label: 'Profile', title: 'True profile close-up', fov: 28, target: [0, -0.035, 0], offset: [0.72, 0.025, 0.08], minWidth: 0.32 },
  { key: 'runway', label: 'Runway', title: 'Runway — straight-on full-body outfit showcase', fov: 30, target: [0, -0.79, 0], offset: [0.20, 0.16, 4.70], minWidth: 0.82 },
];
export const DEFAULT_LIVE_VIEW = '1';
/** Operator-style follow: head position is smoothed, and only part of head yaw turns the camera. */
const LIVE_ANCHOR_FOLLOW = 3.0;
const LIVE_YAW_FOLLOW = 0.22;
const LIVE_YAW_RATE = 2.2;
const LIVE_GREEN_SCREEN = '#00b140';

/** three.js viewport that displays a generated Character. */
export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  private controls: OrbitControls;
  private mesh: THREE.Mesh | null = null;
  private helper: THREE.SkeletonHelper | null = null;
  private bones: THREE.Bone[] = [];
  private animator: Animator | null = null;
  private clip: Clip | null = null;
  private clipStart = 0;
  speed = 1;
  /** Preview root motion (travel) for locomotion clips. */
  rootMotion = false;
  /** Show the ladder, vault obstacle, ledge wall or cover with the clips built against them. */
  stageProps = true;
  /** Play sports clips left-footed (mirrored). */
  leftFooted = false;
  /** Show blood with the gunshot reactions. */
  blood = true;
  private bleed: Blood | null = null;
  private lastFrame: Frame | null = null;
  /** One fitted vehicle at a time; shared with Studio and exports. */
  private ride:Vehicle|null=null;
  private propGroup:THREE.Group|null=null;
  private stageKey='';
  private floor!:{ground:THREE.Object3D;grid:THREE.Object3D;water:THREE.Object3D};
  private rideKey='';
  private vehicleStyle:VehicleStyle=DEFAULT_VEHICLE_STYLE;
  private riderScale=1;
  private vehicle:VehicleChoice='none';
  private blendFrom: Frame | null = null;
  private blendStart = 0;
  /** Called with (clip, time) every frame while a clip plays (for the timeline UI). */
  onTick?: (clip: Clip | null, t: number) => void;
  private loader = new THREE.TextureLoader();
  private texCache = new Map<string, THREE.Texture>();
  private framedHeight = 0;
  /** The shown character's height (the close-up always follows it). */
  private height = 0;
  wireframe = false;
  showSkeleton = false;
  /** Optional real-time face driver (GNM → generated character) applied after the clip mixer. */
  private faceOverride: { weights?: ArrayLike<number>; headPose?: { pitch: number; yaw: number; roll: number } } | null = null;
  private headBoneIndex = -1;
  private tmpParentQuat = new THREE.Quaternion();
  private tmpParentInv = new THREE.Quaternion();
  private tmpDesiredQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private headRestInv = new THREE.Quaternion();
  private headRestValid = false;
  private liveCameraKey: string | null = null;
  private liveSaved: {
    position: THREE.Vector3; quaternion: THREE.Quaternion; target: THREE.Vector3; up: THREE.Vector3;
    fov: number; enabled: boolean; autoRotate: boolean;
  } | null = null;
  private liveTarget = new THREE.Vector3();
  private liveVecA = new THREE.Vector3();
  private liveVecC = new THREE.Vector3();
  private liveEyeL = new THREE.Vector3();
  private liveEyeR = new THREE.Vector3();
  private liveHeadQuat = new THREE.Quaternion();
  private liveHeadDelta = new THREE.Quaternion();
  private liveRightAxis = new THREE.Vector3();
  private liveUpAxis = new THREE.Vector3();
  private liveForwardAxis = new THREE.Vector3();
  private liveAnchor = new THREE.Vector3();
  private liveEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private liveYaw = 0;
  private liveFilterReady = false;
  private liveLastTime = 0;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private readonly baseLook = {
    background: new THREE.Color('#18181b'), exposure: 1.1, environmentIntensity: 0.55,
    keyColor: new THREE.Color('#fff4ea'), rimColor: new THREE.Color('#b8c8ff'), keyIntensity: 2.4, rimIntensity: 1.2,
  };
  private liveSet: StudioSet | null = null;
  private liveSetId: string | null = null;
  private liveSetToken = 0;
  private liveBackdropGreen = false;
  private disposeLiveSetGroup: ((group: THREE.Group) => void) | null = null;

  constructor(private canvas: HTMLCanvasElement, private textureUrl: (file: string) => string) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.scene.background = new THREE.Color('#18181b');
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    const key = new THREE.DirectionalLight('#fff4ea', 2.4);
    key.position.set(2, 4, 3);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.015;
    Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.5, bottom: -0.5, near: 0.5, far: 12 });
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#b8c8ff', 1.2);
    rim.position.set(-2.5, 3, -3);
    this.scene.add(rim);
    this.keyLight = key;
    this.rimLight = rim;

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(4, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#2a2a2f', roughness: 1 }),
    );
    ground.receiveShadow = true;
    this.scene.add(ground);
    const grid = new THREE.GridHelper(8, 32, '#45454d', '#35353c');
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    grid.position.y = 0.001;
    this.scene.add(grid);
    // Swimming clips float at a water surface on the floor plane: show see-through water instead of the floor.
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(4, 64).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#2f8aa0', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
    );
    water.visible = false;
    this.scene.add(water);
    this.floor = { ground, grid, water };

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.minDistance = 0.3;
    this.camera.position.set(1.4, 1.3, 4.2);
    this.controls.target.set(0, 0.9, 0);

    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    const loop = () => {
      this.tick();
      if (!this.liveCameraKey) this.controls.update();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private texture(file: string, color: boolean): THREE.Texture {
    const key = file + color;
    let t = this.texCache.get(key);
    if (!t) {
      t = this.loader.load(this.textureUrl(file));
      t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 8;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; // procedural fabrics tile beyond 0..1
      this.texCache.set(key, t);
    }
    return t;
  }

  show(ch: Character) {
    const { mesh: m } = ch;
    this.bleed?.dispose();
    this.bleed = null;
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material[]).forEach((x) => x.dispose());
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(m.uvs, 2));
    if (m.morphs) {
      // Facial blend shapes (offsets relative to the rest positions).
      geo.morphAttributes.position = m.morphs.deltas.map((d, i) => {
        const a = new THREE.BufferAttribute(d, 3);
        a.name = m.morphs!.names[i];
        return a;
      });
      geo.morphTargetsRelative = true;
    }
    const total = m.groups.reduce((n, g) => n + g.indices.length, 0);
    const index = new Uint32Array(total);
    let o = 0;
    for (const g of m.groups) {
      index.set(g.indices, o);
      geo.addGroup(o, g.indices.length, g.material);
      o += g.indices.length;
    }
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const mats = m.materials.map((mt) => {
      const mat = new THREE.MeshStandardMaterial({
        name: mt.name,
        color: new THREE.Color(mt.color),
        roughness: mt.roughnessMap ? 1 : mt.roughness,
        metalness: mt.metalness,
        map: mt.map ? this.texture(mt.map, true) : null,
        normalMap: mt.normalMap ? this.texture(mt.normalMap, false) : null,
        roughnessMap: mt.roughnessMap ? this.texture(mt.roughnessMap, false) : null,
        metalnessMap: mt.roughnessMap ? this.texture(mt.roughnessMap, false) : null,
        side: mt.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
        emissive: mt.emissive ? new THREE.Color(mt.emissive) : new THREE.Color(0),
        emissiveIntensity: mt.emissive ? 1.6 : 0,
        wireframe: this.wireframe,
      });
      // Double-sided cloth would otherwise shadow itself (acne).
      if (mt.doubleSided) mat.shadowSide = THREE.FrontSide;
      if (mt.alpha === 'mask') {
        mat.alphaTest = 0.5;
        mat.alphaToCoverage = true;
      } else if (mt.alpha === 'blend') {
        mat.transparent = true;
        mat.opacity = mt.opacity ?? 1;
        mat.depthWrite = false;
        // Without an alpha test, transparent texels of a textured overlay (tattoos, stubble) would still cast shadows.
        if (mt.map) mat.alphaTest = 0.01;
      }
      return mat;
    });
    if (ch.rig && m.joints && m.weights) {
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.joints, 4));
      geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(m.weights, 4));
      const sk = new THREE.SkinnedMesh(geo, mats);
      this.bones = ch.rig.bones.map((b, i) => {
        const bone = new THREE.Bone();
        bone.name = b.name;
        const { t, R } = localTransform(ch.rig!.bones, i);
        bone.position.set(...t);
        bone.quaternion.set(...quatOf(R));
        return bone;
      });
      ch.rig.bones.forEach((b, i) => (b.parent >= 0 ? this.bones[b.parent] : sk).add(this.bones[i]));
      sk.updateMatrixWorld(true);
      sk.bind(new THREE.Skeleton(this.bones));
      this.mesh = sk;
    } else {
      this.bones = [];
      this.mesh = new THREE.Mesh(geo, mats);
    }
    // Resting expression (animation updates it per frame on rigged characters).
    m.morphs?.defaults.forEach((x, i) => this.mesh!.morphTargetInfluences && (this.mesh!.morphTargetInfluences[i] = x));
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);
    this.drawSkeleton();
    this.animator = ch.rig && this.bones.length ? new Animator(ch.rig, ch.face) : null;
    this.headBoneIndex = this.bones.findIndex((b) => b.name === 'Head');
    this.headRestValid = false;
    if (this.headBoneIndex >= 0) {
      this.bones[this.headBoneIndex].getWorldQuaternion(this.headRestInv).invert();
      this.headRestValid = true;
    }
    this.liveFilterReady = false;
    this.dropVehicle();
    this.vehicle = ch.params.vehicle ?? 'none';this.vehicleStyle=ch.params.vehicleStyle??DEFAULT_VEHICLE_STYLE;this.riderScale=ch.rig?Math.max(...ch.rig.bones.flatMap(b=>[b.head[1],b.tail[1]]))/1.8:ch.height/1.8;

    // Re-frame only when the height changes noticeably, so tweaking sliders doesn't jump the camera;
    // the face close-up always follows the face.
    this.height = ch.height;
    if (Math.abs(ch.height - this.framedHeight) > 0.2 || (this.faceMode && Math.abs(ch.height - this.framedHeight) > 0.02)) {
      this.framedHeight = ch.height;
      this.frame();
    }
    this.tick();
  }

  private faceMode = false;
  /** A clip that climbs (up or down a ladder) plays with the body raised: the full-body view frames it higher. */
  private climbing = false;

  private frame() {
    const h = this.framedHeight || 1.75;
    if (this.faceMode) {
      this.controls.target.set(0, h * 0.93, 0.02);
      this.camera.position.set(0.22, h * 0.95, 0.7);
    } else if(this.ride){
      const box=this.ride.bounds,size=box.getSize(new THREE.Vector3()),centre=box.getCenter(new THREE.Vector3());centre.y=Math.max(centre.y,this.height*.55);const d=Math.max(size.x,size.y+this.height*.4,size.z)*1.4+.5;this.controls.target.copy(centre);this.camera.position.copy(centre).add(new THREE.Vector3(d*.4,d*.28,d));
    } else {
      // Full body with a little headroom for jumps and raised weapons; a climb from the floor to the top of the reach.
      const dist = this.climbing ? h * 3 + 0.5 : h * 2.45 + 0.5, mid = this.climbing ? h * 0.75 : h * 0.5;
      this.controls.target.set(0, mid, 0);
      this.camera.position.set(dist * 0.33, mid + h * 0.1, dist);
    }
  }

  /** Close-up on the face (or back to full body). */
  focusFace(on: boolean) {
    this.faceMode = on;
    if (this.height) this.framedHeight = this.height;
    this.frame();
  }

  private drawSkeleton() {
    if (this.helper) {
      this.scene.remove(this.helper);
      this.helper.dispose();
      this.helper = null;
    }
    if (!this.mesh || !this.bones.length) return;
    this.helper = new THREE.SkeletonHelper(this.mesh);
    (this.helper.material as THREE.LineBasicMaterial).depthTest = false;
    this.helper.renderOrder = 10;
    this.helper.visible = this.showSkeleton;
    this.scene.add(this.helper);
  }

  private tick() {
    if (!this.animator) return;
    const now = performance.now() / 1000;
    let t = 0, el = 0;
    let frame: Frame;
    if (this.clip) {
      el = (now - this.clipStart) * this.speed;
      t = this.clip.loop ? el % this.clip.duration : Math.min(el, this.clip.duration);
      frame = this.animator.frame(this.clip, t, { rootMotion: this.rootMotion, mirror: this.leftFooted && this.clip.category === 'Sports', faceTime: now,vehicleLift:vehicleFor(this.vehicle,this.clip.id)?vehicleLift(vehicleFor(this.vehicle,this.clip.id)!,this.riderScale,this.vehicleStyle):0 });
    } else frame = { ...this.animator.bind(), morph: this.animator.restFace(now) };
    // Crossfade from the previous clip over 0.25 s.
    if (this.blendFrom) {
      const w = Math.min(1, (now - this.blendStart) / 0.25);
      if (w >= 1 || this.blendFrom.rot.length !== frame.rot.length) this.blendFrom = null;
      else {
        const from = this.blendFrom;
        const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
        frame = {
          ...frame,
          rot: frame.rot.map((q, i) => {
            qa.set(...from.rot[i]);
            qb.set(...q);
            qa.slerp(qb, w);
            return [qa.x, qa.y, qa.z, qa.w];
          }),
          rootPos: new Map([...frame.rootPos].map(([i, p]) => {
            const f = from.rootPos.get(i) ?? p;
            return [i, [f[0] + (p[0] - f[0]) * w, f[1] + (p[1] - f[1]) * w, f[2] + (p[2] - f[2]) * w]];
          })),
          morph: frame.morph,
        };
      }
    }
    if(this.clip)this.animator.placeParcel(frame,this.clip,t,this.rootMotion);
    this.lastFrame = frame;
    // Follow travelling characters with the camera target.
    if (this.rootMotion && this.clip?.travel) {
      const rp = [...frame.rootPos.values()][0];
      if (rp) this.controls.target.set(rp[0], this.controls.target.y, rp[2]);
    }
    frame.rot.forEach((q, i) => {this.bones[i].quaternion.set(q[0], q[1], q[2], q[3]);this.bones[i].scale.set(...(frame.scale?.get(i)??[1,1,1]));});
    for (const [i, p] of frame.rootPos) this.bones[i].position.set(p[0], p[1], p[2]);
    const inf = this.mesh?.morphTargetInfluences;
    if (inf) {
      // Face: the clip's weights, or the resting expression in the bind pose; crossfaded like the bones.
      const want = frame.morph ?? this.animator.face?.defaults ?? [];
      const w = this.blendFrom ? Math.min(1, (now - this.blendStart) / 0.25) : 1;
      want.forEach((x, i) => (inf[i] = inf[i] + (x - inf[i]) * w));
    }
    // GNM / webcam override runs after the clip had its say. With no override
    // the normal Ara clip, blink and gaze behaviour is completely unchanged.
    const ov = this.faceOverride;
    if (ov?.weights && inf) {
      const n = Math.min(inf.length, ov.weights.length);
      for (let i = 0; i < n; i++) {
        const x = ov.weights[i];
        if (Number.isFinite(x)) inf[i] = x;
      }
    }
    if (ov?.headPose && this.headBoneIndex >= 0) {
      const headBone = this.bones[this.headBoneIndex], parent = headBone.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        parent.getWorldQuaternion(this.tmpParentQuat);
        this.tmpEuler.set(ov.headPose.pitch, ov.headPose.yaw, ov.headPose.roll, 'YXZ');
        this.tmpDesiredQuat.setFromEuler(this.tmpEuler);
        this.tmpParentInv.copy(this.tmpParentQuat).invert();
        this.tmpDesiredQuat.premultiply(this.tmpParentInv).multiply(this.tmpParentQuat);
        headBone.quaternion.premultiply(this.tmpDesiredQuat);
      }
    }
    this.updateStageProp(t);
    // Blood keeps spreading while the last pose holds.
    this.updateBlood(el);
    this.syncFloorVisibility();
    this.updateVehicle(frame,t);
    if (this.liveCameraKey) this.applyLiveCamera();
    this.onTick?.(this.clip, t);
  }

  private updateVehicle(frame:Frame,time:number){
    const id=this.clip&&vehicleFor(this.vehicle,this.clip.id),key=id?`${id}:${this.clip!.id}`:'';
    if(!id){if(this.ride){this.dropVehicle();if(!this.faceMode)this.frame();}return;}
    if(key!==this.rideKey){
      this.dropVehicle();this.ride=new Vehicle(id,this.animator!.rig,this.animator!,this.clip!,this.vehicleStyle);this.rideKey=key;this.scene.add(this.ride.group);
      if(!this.faceMode)this.frame();
    }
    this.ride!.update(time,frame);
  }
  /** The clip's stage prop (rebuilt when the clip, character or switch changes). */
  private updateStageProp(t: number) {
    const mirror = this.leftFooted && this.clip?.category === 'Sports';
    const key = this.stageProps && this.clip && stagePropFor(this.clip.id) ? `${this.clip.id}:${this.riderScale}:${mirror}` : '';
    if (key !== this.stageKey) {
      if (this.propGroup) { this.scene.remove(this.propGroup); this.propGroup.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
      this.propGroup = key ? stageScenery(this.clip!.id, this.riderScale, mirror) ?? null : null;
      if (this.propGroup) this.scene.add(this.propGroup);
      this.stageKey = key;
    }
    if (this.propGroup) placeStageProp(this.propGroup, this.clip!.travel, t, this.riderScale, this.rootMotion);
  }
  /** Blood for a gunshot reaction, built the first time one plays on this character. */
  private updateBlood(t: number) {
    const shot = this.blood && !!this.clip?.wounds && this.mesh instanceof THREE.SkinnedMesh && !!this.animator;
    if (shot && !this.bleed) { this.bleed = new Blood(this.mesh as THREE.SkinnedMesh, this.animator!, this.riderScale); this.scene.add(this.bleed.group); }
    this.bleed?.update(shot ? [{ clip: this.clip!, elapsed: t }] : []);
  }
  private dropVehicle(){if(this.ride){this.scene.remove(this.ride.group);this.ride.dispose();this.ride=null;this.rideKey='';}}

  /** Play a clip (null = bind pose). One-shot clips hold their last frame. */
  play(clip: Clip | null) {
    if (this.lastFrame) {
      this.blendFrom = this.lastFrame;
      this.blendStart = performance.now() / 1000;
    }
    this.clip = clip;
    this.clipStart = performance.now() / 1000;
    const climbing = !!clip?.travel?.[1];
    if (climbing !== this.climbing) { this.climbing = climbing;if (!this.faceMode) this.frame(); }
    this.tick();
  }

  get playing(): Clip | null {
    return this.clip;
  }

  /** Seconds into the playing clip: looping clips wrap, one-shots hold at their end. */
  get clipTime(): number {
    if (!this.clip) return 0;
    const t = performance.now() / 1000 - this.clipStart;
    return this.clip.loop ? t % this.clip.duration : Math.min(t, this.clip.duration);
  }

  setWireframe(on: boolean) {
    this.wireframe = on;
    if (this.mesh) for (const m of this.mesh.material as THREE.MeshStandardMaterial[]) m.wireframe = on;
  }

  setSkeleton(on: boolean) {
    this.showSkeleton = on;
    if (this.helper) this.helper.visible = on;
  }

  /**
   * Enter, change or leave the clean Go Live camera rig. Passing a view key
   * ('1'..'9','0') disables OrbitControls and makes the active view follow the
   * live face. Passing null restores the exact pre-live camera and controls.
   */
  setLiveCamera(key: string | null): void {
    if (!key) {
      this.liveBackdropGreen = false;
      void this.setLiveScene(null);
      this.liveCameraKey = null;
      this.liveFilterReady = false;
      const saved = this.liveSaved;
      if (saved) {
        this.camera.position.copy(saved.position);
        this.camera.quaternion.copy(saved.quaternion);
        this.camera.up.copy(saved.up);
        this.camera.fov = saved.fov;
        this.camera.updateProjectionMatrix();
        this.controls.target.copy(saved.target);
        this.controls.enabled = saved.enabled;
        this.controls.autoRotate = saved.autoRotate;
        this.liveSaved = null;
        this.controls.update();
      }
      return;
    }
    if (!LIVE_CAMERA_VIEWS.some((view) => view.key === key)) return;
    if (!this.liveSaved) {
      this.liveSaved = {
        position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone(),
        target: this.controls.target.clone(), up: this.camera.up.clone(), fov: this.camera.fov,
        enabled: this.controls.enabled, autoRotate: this.controls.autoRotate,
      };
    }
    const changed = this.liveCameraKey !== key;
    this.liveCameraKey = key;
    if (changed) this.liveFilterReady = false;
    this.controls.enabled = false;
    this.controls.autoRotate = false;
    this.applyLiveCamera();
  }

  get liveScene(): string | null {
    return this.liveSetId;
  }

  get liveGreenScreen(): boolean {
    return this.liveBackdropGreen;
  }

  /** Turn the plain Go Live stage into a chroma-green screen; sets keep their own background. */
  setLiveBackdrop(green: boolean): void {
    if (!this.liveSaved) { this.liveBackdropGreen = false; return; }
    this.liveBackdropGreen = green;
    if (this.liveSetId) return;
    if (green) {
      this.scene.background = new THREE.Color(LIVE_GREEN_SCREEN);
      this.scene.fog = null;
      this.renderer.toneMappingExposure = this.baseLook.exposure;
      this.scene.environmentIntensity = this.baseLook.environmentIntensity;
      this.keyLight.color.copy(this.baseLook.keyColor); this.keyLight.intensity = this.baseLook.keyIntensity;
      this.rimLight.color.copy(this.baseLook.rimColor); this.rimLight.intensity = this.baseLook.rimIntensity;
    } else {
      this.restoreBaseLook();
    }
    this.syncFloorVisibility();
  }

  /** Show a Studio background during Go Live. The set code is loaded on demand; null restores the builder stage. */
  async setLiveScene(key: string | null): Promise<void> {
    const wanted = key || null;
    const token = ++this.liveSetToken;
    if (!wanted) {
      this.clearLiveSet();
      this.restoreBaseLook();
      this.syncFloorVisibility();
      return;
    }
    if (wanted === this.liveSetId) return;
    if (!this.liveSaved) throw new Error('Go Live camera is not active.');
    this.clearLiveSet();
    try {
      const [{ createSet, disposeSet }, { sceneById, isOutdoorScene }] = await Promise.all([
        import('../studio/sets'), import('../studio/catalog'),
      ]);
      if (token !== this.liveSetToken) return;
      this.disposeLiveSetGroup = disposeSet;
      if (!sceneById.has(wanted as SetId)) throw new Error(`Unknown scene: ${wanted}`);
      if (!this.liveSaved) return;
      const set = createSet(wanted as SetId);
      if (token !== this.liveSetToken || !this.liveSaved) { disposeSet(set.group); return; }
      this.liveSet = set;
      this.liveSetId = wanted;
      set.group.name = `go-live:${wanted}`;
      this.scene.add(set.group);
      const night = sceneById.get(wanted as SetId)?.mood === 'night';
      this.scene.background = new THREE.Color(set.background);
      this.renderer.toneMappingExposure = set.exposure;
      this.scene.environmentIntensity = night ? 0.22 : 0.5;
      this.keyLight.color.set(set.key);
      this.keyLight.intensity = night ? 1.7 : 3;
      this.rimLight.color.set(set.fill);
      this.rimLight.intensity = night ? 1.3 : 1.8;
      const view = set.group.userData.viewDistance as [number, number] | undefined;
      const outdoor = isOutdoorScene(wanted as SetId);
      this.scene.fog = new THREE.Fog(set.background, ...(view ?? [outdoor ? 100 : wanted === 'runway' ? 10 : 14, outdoor ? 450 : wanted === 'runway' ? 35 : 60]));
      this.syncFloorVisibility();
    } catch (error) {
      if (token === this.liveSetToken) { this.clearLiveSet(); this.restoreBaseLook(); this.syncFloorVisibility(); }
      throw error;
    }
  }

  private clearLiveSet(): void {
    if (this.liveSet) {
      if (this.disposeLiveSetGroup) this.disposeLiveSetGroup(this.liveSet.group);
      else this.liveSet.group.removeFromParent();
      this.liveSet = null;
    }
    this.liveSetId = null;
  }

  private restoreBaseLook(): void {
    this.scene.background = this.baseLook.background.clone();
    this.scene.fog = null;
    this.renderer.toneMappingExposure = this.baseLook.exposure;
    this.scene.environmentIntensity = this.baseLook.environmentIntensity;
    this.keyLight.color.copy(this.baseLook.keyColor); this.keyLight.intensity = this.baseLook.keyIntensity;
    this.rimLight.color.copy(this.baseLook.rimColor); this.rimLight.intensity = this.baseLook.rimIntensity;
  }

  private syncFloorVisibility(): void {
    const swimming = this.clip?.category === 'Swimming';
    const greenScreen = this.liveBackdropGreen && !this.liveSetId;
    this.floor.water.visible = swimming;
    this.floor.ground.visible = !swimming && !this.liveSetId && !greenScreen;
    this.floor.grid.visible = !swimming && !this.liveSetId && !greenScreen;
  }

  get liveView(): string | null {
    return this.liveCameraKey;
  }

  /** Position the camera for the active Go Live view using live eye/bone positions. */
  private applyLiveCamera(): void {
    const shot = LIVE_CAMERA_VIEWS.find((view) => view.key === this.liveCameraKey);
    if (!shot) return;
    this.mesh?.updateMatrixWorld(true);
    const k = (this.height || 1.75) / 1.75;
    const head = this.headBoneIndex >= 0 ? this.bones[this.headBoneIndex] : undefined;
    const left = this.bones.find((bone) => bone.name === 'LeftEye');
    const right = this.bones.find((bone) => bone.name === 'RightEye');
    if (left && right) {
      left.getWorldPosition(this.liveEyeL);
      right.getWorldPosition(this.liveEyeR);
      this.liveVecA.lerpVectors(this.liveEyeL, this.liveEyeR, 0.5);
    } else {
      if (head) {
        head.getWorldPosition(this.liveVecA);
        this.liveVecA.y += 0.045 * k; this.liveVecA.z += 0.08 * k;
      } else {
        this.liveVecA.set(0, (this.height || 1.75) * 0.93, 0.02);
      }
    }
    const now = performance.now();
    const dt = Math.min(0.5, Math.max(0.001, (now - this.liveLastTime) / 1000));
    this.liveLastTime = now;
    let rawYaw = 0;
    if (head && this.headRestValid) {
      head.getWorldQuaternion(this.liveHeadQuat);
      this.liveHeadDelta.copy(this.liveHeadQuat).multiply(this.headRestInv);
      this.liveEuler.setFromQuaternion(this.liveHeadDelta, 'YXZ');
      rawYaw = this.liveEuler.y * LIVE_YAW_FOLLOW;
    }
    if (!this.liveFilterReady) {
      this.liveAnchor.copy(this.liveVecA); this.liveYaw = rawYaw; this.liveFilterReady = true;
    } else {
      // Operator-style follow: the camera eases after the eye midpoint and only
      // turns part of the head's yaw, with no roll. It still frames the avatar
      // through turns, sitting and lying clips without feeling bolted to the head.
      this.liveAnchor.lerp(this.liveVecA, 1 - Math.exp(-dt * LIVE_ANCHOR_FOLLOW));
      let deltaYaw = rawYaw - this.liveYaw;
      deltaYaw = Math.atan2(Math.sin(deltaYaw), Math.cos(deltaYaw));
      this.liveYaw += deltaYaw * (1 - Math.exp(-dt * LIVE_YAW_RATE));
    }
    this.liveEuler.set(0, this.liveYaw, 0, 'YXZ');
    this.liveHeadDelta.setFromEuler(this.liveEuler);
    this.liveRightAxis.set(1, 0, 0).applyQuaternion(this.liveHeadDelta);
    this.liveUpAxis.set(0, 1, 0).applyQuaternion(this.liveHeadDelta);
    this.liveForwardAxis.set(0, 0, 1).applyQuaternion(this.liveHeadDelta);
    this.liveTarget.copy(this.liveAnchor)
      .addScaledVector(this.liveRightAxis, shot.target[0] * k)
      .addScaledVector(this.liveUpAxis, shot.target[1] * k)
      .addScaledVector(this.liveForwardAxis, shot.target[2] * k);
    const offset = this.liveVecC.set(0, 0, 0)
      .addScaledVector(this.liveRightAxis, shot.offset[0] * k)
      .addScaledVector(this.liveUpAxis, shot.offset[1] * k)
      .addScaledVector(this.liveForwardAxis, shot.offset[2] * k);
    const aspect = Math.max(0.25, this.camera.aspect || 1);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(shot.fov / 2));
    const minDistance = (shot.minWidth * k) / (2 * tanHalf * aspect);
    const baseDistance = Math.max(0.001, offset.length());
    offset.multiplyScalar(Math.max(1, minDistance / baseDistance));
    this.camera.up.set(0, 1, 0);
    this.camera.fov = shot.fov;
    this.camera.position.copy(this.liveTarget).add(offset);
    this.camera.lookAt(this.liveTarget);
    this.controls.target.copy(this.liveTarget);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Drive the generated character's face from outside the clip mixer.
   * Pass null to return straight to Ara's own animations and resting face.
   * weights are in the current character's face.names order.
   */
  setFaceOverride(weights: ArrayLike<number> | null, headPose?: { pitch: number; yaw: number; roll: number } | null): void {
    if (!weights && !headPose) this.faceOverride = null;
    else this.faceOverride = { ...(weights ? { weights } : {}), ...(headPose ? { headPose } : {}) };
  }

  /** The canvas this viewer renders to (for share images). */
  get canvasElement(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Where the character is on the canvas right now (device pixels, current pose and camera), with a margin. */
  characterRect(margin = 0.08): { x: number; y: number; w: number; h: number } | null {
    if (!this.mesh) return null;
    this.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.mesh);
    if (box.isEmpty()) return null;
    const W = this.canvas.width, H = this.canvas.height;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(this.camera);
      const px = ((v.x + 1) / 2) * W, py = ((1 - v.y) / 2) * H;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    const mx = (x1 - x0) * margin, my = (y1 - y0) * margin;
    x0 = Math.max(0, x0 - mx); y0 = Math.max(0, y0 - my); x1 = Math.min(W, x1 + mx); y1 = Math.min(H, y1 + my);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }

  async snapshot(): Promise<Uint8Array> {
    const blob = await new Promise<Blob | null>((res) => this.canvas.toBlob(res, 'image/png'));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array();
  }
}
