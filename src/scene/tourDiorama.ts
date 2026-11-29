import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { haversineDistanceMeters, latLngToLocalMeters } from '../tour/polyline';
import type {
  ElevationProfile,
  LatLng,
  SequencedStop,
  TourCategory,
} from '../tour/types';

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 0.0001) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const dx = px - (ax + t * vx);
  const dz = pz - (az + t * vz);
  return dx * dx + dz * dz;
}

const _camTargetGoal = new THREE.Vector3();
const _camPosGoal = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _color = new THREE.Color();

export class TourDiorama {
  private mount: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private dioramaGroup = new THREE.Group();
  private contextBlocksMesh: THREE.InstancedMesh | null = null;
  private stopAnchorMap = new Map<string, THREE.Vector3>();
  private stopOrderList: string[] = [];
  private stopClickMeshes: Array<{ mesh: THREE.Object3D; stopId: string }> = [];
  private raycaster = new THREE.Raycaster();
  private pointerDownPos = new THREE.Vector2();
  private pointerNDC = new THREE.Vector2();
  private onSelectStop?: (stopId: string) => void;
  private overviewTarget = new THREE.Vector3(0, 0.8, 0);
  private overviewRadius = 15.5;
  private activeSelectedStopId: string | null = null;
  private lowAngle3D = false;
  private flythroughTimer = 0;
  private flythroughIndex = -1;
  private onFlythroughChange?: (active: boolean) => void;

  private frameId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private transitionActive = false;
  private lastTransitionTime = 0;
  private disposed = false;

  private groundTexture: THREE.CanvasTexture;
  private contactShadowTexture: THREE.CanvasTexture;
  private sharedMaterials: THREE.Material[] = [];
  private dynamicDisposables: Array<{ dispose: () => void }> = [];

