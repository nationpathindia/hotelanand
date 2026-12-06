import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Compass, Layers, MapPin, Plane, Sparkles } from 'lucide-react';
import type { LanguageCode } from '../types/hospitality';

export type LandmarkKey = 'overview' | 'hotel' | 'temple' | 'airport' | 'tilganga';

interface LandmarkSpec {
  id: LandmarkKey;
  title: Record<LanguageCode, string>;
  subtitle: Record<LanguageCode, string>;
  distanceLabel: Record<LanguageCode, string>;
  cameraPos: [number, number, number];
  targetPos: [number, number, number];
}

const LANDMARKS: LandmarkSpec[] = [
  {
    id: 'overview',
    title: {
      en: 'Tilganga–Pashupati Campus',
      ne: 'तिलगङ्गा–पशुपति क्षेत्र',
      hi: 'तिलगंगा–पशुपति परिसर',
    },
    subtitle: {
      en: 'Sacred temple, pure-veg sanctuary & airport corridor',
      ne: 'मन्दिर, शुद्ध शाकाहारी होटल र विमानस्थल करिडोर',
      hi: 'मंदिर, शुद्ध शाकाहारी होटल एवं एयरपोर्ट कॉरिडोर',
    },
    distanceLabel: { en: 'Full 3D Overview', ne: '३डी समग्र दृश्य', hi: '3D संपूर्ण दृश्य' },
    cameraPos: [26, 17, 28],
    targetPos: [0, 1.5, 0],
  },
  {
    id: 'hotel',
    title: {
      en: 'Hotel Ananda Pashupati',
      ne: 'होटल आनन्द पशुपति',
      hi: 'होटल आनंद पशुपति',
    },
    subtitle: {
      en: '100% Pure Vegetarian Sanctuary · Tilganga-08',
      ne: '१००% शुद्ध शाकाहारी होटल · तिलगङ्गा-०८',
      hi: '100% शुद्ध शाकाहारी होटल · तिलगंगा-08',
    },
    distanceLabel: { en: 'Your Sanctuary', ne: 'तपाईंको बसाइ', hi: 'आपका निवास' },
    cameraPos: [9.5, 6.2, 11],
    targetPos: [0, 2.2, 0],
  },
  {
    id: 'temple',
    title: {
      en: 'Pashupatinath Temple',
      ne: 'पशुपतिनाथ मन्दिर',
      hi: 'पशुपतिनाथ मंदिर',
    },
    subtitle: {
      en: 'UNESCO Sacred Pagoda & Bagmati Evening Aarati',
      ne: 'युनेस्को विश्व सम्पदा र बागमती आरती',
      hi: 'यूनेस्को विश्व धरोहर एवं बागमती आरती',
    },
    distanceLabel: { en: '~450m Walk (6 min)', ne: '~४५० मि. पैदल', hi: '~450 मी. पैदल' },
    cameraPos: [-5.5, 7.5, -4],
    targetPos: [-13, 2.4, -10],
  },
  {
    id: 'airport',
    title: {
      en: 'Tribhuvan Int’l Airport (KTM)',
      ne: 'त्रिभुवन अन्तर्राष्ट्रिय विमानस्थल',
      hi: 'त्रिभुवन अंतर्राष्ट्रीय एयरपोर्ट',
    },
    subtitle: {
      en: 'Quick 5-min transfer via Ring Road',
      ne: 'चक्रपथ हुँदै ५ मिनेटको दूरी',
      hi: 'रिंग रोड से मात्र 5 मिनट की दूरी',
    },
    distanceLabel: { en: '~1.0 km Drive (5 min)', ne: '~१ कि.मि. (५ मिनेट)', hi: '~1.0 कि.मी. (5 मिनट)' },
    cameraPos: [22, 9.5, 6],
    targetPos: [14, 1.8, -8],
  },
  {
    id: 'tilganga',
    title: {
      en: 'Tilganga Eye Hospital',
      ne: 'तिलगङ्गा आँखा अस्पताल',
      hi: 'तिलगंगा नेत्र अस्पताल',
    },
    subtitle: {
      en: 'Immediate neighbour on Tilganga Ring Road',
      ne: 'होटलको ठीक छेउमा अवस्थित',
      hi: 'होटल के ठीक समीप स्थित',
    },
    distanceLabel: { en: '~100m Walk (1 min)', ne: '~१०० मि. (१ मिनेट)', hi: '~100 मी. (1 मिनट)' },
    cameraPos: [4.5, 5.5, 16.5],
    targetPos: [-5.5, 1.4, 9],
  },
];

