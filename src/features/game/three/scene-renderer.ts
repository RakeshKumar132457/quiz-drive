import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { clamp, damp, easeOutCubic } from '../../../shared/utils/animation';
import { ActiveGateWave, LANE_COLORS } from '../game-state';
import { HighwayTheme } from '../themes';
import { VehicleSpec } from '../vehicles';
import { buildSculptedGTCar, CarRig } from './car-builder';
import { CameraPreset, QuizDriveRenderer, RenderFrameState } from './renderer-types';
import {
  createHighwayAsphaltTexture,
  createLaneSignTexture,
  createSparkTexture,
  createSunsetSunTexture,
} from './textures';

export const ROAD_WIDTH = 12.0;
export const ROAD_HALF_WIDTH = ROAD_WIDTH / 2;
export const ROAD_LENGTH = 260;
/** Matches texture.repeat.y (16) across ROAD_LENGTH (260) for 1:1 asphalt/scenery speed lock. */
export const ROAD_TILE_STEP = 16 / ROAD_LENGTH;
/** Minimum world-unit buffer between highway edge and closest base vertex of any terrain peak/mesa. */
export const MOUNTAIN_CLEARANCE = 14.0;

/** Gantry geometry: lower clearance keeps billboards below the top Question Card down the whole road. */
const GATE_BEAM_Y = 4.55;
const GATE_PIVOT_Y = GATE_BEAM_Y - 0.16;
const GATE_SIGN_HEIGHT = 1.95;
const GATE_SIGN_DROP = 0.22;
export const GATE_SIGN_TOP_Y = GATE_PIVOT_Y - GATE_SIGN_DROP;

/**
 * Pure placement helper guaranteeing that no mountain or mesa can ever clip or touch the highway.
 * Closest vertex distance to road center = |x| - radius = ROAD_HALF_WIDTH + MOUNTAIN_CLEARANCE + extraOffset.
 */
export function computeSceneryCenterX(
  side: -1 | 1,
  radius: number,
  extraOffset: number = 0
): number {
  return (
    side * (ROAD_HALF_WIDTH + MOUNTAIN_CLEARANCE + Math.max(0, radius) + Math.max(0, extraOffset))
  );
}

interface BurstParticle {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface GateVisual {
  waveId: number;
  group: THREE.Group;
  signPivots: THREE.Group[];
  laneCarpetMats: THREE.MeshBasicMaterial[];
  frameMaterial: THREE.MeshStandardMaterial;
  resolvedAtMs: number | null;
  dispose: () => void;
}

interface FerrariRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: THREE.Object3D[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  detailsMaterial: THREE.MeshStandardMaterial;
  glassMaterial: THREE.MeshPhysicalMaterial;
  flames: THREE.Mesh[];
  dispose: () => void;
}

export class SceneRenderer implements QuizDriveRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private fog: THREE.FogExp2;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;

  // Theme-mutable scene materials & lights
  private skyMat!: THREE.ShaderMaterial;
  private starMat!: THREE.PointsMaterial;
  private sunMat!: THREE.MeshBasicMaterial;
  private groundMat!: THREE.MeshStandardMaterial;
  private mesaMatNear!: THREE.MeshStandardMaterial;
  private mesaMatFar!: THREE.MeshStandardMaterial;
  private trunkMat!: THREE.MeshStandardMaterial;
  private frondMat!: THREE.MeshStandardMaterial;
  private reflectorMat!: THREE.MeshStandardMaterial;
  private lampHeadMat!: THREE.MeshStandardMaterial;
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;

  private roadMaterial: THREE.MeshStandardMaterial;
  private roadTex2: THREE.CanvasTexture;
  private roadTex3: THREE.CanvasTexture;
  private activeLaneTexCount: 2 | 3 = 3;

  // Vehicle (instant procedural fallback upgraded seamlessly to real Ferrari 458 GLB)
  private currentVehicle: VehicleSpec;
  private fallbackCarRig: CarRig;
  private ferrariRig: FerrariRig | null = null;
  private dracoLoader: DRACOLoader | null = null;

  // Camera & CRPG Orbit tracking
  private cameraPreset: CameraPreset = 'showcase';
  private baseFov = 48;
  private prevCarX = 0;

  private gateVisual: GateVisual | null = null;
  private scrollingProps: THREE.Object3D[] = [];
  private scrollingMesas: THREE.Object3D[] = [];
  private sharedDisposables: Array<{ dispose: () => void }> = [];

  private sparkTexture: THREE.CanvasTexture;
  private burstParticles: BurstParticle[] = [];

  private wheelAngle = 0;
  private shakeTrauma = 0;
  private wobble = 0;
  private disposed = false;

