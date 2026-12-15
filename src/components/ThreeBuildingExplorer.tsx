import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Compass, Flame, Navigation } from 'lucide-react';
import { FLOOR_LABELS, FLOOR_ORDER, type BuildingConfig, type CampusRoom, type DayPhase, type EmergencyState, type FloorId, type LivePlayer } from '../types/campus';

interface ThreeBuildingExplorerProps {
  building: BuildingConfig;
  occupancy: Record<string, number>;
  players: LivePlayer[];
  selfId: string;
  emergency: EmergencyState;
  phase: DayPhase;
  onWalkToRoom: (room: CampusRoom) => void;
}

const FLOOR_HEIGHT = 4.2;

function createCourtTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#D97706';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle hardwood planks
  ctx.fillStyle = 'rgba(120, 53, 15, 0.14)';
  for (let y = 0; y < c.height; y += 16) {
    ctx.fillRect(0, y, c.width, 2);
  }

  // White court markings
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, c.width - 40, c.height - 40);
  ctx.beginPath();
  ctx.moveTo(c.width / 2, 20);
  ctx.lineTo(c.width / 2, c.height - 20);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(c.width / 2, c.height / 2, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(20, c.height / 2 - 56, 86, 112);
  ctx.strokeRect(c.width - 106, c.height / 2 - 56, 86, 112);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildBasketballHoop(side: -1 | 1): THREE.Group {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
  const boardMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.1, roughness: 0.25 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xef4444, metalness: 0.5, roughness: 0.3 });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 2.8, 12), metalMat);
  pole.position.set(0, 1.4, 0);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.14), metalMat);
  arm.position.set(side * -0.4, 2.6, 0);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 1.6), boardMat);
  board.position.set(side * -0.85, 2.6, 0);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.04, 8, 18), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(side * -1.18, 2.32, 0);

  group.add(pole, arm, board, rim);
  return group;
}