  constructor(
    mount: HTMLElement,
    onSelectStop?: (stopId: string) => void,
    onFlythroughChange?: (active: boolean) => void
  ) {
    this.mount = mount;
    this.onSelectStop = onSelectStop;
    this.onFlythroughChange = onFlythroughChange;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(320, mount.clientWidth || 640);
    const height = Math.max(240, mount.clientHeight || 480);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mount.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const horizonHex = 0xe8e0d2;
    this.scene.background = new THREE.Color(horizonHex);
    this.scene.fog = new THREE.FogExp2(horizonHex, 0.011);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.dynamicDisposables.push(envTex);
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 220);
    this.camera.position.set(22, 18, 24);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2.12;
    this.controls.minDistance = 6.5;
    this.controls.maxDistance = 68;
    this.controls.target.set(0, 0.8, 0);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      this.transitionActive = false;
      this.stopFlythrough();
    });

    // Warm sunlit sky + crisp cool fill lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x7c6852, 0.78);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
    sun.position.set(24, 34, 18);
    sun.castShadow = !this.isSoftwareGl;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 88;
    sun.shadow.camera.left = -28;
    sun.shadow.camera.right = 28;
    sun.shadow.camera.top = 28;
    sun.shadow.camera.bottom = -28;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xbae6fd, 0.75);
    rim.position.set(-20, 14, -22);
    this.scene.add(rim);

    this.groundTexture = this.createArchitecturalGroundTexture();
    this.contactShadowTexture = this.createContactShadowTexture();

    this.buildBaseTerrainAndCompass();
    this.scene.add(this.dioramaGroup);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.requestRender();
  }

  private createArchitecturalGroundTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#e0d6c5';
    ctx.fillRect(0, 0, 512, 512);

    // City block avenue lines
    ctx.strokeStyle = 'rgba(87, 83, 78, 0.28)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 512; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    // Secondary pedestrian alleys
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.16)';
    ctx.lineWidth = 1.5;
    for (let i = 64; i < 512; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    // Fine mineral stone grain
    for (let i = 0; i < 1800; i++) {
      const x = (i * 73) % 512;
      const y = (i * 137) % 512;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(68, 64, 60, 0.06)' : 'rgba(255, 255, 255, 0.09)';
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    grad.addColorStop(0, 'rgba(28, 25, 23, 0.6)');
    grad.addColorStop(0.55, 'rgba(28, 25, 23, 0.25)');
    grad.addColorStop(1, 'rgba(28, 25, 23, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildBaseTerrainAndCompass(): void {
    // Extended outdoor ground plane fading smoothly into horizon fog
    const groundGeo = new THREE.CircleGeometry(95, 64);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.groundTexture,
      roughness: 0.9,
      metalness: 0.02,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = !this.isSoftwareGl;
    this.scene.add(ground);
    this.sharedMaterials.push(groundMat);

    // Beveled architectural brass compass ring around the walkable zone
    const ringGeo = new THREE.RingGeometry(19.2, 19.7, 72);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xb45309,
      roughness: 0.28,
      metalness: 0.82,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.scene.add(ring);
    this.sharedMaterials.push(ringMat);

    // North compass pointer at -Z rim
    const northGeo = new THREE.ConeGeometry(0.65, 1.35, 4);
    const northMat = new THREE.MeshStandardMaterial({
      color: 0xc2410c,
      roughness: 0.3,
      metalness: 0.55,
    });
    const northPin = new THREE.Mesh(northGeo, northMat);
    northPin.rotation.x = -Math.PI / 2;
    northPin.position.set(0, 0.24, -20.1);
    this.scene.add(northPin);
    this.sharedMaterials.push(northMat);

    // Outer skyline blocks ring
    const outerCount = 44;
    const blockGeo = new THREE.BoxGeometry(1, 1, 1);
    blockGeo.translate(0, 0.5, 0);
    const blockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.8,
      metalness: 0.06,
    });
    const outerBlocks = new THREE.InstancedMesh(blockGeo, blockMat, outerCount);
    outerBlocks.receiveShadow = !this.isSoftwareGl;
    outerBlocks.castShadow = !this.isSoftwareGl;

    const palette = [0xc2b7a5, 0xb5aa98, 0xcec5b6, 0xa89d8b];
    for (let i = 0; i < outerCount; i++) {
      const angle = (i / outerCount) * Math.PI * 2 + (i % 3) * 0.08;
      const ringRadius = 22.2 + (i % 4) * 5.0;
      const x = Math.cos(angle) * ringRadius;
      const z = Math.sin(angle) * ringRadius;
      const w = 2.3 + (i % 3) * 1.1;
      const d = 2.3 + ((i + 1) % 3) * 1.0;
      const h = 1.6 + ((i * 7) % 6) * 0.95;

      _pos.set(x, 0, z);
      _quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, angle + 0.4);
      _scale.set(w, h, d);
      _mat4.compose(_pos, _quat, _scale);
      outerBlocks.setMatrixAt(i, _mat4);
      _color.setHex(palette[i % palette.length]);
      outerBlocks.setColorAt(i, _color);
    }
    outerBlocks.instanceMatrix.needsUpdate = true;
    if (outerBlocks.instanceColor) outerBlocks.instanceColor.needsUpdate = true;
    outerBlocks.computeBoundingSphere();

    this.contextBlocksMesh = outerBlocks;
    this.scene.add(outerBlocks);
    this.sharedMaterials.push(blockMat);
  }

  private buildCorridorCityMassing(
    routePoints: THREE.Vector3[],
    stopAnchors: THREE.Vector3[]
  ): void {
    // Generate realistic 3D extruded city blocks inside the walkable circle
    // framing streets while guaranteeing >= 2.35m clearance from route & stops
    const candidates: Array<{ x: number; z: number; w: number; d: number; h: number; color: number }> = [];
    const blockPalette = [0xd6cdc0, 0xc8bfb0, 0xbfb4a3, 0xe2dbd0, 0x94a3b8, 0xb7c4b0];

    let idx = 0;
    for (let gx = -16; gx <= 16; gx += 3.3) {
      for (let gz = -16; gz <= 16; gz += 3.3) {
        idx++;
        const jitterX = (((idx * 37) % 11) - 5) * 0.14;
        const jitterZ = (((idx * 53) % 11) - 5) * 0.14;
        const x = gx + jitterX;
        const z = gz + jitterZ;
        if (Math.hypot(x, z) > 17.8) continue;

        // Keep clear of origin & stop models
        let blocked = Math.hypot(x, z) < 2.6;
        if (!blocked) {
          for (const anchor of stopAnchors) {
            if (Math.hypot(x - anchor.x, z - anchor.z) < 2.65) {
              blocked = true;
              break;
            }
          }
        }
        // Keep clear of every route segment so streets stay unobstructed
        if (!blocked && routePoints.length >= 2) {
          for (let i = 0; i < routePoints.length - 1; i++) {
            const a = routePoints[i];
            const b = routePoints[i + 1];
            if (pointToSegmentDistSq(x, z, a.x, a.z, b.x, b.z) < 2.1 * 2.1) {
              blocked = true;
              break;
            }
          }
        }
        if (blocked) continue;

        const w = 1.45 + (idx % 3) * 0.42;
        const d = 1.45 + ((idx + 1) % 3) * 0.42;
        const isParkPatch = idx % 9 === 0;
        const h = isParkPatch ? 0.18 : 0.75 + ((idx * 13) % 6) * 0.48;
        const color = isParkPatch ? 0x6b8f71 : blockPalette[idx % blockPalette.length];
        candidates.push({ x, z, w, d, h, color });
        if (candidates.length >= 96) break;
      }
      if (candidates.length >= 96) break;
    }

    if (candidates.length === 0) return;

    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.08,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, candidates.length);
    mesh.castShadow = !this.isSoftwareGl;
    mesh.receiveShadow = !this.isSoftwareGl;

    for (let i = 0; i < candidates.length; i++) {
      const b = candidates[i];
      _pos.set(b.x, 0, b.z);
      _quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, ((i % 4) * 0.04));
      _scale.set(b.w, b.h, b.d);
      _mat4.compose(_pos, _quat, _scale);
      mesh.setMatrixAt(i, _mat4);
      _color.setHex(b.color);
      mesh.setColorAt(i, _color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();

    this.dioramaGroup.add(mesh);
    this.dynamicDisposables.push(geo, mat);
  }

  private addContactShadow(parent: THREE.Group, radius: number): void {
    const geo = new THREE.CircleGeometry(radius, 24);
    const mat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    });
    const disc = new THREE.Mesh(geo, mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.015;
    parent.add(disc);
    this.dynamicDisposables.push(geo, mat);
  }

  private createOriginBeacon(): THREE.Group {
    const group = new THREE.Group();
    this.addContactShadow(group, 1.45);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: 0x292524,
      roughness: 0.72,
      metalness: 0.14,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.22,
      metalness: 0.88,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.dynamicDisposables.push(stoneMat, brassMat, beaconMat);

    const baseGeo = new THREE.CylinderGeometry(1.0, 1.12, 0.28, 8);
    baseGeo.translate(0, 0.14, 0);
    const base = new THREE.Mesh(baseGeo, stoneMat);
    base.castShadow = !this.isSoftwareGl;

    const profile = [
      new THREE.Vector2(0.0, 0.28),
      new THREE.Vector2(0.45, 0.28),
      new THREE.Vector2(0.32, 0.55),
      new THREE.Vector2(0.24, 1.45),
      new THREE.Vector2(0.44, 1.6),
      new THREE.Vector2(0.0, 1.65),
    ];
    const colGeo = new THREE.LatheGeometry(profile, 20);
    const col = new THREE.Mesh(colGeo, brassMat);
    col.castShadow = !this.isSoftwareGl;

    const ringGeo = new THREE.TorusGeometry(0.54, 0.06, 12, 24);
    const ring = new THREE.Mesh(ringGeo, brassMat);
    ring.position.y = 2.05;
    ring.rotation.x = Math.PI / 6;

    const orbGeo = new THREE.OctahedronGeometry(0.24, 0);
    const orb = new THREE.Mesh(orbGeo, beaconMat);
    orb.position.y = 2.05;

    this.dynamicDisposables.push(baseGeo, colGeo, ringGeo, orbGeo);
    group.add(base, col, ring, orb);
    return group;
  }

  private createStopModel(
    category: TourCategory,
    selected: boolean
  ): { group: THREE.Group; hitTarget: THREE.Object3D } {
    const group = new THREE.Group();
    this.addContactShadow(group, 1.65);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: selected ? 0xffffff : 0xf5f5f4,
      roughness: 0.72,
      metalness: 0.06,
    });
    const accentColor =
      category === 'landmark'
        ? 0xc2410c
        : category === 'cafe'
        ? 0xb45309
        : 0x047857;
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.28,
      metalness: category === 'landmark' ? 0.65 : 0.25,
      emissive: selected ? accentColor : 0x000000,
      emissiveIntensity: selected ? 0.3 : 0,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x292524,
      roughness: 0.35,
      metalness: 0.8,
    });
    this.dynamicDisposables.push(stoneMat, accentMat, darkMetalMat);

    // Selection halo ring flush on ground
    if (selected) {
      const haloGeo = new THREE.RingGeometry(1.42, 1.72, 32);
      const haloMat = new THREE.MeshBasicMaterial({
        color: accentColor,
        side: THREE.DoubleSide,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.025;
      group.add(halo);
      this.dynamicDisposables.push(haloGeo, haloMat);
    }

    if (category === 'landmark') {
      const step1Geo = new THREE.BoxGeometry(2.15, 0.22, 2.15);
      step1Geo.translate(0, 0.11, 0);
      const step2Geo = new THREE.BoxGeometry(1.78, 0.2, 1.78);
      step2Geo.translate(0, 0.32, 0);
      const colGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.45, 14);
      colGeo.translate(0, 1.14, 0);
      const roofGeo = new THREE.BoxGeometry(1.88, 0.2, 1.88);
      roofGeo.translate(0, 1.96, 0);
      const domeProfile = [
        new THREE.Vector2(0, 2.06),
        new THREE.Vector2(0.78, 2.06),
        new THREE.Vector2(0.68, 2.48),
        new THREE.Vector2(0.4, 2.86),
        new THREE.Vector2(0.08, 3.15),
        new THREE.Vector2(0, 3.45),
      ];
      const domeGeo = new THREE.LatheGeometry(domeProfile, 24);
      this.dynamicDisposables.push(step1Geo, step2Geo, colGeo, roofGeo, domeGeo);

      const s1 = new THREE.Mesh(step1Geo, stoneMat);
      const s2 = new THREE.Mesh(step2Geo, stoneMat);
      const roof = new THREE.Mesh(roofGeo, stoneMat);
      const dome = new THREE.Mesh(domeGeo, accentMat);
      [s1, s2, roof, dome].forEach((m) => (m.castShadow = !this.isSoftwareGl));
      group.add(s1, s2, roof, dome);

      const offsets = [
        [-0.62, -0.62],
        [0.62, -0.62],
        [-0.62, 0.62],
        [0.62, 0.62],
      ];
      for (const [cx, cz] of offsets) {
        const col = new THREE.Mesh(colGeo, stoneMat);
        col.position.set(cx, 0, cz);
        col.castShadow = !this.isSoftwareGl;
        group.add(col);
      }
    } else if (category === 'cafe') {
      const deckGeo = new THREE.BoxGeometry(2.15, 0.18, 1.85);
      deckGeo.translate(0, 0.09, 0);
      const bodyGeo = new THREE.BoxGeometry(1.45, 1.2, 1.15);
      bodyGeo.translate(0, 0.78, -0.15);
      const awningGeo = new THREE.BoxGeometry(1.7, 0.12, 0.88);
      const windowGeo = new THREE.BoxGeometry(1.04, 0.54, 0.06);
      const cupProfile = [
        new THREE.Vector2(0, 1.5),
        new THREE.Vector2(0.3, 1.5),
        new THREE.Vector2(0.45, 2.08),
        new THREE.Vector2(0.38, 2.08),
        new THREE.Vector2(0.25, 1.6),
        new THREE.Vector2(0, 1.6),
      ];
      const cupGeo = new THREE.LatheGeometry(cupProfile, 20);
      const tablePoleGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.64, 10);
      const tableTopGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 16);

      const deckMat = new THREE.MeshStandardMaterial({
        color: 0xa16207,
        roughness: 0.78,
        metalness: 0.05,
      });
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xfef3c7,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.5,
        roughness: 0.25,
      });
      this.dynamicDisposables.push(
        deckGeo,
        bodyGeo,
        awningGeo,
        windowGeo,
        cupGeo,
        tablePoleGeo,
        tableTopGeo,
        deckMat,
        glowMat
      );

      const deck = new THREE.Mesh(deckGeo, deckMat);
      const body = new THREE.Mesh(bodyGeo, stoneMat);
      const awning = new THREE.Mesh(awningGeo, accentMat);
      awning.position.set(0, 1.36, 0.36);
      awning.rotation.x = 0.28;
      const win = new THREE.Mesh(windowGeo, glowMat);
      win.position.set(0, 0.82, 0.42);
      const cup = new THREE.Mesh(cupGeo, accentMat);
      cup.position.set(0, 0, -0.15);
      const pole = new THREE.Mesh(tablePoleGeo, darkMetalMat);
      pole.position.set(0.68, 0.46, 0.56);
      const tableTop = new THREE.Mesh(tableTopGeo, stoneMat);
      tableTop.position.set(0.68, 0.78, 0.56);

      [deck, body, awning, cup, tableTop].forEach(
        (m) => (m.castShadow = !this.isSoftwareGl)
      );
      group.add(deck, body, awning, win, cup, pole, tableTop);
    } else {
      const terraceGeo = new THREE.CylinderGeometry(1.2, 1.3, 0.38, 18);
      terraceGeo.translate(0, 0.19, 0);
      const postGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.68, 10);
      const railGeo = new THREE.TorusGeometry(1.02, 0.04, 8, 28, Math.PI * 1.25);
      const standGeo = new THREE.CylinderGeometry(0.08, 0.14, 1.1, 12);
      standGeo.translate(0, 0.88, 0);
      const scopeGeo = new THREE.CylinderGeometry(0.11, 0.16, 0.88, 16);
      const treeConeGeo = new THREE.ConeGeometry(0.44, 1.42, 10);

      const timberMat = new THREE.MeshStandardMaterial({
        color: 0x78553a,
        roughness: 0.85,
        metalness: 0.04,
      });
      const foliageMat = new THREE.MeshStandardMaterial({
        color: 0x15803d,
        roughness: 0.85,
        metalness: 0.02,
      });
      this.dynamicDisposables.push(
        terraceGeo,
        postGeo,
        railGeo,
        standGeo,
        scopeGeo,
        treeConeGeo,
        timberMat,
        foliageMat
      );

      const terrace = new THREE.Mesh(terraceGeo, timberMat);
      const rail = new THREE.Mesh(railGeo, darkMetalMat);
      rail.rotation.x = Math.PI / 2;
      rail.rotation.z = -Math.PI * 0.12;
      rail.position.y = 0.88;
      const stand = new THREE.Mesh(standGeo, darkMetalMat);
      const scope = new THREE.Mesh(scopeGeo, accentMat);
      scope.position.set(0, 1.52, 0.05);
      scope.rotation.x = Math.PI / 2 - 0.22;

      const tree = new THREE.Mesh(treeConeGeo, foliageMat);
      tree.position.set(-0.72, 1.06, -0.56);

      for (const ang of [-1.2, 0, 1.2]) {
        const post = new THREE.Mesh(postGeo, stoneMat);
        post.position.set(Math.sin(ang) * 1.0, 0.68, Math.cos(ang) * 1.0);
        group.add(post);
      }

      [terrace, stand, scope, tree].forEach(
        (m) => (m.castShadow = !this.isSoftwareGl)
      );
      group.add(terrace, rail, stand, scope, tree);
    }

    const proxyGeo = new THREE.CylinderGeometry(1.35, 1.35, 3.4, 10);
    proxyGeo.translate(0, 1.7, 0);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitTarget = new THREE.Mesh(proxyGeo, proxyMat);
    this.dynamicDisposables.push(proxyGeo, proxyMat);
    group.add(hitTarget);

    return { group, hitTarget };
  }

  updateTour(
    origin: LatLng,
    stops: SequencedStop[],
    routePath: LatLng[],
    selectedStopId: string | null,
    elevation?: ElevationProfile | null
  ): void {
    while (this.dioramaGroup.children.length > 0) {
      this.dioramaGroup.remove(this.dioramaGroup.children[0]);
    }
    this.stopAnchorMap.clear();
    this.stopOrderList = [];
    this.stopClickMeshes = [];

    const getElevationOffset = (pt: LatLng): number => {
      if (!elevation || elevation.points.length === 0) return 0;
      let best = elevation.points[0];
      let bestDist = Infinity;
      for (const ep of elevation.points) {
        const d = haversineDistanceMeters(pt, ep);
        if (d < bestDist) {
          bestDist = d;
          best = ep;
        }
      }
      const span = Math.max(1, elevation.maxElevationMeters - elevation.minElevationMeters);
      const normalized = (best.elevationMeters - elevation.minElevationMeters) / span;
      return Math.min(2.4, normalized * Math.min(2.4, span * 0.04));
    };

    const rawPts: Array<{ x: number; z: number }> = [
      { x: 0, z: 0 },
      ...stops.map((s) => latLngToLocalMeters(s.place.location, origin)),
      ...routePath.map((p) => latLngToLocalMeters(p, origin)),
    ];

    let maxRadius = 250;
    for (const pt of rawPts) {
      const dist = Math.hypot(pt.x, pt.z);
      if (dist > maxRadius) maxRadius = dist;
    }
    const scale = 15.5 / maxRadius;

    // Origin beacon at (0, elevY, 0)
    const originElevY = getElevationOffset(origin);
    const originBeacon = this.createOriginBeacon();
    originBeacon.position.y = originElevY;
    this.dioramaGroup.add(originBeacon);

    // Elevated TubeGeometry walking route ribbon + directional chevrons
    const pathSource =
      routePath.length >= 2
        ? routePath
        : [origin, ...stops.map((s) => s.place.location)];

    const cleanPts: THREE.Vector3[] = [];
    if (pathSource.length >= 2) {
      const curvePts = pathSource.map((pt) => {
        const local = latLngToLocalMeters(pt, origin);
        return new THREE.Vector3(local.x * scale, 0.3 + getElevationOffset(pt), local.z * scale);
      });

      for (const p of curvePts) {
        if (
          cleanPts.length === 0 ||
          cleanPts[cleanPts.length - 1].distanceToSquared(p) > 0.002
        ) {
          cleanPts.push(p);
        }
      }

      if (cleanPts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(cleanPts, false, 'catmullrom', 0.25);
        const tubeGeo = new THREE.TubeGeometry(
          curve,
          Math.min(180, Math.max(24, cleanPts.length * 4)),
          0.18,
          8,
          false
        );
        const tubeMat = new THREE.MeshStandardMaterial({
          color: 0xc2410c,
          emissive: 0x9a3412,
          emissiveIntensity: 0.3,
          roughness: 0.32,
          metalness: 0.42,
        });
        const tube = new THREE.Mesh(tubeGeo, tubeMat);
        tube.castShadow = !this.isSoftwareGl;
        this.dioramaGroup.add(tube);
        this.dynamicDisposables.push(tubeGeo, tubeMat);

        // Directional pedestrian flow chevrons along the route
        const arrowGeo = new THREE.ConeGeometry(0.24, 0.56, 6);
        arrowGeo.rotateX(Math.PI / 2);
        const arrowMat = new THREE.MeshStandardMaterial({
          color: 0xfef3c7,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.5,
          roughness: 0.25,
          metalness: 0.3,
        });
        const chevronCount = Math.min(12, Math.max(4, stops.length * 2));
        for (let i = 1; i <= chevronCount; i++) {
          const t = i / (chevronCount + 1);
          const pt = curve.getPointAt(t);
          const tangent = curve.getTangentAt(t);
          const arrow = new THREE.Mesh(arrowGeo, arrowMat);
          arrow.position.set(pt.x, pt.y + 0.26, pt.z);
          arrow.lookAt(pt.x + tangent.x, pt.y + 0.26, pt.z + tangent.z);
          this.dioramaGroup.add(arrow);
        }
        this.dynamicDisposables.push(arrowGeo, arrowMat);
      }
    }

    // Place composite procedural 3D models for every sequenced stop
    const stopAnchors: THREE.Vector3[] = [];
    for (const stop of stops) {
      const local = latLngToLocalMeters(stop.place.location, origin);
      const sx = local.x * scale;
      const sz = local.z * scale;
      const sy = getElevationOffset(stop.place.location);
      const isSelected = stop.place.id === selectedStopId;

      const { group, hitTarget } = this.createStopModel(
        stop.place.category,
        isSelected
      );
      group.position.set(sx, sy, sz);
      this.dioramaGroup.add(group);

      const anchor = new THREE.Vector3(sx, sy + 0.9, sz);
      stopAnchors.push(anchor);
      this.stopAnchorMap.set(stop.place.id, anchor);
      this.stopOrderList.push(stop.place.id);
      this.stopClickMeshes.push({ mesh: hitTarget, stopId: stop.place.id });
    }

    // Populate authentic 3D architectural city blocks around the walking route
    this.buildCorridorCityMassing(cleanPts, stopAnchors);

    // Compute overview bounding box center & radius so the whole route is centered cleanly
    const bbox = new THREE.Box3();
    bbox.expandByPoint(new THREE.Vector3(0, 0.8, 0));
    for (const anchor of this.stopAnchorMap.values()) {
      bbox.expandByPoint(anchor);
    }
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    bbox.getCenter(center);
    bbox.getSize(size);
    this.overviewTarget.set(center.x, 0.8, center.z);
    this.overviewRadius = Math.max(8, Math.hypot(size.x, size.z) * 0.55);
    this.activeSelectedStopId = selectedStopId;

    if (selectedStopId && this.stopAnchorMap.has(selectedStopId)) {
      const target = this.stopAnchorMap.get(selectedStopId)!;
      _camTargetGoal.copy(target);
      const offsetDist = this.lowAngle3D ? 8.2 : 9.8;
      const camY = this.lowAngle3D ? 4.8 : 9.0;
      _camPosGoal.set(target.x + offsetDist, camY, target.z + offsetDist * 1.05);
      this.startTransition();
    } else {
      this.computeOverviewCameraGoals();
      this.startTransition();
    }

    this.requestRender();
  }

  toggleLowAngle3D(): boolean {
    this.lowAngle3D = !this.lowAngle3D;
    if (this.activeSelectedStopId && this.stopAnchorMap.has(this.activeSelectedStopId)) {
      const target = this.stopAnchorMap.get(this.activeSelectedStopId)!;
      _camTargetGoal.copy(target);
      const offsetDist = this.lowAngle3D ? 8.2 : 9.8;
      const camY = this.lowAngle3D ? 4.8 : 9.0;
      _camPosGoal.set(target.x + offsetDist, camY, target.z + offsetDist * 1.05);
    } else {
      this.computeOverviewCameraGoals();
    }
    this.startTransition();
    this.requestRender();
    return this.lowAngle3D;
  }

  resetOverview(): void {
    this.stopFlythrough();
    this.activeSelectedStopId = null;
    this.computeOverviewCameraGoals();
    this.startTransition();
    this.requestRender();
  }

  toggleFlythrough(): boolean {
    if (this.flythroughTimer) {
      this.stopFlythrough();
      return false;
    }
    if (this.stopOrderList.length === 0) return false;
    this.lowAngle3D = true;
    this.flythroughIndex = 0;
    this.onFlythroughChange?.(true);
    this.advanceFlythrough();
    this.flythroughTimer = window.setInterval(() => {
      this.flythroughIndex = (this.flythroughIndex + 1) % this.stopOrderList.length;
      this.advanceFlythrough();
    }, 2600);
    return true;
  }

  private advanceFlythrough(): void {
    const stopId = this.stopOrderList[this.flythroughIndex];
    if (!stopId) return;
    this.onSelectStop?.(stopId);
  }

  stopFlythrough(): void {
    if (this.flythroughTimer) {
      window.clearInterval(this.flythroughTimer);
      this.flythroughTimer = 0;
      this.flythroughIndex = -1;
      this.onFlythroughChange?.(false);
    }
  }

  private computeOverviewCameraGoals(): void {
    const aspect = Math.max(0.55, this.camera.aspect || 1);
    const aspectBoost = aspect < 1.1 ? 1.18 / aspect : 1;
    const dist = Math.max(15.5, Math.min(44, this.overviewRadius * 1.92 * aspectBoost));
    _camTargetGoal.copy(this.overviewTarget);
    const heightMul = this.lowAngle3D ? 0.34 : 0.62;
    _camPosGoal.set(
      this.overviewTarget.x + dist * 0.68,
      dist * heightMul,
      this.overviewTarget.z + dist * 0.74
    );
  }

  private startTransition(): void {
    this.transitionActive = true;
    this.lastTransitionTime = performance.now();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.set(e.clientX, e.clientY);
    });

    dom.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (moved > 6 || this.stopClickMeshes.length === 0) return;

      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const targets = this.stopClickMeshes.map((item) => item.mesh);
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const match = this.stopClickMeshes.find((item) => item.mesh === hitObj);
        if (match) {
          this.stopFlythrough();
          this.onSelectStop?.(match.stopId);
        }
      }
    });
  }

  resize(): void {
    if (this.disposed) return;
    const width = this.mount.clientWidth;
    const height = this.mount.clientHeight;
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (!this.activeSelectedStopId) {
      this.computeOverviewCameraGoals();
      this.startTransition();
    }
    this.requestRender();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  requestRender(): void {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      if (this.transitionActive) {
        const now = performance.now();
        const dt = Math.min(0.08, (now - this.lastTransitionTime) / 1000);
        this.lastTransitionTime = now;
        if (this.isSoftwareGl) {
          this.controls.target.copy(_camTargetGoal);
          this.camera.position.copy(_camPosGoal);
          this.transitionActive = false;
        } else {
          const factor = 1 - Math.exp(-6 * Math.max(0.008, dt));
          this.controls.target.lerp(_camTargetGoal, factor);
          this.camera.position.lerp(_camPosGoal, factor);
          if (
            this.controls.target.distanceToSquared(_camTargetGoal) < 0.004 &&
            this.camera.position.distanceToSquared(_camPosGoal) < 0.01
          ) {
            this.controls.target.copy(_camTargetGoal);
            this.camera.position.copy(_camPosGoal);
            this.transitionActive = false;
          } else {
            this.renderDirty = true;
          }
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty && !this.disposed) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    this.stopFlythrough();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.controls.dispose();
    this.groundTexture.dispose();
    this.contactShadowTexture.dispose();
    for (const mat of this.sharedMaterials) mat.dispose();
    for (const d of this.dynamicDisposables) d.dispose();
    if (this.contextBlocksMesh) {
      this.contextBlocksMesh.geometry.dispose();
    }
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.mount) {
      this.mount.removeChild(this.renderer.domElement);
    }
  }
}
