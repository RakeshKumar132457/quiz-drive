import * as THREE from 'three';
import { VehicleSpec } from '../vehicles';
import { createCarShadowTexture } from './textures';

export interface CarRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  exteriorCabinGroup: THREE.Group;
  cockpitGroup: THREE.Group;
  steeringWheel: THREE.Group;
  dashGlowMaterial: THREE.MeshStandardMaterial;
  wheels: THREE.Object3D[];
  flames: THREE.Mesh[];
  tailLightMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Builds a sleek, aerodynamic, curved GT sports coupe using smooth ExtrudeGeometry
 * silhouettes, sculpted wide rear fenders, beveled fastback glass canopy, recessed
 * LED taillight bar, 5-spoke alloy wheels ('YXZ' Euler order), grounded shadow,
 * AND a driver cockpit interior (dash cowl + animated 3D GT steering wheel) for Front View.
 */
export function buildSculptedGTCar(spec: VehicleSpec): CarRig {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  const exteriorCabinGroup = new THREE.Group();
  const cockpitGroup = new THREE.Group();
  cockpitGroup.visible = false;

  group.add(bodyGroup);
  bodyGroup.add(exteriorCabinGroup);
  bodyGroup.add(cockpitGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Glossy metallic automotive clearcoat paint
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.bodyColor,
      metalness: 0.55,
      roughness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.14,
    })
  );

  const stripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.stripeColor,
      metalness: 0.35,
      roughness: 0.3,
    })
  );

  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#171923',
      metalness: 0.45,
      roughness: 0.58,
    })
  );

  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.rimColor,
      metalness: 0.92,
      roughness: 0.18,
    })
  );

  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.glassColor,
      metalness: 0.85,
      roughness: 0.08,
      clearcoat: 1.0,
    })
  );

  const tailLightMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ff2b4a',
      emissive: '#ff1e42',
      emissiveIntensity: 1.35,
      roughness: 0.2,
    })
  );

  const headLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff6d6',
      emissive: '#ffe9a8',
      emissiveIntensity: 1.15,
      roughness: 0.15,
    })
  );

  const dashGlowMaterial = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      emissive: spec.accentColor,
      emissiveIntensity: 1.05,
      roughness: 0.25,
    })
  );

  // 1. Sculpted Main GT Body Silhouette (side profile extruded along X width)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.15, 0.36);
  bodyShape.lineTo(2.15, 0.34);
  bodyShape.quadraticCurveTo(2.3, 0.44, 2.22, 0.64);
  bodyShape.quadraticCurveTo(1.65, 0.82, 0.88, 0.86);
  bodyShape.quadraticCurveTo(0.25, 0.94, -0.55, 0.95);
  bodyShape.quadraticCurveTo(-1.5, 0.98, -2.14, 0.9);
  bodyShape.lineTo(-2.22, 0.56);
  bodyShape.quadraticCurveTo(-2.22, 0.38, -2.15, 0.36);

  const mainBodyGeo = trackGeo(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.1,
      bevelSegments: 4,
      curveSegments: 14,
    })
  );
  mainBodyGeo.translate(0, 0, -0.83);
  mainBodyGeo.rotateY(Math.PI / 2); // Front (+X) faces -Z
  const mainBody = new THREE.Mesh(mainBodyGeo, paintMat);
  bodyGroup.add(mainBody);

  // 2. Sculpted Fastback Cabin Greenhouse (hidden in Front/Cockpit view so windshield never clips)
  const cabinShape = new THREE.Shape();
  cabinShape.moveTo(-1.42, 0.88);
  cabinShape.lineTo(0.84, 0.84);
  cabinShape.quadraticCurveTo(0.32, 1.32, -0.18, 1.32);
  cabinShape.quadraticCurveTo(-0.85, 1.3, -1.42, 0.88);

  const cabinGeo = trackGeo(
    new THREE.ExtrudeGeometry(cabinShape, {
      depth: 1.24,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 4,
      curveSegments: 14,
    })
  );
  cabinGeo.translate(0, 0, -0.62);
  cabinGeo.rotateY(Math.PI / 2);
  exteriorCabinGroup.add(new THREE.Mesh(cabinGeo, glassMat));

  const roof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.16, 0.07, 1.05)), paintMat);
  roof.position.set(0, 1.32, 0.25);
  exteriorCabinGroup.add(roof);

  // Twin Racing Stripes along hood (visible in Front & Chase!) & roof (Chase only)
  for (const sx of [-0.14, 0.14]) {
    const hoodStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.025, 1.25)),
      stripeMat
    );
    hoodStripe.position.set(sx, 0.94, -1.35);
    hoodStripe.rotation.x = 0.1;
    bodyGroup.add(hoodStripe);

    const roofStripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.11, 0.022, 1.04)),
      stripeMat
    );
    roofStripe.position.set(sx, 1.36, 0.25);
    exteriorCabinGroup.add(roofStripe);
  }

  // 3. Sculpted Wide Rear Haunches, Side Skirts & Mirrors
  const haunchShape = new THREE.Shape();
  haunchShape.moveTo(-1.05, 0.36);
  haunchShape.lineTo(1.15, 0.36);
  haunchShape.quadraticCurveTo(0.85, 0.86, 0.15, 0.92);
  haunchShape.quadraticCurveTo(-0.68, 0.94, -1.05, 0.68);
  haunchShape.closePath();

  const haunchGeo = trackGeo(
    new THREE.ExtrudeGeometry(haunchShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 3,
      curveSegments: 10,
    })
  );
  haunchGeo.translate(0, 0, -0.12);
  haunchGeo.rotateY(Math.PI / 2);

  for (const side of [-1, 1]) {
    const fender = new THREE.Mesh(haunchGeo, paintMat);
    fender.position.set(side * 0.9, 0.02, 1.05);
    bodyGroup.add(fender);

    const skirt = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.18, 0.14, 2.35)),
      carbonMat
    );
    skirt.position.set(side * 0.96, 0.34, 0.02);
    bodyGroup.add(skirt);

    const mirror = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.11, 0.16)),
      paintMat
    );
    mirror.position.set(side * 0.98, 0.98, -0.58);
    bodyGroup.add(mirror);
  }

  // 4. Driver Cockpit Interior (Dash Cowl, Glowing RPM Bar, A-Pillars & Turning 3D Steering Wheel)
  const dashCowl = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.48, 0.16, 0.36)),
    carbonMat
  );
  dashCowl.position.set(0, 0.99, -0.84);
  dashCowl.rotation.x = 0.14;
  cockpitGroup.add(dashCowl);

  const dashPod = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.58, 0.12, 0.22)),
    carbonMat
  );
  dashPod.position.set(0, 1.11, -0.84);
  cockpitGroup.add(dashPod);

  const rpmBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.028, 0.03)),
    dashGlowMaterial
  );
  rpmBar.position.set(0, 1.14, -0.73);
  cockpitGroup.add(rpmBar);

  // Subtle outer A-pillars framing the windshield sides cleanly without blocking view
  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.055, 0.72, 0.07));
  for (const side of [-1, 1]) {
    const aPillar = new THREE.Mesh(pillarGeo, carbonMat);
    aPillar.position.set(side * 0.76, 1.32, -0.72);
    aPillar.rotation.x = -0.58;
    aPillar.rotation.z = side * 0.14;
    cockpitGroup.add(aPillar);
  }

  // Animated 3D GT Steering Wheel
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 1.05, -0.68);
  steeringWheel.rotation.x = -0.24;

  const wheelRim = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.175, 0.021, 10, 28)),
    carbonMat
  );
  steeringWheel.add(wheelRim);

  // 12-o'clock motorsport center stripe on steering rim
  const topMarker = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.034, 0.044, 0.046)),
    dashGlowMaterial
  );
  topMarker.position.set(0, 0.175, 0);
  steeringWheel.add(topMarker);

  // Metallic center hub & 3 spokes
  const hub = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.035, 16)),
    carbonMat
  );
  hub.rotation.x = Math.PI / 2;
  steeringWheel.add(hub);

  const crossSpoke = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.32, 0.028, 0.02)),
    chromeMat
  );
  steeringWheel.add(crossSpoke);

  const lowerSpoke = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.032, 0.16, 0.02)),
    chromeMat
  );
  lowerSpoke.position.set(0, -0.08, 0);
  steeringWheel.add(lowerSpoke);

  cockpitGroup.add(steeringWheel);

  // 5. Rear Fascia, Recessed LED Tail-Light Bar, Diffuser & Sleek GT Wing
  const rearRecess = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.76, 0.34, 0.09)),
    carbonMat
  );
  rearRecess.position.set(0, 0.72, 2.25);
  bodyGroup.add(rearRecess);

  const tailBar = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.66, 0.09, 0.07)),
    tailLightMaterial
  );
  tailBar.position.set(0, 0.78, 2.28);
  bodyGroup.add(tailBar);

  for (const side of [-1, 1]) {
    const tailPod = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 0.16, 0.08)),
      tailLightMaterial
    );
    tailPod.position.set(side * 0.62, 0.78, 2.29);
    bodyGroup.add(tailPod);
  }

  const diffuserBase = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.68, 0.22, 0.18)),
    carbonMat
  );
  diffuserBase.position.set(0, 0.37, 2.21);
  bodyGroup.add(diffuserBase);

  for (const fx of [-0.52, -0.18, 0.18, 0.52]) {
    const fin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.18, 0.2)),
      carbonMat
    );
    fin.position.set(fx, 0.34, 2.25);
    bodyGroup.add(fin);
  }

  const wingBlade = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.88, 0.06, 0.34)),
    carbonMat
  );
  wingBlade.position.set(0, 1.15, 2.02);
  wingBlade.rotation.x = 0.08;
  bodyGroup.add(wingBlade);

  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.06, 0.24, 0.2)),
      carbonMat
    );
    strut.position.set(side * 0.58, 1.03, 1.98);
    bodyGroup.add(strut);

    const endplate = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.05, 0.18, 0.38)),
      paintMat
    );
    endplate.position.set(side * 0.95, 1.14, 2.02);
    bodyGroup.add(endplate);
  }

  for (const side of [-1, 1]) {
    const headLamp = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.42, 0.1, 0.12)),
      headLightMat
    );
    headLamp.position.set(side * 0.64, 0.68, -2.23);
    headLamp.rotation.y = side * 0.14;
    bodyGroup.add(headLamp);
  }

  // Twin chrome exhaust pipes + tailpipe-pinned surge flames
  const flames: THREE.Mesh[] = [];
  const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 14));
  pipeGeo.rotateX(Math.PI / 2);

  const flameGeo = trackGeo(new THREE.ConeGeometry(0.095, 0.72, 10));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.36);

  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#ffbe0b',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );

  for (const ex of [-0.42, 0.42]) {
    const pipe = new THREE.Mesh(pipeGeo, chromeMat);
    pipe.position.set(ex, 0.37, 2.28);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, 0.37, 2.36);
    flame.scale.set(0.001, 0.001, 0.001);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // 6. Four Metallic 5-Spoke Alloy Wheels ('YXZ' Euler order)
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#15171e',
      metalness: 0.12,
      roughness: 0.86,
    })
  );
  const accentRingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      emissive: spec.accentColor,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    })
  );

  const tireGeo = trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.32, 24));
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.33, 18));
  rimGeo.rotateZ(Math.PI / 2);
  const rimLipGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.022, 8, 20));
  rimLipGeo.rotateY(Math.PI / 2);

  const wheelPositions: Array<[number, number, number]> = [
    [-0.98, 0.38, -1.32],
    [0.98, 0.38, -1.32],
    [-1.02, 0.38, 1.32],
    [1.02, 0.38, 1.32],
  ];

  const wheels: THREE.Object3D[] = [];
  for (const [wx, wy, wz] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.rotation.order = 'YXZ';
    pivot.position.set(wx, wy, wz);

    pivot.add(new THREE.Mesh(tireGeo, tireMat));
    pivot.add(new THREE.Mesh(rimGeo, chromeMat));

    const lip = new THREE.Mesh(rimLipGeo, accentRingMat);
    lip.position.x = wx < 0 ? -0.165 : 0.165;
    pivot.add(lip);

    group.add(pivot);
    wheels.push(pivot);
  }

  // 7. Grounded Contact Shadow
  const shadowTex = createCarShadowTexture();
  textures.push(shadowTex);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    })
  );
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.85, 5.2)),
    shadowMat
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.03, 0.05);
  group.add(shadowPlane);

  return {
    group,
    bodyGroup,
    exteriorCabinGroup,
    cockpitGroup,
    steeringWheel,
    dashGlowMaterial,
    wheels,
    flames,
    tailLightMaterial,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