export const ThreeBuildingExplorer: React.FC<ThreeBuildingExplorerProps> = ({
  building,
  occupancy,
  players,
  emergency,
  phase,
  onWalkToRoom,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explode, setExplode] = useState(0.55);
  const [activeFloor, setActiveFloor] = useState<FloorId | 'ALL'>('ALL');
  const [showEvac, setShowEvac] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<CampusRoom | null>(null);
  const [cameraPreset, setCameraPreset] = useState<'iso' | 'front' | 'top' | 'court'>('iso');
  const [webglError, setWebglError] = useState(false);

  const controlsRef = useRef({
    explode,
    activeFloor,
    showEvac: showEvac || emergency.active,
    cameraPreset,
    presetPending: false,
  });
  controlsRef.current.explode = explode;
  controlsRef.current.activeFloor = activeFloor;
  controlsRef.current.showEvac = showEvac || emergency.active;
  controlsRef.current.cameraPreset = cameraPreset;

  const occupancyRef = useRef(occupancy);
  occupancyRef.current = occupancy;
  const playersRef = useRef(players);
  playersRef.current = players;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const bgColor = phase === 'night' ? 0x0b1120 : phase === 'evening' ? 0x1e293b : 0xe2e8f0;
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.FogExp2(bgColor, 0.011);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, container.clientWidth / Math.max(1, container.clientHeight), 0.5, 260);
    camera.position.set(28, 26, 32);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2.05;
    controls.minDistance = 12;
    controls.maxDistance = 80;
    controls.target.set(0, 8, 0);

    controls.addEventListener('start', () => {
      controlsRef.current.presetPending = false;
    });

    // 3-Point Studio Lighting Rig
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, phase === 'night' ? 0.45 : 0.75);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(phase === 'evening' ? 0xfdba74 : 0xfffbeb, phase === 'night' ? 0.7 : 1.55);
    keyLight.position.set(22, 38, 20);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -26;
    keyLight.shadow.camera.right = 26;
    keyLight.shadow.camera.top = 26;
    keyLight.shadow.camera.bottom = -26;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    rimLight.position.set(-22, 18, -24);
    scene.add(rimLight);

    // Campus Ground Plaza
    const groundMat = new THREE.MeshStandardMaterial({ color: phase === 'night' ? 0x1e293b : 0xcbd5e1, roughness: 0.9, metalness: 0.05 });
    const ground = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 0.6, 48), groundMat);
    ground.position.y = -0.4;
    ground.receiveShadow = true;
    scene.add(ground);

    // Architectural Building Group (5 levels: G, M, 2F, 3F, RD)
    const floorGroups = new Map<FloorId, THREE.Group>();
    const clickableMeshes: THREE.Mesh[] = [];
    const occupancyBars = new Map<string, THREE.Mesh>();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const courtTex = createCourtTexture(maxAniso);

    const W = building.gridWidth;
    const H = building.gridHeight;

    FLOOR_ORDER.forEach((floorId, idx) => {
      const fGroup = new THREE.Group();
      fGroup.position.y = idx * FLOOR_HEIGHT;

      // Slab base
      const slabMat = new THREE.MeshStandardMaterial({
        color: floorId === 'RD' ? 0x64748b : 0xf1f5f9,
        roughness: 0.75,
        metalness: 0.1,
      });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(W, 0.35, H), slabMat);
      slab.receiveShadow = true;
      slab.castShadow = true;
      fGroup.add(slab);

      // Perimeter corner pillars (composite structural read)
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0x0f2547, roughness: 0.4, metalness: 0.35 });
      const corners = [
        [-W / 2 + 0.35, -H / 2 + 0.35],
        [W / 2 - 0.35, -H / 2 + 0.35],
        [-W / 2 + 0.35, H / 2 - 0.35],
        [W / 2 - 0.35, H / 2 - 0.35],
      ];
      if (floorId !== 'RD') {
        for (const [cx, cz] of corners) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.6, FLOOR_HEIGHT - 0.4, 0.6), pillarMat);
          col.position.set(cx, (FLOOR_HEIGHT - 0.4) / 2 + 0.17, cz);
          col.castShadow = true;
          fGroup.add(col);
        }
      } else {
        // Roofdeck perimeter safety fence posts & top rail
        const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.3 });
        const fenceH = 1.6;
        const nRail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.08, 0.08), railMat);
        nRail.position.set(0, fenceH, -H / 2 + 0.2);
        const sRail = nRail.clone();
        sRail.position.set(0, fenceH, H / 2 - 0.2);
        const wRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, H), railMat);
        wRail.position.set(-W / 2 + 0.2, fenceH, 0);
        const eRail = wRail.clone();
        eRail.position.set(W / 2 - 0.2, fenceH, 0);
        fGroup.add(nRail, sRail, wRail, eRail);
      }

      // Rooms on this level
      const rooms = building.rooms.filter((r) => r.floor === floorId);
      for (const room of rooms) {
        const cx = room.x + room.w / 2 - W / 2;
        const cz = room.y + room.h / 2 - H / 2;
        const roomH = room.category === 'court' ? 0.22 : 2.3;

        const roomMat =
          room.category === 'court'
            ? new THREE.MeshStandardMaterial({ map: courtTex, roughness: 0.45, metalness: 0.05 })
            : new THREE.MeshStandardMaterial({
                color: new THREE.Color(room.colorHex || '#DBEAFE'),
                roughness: 0.55,
                metalness: 0.08,
                transparent: true,
                opacity: 0.88,
              });

        const mesh = new THREE.Mesh(new THREE.BoxGeometry(room.w - 0.2, roomH, room.h - 0.2), roomMat);
        mesh.position.set(cx, roomH / 2 + 0.2, cz);
        mesh.castShadow = room.category !== 'court';
        mesh.receiveShadow = true;
        mesh.userData.room = room;
        mesh.userData.baseColor = roomMat.color.getHex();
        mesh.layers.enable(1);
        clickableMeshes.push(mesh);
        fGroup.add(mesh);

        // Roofdeck Basketball Hoops
        if (room.category === 'court') {
          const leftHoop = buildBasketballHoop(-1);
          leftHoop.position.set(cx - room.w / 2 + 1.2, 0.3, cz);
          const rightHoop = buildBasketballHoop(1);
          rightHoop.position.set(cx + room.w / 2 - 1.2, 0.3, cz);
          fGroup.add(leftHoop, rightHoop);
        }

        // Live occupancy column indicator per room
        const barMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.2 });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1, 0.45), barMat);
        bar.position.set(cx, 0.35, cz);
        bar.visible = false;
        occupancyBars.set(room.id, bar);
        fGroup.add(bar);
      }

      scene.add(fGroup);
      floorGroups.set(floorId, fGroup);
    });

    // 3D Emergency Evacuation Tube Path (from RD -> 3F -> 2F -> M -> G exit)
    const evacCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(10, 4 * FLOOR_HEIGHT + 0.7, 5),
      new THREE.Vector3(10, 3 * FLOOR_HEIGHT + 0.7, 5),
      new THREE.Vector3(10, 2 * FLOOR_HEIGHT + 0.7, 5),
      new THREE.Vector3(10, 1 * FLOOR_HEIGHT + 0.7, 5),
      new THREE.Vector3(10, 0.7, 5),
      new THREE.Vector3(1, 0.7, 6),
    ]);
    const evacTubeMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xef4444,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    });
    const evacTube = new THREE.Mesh(new THREE.TubeGeometry(evacCurve, 40, 0.24, 10, false), evacTubeMat);
    evacTube.visible = false;
    scene.add(evacTube);

    // Instanced 3D Player Avatar Dots
    const playerGeo = new THREE.CapsuleGeometry(0.32, 0.65, 4, 8);
    const playerMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.35, metalness: 0.15 });
    const playerInstanced = new THREE.InstancedMesh(playerGeo, playerMat, 64);
    playerInstanced.frustumCulled = false;
    playerInstanced.count = 0;
    scene.add(playerInstanced);

    // Raycaster for room selection
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      for (const m of clickableMeshes) {
        (m.material as THREE.MeshStandardMaterial).emissive.setHex(0x000000);
      }
      if (hits.length > 0) {
        const hitMesh = hits[0].object as THREE.Mesh;
        (hitMesh.material as THREE.MeshStandardMaterial).emissive.setHex(0x334155);
        setSelectedRoom(hitMesh.userData.room as CampusRoom);
      } else {
        setSelectedRoom(null);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Animation loop with exponential damping & software-WebGL pacing
    let frameId = 0;
    const clock = new THREE.Clock();
    const dummy = new THREE.Object3D();
    const _targetCam = new THREE.Vector3();
    const _targetLook = new THREE.Vector3();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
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
    };

    const tick = () => {
      const delta = Math.min(0.05, clock.getDelta());
      const st = controlsRef.current;

      // Exploded Y spacing with smooth damping
      const spacing = FLOOR_HEIGHT + st.explode * 4.5;
      FLOOR_ORDER.forEach((fId, idx) => {
        const grp = floorGroups.get(fId);
        if (!grp) return;
        const targetY = idx * spacing;
        grp.position.y = THREE.MathUtils.damp(grp.position.y, targetY, 8, delta);
        grp.visible = st.activeFloor === 'ALL' || st.activeFloor === fId;
      });

      // Live occupancy bars
      for (const [roomId, bar] of occupancyBars.entries()) {
        const count = occupancyRef.current[roomId] || 0;
        if (count > 0) {
          bar.visible = true;
          const targetScale = 0.6 + Math.min(count * 0.45, 3.2);
          bar.scale.y = THREE.MathUtils.damp(bar.scale.y, targetScale, 8, delta);
          bar.position.y = 0.25 + bar.scale.y * 0.5;
        } else {
          bar.visible = false;
        }
      }

      // Live player pins
      const liveList = playersRef.current.slice(0, 64);
      playerInstanced.count = liveList.length;
      liveList.forEach((p, i) => {
        const grp = floorGroups.get(p.floor);
        const fy = grp ? grp.position.y : 0;
        const visibleFloor = st.activeFloor === 'ALL' || st.activeFloor === p.floor;
        dummy.position.set(p.x - W / 2, visibleFloor ? fy + 0.85 : -100, p.y - H / 2);
        dummy.scale.setScalar(visibleFloor ? 1 : 0.001);
        dummy.updateMatrix();
        playerInstanced.setMatrixAt(i, dummy.matrix);
      });
      playerInstanced.instanceMatrix.needsUpdate = true;

      // Evacuation tube visibility
      evacTube.visible = st.showEvac;

      // Camera preset damping
      if (st.presetPending) {
        const focusFloorIdx = st.activeFloor === 'ALL' ? 2 : FLOOR_ORDER.indexOf(st.activeFloor);
        const focusY = focusFloorIdx * spacing;
        if (st.cameraPreset === 'top') {
          _targetCam.set(0, focusY + 46, 0.1);
          _targetLook.set(0, focusY, 0);
        } else if (st.cameraPreset === 'front') {
          _targetCam.set(0, focusY + 8, 36);
          _targetLook.set(0, focusY, 0);
        } else if (st.cameraPreset === 'court') {
          const roofY = 4 * spacing;
          _targetCam.set(-8, roofY + 14, 18);
          _targetLook.set(-4, roofY, -1);
        } else {
          _targetCam.set(28, focusY + 20, 32);
          _targetLook.set(0, focusY, 0);
        }
        camera.position.lerp(_targetCam, 1 - Math.exp(-5 * delta));
        controls.target.lerp(_targetLook, 1 - Math.exp(-5 * delta));
        if (camera.position.distanceTo(_targetCam) < 0.25) {
          st.presetPending = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    tick();

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      courtTex.dispose();
      playerGeo.dispose();
      playerMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [building, phase]);

  const selectPreset = (p: 'iso' | 'front' | 'top' | 'court') => {
    setCameraPreset(p);
    if (p === 'court') setActiveFloor('RD');
    controlsRef.current.presetPending = true;
  };

  return (
    <div className="relative h-[calc(100vh-140px)] min-h-[540px] w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950">
      {webglError ? (
        <div className="flex h-full flex-col items-center justify-center p-8 text-center">
          <img
            src="/src/assets/images/hhca_campus_hero_1797352073376.jpg"
            alt="HHCA 4-Storey Building Illustration"
            referrerPolicy="no-referrer"
            className="mb-4 max-h-72 rounded-lg object-cover shadow-md"
          />
          <p className="text-base font-semibold text-slate-900 dark:text-white">
            3D WebGL viewport paused on this device
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Use the 2D Pixel Campus view to explore all 5 floors interactively.
          </p>
        </div>
      ) : (
        <div ref={mountRef} className="h-full w-full" />
      )}

      {/* Minimal Top-Left Context Title */}
      <div className="pointer-events-none absolute top-4 left-4 rounded-lg bg-white/95 dark:bg-slate-900/95 px-3.5 py-2 border border-slate-200 dark:border-slate-800 shadow-sm">
        <p className="text-xs font-semibold text-slate-900 dark:text-white">
          HHCA 5-Level 3D Building · {activeFloor === 'ALL' ? 'All Storeys' : FLOOR_LABELS[activeFloor]}
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Drag to orbit · Click any 3D room to inspect occupancy & navigate
        </p>
      </div>

      {/* Selected Room Action Strip (only when user clicks a room) */}
      {selectedRoom && (
        <div className="absolute top-4 right-4 max-w-xs rounded-lg bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 shadow-lg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{selectedRoom.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {FLOOR_LABELS[selectedRoom.floor]} · {selectedRoom.gradeRange || 'Campus Zone'}
              </p>
            </div>
            <button
              onClick={() => setSelectedRoom(null)}
              className="text-xs text-slate-400 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
            <span>Occupancy: {occupancy[selectedRoom.id] || 0}/{selectedRoom.capacity}</span>
          </div>
          <button
            onClick={() => onWalkToRoom(selectedRoom)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F2547] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Navigation className="h-3.5 w-3.5" />
            Navigate Here in 2D
          </button>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`absolute bottom-4 left-1/2 -translate-x-1/2 w-[min(920px,94vw)] transition-transform duration-200 ${
          dockCollapsed ? 'translate-y-[calc(100%-34px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            onClick={() => setDockCollapsed((c) => !c)}
            className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 shadow-sm"
          >
            {dockCollapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {dockCollapsed ? 'Show 3D Controls' : 'Hide Controls'}
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 p-3 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Floor Isolation */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['ALL', ...FLOOR_ORDER] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => {
                    setActiveFloor(f);
                    controlsRef.current.presetPending = true;
                  }}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    activeFloor === f
                      ? 'bg-[#0F2547] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                  }`}
                >
                  {f === 'ALL' ? 'All 5' : f}
                </button>
              ))}
            </div>

            {/* Exploded View Slider */}
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="whitespace-nowrap">Explode Floors</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={explode}
                onChange={(e) => setExplode(Number(e.target.value))}
                className="w-24 accent-amber-600"
              />
            </label>

            {/* Camera Views */}
            <div className="flex items-center gap-1">
              {(['iso', 'front', 'top', 'court'] as const).map((p) => (
                <button
                  key={p}
                  onClick={() => selectPreset(p)}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium border whitespace-nowrap shrink-0 ${
                    cameraPreset === p
                      ? 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Compass className="h-3 w-3" />
                  {p === 'court' ? 'Court' : p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>

            {/* Emergency Evacuation Route Toggle */}
            <button
              onClick={() => setShowEvac((s) => !s)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                showEvac || emergency.active
                  ? 'bg-red-600 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              {showEvac || emergency.active ? 'Evac Route On' : 'Evac Route'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