// Pre-allocated math helpers at module scope (zero GC inside animation frames)
const _targetVec = new THREE.Vector3();
const _camVec = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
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

function hasAnyWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function makePlazaTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#E8E4D8';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = 'rgba(130, 124, 106, 0.18)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function makeFacadeWindowTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#F7F3E8';
  ctx.fillRect(0, 0, 256, 256);
  const cols = 4;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = 14 + col * 60;
      const y = 14 + r * 60;
      ctx.fillStyle = '#2B4C65';
      ctx.fillRect(x, y, 40, 36);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(x + 3, y + 3, 14, 30);
      ctx.strokeStyle = '#C9BFA8';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 40, 36);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function makeRunwayTexture(renderer: THREE.WebGLRenderer): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#33393D';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#F5F5F0';
  for (let x = 24; x < 490; x += 56) {
    ctx.fillRect(x, 60, 32, 8);
  }
  ctx.fillRect(10, 12, 492, 4);
  ctx.fillRect(10, 112, 492, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

interface LocationCampus3DProps {
  lang: LanguageCode;
  pashupatiMeters?: number;
  airportKm?: number;
}

export const LocationCampus3D: React.FC<LocationCampus3DProps> = ({
  lang,
  pashupatiMeters = 450,
  airportKm = 1,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedLandmark, setSelectedLandmark] = useState<LandmarkKey>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglReady, setWebglReady] = useState<boolean>(() =>
    typeof document !== 'undefined' ? hasAnyWebGl() : false
  );

  const selectLandmarkRef = useRef<(key: LandmarkKey) => void>(() => {});
  const onSelectFromRayRef = useRef<(key: LandmarkKey) => void>((key) => setSelectedLandmark(key));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    if (!hasAnyWebGl()) {
      setWebglReady(false);
      return;
    }

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(320, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeaf1e8);
    scene.fog = new THREE.FogExp2(0xeaf1e8, 0.011);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 180);
    camera.position.set(26, 17, 28);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 6;
    controls.maxDistance = 54;
    controls.target.set(0, 1.5, 0);

    // 3-Point Warm Sun + Cool Sky Hemisphere Lighting
    const hemi = new THREE.HemisphereLight(0xd9ecff, 0x7c745c, 0.85);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 1.9);
    sun.position.set(18, 28, 16);
    sun.castShadow = !isSoftwareGl;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 80;
    sun.shadow.camera.left = -28;
    sun.shadow.camera.right = 28;
    sun.shadow.camera.top = 28;
    sun.shadow.camera.bottom = -28;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0xbbe0ff, 0.45);
    rim.position.set(-16, 12, -18);
    scene.add(rim);

    // Shared procedural textures & cleanup tracking
    const disposables: { dispose: () => void }[] = [envTarget];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const plazaTex = track(makePlazaTexture(renderer));
    const windowTex = track(makeFacadeWindowTexture(renderer));
    const runwayTex = track(makeRunwayTexture(renderer));

    // 1. Extended Kathmandu Valley Ground & River Corridor
    const groundGeo = track(new THREE.CircleGeometry(72, 64));
    const groundMat = track(
      new THREE.MeshStandardMaterial({
        map: plazaTex,
        color: 0xe6e4d8,
        roughness: 0.92,
        metalness: 0.0,
      })
    );
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Subtle Bagmati River Curve on West/North flank
    const riverCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-34, 0.04, 14),
      new THREE.Vector3(-22, 0.04, 2),
      new THREE.Vector3(-19, 0.04, -10),
      new THREE.Vector3(-26, 0.04, -24),
    ]);
    const riverGeo = track(new THREE.TubeGeometry(riverCurve, 40, 1.35, 8, false));
    riverGeo.scale(1, 0.06, 1);
    const riverMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x2f7ea1,
        roughness: 0.16,
        metalness: 0.35,
      })
    );
    const river = new THREE.Mesh(riverGeo, riverMat);
    scene.add(river);

    // Tilganga Ring Road & Sacred Walking Corridor
    const roadMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x4b5258,
        roughness: 0.85,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const mainRoadGeo = track(new THREE.BoxGeometry(36, 0.08, 2.2));
    const mainRoad = new THREE.Mesh(mainRoadGeo, roadMat);
    mainRoad.position.set(2, 0.04, 4.5);
    mainRoad.rotation.y = 0.14;
    mainRoad.receiveShadow = true;
    scene.add(mainRoad);

    // Highlighted Walking Path: Hotel -> Pashupatinath Temple
    const walkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.08, 2.4),
      new THREE.Vector3(-4, 0.08, -1.5),
      new THREE.Vector3(-8.5, 0.08, -5.5),
      new THREE.Vector3(-12.2, 0.08, -9.2),
    ]);
    const walkGeo = track(new THREE.TubeGeometry(walkCurve, 32, 0.22, 6, false));
    const walkMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x38a333,
        emissive: 0x164a13,
        emissiveIntensity: 0.25,
        roughness: 0.45,
      })
    );
    scene.add(new THREE.Mesh(walkGeo, walkMat));

    // Airport Shuttle Path: Hotel -> Tribhuvan Int'l Airport
    const shuttleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(1.5, 0.08, 3.8),
      new THREE.Vector3(7, 0.08, 1.5),
      new THREE.Vector3(11.5, 0.08, -4.5),
    ]);
    const shuttleGeo = track(new THREE.TubeGeometry(shuttleCurve, 28, 0.18, 6, false));
    const shuttleMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xea580c,
        emissive: 0x5c2004,
        emissiveIntensity: 0.22,
        roughness: 0.45,
      })
    );
    scene.add(new THREE.Mesh(shuttleGeo, shuttleMat));

    // Raycast Clickable Groups
    const clickables: THREE.Object3D[] = [];
    const registerHitProxy = (parent: THREE.Group, key: LandmarkKey, w: number, h: number, d: number, yOffset: number) => {
      const proxy = new THREE.Mesh(
        track(new THREE.BoxGeometry(w, h, d)),
        track(new THREE.MeshBasicMaterial({ visible: false }))
      );
      proxy.position.set(0, yOffset, 0);
      proxy.userData.landmarkKey = key;
      parent.add(proxy);
      clickables.push(proxy);
    };

    // ====================================================
    // LANDMARK 1: HOTEL ANANDA PASHUPATI (8-part composite)
    // ====================================================
    const hotelGroup = new THREE.Group();
    hotelGroup.position.set(0, 0, 0);
    const hotelBaseMat = track(new THREE.MeshStandardMaterial({ color: 0xf4efe4, map: windowTex, roughness: 0.65, metalness: 0.05 }));
    const trimWoodMat = track(new THREE.MeshStandardMaterial({ color: 0x704224, roughness: 0.55, metalness: 0.1 }));
    const saffronMat = track(new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35, metalness: 0.25 }));
    const glassMat = track(new THREE.MeshStandardMaterial({ color: 0x4d89ad, roughness: 0.12, metalness: 0.72 }));
    const greenLeafMat = track(new THREE.MeshStandardMaterial({ color: 0x2f7d2b, roughness: 0.75, metalness: 0.0 }));

    const hPlinth = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 0.35, 5.2)), trimWoodMat);
    hPlinth.position.y = 0.175;
    hPlinth.castShadow = true;
    hPlinth.receiveShadow = true;
    hotelGroup.add(hPlinth);

    const hTower = new THREE.Mesh(track(new THREE.BoxGeometry(5.6, 3.6, 3.8)), hotelBaseMat);
    hTower.position.set(0, 2.15, 0);
    hTower.castShadow = true;
    hTower.receiveShadow = true;
    hotelGroup.add(hTower);

    const hLobby = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 1.3, 1.4)), glassMat);
    hLobby.position.set(0, 1.0, 2.2);
    hLobby.castShadow = true;
    hotelGroup.add(hLobby);

    const hCanopy = new THREE.Mesh(track(new THREE.BoxGeometry(3.8, 0.18, 1.8)), saffronMat);
    hCanopy.position.set(0, 1.72, 2.4);
    hCanopy.castShadow = true;
    hotelGroup.add(hCanopy);

    const hRoofDeck = new THREE.Mesh(track(new THREE.BoxGeometry(5.9, 0.22, 4.1)), trimWoodMat);
    hRoofDeck.position.set(0, 4.05, 0);
    hRoofDeck.castShadow = true;
    hotelGroup.add(hRoofDeck);

    const hPergola = new THREE.Mesh(track(new THREE.BoxGeometry(3.6, 0.55, 2.2)), greenLeafMat);
    hPergola.position.set(-0.6, 4.42, -0.3);
    hPergola.castShadow = true;
    hotelGroup.add(hPergola);

    const hCrown = new THREE.Mesh(track(new THREE.BoxGeometry(1.9, 0.45, 0.45)), saffronMat);
    hCrown.position.set(0, 4.45, 1.75);
    hotelGroup.add(hCrown);

    registerHitProxy(hotelGroup, 'hotel', 7.2, 5.2, 5.8, 2.5);
    scene.add(hotelGroup);

    // ====================================================
    // LANDMARK 2: PASHUPATINATH TEMPLE COMPLEX (9-part pagoda)
    // ====================================================
    const templeGroup = new THREE.Group();
    templeGroup.position.set(-13, 0, -10);
    const stoneMat = track(new THREE.MeshStandardMaterial({ color: 0xc9c2b2, roughness: 0.88, metalness: 0.04 }));
    const brickMat = track(new THREE.MeshStandardMaterial({ color: 0x9c4632, roughness: 0.78, metalness: 0.06 }));
    const goldRoofMat = track(new THREE.MeshStandardMaterial({ color: 0xd9a432, roughness: 0.22, metalness: 0.92 }));

    const tStage1 = new THREE.Mesh(track(new THREE.BoxGeometry(7.2, 0.45, 7.2)), stoneMat);
    tStage1.position.y = 0.225;
    tStage1.receiveShadow = true;
    tStage1.castShadow = true;
    templeGroup.add(tStage1);

    const tStage2 = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 0.45, 5.2)), stoneMat);
    tStage2.position.y = 0.675;
    tStage2.castShadow = true;
    templeGroup.add(tStage2);

    const tSanctum = new THREE.Mesh(track(new THREE.BoxGeometry(3.2, 2.1, 3.2)), brickMat);
    tSanctum.position.y = 1.95;
    tSanctum.castShadow = true;
    templeGroup.add(tSanctum);

    const tRoof1 = new THREE.Mesh(track(new THREE.ConeGeometry(3.4, 1.0, 4)), goldRoofMat);
    tRoof1.rotation.y = Math.PI / 4;
    tRoof1.position.y = 3.2;
    tRoof1.castShadow = true;
    templeGroup.add(tRoof1);

    const tUpperSanctum = new THREE.Mesh(track(new THREE.BoxGeometry(2.1, 1.0, 2.1)), brickMat);
    tUpperSanctum.position.y = 3.7;
    templeGroup.add(tUpperSanctum);

    const tRoof2 = new THREE.Mesh(track(new THREE.ConeGeometry(2.4, 1.05, 4)), goldRoofMat);
    tRoof2.rotation.y = Math.PI / 4;
    tRoof2.position.y = 4.45;
    tRoof2.castShadow = true;
    templeGroup.add(tRoof2);

    const tGajur = new THREE.Mesh(track(new THREE.ConeGeometry(0.24, 1.05, 12)), goldRoofMat);
    tGajur.position.y = 5.35;
    templeGroup.add(tGajur);

    registerHitProxy(templeGroup, 'temple', 7.4, 6.2, 7.4, 2.8);
    scene.add(templeGroup);

    // ====================================================
    // LANDMARK 3: TRIBHUVAN INT'L AIRPORT (6-part complex)
    // ====================================================
    const airportGroup = new THREE.Group();
    airportGroup.position.set(14, 0, -8);

    const aRunway = new THREE.Mesh(
      track(new THREE.BoxGeometry(11.5, 0.1, 2.8)),
      track(new THREE.MeshStandardMaterial({ map: runwayTex, roughness: 0.78, metalness: 0.05 }))
    );
    aRunway.position.set(0, 0.05, -2.5);
    aRunway.receiveShadow = true;
    airportGroup.add(aRunway);

    const aTerminal = new THREE.Mesh(
      track(new THREE.BoxGeometry(7.2, 1.5, 3.0)),
      track(new THREE.MeshStandardMaterial({ color: 0xb84a39, roughness: 0.68, metalness: 0.08 }))
    );
    aTerminal.position.set(-0.8, 0.75, 1.8);
    aTerminal.castShadow = true;
    airportGroup.add(aTerminal);

    const aConcourse = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 0.85, 0.8)), glassMat);
    aConcourse.position.set(-0.8, 0.8, 3.35);
    airportGroup.add(aConcourse);

    const aTowerShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.62, 3.8, 12)), stoneMat);
    aTowerShaft.position.set(4.1, 1.9, 1.6);
    aTowerShaft.castShadow = true;
    airportGroup.add(aTowerShaft);

    const aTowerCab = new THREE.Mesh(track(new THREE.CylinderGeometry(1.0, 0.65, 0.85, 12)), glassMat);
    aTowerCab.position.set(4.1, 4.1, 1.6);
    airportGroup.add(aTowerCab);

    registerHitProxy(airportGroup, 'airport', 11.8, 5.0, 7.5, 2.2);
    scene.add(airportGroup);

    // ====================================================
    // LANDMARK 4: TILGANGA EYE HOSPITAL (4-part wing)
    // ====================================================
    const tilgangaGroup = new THREE.Group();
    tilgangaGroup.position.set(-5.5, 0, 9);

    const tgMain = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.8, 2.2, 2.8)),
      track(new THREE.MeshStandardMaterial({ color: 0xe3edf5, roughness: 0.55, metalness: 0.1 }))
    );
    tgMain.position.y = 1.1;
    tgMain.castShadow = true;
    tilgangaGroup.add(tgMain);

    const tgBand = new THREE.Mesh(
      track(new THREE.BoxGeometry(4.9, 0.35, 2.9)),
      track(new THREE.MeshStandardMaterial({ color: 0x1b6bb0, roughness: 0.4, metalness: 0.2 }))
    );
    tgBand.position.y = 2.15;
    tilgangaGroup.add(tgBand);

    registerHitProxy(tilgangaGroup, 'tilganga', 5.2, 3.0, 3.2, 1.5);
    scene.add(tilgangaGroup);

    // ====================================================
    // INSTANCED GROVE TREES (Zero floating, natural perimeter)
    // ====================================================
    const treePositions: [number, number, number][] = [
      [-8, -2, 1.0], [-10, -4, 0.9], [-16, -5, 1.1], [-17, -14, 1.15],
      [-9, -15, 0.95], [5, -6, 1.05], [6, 5, 0.9], [-2, 6, 0.95],
      [-11, 5, 1.1], [8, 9, 1.0], [16, 4, 1.15], [-21, -2, 1.1],
      [2, -13, 1.0], [-5, -12, 0.9], [10, -14, 1.05], [19, -13, 1.1],
      [-15, 12, 1.0], [-2, -7, 0.85], [4, 12, 1.0], [-18, -19, 1.2],
      [11, 10, 0.92], [22, 0, 1.05],
    ];
    const trunkGeo = track(new THREE.CylinderGeometry(0.14, 0.2, 1.0, 7));
    const canopyGeo = track(new THREE.DodecahedronGeometry(0.68, 0));
    const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.9 }));
    const canopyMat = track(new THREE.MeshStandardMaterial({ color: 0x3b8434, roughness: 0.78 }));

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
    trunks.castShadow = !isSoftwareGl;
    canopies.castShadow = !isSoftwareGl;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    treePositions.forEach(([x, z, s], idx) => {
      dummy.position.set(x, 0.5 * s, z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(x, 1.35 * s, z);
      dummy.rotation.y = idx * 0.7;
      dummy.updateMatrix();
      canopies.setMatrixAt(idx, dummy.matrix);

      tint.setHSL(0.31 + (idx % 3) * 0.015, 0.42, 0.34 + (idx % 4) * 0.03);
      canopies.setColorAt(idx, tint);
    });
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    scene.add(trunks);
    scene.add(canopies);

    // Pre-warm shaders on real GPUs
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Smooth camera transition + on-demand coalesced rendering
    let camTransition: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    let renderBusy = false;
    let renderDirty = false;
    let frameId = 0;
    let lastClock = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const delta = Math.min(0.1, (now - lastClock) / 1000);
        lastClock = now;

        let stillMoving = false;
        if (camTransition) {
          const factor = 1 - Math.exp(-5.5 * delta);
          camera.position.lerp(camTransition.pos, factor);
          controls.target.lerp(camTransition.target, factor);
          if (
            camera.position.distanceTo(camTransition.pos) < 0.08 &&
            controls.target.distanceTo(camTransition.target) < 0.08
          ) {
            camera.position.copy(camTransition.pos);
            controls.target.copy(camTransition.target);
            camTransition = null;
          } else {
            stillMoving = true;
          }
        }

        const controlsChanged = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || stillMoving || (controls.enableDamping && controlsChanged)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    selectLandmarkRef.current = (key: LandmarkKey) => {
      const spec = LANDMARKS.find((l) => l.id === key);
      if (!spec) return;
      _camVec.set(...spec.cameraPos);
      _targetVec.set(...spec.targetPos);
      camTransition = {
        pos: _camVec.clone(),
        target: _targetVec.clone(),
      };
      requestRender();
    };

    const handleControlStart = () => {
      camTransition = null;
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    // Raycaster for clicking 3D buildings directly
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };
    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
      if (moved > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickables, false);
      if (hits.length > 0) {
        const key = hits[0].object.userData.landmarkKey as LandmarkKey | undefined;
        if (key) {
          onSelectFromRayRef.current(key);
          selectLandmarkRef.current(key);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObs = new ResizeObserver(() => {
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObs.observe(container);

    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObs.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handleSelectLandmark = (key: LandmarkKey) => {
    setSelectedLandmark(key);
    selectLandmarkRef.current(key);
  };

  const activeSpec = LANDMARKS.find((l) => l.id === selectedLandmark) || LANDMARKS[0];

  if (!webglReady) {
    return (
      <div className="h-[320px] sm:h-[440px] rounded-xl border border-[#E2E0D6] bg-[#FAFAF7] p-5 sm:p-6 flex flex-col justify-between">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#257521]">
            <Layers className="w-4 h-4" /> Tilganga–Pashupatinath Spatial Corridor
          </div>
          <h3 className="text-lg font-semibold text-[#18201B]">Architectural Proximity Overview</h3>
          <p className="text-xs text-[#525C56]">
            WebGL 3D rendering is unavailable in this browser context. Direct distance milestones from Hotel Ananda Pashupati:
          </p>
        </div>
        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 bg-white rounded-lg border border-[#E2E0D6]">
            <div className="font-semibold text-[#18201B]">Pashupatinath Temple</div>
            <div className="text-[#257521] font-mono mt-1">~{pashupatiMeters} m · 6 min walk</div>
          </div>
          <div className="p-3 bg-white rounded-lg border border-[#E2E0D6]">
            <div className="font-semibold text-[#18201B]">Tilganga Eye Hospital</div>
            <div className="text-[#1B6BB0] font-mono mt-1">~100 m · Adjacent</div>
          </div>
          <div className="p-3 bg-white rounded-lg border border-[#E2E0D6]">
            <div className="font-semibold text-[#18201B]">Tribhuvan Int’l Airport (KTM)</div>
            <div className="text-[#EA580C] font-mono mt-1">~{airportKm} km · 5 min drive</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[320px] sm:h-[440px] w-full rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#EAF1E8]">
      {/* Dedicated isolated WebGL canvas container (zero sibling HUD nodes inside) */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal Top-Left Info Badge (no backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute top-3 left-3 max-w-xs bg-[#FFFFFF]/95 border border-[#E2E0D6] rounded-lg px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#257521]">
          <Compass className="w-3.5 h-3.5" />
          <span>{activeSpec.distanceLabel[lang]}</span>
        </div>
        <div className="text-sm font-semibold text-[#18201B] mt-0.5">{activeSpec.title[lang]}</div>
        <div className="text-[11px] text-[#525C56]">{activeSpec.subtitle[lang]}</div>
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(780px,95%)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1 px-3 py-1 rounded-t-md bg-[#18201B]/90 text-white text-[11px] font-medium cursor-pointer"
        >
          {dockCollapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          {dockCollapsed ? 'Show 3D Landmarks' : 'Hide Controls'}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full bg-[#FFFFFF]/95 border border-[#E2E0D6] rounded-lg px-2.5 py-2 shadow-md flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
            {LANDMARKS.map((lm) => {
              const active = lm.id === selectedLandmark;
              return (
                <button
                  key={lm.id}
                  type="button"
                  onClick={() => handleSelectLandmark(lm.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#38A333] text-white'
                      : 'bg-[#FAFAF7] text-[#18201B] border border-[#E2E0D6] hover:bg-[#F3F1EA]'
                  }`}
                >
                  {lm.id === 'airport' ? (
                    <Plane className="w-3 h-3" />
                  ) : lm.id === 'temple' ? (
                    <Sparkles className="w-3 h-3" />
                  ) : (
                    <MapPin className="w-3 h-3" />
                  )}
                  <span>{lm.title[lang]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