  constructor(
    private container: HTMLElement,
    initialVehicle: VehicleSpec,
    initialTheme: HighwayTheme
  ) {
    this.currentVehicle = initialVehicle;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'qd-webgl-canvas';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initialTheme.sceneBg);
    this.fog = new THREE.FogExp2(initialTheme.fogColor, initialTheme.fogDensity);
    this.scene.fog = this.fog;

    // Studio-grade PBR environment reflections (moderated so rear bumper never blows out white)
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.environmentIntensity = 0.55;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      this.envRenderTarget = null;
    }

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.15, 420);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = false;
    this.controls.minDistance = 3.2;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.setCameraPreset('showcase');

    // Bloom only catches genuinely emissive lamps (threshold > 1 in linear HDR), so road
    // markings, paint highlights, and sign plates stay crisp instead of glowing like neon.
    try {
      const composer = new EffectComposer(this.renderer);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        initialTheme.bloomStrength * 0.6,
        0.2,
        1.05
      );
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.bloomPass = bloomPass;
    } catch {
      this.composer = null;
    }

    // 3-point theme lighting
    this.hemiLight = new THREE.HemisphereLight(
      initialTheme.hemiSky,
      initialTheme.hemiGround,
      initialTheme.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(
      initialTheme.keyLightColor,
      initialTheme.keyLightIntensity * 0.75
    );
    this.keyLight.position.set(-16, 30, -10);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(
      initialTheme.rimLightColor,
      initialTheme.rimLightIntensity
    );
    this.rimLight.position.set(-10, 12, -32);
    this.scene.add(this.rimLight);

    this.buildSky(initialTheme);

    // Highway asphalt & terrain ground
    this.roadTex2 = createHighwayAsphaltTexture(2, initialTheme);
    this.roadTex3 = createHighwayAsphaltTexture(3, initialTheme);

    const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, ROAD_LENGTH);
    this.roadMaterial = new THREE.MeshStandardMaterial({
      map: this.roadTex3,
      roughness: 0.7,
      metalness: 0.15,
    });
    const roadMesh = new THREE.Mesh(roadGeo, this.roadMaterial);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(0, 0, -ROAD_LENGTH / 2 + 28);
    this.scene.add(roadMesh);
    this.sharedDisposables.push(roadGeo, this.roadMaterial);

    const groundGeo = new THREE.PlaneGeometry(520, ROAD_LENGTH + 140);
    this.groundMat = new THREE.MeshStandardMaterial({
      color: initialTheme.groundColor,
      roughness: 0.94,
      metalness: 0.04,
    });
    const groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(0, -0.06, -ROAD_LENGTH / 2 + 28);
    this.scene.add(groundMesh);
    this.sharedDisposables.push(groundGeo, this.groundMat);

    this.buildGuardrailsAndRoadside(initialTheme);
    this.buildDesertMesas(initialTheme);

    // Mount sculpted procedural car immediately so frame 0 renders cleanly while Ferrari GLB loads
    this.fallbackCarRig = buildSculptedGTCar(initialVehicle);
    this.scene.add(this.fallbackCarRig.group);
    this.loadFerrariModel();

    this.sparkTexture = createSparkTexture();
    this.sharedDisposables.push(this.sparkTexture);
  }

  private loadFerrariModel(): void {
    const draco = new DRACOLoader();
    // Decoder files ship with three and are emitted by Vite via import.meta.url.
    draco.setDecoderPath(DRACO_GLTF_CONFIG);
    this.dracoLoader = draco;

    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);

    const shadowTex = new THREE.TextureLoader().load('./models/ferrari_ao.png');

    loader.load(
      './models/ferrari.glb',
      (gltf) => {
        if (this.disposed) {
          shadowTex.dispose();
          return;
        }

        const carModel = gltf.scene.children[0] ?? gltf.scene;
        const root = new THREE.Group();
        const bodyGroup = new THREE.Group();
        root.add(bodyGroup);

        const bodyMaterial = new THREE.MeshPhysicalMaterial({
          color: this.currentVehicle.bodyColor,
          metalness: 0.72,
          roughness: 0.36,
          clearcoat: 0.78,
          clearcoatRoughness: 0.1,
        });

        const detailsMaterial = new THREE.MeshStandardMaterial({
          color: this.currentVehicle.rimColor,
          metalness: 0.78,
          roughness: 0.38,
        });

        const glassMaterial = new THREE.MeshPhysicalMaterial({
          color: this.currentVehicle.glassColor,
          metalness: 0.2,
          roughness: 0.04,
          transmission: 0.85,
          transparent: true,
        });

        const bodyMesh = carModel.getObjectByName('body') as THREE.Mesh | undefined;
        if (bodyMesh) bodyMesh.material = bodyMaterial;

        for (const name of ['rim_fl', 'rim_fr', 'rim_rl', 'rim_rr', 'trim']) {
          const part = carModel.getObjectByName(name) as THREE.Mesh | undefined;
          if (part) part.material = detailsMaterial;
        }

        const glassMesh = carModel.getObjectByName('glass') as THREE.Mesh | undefined;
        if (glassMesh) glassMesh.material = glassMaterial;

        const wheels: THREE.Object3D[] = [];
        for (const wName of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
          const w = carModel.getObjectByName(wName);
          if (w) {
            w.rotation.order = 'YXZ';
            wheels.push(w);
          }
        }

        // Authentic soft ambient-occlusion contact shadow from ferrari_ao.png
        const shadowGeo = new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4);
        const shadowMat = new THREE.MeshBasicMaterial({
          map: shadowTex,
          blending: THREE.MultiplyBlending,
          toneMapped: false,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
        });
        const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
        shadowMesh.rotation.x = -Math.PI / 2;
        shadowMesh.position.y = 0.025;
        shadowMesh.renderOrder = 2;
        carModel.add(shadowMesh);

        // Scale slightly for crisp highway presence
        carModel.scale.setScalar(1.08);
        bodyGroup.add(carModel);

        // Subtle exhaust boost flames pinned to Ferrari rear tips
        const flames: THREE.Mesh[] = [];
        const flameGeo = new THREE.ConeGeometry(0.08, 0.72, 10);
        flameGeo.rotateX(Math.PI / 2);
        flameGeo.translate(0, 0, 0.36);
        const flameMat = new THREE.MeshBasicMaterial({
          color: '#ffbe0b',
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        for (const fx of [-0.14, 0, 0.14]) {
          const flame = new THREE.Mesh(flameGeo, flameMat);
          flame.position.set(fx, 0.38, 2.38);
          flame.scale.set(0.001, 0.001, 0.001);
          bodyGroup.add(flame);
          flames.push(flame);
        }

        root.position.copy(this.fallbackCarRig.group.position);
        this.scene.add(root);

        // Hide procedural fallback once real Ferrari GLB is live
        this.fallbackCarRig.group.visible = false;

        this.ferrariRig = {
          root,
          bodyGroup,
          wheels,
          bodyMaterial,
          detailsMaterial,
          glassMaterial,
          flames,
          dispose: () => {
            this.scene.remove(root);
            bodyMaterial.dispose();
            detailsMaterial.dispose();
            glassMaterial.dispose();
            shadowGeo.dispose();
            shadowMat.dispose();
            shadowTex.dispose();
            flameGeo.dispose();
            flameMat.dispose();
            carModel.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const mesh = obj as THREE.Mesh;
                mesh.geometry?.dispose();
                if (Array.isArray(mesh.material)) {
                  mesh.material.forEach((m) => m.dispose());
                } else {
                  mesh.material?.dispose();
                }
              }
            });
          },
        };
      },
      undefined,
      () => {
        // Keep procedural sculpted GT fallback silently if GLB fails to fetch
        shadowTex.dispose();
      }
    );
  }

  private buildSky(theme: HighwayTheme): void {
    const skyGeo = new THREE.SphereGeometry(320, 28, 18);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(theme.skyZenith) },
        uMid: { value: new THREE.Color(theme.skyMid) },
        uCoral: { value: new THREE.Color(theme.skyCoral) },
        uHorizon: { value: new THREE.Color(theme.skyHorizon) },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uCoral;
        uniform vec3 uHorizon;
        varying vec3 vPos;
        void main() {
          float h = clamp(normalize(vPos).y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uCoral, smoothstep(0.0, 0.14, h));
          col = mix(col, uMid, smoothstep(0.12, 0.38, h));
          col = mix(col, uZenith, smoothstep(0.35, 0.78, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));
    this.sharedDisposables.push(skyGeo, this.skyMat);

    const starPositions = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      const theta = ((i * 73.13) % 360) * (Math.PI / 180);
      const y = 52 + ((i * 29.7) % 130);
      const r = 210 + ((i * 19.3) % 55);
      starPositions[i * 3] = Math.cos(theta) * r;
      starPositions[i * 3 + 1] = y;
      starPositions[i * 3 + 2] = Math.sin(theta) * r - 45;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starMat = new THREE.PointsMaterial({
      color: '#fff4d6',
      size: 1.15,
      transparent: true,
      opacity: theme.starOpacity,
      fog: false,
    });
    this.scene.add(new THREE.Points(starGeo, this.starMat));
    this.sharedDisposables.push(starGeo, this.starMat);

    const sunTex = createSunsetSunTexture();
    const sunGeo = new THREE.PlaneGeometry(58, 58);
    this.sunMat = new THREE.MeshBasicMaterial({
      map: sunTex,
      color: new THREE.Color(theme.sunTint),
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const sunMesh = new THREE.Mesh(sunGeo, this.sunMat);
    sunMesh.position.set(0, 27, -238);
    this.scene.add(sunMesh);
    this.sharedDisposables.push(sunTex, sunGeo, this.sunMat);
  }

  private buildGuardrailsAndRoadside(theme: HighwayTheme): void {
    const railBeamGeo = new THREE.BoxGeometry(0.16, 0.24, ROAD_LENGTH);
    const railBeamMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      roughness: 0.45,
      metalness: 0.65,
    });
    const shoulderGeo = new THREE.BoxGeometry(0.8, 0.06, ROAD_LENGTH);
    const shoulderMat = new THREE.MeshStandardMaterial({
      color: '#262936',
      roughness: 0.88,
      metalness: 0.08,
    });
    this.sharedDisposables.push(railBeamGeo, railBeamMat, shoulderGeo, shoulderMat);

    for (const side of [-1, 1]) {
      const beam = new THREE.Mesh(railBeamGeo, railBeamMat);
      beam.position.set(side * (ROAD_HALF_WIDTH + 0.38), 0.56, -ROAD_LENGTH / 2 + 28);
      this.scene.add(beam);

      const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
      shoulder.position.set(side * (ROAD_HALF_WIDTH + 0.4), 0.01, -ROAD_LENGTH / 2 + 28);
      this.scene.add(shoulder);
    }

    const postGeo = new THREE.BoxGeometry(0.12, 0.78, 0.12);
    const postMat = new THREE.MeshStandardMaterial({
      color: '#3f4357',
      roughness: 0.65,
      metalness: 0.4,
    });
    const reflectorGeo = new THREE.BoxGeometry(0.08, 0.12, 0.24);
    this.reflectorMat = new THREE.MeshStandardMaterial({
      color: theme.reflectorColor,
      emissive: theme.reflectorEmissive,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    });

    const lampPoleGeo = new THREE.CylinderGeometry(0.09, 0.12, 6.6, 8);
    const lampArmGeo = new THREE.BoxGeometry(1.5, 0.1, 0.12);
    this.lampHeadMat = new THREE.MeshStandardMaterial({
      color: '#ffe8a3',
      emissive: theme.lampEmissive,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });
    const lampHeadGeo = new THREE.BoxGeometry(0.55, 0.12, 0.26);

    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 7.4, 7);
    this.trunkMat = new THREE.MeshStandardMaterial({
      color: theme.trunkColor,
      roughness: 0.9,
      flatShading: true,
    });
    const frondGeo = new THREE.ConeGeometry(0.65, 3.1, 4);
    this.frondMat = new THREE.MeshStandardMaterial({
      color: theme.frondColor,
      roughness: 0.85,
      flatShading: true,
    });

    this.sharedDisposables.push(
      postGeo,
      postMat,
      reflectorGeo,
      this.reflectorMat,
      lampPoleGeo,
      lampArmGeo,
      lampHeadGeo,
      this.lampHeadMat,
      trunkGeo,
      this.trunkMat,
      frondGeo,
      this.frondMat
    );

    const step = 16;
    for (let z = 16; z > -224; z -= step) {
      const row = new THREE.Group();
      row.position.z = z;

      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(side * (ROAD_HALF_WIDTH + 0.44), 0.39, 0);
        row.add(post);

        const reflector = new THREE.Mesh(reflectorGeo, this.reflectorMat);
        reflector.position.set(side * (ROAD_HALF_WIDTH + 0.28), 0.58, 0);
        row.add(reflector);
      }

      const slot = Math.abs(Math.round(z / step));
      if (slot % 2 === 0) {
        for (const side of [-1, 1]) {
          const pole = new THREE.Mesh(lampPoleGeo, postMat);
          pole.position.set(side * (ROAD_HALF_WIDTH + 1.55), 3.3, 0);
          row.add(pole);

          const arm = new THREE.Mesh(lampArmGeo, postMat);
          arm.position.set(side * (ROAD_HALF_WIDTH + 0.88), 6.5, 0);
          row.add(arm);

          const head = new THREE.Mesh(lampHeadGeo, this.lampHeadMat);
          head.position.set(side * (ROAD_HALF_WIDTH + 0.28), 6.42, 0);
          row.add(head);
        }
      } else {
        for (const side of [-1, 1]) {
          const palm = new THREE.Group();
          const px = side * (ROAD_HALF_WIDTH + 4.8 + ((slot * 7 + (side > 0 ? 3 : 0)) % 3) * 0.85);
          palm.position.set(px, 0, ((slot % 3) - 1) * 2.2);

          const trunk = new THREE.Mesh(trunkGeo, this.trunkMat);
          trunk.position.y = 3.6;
          trunk.rotation.z = side * -0.09;
          palm.add(trunk);

          const crown = new THREE.Group();
          crown.position.set(side * 0.35, 7.25, 0);
          for (let f = 0; f < 6; f++) {
            const frond = new THREE.Mesh(frondGeo, this.frondMat);
            const ang = (f / 6) * Math.PI * 2 + slot * 0.4;
            frond.rotation.order = 'YXZ';
            frond.rotation.y = ang;
            frond.rotation.x = 1.15;
            frond.position.set(Math.sin(ang) * 1.15, -0.25, Math.cos(ang) * 1.15);
            crown.add(frond);
          }
          palm.add(crown);
          row.add(palm);
        }
      }

      this.scene.add(row);
      this.scrollingProps.push(row);
    }
  }

  private buildDesertMesas(theme: HighwayTheme): void {
    this.mesaMatNear = new THREE.MeshStandardMaterial({
      color: theme.mesaNearColor,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    this.mesaMatFar = new THREE.MeshStandardMaterial({
      color: theme.mesaFarColor,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    this.sharedDisposables.push(this.mesaMatNear, this.mesaMatFar);

    const countPerSide = 11;
    const zSpan = 240;

    for (let i = 0; i < countPerSide; i++) {
      for (const side of [-1, 1] as const) {
        const seed = i * 17 + (side > 0 ? 5 : 11);
        const bottomRadius = 11 + (seed % 9);
        const topRadius = bottomRadius * (0.28 + (seed % 5) * 0.09);
        const height = 10 + (seed % 16);
        const extraBuffer = 4 + (seed % 18);

        const geo = new THREE.CylinderGeometry(topRadius, bottomRadius, height, 6);
        this.sharedDisposables.push(geo);

        const mesa = new THREE.Mesh(geo, seed % 2 === 0 ? this.mesaMatNear : this.mesaMatFar);
        const x = computeSceneryCenterX(side, bottomRadius, extraBuffer);
        const z = 12 - (i / countPerSide) * zSpan - (side > 0 ? 10 : 0);

        mesa.position.set(x, height / 2 - 0.1, z);
        mesa.rotation.y = (seed % 7) * 0.45;
        this.scene.add(mesa);
        this.scrollingMesas.push(mesa);
      }
    }
  }

  public setVehicle(vehicle: VehicleSpec): void {
    if (this.disposed) return;
    this.currentVehicle = vehicle;

    if (this.ferrariRig) {
      this.ferrariRig.bodyMaterial.color.set(vehicle.bodyColor);
      this.ferrariRig.detailsMaterial.color.set(vehicle.rimColor);
      this.ferrariRig.glassMaterial.color.set(vehicle.glassColor);
    }

    const prevPos = this.fallbackCarRig.group.position.clone();
    const prevVis = this.fallbackCarRig.group.visible;
    this.scene.remove(this.fallbackCarRig.group);
    this.fallbackCarRig.dispose();

    this.fallbackCarRig = buildSculptedGTCar(vehicle);
    this.fallbackCarRig.group.position.copy(prevPos);
    this.fallbackCarRig.group.visible = prevVis;
    this.scene.add(this.fallbackCarRig.group);
  }

  public setTheme(theme: HighwayTheme): void {
    if (this.disposed) return;

    (this.scene.background as THREE.Color).set(theme.sceneBg);
    this.fog.color.set(theme.fogColor);
    this.fog.density = theme.fogDensity;

    this.skyMat.uniforms.uZenith.value.set(theme.skyZenith);
    this.skyMat.uniforms.uMid.value.set(theme.skyMid);
    this.skyMat.uniforms.uCoral.value.set(theme.skyCoral);
    this.skyMat.uniforms.uHorizon.value.set(theme.skyHorizon);

    this.starMat.opacity = theme.starOpacity;
    this.sunMat.color.set(theme.sunTint);

    this.groundMat.color.set(theme.groundColor);
    this.mesaMatNear.color.set(theme.mesaNearColor);
    this.mesaMatFar.color.set(theme.mesaFarColor);
    this.trunkMat.color.set(theme.trunkColor);
    this.frondMat.color.set(theme.frondColor);

    this.reflectorMat.color.set(theme.reflectorColor);
    this.reflectorMat.emissive.set(theme.reflectorEmissive);
    this.lampHeadMat.emissive.set(theme.lampEmissive);

    this.hemiLight.color.set(theme.hemiSky);
    this.hemiLight.groundColor.set(theme.hemiGround);
    this.hemiLight.intensity = theme.hemiIntensity;

    this.keyLight.color.set(theme.keyLightColor);
    this.keyLight.intensity = theme.keyLightIntensity * 0.75;

    this.rimLight.color.set(theme.rimLightColor);
    this.rimLight.intensity = theme.rimLightIntensity;

    if (this.bloomPass) {
      this.bloomPass.strength = theme.bloomStrength * 0.6;
    }

    const oldTex2 = this.roadTex2;
    const oldTex3 = this.roadTex3;
    this.roadTex2 = createHighwayAsphaltTexture(2, theme);
    this.roadTex3 = createHighwayAsphaltTexture(3, theme);
    this.roadMaterial.map = this.activeLaneTexCount === 2 ? this.roadTex2 : this.roadTex3;
    this.roadMaterial.needsUpdate = true;
    oldTex2.dispose();
    oldTex3.dispose();
  }

  /**
   * Camera presets. Every preset stays freely drag-rotatable (OrbitControls):
   * - 'showcase': lobby front-3/4 turntable angle
   * - 'chase':    straight behind the car so gantry plates read clearly down the road
   * - 'orbit':    elevated rear-3/4 driving angle
   * Offsets and FOV scale with getViewFit() so narrow portrait screens still see every lane.
   */
  public setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
    const cx = this.prevCarX;
    const { fov, distanceScale } = this.getViewFit();

    let target: THREE.Vector3;
    let offset: THREE.Vector3;
    if (preset === 'showcase') {
      // On narrow portrait screens, aim lower so the Ferrari sits in the open upper sky above the bottom sheet.
      const portraitLift = this.camera.aspect < 0.9 ? -2.2 : 0;
      target = new THREE.Vector3(cx, 0.72 + portraitLift, 0);
      offset = new THREE.Vector3(4.8, 1.65 - portraitLift * 0.25, -5.6);
    } else if (preset === 'orbit') {
      target = new THREE.Vector3(cx, 0.85, -3.5);
      offset = new THREE.Vector3(4.8, 2.75, 7.6);
    } else {
      // Elevated downward-pitched chase view keeps oncoming 3D gantry billboards below top HUD
      target = new THREE.Vector3(cx, 0.9, -4.5);
      offset = new THREE.Vector3(0, 2.65, 13.0);
    }

    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(offset, distanceScale);
    this.controls.maxDistance = 17.5 * distanceScale;
    this.baseFov = fov;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** 0 on landscape screens, ramps to 1 at ~0.45 aspect (tall phones): wider FOV + farther camera. */
  private getViewFit(): { fov: number; distanceScale: number } {
    const t = clamp((1.25 - this.camera.aspect) / 0.8, 0, 1);
    return { fov: 48 + t * 22, distanceScale: 1 + t };
  }

  public triggerFeedback(isCorrect: boolean, carX: number): void {
    if (this.disposed) return;
    if (!isCorrect) {
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.6);
      this.wobble = 1;
    }

    const palette = isCorrect ? ['#10b981', '#facc15', '#ffffff'] : ['#f43f5e', '#f97316'];
    const count = isCorrect ? 20 : 12;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.sparkTexture,
        color: palette[i % palette.length],
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.set(carX + (Math.random() - 0.5) * 2.1, 1.0 + Math.random() * 1.1, -1.2);
      const size = isCorrect ? 0.5 + Math.random() * 0.5 : 0.4 + Math.random() * 0.35;
      sprite.scale.set(size, size, 1);
      this.scene.add(sprite);

      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 7.5;
      this.burstParticles.push({
        sprite,
        vx: Math.cos(angle) * speed,
        vy: 3.5 + Math.random() * 5.5,
        vz: -4 + Math.random() * 6,
        life: 0,
        maxLife: 0.45 + Math.random() * 0.35,
      });
    }
  }

  private buildGateVisual(gate: ActiveGateWave): GateVisual {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    const frameMaterial = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.42,
      metalness: 0.72,
      emissive: '#000000',
      emissiveIntensity: 0,
    });
    const pillarHeight = GATE_BEAM_Y + 0.2;
    const pillarGeo = new THREE.BoxGeometry(0.45, pillarHeight, 0.45);
    const beamGeo = new THREE.BoxGeometry(ROAD_WIDTH + 1.9, 0.42, 0.5);
    disposables.push(frameMaterial, pillarGeo, beamGeo);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, frameMaterial);
      pillar.position.set(side * (ROAD_HALF_WIDTH + 0.72), pillarHeight / 2, 0);
      group.add(pillar);
    }

    const crossBeam = new THREE.Mesh(beamGeo, frameMaterial);
    crossBeam.position.set(0, GATE_BEAM_Y, 0);
    group.add(crossBeam);

    const signWidth = gate.laneCount === 2 ? 4.65 : 3.45;
    // Plates hang below their pivot, so rotating the pivot swings them like a struck sign.
    const signGeo = new THREE.PlaneGeometry(signWidth, GATE_SIGN_HEIGHT);
    signGeo.translate(0, -GATE_SIGN_DROP - GATE_SIGN_HEIGHT / 2, 0);
    const hangerGeo = new THREE.BoxGeometry(0.08, GATE_SIGN_DROP, 0.08);
    hangerGeo.translate(0, -GATE_SIGN_DROP / 2, 0);
    const carpetGeo = new THREE.PlaneGeometry(gate.laneCount === 2 ? 4.7 : 3.45, 11.5);
    disposables.push(signGeo, hangerGeo, carpetGeo);

    const signPivots: THREE.Group[] = [];
    const laneCarpetMats: THREE.MeshBasicMaterial[] = [];

    gate.laneXs.forEach((lx, idx) => {
      const accent = LANE_COLORS[idx % LANE_COLORS.length];
      const optionText = gate.question.options[idx] ?? '';
      const signTex = createLaneSignTexture(idx + 1, optionText, accent);
      const signMat = new THREE.MeshBasicMaterial({
        map: signTex,
        side: THREE.DoubleSide,
        fog: false,
        toneMapped: false,
      });
      disposables.push(signTex, signMat);

      const pivot = new THREE.Group();
      pivot.position.set(lx, GATE_PIVOT_Y, 0.28);
      pivot.add(new THREE.Mesh(signGeo, signMat));
      for (const hx of [-signWidth * 0.34, signWidth * 0.34]) {
        const hanger = new THREE.Mesh(hangerGeo, frameMaterial);
        hanger.position.x = hx;
        pivot.add(hanger);
      }
      group.add(pivot);
      signPivots.push(pivot);

      const carpetMat = new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      });
      disposables.push(carpetMat);

      const carpet = new THREE.Mesh(carpetGeo, carpetMat);
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(lx, 0.04, 1.4);
      group.add(carpet);
      laneCarpetMats.push(carpetMat);
    });

    group.position.z = gate.z;
    this.scene.add(group);

    return {
      waveId: gate.waveId,
      group,
      signPivots,
      laneCarpetMats,
      frameMaterial,
      resolvedAtMs: null,
      dispose: () => {
        this.scene.remove(group);
        disposables.forEach((d) => d.dispose());
      },
    };
  }

  private syncGateVisual(state: RenderFrameState): void {
    const gate = state.activeGate;

    if (!gate) {
      this.gateVisual?.dispose();
      this.gateVisual = null;
      return;
    }

    if (!this.gateVisual || this.gateVisual.waveId !== gate.waveId) {
      this.gateVisual?.dispose();
      this.gateVisual = this.buildGateVisual(gate);
    }

    const visual = this.gateVisual;
    visual.group.position.z = gate.z;

    if (!gate.resolved) {
      visual.laneCarpetMats.forEach((mat, idx) => {
        mat.opacity = idx === state.currentLane ? 0.32 : 0.08;
      });
      return;
    }

    const now = performance.now();
    if (visual.resolvedAtMs === null) {
      visual.resolvedAtMs = now;
      visual.laneCarpetMats.forEach((mat, idx) => {
        if (idx === gate.question.correctIndex) {
          mat.color.set('#10b981');
          mat.opacity = 0.55;
        } else if (idx === gate.chosenLane) {
          mat.color.set('#f43f5e');
          mat.opacity = 0.5;
        } else {
          mat.opacity = 0.04;
        }
      });
      visual.frameMaterial.emissive.set(gate.wasCorrect ? '#10b981' : '#f43f5e');
    }

    const t = (now - visual.resolvedAtMs) / 1000;
    visual.frameMaterial.emissiveIntensity = Math.max(0, 1 - t * 1.6) * 0.9;

    visual.signPivots.forEach((pivot, idx) => {
      if (idx === gate.chosenLane && !gate.wasCorrect) {
        // Struck plate swings forward on its hinge, then settles with a small wobble.
        const swing = easeOutCubic(Math.min(1, t / 0.35)) * 1.15;
        pivot.rotation.x = swing + Math.sin(t * 9) * Math.max(0, 0.25 - t * 0.2);
      } else if (idx === gate.question.correctIndex) {
        pivot.scale.setScalar(1 + Math.sin(Math.min(1, t / 0.4) * Math.PI) * 0.12);
      }
    });
  }

  public render(state: RenderFrameState, rawDt: number): void {
    if (this.disposed) return;
    const dt = clamp(rawDt, 0, 0.1);

    if (state.laneCount !== this.activeLaneTexCount) {
      this.activeLaneTexCount = state.laneCount;
      this.roadMaterial.map = state.laneCount === 2 ? this.roadTex2 : this.roadTex3;
      this.roadMaterial.needsUpdate = true;
    }

    const worldSpeedUnits = state.isPaused ? 0 : state.speedKmh / 5.2;
    const dz = worldSpeedUnits * dt;

    if (this.roadMaterial.map) {
      this.roadMaterial.map.offset.y = (state.distanceTraveled * ROAD_TILE_STEP) % 1;
    }

    for (const prop of this.scrollingProps) {
      prop.position.z += dz;
      if (prop.position.z > 20) {
        prop.position.z -= 240;
      }
    }

    for (const mesa of this.scrollingMesas) {
      mesa.position.z += dz * 0.72;
      if (mesa.position.z > 28) {
        mesa.position.z -= 240;
      }
    }

    // Car chassis, wheels, wrong-gate wobble, and exhaust boost flames
    this.wheelAngle -= (worldSpeedUnits * dt) / 0.36;
    const frontSteer = clamp(state.carRoll * 1.35, -0.32, 0.32);
    const boostIntensity = Math.max(state.turboSurge, state.isSpeedingUp ? 0.92 : 0);
    const flicker = 0.85 + Math.sin(performance.now() * 0.045) * 0.15;
    const bounceY = Math.sin(state.distanceTraveled * 0.55) * 0.01;
    this.wobble = Math.max(0, this.wobble - dt * 1.8);
    const wobbleYaw = Math.sin(performance.now() * 0.03) * 0.09 * this.wobble;

    if (this.ferrariRig) {
      this.ferrariRig.root.position.x = state.carX;
      this.ferrariRig.bodyGroup.rotation.z = state.carRoll * 0.75;
      this.ferrariRig.bodyGroup.rotation.y = state.carRoll * 0.38 + wobbleYaw;
      this.ferrariRig.bodyGroup.position.y = bounceY;

      this.ferrariRig.wheels.forEach((wheel, idx) => {
        wheel.rotation.x = this.wheelAngle;
        if (idx < 2) wheel.rotation.y = frontSteer;
      });

      this.ferrariRig.flames.forEach((flame) => {
        if (boostIntensity > 0.05) {
          const girth = 0.7 + boostIntensity * 0.45;
          flame.scale.set(girth, girth, boostIntensity * 1.55 * flicker);
        } else {
          flame.scale.set(0.001, 0.001, 0.001);
        }
      });
    } else {
      this.fallbackCarRig.group.position.x = state.carX;
      this.fallbackCarRig.bodyGroup.rotation.z = state.carRoll;
      this.fallbackCarRig.bodyGroup.rotation.y = state.carRoll * 0.42 + wobbleYaw;
      this.fallbackCarRig.bodyGroup.position.y = bounceY;
      this.fallbackCarRig.wheels.forEach((wheel, idx) => {
        wheel.rotation.x = this.wheelAngle;
        if (idx < 2) wheel.rotation.y = frontSteer;
      });
    }

    this.syncGateVisual(state);

    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        this.burstParticles.splice(i, 1);
        continue;
      }
      p.vy -= 14 * dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y = Math.max(0.15, p.sprite.position.y + p.vy * dt);
      p.sprite.position.z += p.vz * dt;
      p.sprite.material.opacity = 1 - p.life / p.maxLife;
    }

    // The orbit rig follows the car laterally, so a user-chosen drag angle never drifts out of frame.
    const deltaCarX = state.carX - this.prevCarX;
    this.prevCarX = state.carX;
    this.controls.target.x += deltaCarX;
    this.camera.position.x += deltaCarX;
    this.controls.update();

    const targetFov = this.baseFov + boostIntensity * 8.0;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, targetFov, 8, dt);
      this.camera.updateProjectionMatrix();
    }

    // Trauma shake is applied for this frame only and removed after drawing, so it never
    // accumulates into camera drift.
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    const shakeAmt = this.shakeTrauma * this.shakeTrauma * 0.28;
    const shakeX = (Math.random() - 0.5) * shakeAmt;
    const shakeY = (Math.random() - 0.5) * shakeAmt;
    this.camera.position.x += shakeX;
    this.camera.position.y += shakeY;

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.camera.position.x -= shakeX;
    this.camera.position.y -= shakeY;
  }

  public resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(width, 320);
    const h = Math.max(height, 240);
    this.camera.aspect = w / h;
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.bloomPass?.resolution.set(w, h);
    // Re-frame for the new aspect (e.g. phone rotation): portrait needs a wider, farther camera.
    this.setCameraPreset(this.cameraPreset);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.controls.dispose();
    this.gateVisual?.dispose();
    this.gateVisual = null;

    this.ferrariRig?.dispose();
    this.ferrariRig = null;
    this.fallbackCarRig.dispose();
    this.dracoLoader?.dispose();
    this.dracoLoader = null;

    for (const p of this.burstParticles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.burstParticles = [];

    this.roadTex2.dispose();
    this.roadTex3.dispose();
    this.envRenderTarget?.dispose();

    this.sharedDisposables.forEach((d) => d.dispose());
    this.sharedDisposables = [];

    if (this.composer) {
      this.composer.passes.forEach((pass) => {
        if ('dispose' in pass && typeof pass.dispose === 'function') {
          pass.dispose();
        }
      });
      this.composer.dispose();
      this.composer = null;
    }

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
