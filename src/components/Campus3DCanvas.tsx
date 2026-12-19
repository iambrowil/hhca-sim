import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CAMPUS_NPCS } from '../data/campusCatalog';
import {
  getInteriorProps,
  getOutsideDoorSpot,
  getOverworldCustomWallsAndProps,
  getOverworldProps,
  getRoomCustomWallsAndProps,
  PLAYER_RADIUS,
  pointHitsBox,
  resolveInteriorStep,
  resolveOverworldStep,
  type InteractiveProp,
} from '../lib/campusCollision';
import type { WaypointStep } from '../lib/pathfinding';
import { playCampusSfx, unlockCampusAudio } from '../lib/soundEngine';
import { buildOverworldDiorama3D, buildRoomDiorama3D, type DoorBadge3D } from '../lib/three/campusDiorama3d';
import { createChibiRig, type ChibiRig } from '../lib/three/chibi3d';
import type { InteractiveProp3DDesc } from '../lib/three/fixtures3d';
import { createStudioRenderer, StudioAssetCache } from '../lib/three/studioAssets';
import {
  getBuildingFloors,
  type AvatarConfig,
  type BuildingConfig,
  type CampusRoom,
  type ChaosState,
  type ChatMessage,
  type DayPhase,
  type EmergencyState,
  type FloorId,
  type LivePlayer,
  type WeatherType,
} from '../types/campus';
import type { JoystickVector, NearbyPrompt } from './PixelCampusCanvas';

interface Campus3DCanvasProps {
  building: BuildingConfig;
  floor: FloorId;
  insideRoom: CampusRoom | null;
  selfId: string;
  players: LivePlayer[];
  occupancy: Record<string, number>;
  chaos: ChaosState;
  emergency: EmergencyState;
  timeWeather: { phase: DayPhase; weather: WeatherType };
  routeSteps: WaypointStep[];
  chatMessages: ChatMessage[];
  onMove: (x: number, y: number, dir: LivePlayer['dir']) => void;
  onEnterRoom: (room: CampusRoom) => void;
  onExitRoom: (exitX: number, exitY: number) => void;
  onFloorStep: (nextFloor: FloorId) => void;
  onCollectCoin: (dropId: string) => void;
  onRoomAction: (roomId: string) => void;
  onBoardInteract?: (title: string) => void;
  onToast?: (msg: string) => void;
  onNearbyPromptChange?: (prompt: NearbyPrompt | null) => void;
  interactTriggerSeq?: number;
  emoteWaveSeq?: number;
  dpadDir: { dx: number; dy: number } | null;
  joystickInput?: JoystickVector | null;
  isFullscreen?: boolean;
  cameraMode?: 'closeup' | 'overview';
  zoomScale?: number;
  onZoomScaleChange?: (next: number) => void;
}

interface RemoteChibiEntry {
  rig: ChibiRig;
  x: number;
  z: number;
  facingRad: number;
  avatarSig: string;
}

interface ActiveShot3D {
  mesh: THREE.Mesh;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  progress: number;
  scored: boolean;
  swished: boolean;
}

interface BurstParticle3D {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

function dirToRad(dir: LivePlayer['dir']): number {
  switch (dir) {
    case 'up':
      return Math.PI;
    case 'left':
      return -Math.PI / 2;
    case 'right':
      return Math.PI / 2;
    case 'down':
    default:
      return 0;
  }
}

function to3DProps(props: InteractiveProp[]): InteractiveProp3DDesc[] {
  return props.map((p) => ({
    id: p.id,
    kind: p.kind,
    label: p.label,
    x: p.x,
    z: p.y,
    seatX: p.seatX,
    seatZ: p.seatY,
    seatDir: p.seatDir,
    reach: p.reach,
  }));
}

function makeAvatarSig(av: AvatarConfig, house: string): string {
  return `${house}|${av.skinTone}|${av.hairStyle}|${av.hairColor}|${av.eyeStyle || ''}|${av.outfitStyle || ''}|${av.uniformColor}|${av.hat || ''}|${av.accessory || ''}|${av.pet || ''}`;
}

export const Campus3DCanvas: React.FC<Campus3DCanvasProps> = (props) => {
  const {
    building,
    floor,
    insideRoom,
    selfId,
    players,
    occupancy,
    chaos,
    emergency,
    timeWeather,
    routeSteps,
    chatMessages,
    onMove,
    onEnterRoom,
    onExitRoom,
    onFloorStep,
    onCollectCoin,
    onRoomAction,
    onBoardInteract,
    onToast,
    onNearbyPromptChange,
    interactTriggerSeq = 0,
    emoteWaveSeq = 0,
    dpadDir,
    joystickInput,
    cameraMode = 'closeup',
    zoomScale = 1,
    onZoomScaleChange,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const stateRef = useRef({
    building,
    floor,
    insideRoom,
    selfId,
    players,
    occupancy,
    chaos,
    emergency,
    timeWeather,
    routeSteps,
    chatMessages,
    dpadDir,
    joystickInput,
    cameraMode,
    zoomScale,
  });
  stateRef.current = {
    building,
    floor,
    insideRoom,
    selfId,
    players,
    occupancy,
    chaos,
    emergency,
    timeWeather,
    routeSteps,
    chatMessages,
    dpadDir,
    joystickInput,
    cameraMode,
    zoomScale,
  };

  const callbacksRef = useRef({
    onMove,
    onEnterRoom,
    onExitRoom,
    onFloorStep,
    onCollectCoin,
    onRoomAction,
    onBoardInteract,
    onToast,
    onNearbyPromptChange,
    onZoomScaleChange,
  });
  callbacksRef.current = {
    onMove,
    onEnterRoom,
    onExitRoom,
    onFloorStep,
    onCollectCoin,
    onRoomAction,
    onBoardInteract,
    onToast,
    onNearbyPromptChange,
    onZoomScaleChange,
  };

  const keysRef = useRef<Record<string, boolean>>({});
  const walkTargetRef = useRef<{ x: number; z: number } | null>(null);
  const sittingPropIdRef = useRef<string | null>(null);
  const doorCooldownUntilRef = useRef(0);
  const prevInsideIdRef = useRef<string | null>(insideRoom ? insideRoom.id : null);
  const waveUntilRef = useRef(0);
  const nearbyPromptRef = useRef<NearbyPrompt | null>(null);
  const interactActionRef = useRef<(() => void) | null>(null);
  const yawOffsetRef = useRef(0); // subtle isometric angle adjustment

  // Trigger external [E] action & wave emote buttons
  useEffect(() => {
    if (interactTriggerSeq > 0) {
      unlockCampusAudio();
      interactActionRef.current?.();
    }
  }, [interactTriggerSeq]);

  useEffect(() => {
    if (emoteWaveSeq > 0) {
      unlockCampusAudio();
      playCampusSfx('ui_click');
      waveUntilRef.current = performance.now() + 1800;
    }
  }, [emoteWaveSeq]);

  // Keyboard listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      keysRef.current[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyE' || e.code === 'Space') {
        e.preventDefault();
        unlockCampusAudio();
        interactActionRef.current?.();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main Three.js World Mount & Loop
  useEffect(() => {
    const mount = containerRef.current;
    const overlay = overlayRef.current;
    if (!mount || !overlay) return;

    const { renderer, isSoftwareGl, maxAnisotropy, applyEnvironment } = createStudioRenderer(mount);
    const assets = new StudioAssetCache(maxAnisotropy);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#0F172A', 0.011);
    applyEnvironment(scene);

    const camera = new THREE.PerspectiveCamera(32, Math.max(1, mount.clientWidth) / Math.max(1, mount.clientHeight), 0.25, 160);

    // Warm Studio Diorama Lighting (matching Image 1)
    const hemiLight = new THREE.HemisphereLight('#E0F2FE', '#1E1B4B', 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF3DC', 1.65);
    keyLight.position.set(-18, 34, 24);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 90;
    keyLight.shadow.camera.left = -22;
    keyLight.shadow.camera.right = 22;
    keyLight.shadow.camera.top = 22;
    keyLight.shadow.camera.bottom = -22;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const rimLight = new THREE.DirectionalLight('#818CF8', 0.55);
    rimLight.position.set(22, 12, -20);
    scene.add(rimLight);

    // Scene Layer Groups
    const dioramaSlot = new THREE.Group();
    const actorsSlot = new THREE.Group();
    const dynamicSlot = new THREE.Group();
    scene.add(dioramaSlot, actorsSlot, dynamicSlot);

    // Animated Click-to-Walk Target Ring on Ground
    const targetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.4, 24),
      new THREE.MeshBasicMaterial({ color: '#FBBF24', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.position.y = 0.06;
    targetRing.visible = false;
    scene.add(targetRing);

    // Dynamic Route & Coin Pools
    const routeGroup = new THREE.Group();
    const coinGroup = new THREE.Group();
    const fxGroup = new THREE.Group();
    dynamicSlot.add(routeGroup, coinGroup, fxGroup);

    const coinMeshes = new Map<string, THREE.Mesh>();
    const activeShots: ActiveShot3D[] = [];
    const burstParticles: BurstParticle3D[] = [];
    const remoteRigs = new Map<string, RemoteChibiEntry>();
    const npcRigs: Array<{ id: string; name: string; floor: FloorId; rig: ChibiRig }> = [];

    // Self Chibi Rig
    let selfRig: ChibiRig | null = null;
    let selfAvatarSig = '';

    // Build Campus Staff NPCs (Floor-specific Helpers)
    const npcPalettes: Record<string, { skin: string; hair: string; outfit: string; house: string; hat?: string }> = {
      npc_principal: { skin: '#F1C27D', hair: '#475569', outfit: '#0F2547', house: 'Gold', hat: 'hat_grad' },
      npc_counselor: { skin: '#E0AC69', hair: '#3B2314', outfit: '#7C3AED', house: 'Sapphire' },
      npc_librarian: { skin: '#FFDBAC', hair: '#9A3412', outfit: '#047857', house: 'Emerald' },
      npc_coach: { skin: '#C68642', hair: '#0F172A', outfit: '#DC2626', house: 'Crimson', hat: 'hat_varsity' },
    };
    for (const npc of CAMPUS_NPCS) {
      const pal = npcPalettes[npc.id] || { skin: '#F1C27D', hair: '#1E293B', outfit: '#0F2547', house: 'Sapphire' };
      const rig = createChibiRig(
        assets,
        {
          skinTone: pal.skin,
          hairStyle: npc.id === 'npc_coach' ? 'spiky' : 'bob',
          hairColor: pal.hair,
          eyeStyle: 'cheerful',
          outfitStyle: npc.id === 'npc_coach' ? 'varsity' : 'uniform',
          uniformColor: pal.outfit,
          hat: pal.hat || null,
          accessory: npc.id === 'npc_librarian' ? 'acc_glasses' : null,
          pet: null,
        },
        pal.house,
        false,
      );
      rig.root.position.set(npc.x, 0, npc.y);
      npcRigs.push({ id: npc.id, name: npc.name, floor: npc.floor, rig });
    }

    // Current Built Diorama State Signature
    let currentFloorPlane: THREE.Mesh | null = null;
    let currentDoorBadges: DoorBadge3D[] = [];
    let builtSignature = '';

    const rebuildDioramaIfNeeded = () => {
      const st = stateRef.current;
      const customSig = `${(st.building.walls || []).length}:${(st.building.props || []).length}:${st.building.rooms.length}`;
      const nextSig = `${st.floor}|${st.insideRoom?.id || 'overworld'}|${st.timeWeather.phase}|${st.timeWeather.weather}|${customSig}`;
      if (nextSig === builtSignature) return;
      builtSignature = nextSig;

      while (dioramaSlot.children.length > 0) {
        dioramaSlot.remove(dioramaSlot.children[0]);
      }

      const activePhase = st.chaos.phaseOverride || st.timeWeather.phase;
      const activeWeather = st.chaos.weatherOverride || st.timeWeather.weather;
      const floorRooms = st.building.rooms.filter((r) => r.floor === st.floor);

      // Update studio atmospheric lighting by phase
      if (activePhase === 'night') {
        hemiLight.intensity = 0.45;
        keyLight.color.set('#BFDBFE');
        keyLight.intensity = 1.05;
        rimLight.color.set('#A855F7');
        rimLight.intensity = 0.72;
      } else if (activePhase === 'evening') {
        hemiLight.intensity = 0.62;
        keyLight.color.set('#FDBA74');
        keyLight.intensity = 1.45;
        rimLight.color.set('#818CF8');
        rimLight.intensity = 0.6;
      } else {
        hemiLight.intensity = 0.76;
        keyLight.color.set('#FFF3DC');
        keyLight.intensity = 1.65;
        rimLight.color.set('#818CF8');
        rimLight.intensity = 0.5;
      }

      if (st.insideRoom) {
        const roomCustom = getRoomCustomWallsAndProps(st.building, st.insideRoom);
        const res = buildRoomDiorama3D(
          assets,
          st.building,
          st.insideRoom,
          activePhase,
          roomCustom.walls,
          roomCustom.props,
          to3DProps(getInteriorProps(st.insideRoom)),
        );
        dioramaSlot.add(res.root);
        currentFloorPlane = res.floorPlaneMesh;
        currentDoorBadges = [];
      } else {
        const overCustom = getOverworldCustomWallsAndProps(st.building, st.floor, floorRooms);
        const res = buildOverworldDiorama3D(
          assets,
          st.building,
          st.floor,
          activePhase,
          activeWeather,
          overCustom.walls,
          overCustom.props,
          to3DProps(getOverworldProps(st.floor, floorRooms)),
        );
        dioramaSlot.add(res.root);
        currentFloorPlane = res.floorPlaneMesh;
        currentDoorBadges = res.doorBadges;
      }

      // Show/Hide Floor NPCs
      for (const npc of npcRigs) {
        const shouldShow = !st.insideRoom && st.floor === npc.floor;
        if (shouldShow && npc.rig.root.parent !== actorsSlot) {
          actorsSlot.add(npc.rig.root);
        } else if (!shouldShow && npc.rig.root.parent === actorsSlot) {
          actorsSlot.remove(npc.rig.root);
        }
      }
    };

    // Initial Resize & Observer
    const updateSize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(mount);

    // Raycaster & Pointer Interactions (Click-to-Walk + Right-Drag / Shift-Drag Subtle Isometric Orbit + Wheel Zoom)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number; button: number; shift: boolean } | null = null;
    let draggingOrbit = false;
    let lastOrbitX = 0;

    const onPointerDown = (e: PointerEvent) => {
      unlockCampusAudio();
      pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey };
      if (e.button === 2 || e.shiftKey || e.button === 1) {
        draggingOrbit = true;
        lastOrbitX = e.clientX;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingOrbit) return;
      const dx = e.clientX - lastOrbitX;
      lastOrbitX = e.clientX;
      yawOffsetRef.current = Math.max(-0.52, Math.min(0.52, yawOffsetRef.current - dx * 0.0045));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (draggingOrbit) {
        draggingOrbit = false;
        pointerDownPos = null;
        return;
      }
      if (!pointerDownPos || e.button !== 0) {
        pointerDownPos = null;
        return;
      }
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      pointerDownPos = null;
      if (moveDist > 8 || !currentFloorPlane) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(currentFloorPlane, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const st = stateRef.current;
        const gx = Math.max(0.9, Math.min(st.building.gridWidth - 0.9, pt.x));
        const gz = Math.max(0.9, Math.min(st.building.gridHeight - 0.9, pt.z));
        walkTargetRef.current = { x: gx, z: gz };
        targetRing.position.set(gx, 0.07, gz);
        targetRing.visible = true;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cb = callbacksRef.current.onZoomScaleChange;
      if (!cb) return;
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      const next = Math.max(0.65, Math.min(1.5, Math.round((stateRef.current.zoomScale + delta) * 20) / 20));
      cb(next);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const domEl = renderer.domElement;
    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('wheel', onWheel, { passive: false });
    domEl.addEventListener('contextmenu', onContextMenu);

    // Projected DOM Element Cache (zero React re-render per frame!)
    const badgeNodeMap = new Map<string, HTMLDivElement>();
    const nameplateNodeMap = new Map<string, HTMLDivElement>();
    const bubbleNodeMap = new Map<string, HTMLDivElement>();

    const getOrCreateDomTag = (
      map: Map<string, HTMLDivElement>,
      id: string,
      className: string,
    ): HTMLDivElement => {
      let el = map.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = className;
        overlay.appendChild(el);
        map.set(id, el);
      }
      return el;
    };

    const pruneDomTags = (map: Map<string, HTMLDivElement>, keepIds: Set<string>) => {
      for (const [id, el] of map.entries()) {
        if (!keepIds.has(id)) {
          el.remove();
          map.delete(id);
        }
      }
    };

    const spawnBurst = (gx: number, gz: number, color: string, count: number) => {
      const pGeo = assets.getGeometry('fx_spark', () => new THREE.SphereGeometry(0.08, 6, 5));
      const pMat = assets.stdMaterial(color, 0.35, 0.1);
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(pGeo, pMat);
        m.position.set(gx, 0.75, gz);
        fxGroup.add(m);
        const ang = (Math.PI * 2 * i) / Math.max(1, count) + Math.random() * 0.5;
        const spd = 1.6 + Math.random() * 1.8;
        burstParticles.push({
          mesh: m,
          vx: Math.cos(ang) * spd,
          vy: 2.2 + Math.random() * 1.6,
          vz: Math.sin(ang) * spd,
          life: 0.75,
          maxLife: 0.75,
        });
      }
    };

    // Camera & Player Simulation State
    const localPos = { x: 6, z: 10.7, dir: 'down' as LivePlayer['dir'], facingRad: 0, floor };
    const camPos = new THREE.Vector3(-8, 15, 22);
    const camTarget = new THREE.Vector3(6, 0.8, 10.7);
    let camInitialized = false;
    let lastRouteSig = '';
    let lastTime = performance.now();
    let lastNetworkEmit = 0;
    let lastStepSfxAt = 0;
    let rafId = 0;
    let disposed = false;

    const projVec = new THREE.Vector3();

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext();
      const sync = gl instanceof WebGL2RenderingContext ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (sync && gl instanceof WebGL2RenderingContext) {
        gl.flush();
        const poll = () => {
          if (disposed) {
            gl.deleteSync(sync);
            return;
          }
          const st = gl.clientWaitSync(sync, 0, 0);
          if (st === gl.TIMEOUT_EXPIRED) {
            setTimeout(poll, 16);
          } else {
            gl.deleteSync(sync);
            cb();
          }
        };
        setTimeout(poll, 80);
      } else {
        setTimeout(cb, 80);
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = now / 1000;
      const st = stateRef.current;

      rebuildDioramaIfNeeded();

      const floorRooms = st.building.rooms.filter((r) => r.floor === st.floor);
      const overworldCustom = getOverworldCustomWallsAndProps(st.building, st.floor, floorRooms);
      const interiorCustom = st.insideRoom
        ? getRoomCustomWallsAndProps(st.building, st.insideRoom)
        : { walls: [], props: [] };
      const activeProps = st.insideRoom ? getInteriorProps(st.insideRoom) : getOverworldProps(st.floor, floorRooms);

      // Handle Room Entry / Exit Positioning
      let snapCam = false;
      const currentInsideId = st.insideRoom ? st.insideRoom.id : null;
      if (prevInsideIdRef.current !== currentInsideId) {
        const prevId = prevInsideIdRef.current;
        prevInsideIdRef.current = currentInsideId;
        sittingPropIdRef.current = null;
        walkTargetRef.current = null;
        targetRing.visible = false;
        doorCooldownUntilRef.current = now + 950;
        snapCam = true;

        if (st.insideRoom) {
          localPos.x = 16;
          localPos.z = 15.8;
          localPos.dir = 'up';
          localPos.facingRad = Math.PI;
        } else if (prevId) {
          const prevRoom = st.building.rooms.find((r) => r.id === prevId);
          if (prevRoom) {
            const out = getOutsideDoorSpot(prevRoom, st.building.gridWidth, st.building.gridHeight);
            localPos.x = out.x;
            localPos.z = out.y;
            localPos.dir = 'down';
            localPos.facingRad = 0;
          }
        }
      }

      const me = st.players.find((p) => p.id === st.selfId);
      if (localPos.floor !== st.floor) {
        localPos.floor = st.floor;
        sittingPropIdRef.current = null;
        walkTargetRef.current = null;
        targetRing.visible = false;
        snapCam = true;
        if (!st.insideRoom && me && me.floor === st.floor) {
          localPos.x = me.x;
          localPos.z = me.y;
        }
      }

      if (!st.insideRoom && !sittingPropIdRef.current) {
        for (const r of floorRooms) {
          if (pointHitsBox(localPos.x, localPos.z, PLAYER_RADIUS * 0.8, r)) {
            const safe = getOutsideDoorSpot(r, st.building.gridWidth, st.building.gridHeight);
            localPos.x = safe.x;
            localPos.z = safe.y;
            break;
          }
        }
      }

      // Camera Azimuth for Screen-Aligned Isometric Controls (oriented Right-Up / North-East)
      const baseAzimuth = -Math.PI * 0.25 + yawOffsetRef.current;
      const forwardXZ = { x: -Math.sin(baseAzimuth), z: -Math.cos(baseAzimuth) };
      const rightXZ = { x: Math.cos(baseAzimuth), z: -Math.sin(baseAzimuth) };

      let isMoving = false;
      if (me && !me.frozen) {
        let inX = 0;
        let inY = 0;
        let speedScale = 1;
        const k = keysRef.current;
        if (k['KeyW'] || k['ArrowUp']) inY -= 1;
        if (k['KeyS'] || k['ArrowDown']) inY += 1;
        if (k['KeyA'] || k['ArrowLeft']) inX -= 1;
        if (k['KeyD'] || k['ArrowRight']) inX += 1;
        if (st.dpadDir) {
          inX += st.dpadDir.dx;
          inY += st.dpadDir.dy;
        }
        if (st.joystickInput && (st.joystickInput.dx !== 0 || st.joystickInput.dy !== 0)) {
          inX += st.joystickInput.dx;
          inY += st.joystickInput.dy;
          speedScale = st.joystickInput.speedMultiplier ?? 1;
        }

        if (inX !== 0 || inY !== 0) {
          if (sittingPropIdRef.current) {
            sittingPropIdRef.current = null;
            playCampusSfx('stand');
          }
          walkTargetRef.current = null;
          targetRing.visible = false;
          isMoving = true;

          const worldDx = -inY * forwardXZ.x + inX * rightXZ.x;
          const worldDz = -inY * forwardXZ.z + inX * rightXZ.z;
          const len = Math.hypot(worldDx, worldDz) || 1;
          const mag = st.joystickInput && !st.dpadDir && !Object.values(k).some(Boolean) ? Math.min(1, Math.hypot(inX, inY)) : 1;
          const baseSpeed = (st.chaos.speedBoost ? 9.5 : 5.6) * speedScale;
          const rawX = Math.max(0.7, Math.min(st.building.gridWidth - 0.7, localPos.x + (worldDx / len) * mag * baseSpeed * dt));
          const rawZ = Math.max(0.7, Math.min(st.building.gridHeight - 0.7, localPos.z + (worldDz / len) * mag * baseSpeed * dt));

          const resolved = st.insideRoom
            ? resolveInteriorStep(
                localPos.x,
                localPos.z,
                rawX,
                rawZ,
                st.insideRoom,
                st.building.gridWidth,
                interiorCustom.walls,
                interiorCustom.props,
              )
            : resolveOverworldStep(
                localPos.x,
                localPos.z,
                rawX,
                rawZ,
                floorRooms,
                overworldCustom.walls,
                overworldCustom.props,
              );

          localPos.x = resolved.x;
          localPos.z = resolved.y;
          localPos.facingRad = Math.atan2(worldDx, worldDz);
          if (Math.abs(worldDx) > Math.abs(worldDz)) localPos.dir = worldDx > 0 ? 'right' : 'left';
          else localPos.dir = worldDz > 0 ? 'down' : 'up';
        } else if (walkTargetRef.current) {
          if (sittingPropIdRef.current) {
            sittingPropIdRef.current = null;
            playCampusSfx('stand');
          }
          const tdx = walkTargetRef.current.x - localPos.x;
          const tdz = walkTargetRef.current.z - localPos.z;
          const dist = Math.hypot(tdx, tdz);
          if (dist < 0.22) {
            walkTargetRef.current = null;
            targetRing.visible = false;
          } else {
            isMoving = true;
            const baseSpeed = st.chaos.speedBoost ? 9.5 : 5.6;
            const rawX = localPos.x + (tdx / dist) * baseSpeed * dt;
            const rawZ = localPos.z + (tdz / dist) * baseSpeed * dt;
            const resolved = st.insideRoom
              ? resolveInteriorStep(
                  localPos.x,
                  localPos.z,
                  rawX,
                  rawZ,
                  st.insideRoom,
                  st.building.gridWidth,
                  interiorCustom.walls,
                  interiorCustom.props,
                )
              : resolveOverworldStep(
                  localPos.x,
                  localPos.z,
                  rawX,
                  rawZ,
                  floorRooms,
                  overworldCustom.walls,
                  overworldCustom.props,
                );
            if (Math.hypot(resolved.x - localPos.x, resolved.y - localPos.z) < 0.004) {
              walkTargetRef.current = null;
              targetRing.visible = false;
            } else {
              localPos.x = resolved.x;
              localPos.z = resolved.y;
              localPos.facingRad = Math.atan2(tdx, tdz);
              if (Math.abs(tdx) > Math.abs(tdz)) localPos.dir = tdx > 0 ? 'right' : 'left';
              else localPos.dir = tdz > 0 ? 'down' : 'up';
            }
          }
        }

        // Footstep Audio
        if (isMoving && !sittingPropIdRef.current && now - lastStepSfxAt > 275) {
          lastStepSfxAt = now;
          const floorObj = getBuildingFloors(st.building).find((f) => f.id === st.floor);
          if (st.insideRoom?.category === 'court' || floorObj?.outdoor) playCampusSfx('step_court');
          else if (['library', 'lounge', 'lobby'].includes(st.insideRoom?.category || '')) playCampusSfx('step_wood');
          else if (!st.insideRoom && st.floor === 'G' && (localPos.z < 8.1 || localPos.z > 12.9)) playCampusSfx('step_grass');
          else playCampusSfx('step_tile');
        }

        // Auto Doors & Floor Pads
        if (now > doorCooldownUntilRef.current && !sittingPropIdRef.current) {
          if (st.insideRoom) {
            if (Math.abs(localPos.x - 16) < 1.65 && localPos.z > 17.2) {
              doorCooldownUntilRef.current = now + 950;
              const out = getOutsideDoorSpot(st.insideRoom, st.building.gridWidth, st.building.gridHeight);
              playCampusSfx('door_exit');
              callbacksRef.current.onExitRoom(out.x, out.y);
            } else if (st.insideRoom.category === 'stairs' || st.insideRoom.category === 'elevator') {
              const order = getBuildingFloors(st.building).map((f) => f.id);
              const idx = order.indexOf(st.floor);
              if (Math.hypot(localPos.x - 11, localPos.z - 8.5) < 1.6 && idx < order.length - 1) {
                doorCooldownUntilRef.current = now + 1100;
                playCampusSfx('teleport');
                callbacksRef.current.onFloorStep(order[idx + 1]);
              } else if (Math.hypot(localPos.x - 21, localPos.z - 8.5) < 1.6 && idx > 0) {
                doorCooldownUntilRef.current = now + 1100;
                playCampusSfx('teleport');
                callbacksRef.current.onFloorStep(order[idx - 1]);
              }
            } else if (st.insideRoom.minigameId && Math.hypot(localPos.x - 16, localPos.z - 13.3) < 1.45) {
              doorCooldownUntilRef.current = now + 1800;
              playCampusSfx('success');
              callbacksRef.current.onRoomAction(st.insideRoom.id);
            }
          } else {
            for (const r of floorRooms) {
              if (Math.hypot(localPos.x - r.doorX, localPos.z - r.doorY) < 0.72) {
                doorCooldownUntilRef.current = now + 950;
                playCampusSfx('door_open');
                callbacksRef.current.onEnterRoom(r);
                break;
              }
            }
          }
        }

        // Network Sync
        if (isMoving && now - lastNetworkEmit > 55) {
          lastNetworkEmit = now;
          if (st.insideRoom) {
            const normX = localPos.x / st.building.gridWidth;
            const normY = localPos.z / st.building.gridHeight;
            const wx = st.insideRoom.x + 0.5 + normX * Math.max(1, st.insideRoom.w - 1);
            const wy = st.insideRoom.y + 0.5 + normY * Math.max(1, st.insideRoom.h - 1);
            callbacksRef.current.onMove(wx, wy, localPos.dir);
          } else {
            callbacksRef.current.onMove(localPos.x, localPos.z, localPos.dir);
          }
        }

        // Collect Coins
        if (!st.insideRoom) {
          for (const drop of st.chaos.coinDrops) {
            if (drop.floor === st.floor && Math.hypot(drop.x - localPos.x, drop.y - localPos.z) < 0.9) {
              playCampusSfx('coin');
              spawnBurst(drop.x, drop.y, '#F59E0B', 8);
              callbacksRef.current.onCollectCoin(drop.id);
            }
          }
        }
      }

      // Evaluate Nearby Interactive Prompt
      let bestPrompt: NearbyPrompt | null = null;
      let bestHandler: (() => void) | null = null;
      if (sittingPropIdRef.current) {
        bestPrompt = { id: 'stand_up', label: 'Stand Up', kind: 'sit' };
        bestHandler = () => {
          sittingPropIdRef.current = null;
          playCampusSfx('stand');
        };
      } else {
        let closestProp: InteractiveProp | null = null;
        let closestDist = 99;
        for (const prop of activeProps) {
          const d = Math.hypot(localPos.x - prop.x, localPos.z - prop.y);
          if (d <= (prop.reach ?? 1.7) && d < closestDist) {
            closestDist = d;
            closestProp = prop;
          }
        }
        if (closestProp) {
          const prop = closestProp;
          bestPrompt = { id: prop.id, label: prop.label, kind: prop.kind };
          bestHandler = () => {
            if (prop.kind === 'sit' && prop.seatX !== undefined && prop.seatY !== undefined) {
              sittingPropIdRef.current = prop.id;
              localPos.x = prop.seatX;
              localPos.z = prop.seatY;
              localPos.dir = prop.seatDir || 'down';
              localPos.facingRad = dirToRad(localPos.dir);
              walkTargetRef.current = null;
              targetRing.visible = false;
              playCampusSfx('sit');
              spawnBurst(localPos.x, localPos.z, '#F59E0B', 5);
            } else if (prop.kind === 'hoop') {
              playCampusSfx('hoop_shoot');
              const bMesh = new THREE.Mesh(
                assets.getGeometry('bball_geo', () => new THREE.SphereGeometry(0.18, 12, 10)),
                assets.stdMaterial('#EA580C', 0.48, 0.05),
              );
              bMesh.castShadow = true;
              fxGroup.add(bMesh);
              activeShots.push({
                mesh: bMesh,
                startX: localPos.x,
                startZ: localPos.z,
                targetX: prop.x,
                targetZ: prop.y,
                progress: 0,
                scored: Math.random() > 0.22,
                swished: false,
              });
            } else if (prop.kind === 'board') {
              playCampusSfx('board_peek');
              spawnBurst(prop.x, prop.y, '#38BDF8', 6);
              callbacksRef.current.onBoardInteract?.(st.insideRoom ? st.insideRoom.name : `Floor ${st.floor} Board`);
            } else if (prop.kind === 'locker') {
              playCampusSfx('locker');
              spawnBurst(prop.x, prop.y, '#60A5FA', 6);
              callbacksRef.current.onToast?.('Checked hallway locker!');
            } else if (prop.kind === 'fountain') {
              playCampusSfx('fountain');
              spawnBurst(prop.x, prop.y, '#38BDF8', 10);
              callbacksRef.current.onToast?.('Splashed cool water at the HHCA Courtyard Fountain.');
            } else if (prop.kind === 'piano') {
              playCampusSfx('piano');
              spawnBurst(prop.x, prop.y, '#F59E0B', 6);
            } else if (prop.kind === 'canteen') {
              playCampusSfx('canteen_snack');
              spawnBurst(prop.x, prop.y, '#F97316', 8);
              callbacksRef.current.onToast?.('Grabbed a warm snack from the Canteen counter!');
            }
          };
        } else if (st.insideRoom) {
          if (st.insideRoom.minigameId && Math.hypot(localPos.x - 16, localPos.z - 13.3) < 2.2) {
            const roomId = st.insideRoom.id;
            bestPrompt = { id: 'station', label: 'Use Room Activity', kind: 'minigame' };
            bestHandler = () => {
              playCampusSfx('success');
              callbacksRef.current.onRoomAction(roomId);
            };
          } else if (Math.hypot(localPos.x - 16, localPos.z - 17.8) < 2.5) {
            const r = st.insideRoom;
            bestPrompt = { id: 'exit_door', label: 'Exit to Hallway', kind: 'door' };
            bestHandler = () => {
              const out = getOutsideDoorSpot(r, st.building.gridWidth, st.building.gridHeight);
              doorCooldownUntilRef.current = performance.now() + 900;
              playCampusSfx('door_exit');
              callbacksRef.current.onExitRoom(out.x, out.y);
            };
          }
        } else {
          const nearDoorRoom = floorRooms.find((r) => Math.hypot(localPos.x - r.doorX, localPos.z - r.doorY) < 1.9);
          if (nearDoorRoom) {
            bestPrompt = { id: `door_${nearDoorRoom.id}`, label: `Enter ${nearDoorRoom.name}`, kind: 'door' };
            bestHandler = () => {
              doorCooldownUntilRef.current = performance.now() + 900;
              playCampusSfx('door_open');
              callbacksRef.current.onEnterRoom(nearDoorRoom);
            };
          }
        }
      }
      interactActionRef.current = bestHandler;
      if (nearbyPromptRef.current?.id !== bestPrompt?.id || nearbyPromptRef.current?.label !== bestPrompt?.label) {
        nearbyPromptRef.current = bestPrompt;
        callbacksRef.current.onNearbyPromptChange?.(bestPrompt);
      }

      // Pulse Walk Target Ring
      if (targetRing.visible) {
        const s = 0.88 + Math.sin(elapsed * 8) * 0.14;
        targetRing.scale.setScalar(s);
      }

      // Sync 3D Coins on Floor
      const visibleCoinIds = new Set<string>();
      if (!st.insideRoom) {
        for (const drop of st.chaos.coinDrops) {
          if (drop.floor !== st.floor) continue;
          visibleCoinIds.add(drop.id);
          let cm = coinMeshes.get(drop.id);
          if (!cm) {
            cm = new THREE.Mesh(
              assets.getGeometry('coin_disc', () => new THREE.CylinderGeometry(0.28, 0.28, 0.08, 16)),
              assets.getMaterial(
                'coin_gold',
                () => new THREE.MeshStandardMaterial({ color: '#FBBF24', emissive: '#D97706', emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.25 }),
              ),
            );
            cm.rotation.x = Math.PI / 2;
            cm.castShadow = true;
            coinGroup.add(cm);
            coinMeshes.set(drop.id, cm);
          }
          cm.position.set(drop.x, 0.45 + Math.sin(elapsed * 4 + drop.x) * 0.12, drop.y);
          cm.rotation.z = elapsed * 2.5;
        }
      }
      for (const [cid, cm] of coinMeshes.entries()) {
        if (!visibleCoinIds.has(cid)) {
          coinGroup.remove(cm);
          coinMeshes.delete(cid);
        }
      }

      // Sync 3D GPS Route Ribbon
      const activeStep = st.routeSteps.find((s) => s.floor === st.floor);
      const routePts = activeStep?.points || [];
      const routeSig = st.insideRoom ? 'in' : `${st.floor}:${routePts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(';')}`;
      if (routeSig !== lastRouteSig) {
        lastRouteSig = routeSig;
        while (routeGroup.children.length > 0) routeGroup.remove(routeGroup.children[0]);
        if (!st.insideRoom && routePts.length > 1) {
          const rMat = assets.getMaterial(
            'route_dot_mat',
            () => new THREE.MeshStandardMaterial({ color: '#38BDF8', emissive: '#0284C7', emissiveIntensity: 0.7 }),
          );
          const rGeo = assets.getGeometry('route_dot_geo', () => new THREE.SphereGeometry(0.11, 8, 6));
          for (let i = 0; i < routePts.length - 1; i++) {
            const a = routePts[i];
            const b = routePts[i + 1];
            const segLen = Math.hypot(b.x - a.x, b.y - a.y);
            const steps = Math.max(1, Math.floor(segLen * 1.6));
            for (let k = 0; k < steps; k++) {
              const t = k / steps;
              const dot = new THREE.Mesh(rGeo, rMat);
              dot.position.set(a.x + (b.x - a.x) * t, 0.14, a.y + (b.y - a.y) * t);
              routeGroup.add(dot);
            }
          }
        }
      }

      // Update Basketball Shots
      for (let i = activeShots.length - 1; i >= 0; i--) {
        const s = activeShots[i];
        s.progress += dt * 1.45;
        if (s.progress >= 1) {
          fxGroup.remove(s.mesh);
          activeShots.splice(i, 1);
          continue;
        }
        const t = s.progress;
        const bx = s.startX + (s.targetX - s.startX) * t;
        const bz = s.startZ + (s.targetZ - s.startZ) * t;
        const arcY = 0.9 + Math.sin(t * Math.PI) * 2.7;
        s.mesh.position.set(bx, arcY, bz);
        if (t > 0.78 && !s.swished) {
          s.swished = true;
          if (s.scored) {
            playCampusSfx('hoop_swish');
            spawnBurst(s.targetX, s.targetZ, '#FBBF24', 10);
            callbacksRef.current.onToast?.('Swish! +2 points at the court!');
          } else {
            playCampusSfx('stand');
            spawnBurst(s.targetX, s.targetZ, '#94A3B8', 5);
          }
        }
      }

      // Update Burst Particles
      for (let i = burstParticles.length - 1; i >= 0; i--) {
        const bp = burstParticles[i];
        bp.life -= dt;
        if (bp.life <= 0) {
          fxGroup.remove(bp.mesh);
          burstParticles.splice(i, 1);
          continue;
        }
        bp.vy -= 7.5 * dt;
        bp.mesh.position.x += bp.vx * dt;
        bp.mesh.position.y = Math.max(0.05, bp.mesh.position.y + bp.vy * dt);
        bp.mesh.position.z += bp.vz * dt;
        bp.mesh.scale.setScalar(Math.max(0.1, bp.life / bp.maxLife));
      }

      // Self Chibi Rig Setup & Animation
      const chaosScale = st.chaos.giantMode ? 1.42 : st.chaos.tinyMode ? 0.65 : 1;
      if (me) {
        const sig = makeAvatarSig(me.avatar, me.house);
        if (!selfRig) {
          selfRig = createChibiRig(assets, me.avatar, me.house, true);
          actorsSlot.add(selfRig.root);
          selfAvatarSig = sig;
        } else if (sig !== selfAvatarSig) {
          selfRig.updateAvatar(me.avatar, me.house, true);
          selfAvatarSig = sig;
        }
        selfRig.root.position.set(localPos.x, 0, localPos.z);
        selfRig.animate(dt, elapsed, {
          isMoving,
          isSitting: Boolean(sittingPropIdRef.current),
          isWaving: now < waveUntilRef.current,
          lowGravity: st.chaos.lowGravity,
          facingRad: localPos.facingRad,
          scaleMultiplier: chaosScale,
        });
      }

      // Remote Peer Chibi Rigs
      const activeRemoteIds = new Set<string>();
      for (const p of st.players) {
        if (p.id === st.selfId || p.floor !== st.floor) continue;
        if (st.insideRoom && p.roomId !== st.insideRoom.id) continue;
        if (!st.insideRoom && p.roomId) continue;

        let targetX = p.x;
        let targetZ = p.y;
        if (st.insideRoom && p.roomId === st.insideRoom.id) {
          const nx = Math.max(0, Math.min(1, (p.x - st.insideRoom.x - 0.5) / Math.max(1, st.insideRoom.w - 1)));
          const ny = Math.max(0, Math.min(1, (p.y - st.insideRoom.y - 0.5) / Math.max(1, st.insideRoom.h - 1)));
          targetX = 2.2 + nx * 27.6;
          targetZ = 3.3 + ny * 13.4;
        }

        activeRemoteIds.add(p.id);
        const sig = makeAvatarSig(p.avatar, p.house);
        let entry = remoteRigs.get(p.id);
        if (!entry) {
          const rig = createChibiRig(assets, p.avatar, p.house, false);
          rig.root.position.set(targetX, 0, targetZ);
          actorsSlot.add(rig.root);
          entry = { rig, x: targetX, z: targetZ, facingRad: dirToRad(p.dir), avatarSig: sig };
          remoteRigs.set(p.id, entry);
        } else if (sig !== entry.avatarSig) {
          entry.rig.updateAvatar(p.avatar, p.house, false);
          entry.avatarSig = sig;
        }

        const dx = targetX - entry.x;
        const dz = targetZ - entry.z;
        const moved = Math.hypot(dx, dz) > 0.04;
        entry.x += dx * Math.min(1, dt * 10);
        entry.z += dz * Math.min(1, dt * 10);
        entry.facingRad = moved ? Math.atan2(dx, dz) : dirToRad(p.dir);
        entry.rig.root.position.set(entry.x, 0, entry.z);
        entry.rig.animate(dt, elapsed, {
          isMoving: moved,
          isSitting: false,
          isWaving: false,
          lowGravity: st.chaos.lowGravity,
          facingRad: entry.facingRad,
          scaleMultiplier: chaosScale,
        });
      }
      for (const [rid, entry] of remoteRigs.entries()) {
        if (!activeRemoteIds.has(rid)) {
          actorsSlot.remove(entry.rig.root);
          entry.rig.dispose();
          remoteRigs.delete(rid);
        }
      }

      // Animate Active Floor NPCs
      if (!st.insideRoom) {
        for (const npc of npcRigs) {
          if (npc.floor !== st.floor) continue;
          npc.rig.animate(dt, elapsed, {
            isMoving: false,
            isSitting: false,
            isWaving: Math.sin(elapsed * 0.7 + npc.rig.root.position.x) > 0.75,
            lowGravity: false,
            facingRad: 0,
          });
        }
      }

      // Isometric Cutaway Camera Follow / Overview Framing (oriented Right-Up / North-East)
      const clampedZoom = Math.max(0.65, Math.min(1.5, st.zoomScale));
      const az = -Math.PI * 0.25 + yawOffsetRef.current;
      let desiredTx: number;
      let desiredTy: number;
      let desiredTz: number;
      let dist: number;
      let elev: number;

      if (st.cameraMode === 'overview') {
        desiredTx = st.building.gridWidth / 2;
        desiredTy = 0.6;
        desiredTz = st.building.gridHeight / 2;
        dist = 33 / Math.max(0.75, Math.min(1.25, camera.aspect * 0.75));
        elev = dist * 0.78;
      } else if (st.insideRoom) {
        // Focus Room Diorama cleanly centered with slight follow around the player
        const roomCx = st.building.gridWidth / 2;
        const roomCz = 10.7;
        desiredTx = roomCx + (localPos.x - roomCx) * 0.35;
        desiredTy = 1.05;
        desiredTz = roomCz + (localPos.z - roomCz) * 0.35;
        dist = 20.5 / clampedZoom;
        elev = 14.8 / clampedZoom;
      } else {
        desiredTx = localPos.x;
        desiredTy = 0.85;
        desiredTz = localPos.z;
        dist = 13.8 / clampedZoom;
        elev = 11.2 / clampedZoom;
      }

      const desiredCamX = desiredTx + Math.sin(az) * dist;
      const desiredCamZ = desiredTz + Math.cos(az) * dist;
      const desiredCamY = desiredTy + elev;

      const lerpAlpha = snapCam || !camInitialized ? 1 : Math.min(1, dt * 8.5);
      camInitialized = true;
      camTarget.lerp(new THREE.Vector3(desiredTx, desiredTy, desiredTz), lerpAlpha);
      camPos.lerp(new THREE.Vector3(desiredCamX, desiredCamY, desiredCamZ), lerpAlpha);

      camera.position.copy(camPos);
      camera.lookAt(camTarget);

      // Keep shadow frustum centered near camera target for crisp shadows
      keyLight.position.set(camTarget.x - 18, 34, camTarget.z + 22);
      keyLight.target.position.copy(camTarget);
      keyLight.target.updateMatrixWorld();

      renderer.render(scene, camera);

      // Update Projected 2D DOM Labels (Room Badges, Player Nameplates, Speech Bubbles)
      const viewW = mount.clientWidth;
      const viewH = mount.clientHeight;
      const keepBadges = new Set<string>();
      const keepNames = new Set<string>();
      const keepBubbles = new Set<string>();

      const recentChatMap = new Map<string, string>();
      const cutoff = Date.now() - 5500;
      for (const m of st.chatMessages) {
        if (m.createdAt >= cutoff) recentChatMap.set(m.senderId, m.text);
      }

      const projectPoint = (worldVec: THREE.Vector3): { sx: number; sy: number } | null => {
        projVec.copy(worldVec).project(camera);
        if (projVec.z > 1 || projVec.z < -1) return null;
        const sx = (projVec.x * 0.5 + 0.5) * viewW;
        const sy = (-projVec.y * 0.5 + 0.5) * viewH;
        if (sx < -80 || sx > viewW + 80 || sy < -60 || sy > viewH + 60) return null;
        return { sx, sy };
      };

      // Room Badges on Overworld
      if (!st.insideRoom) {
        for (const db of currentDoorBadges) {
          db.anchor.getWorldPosition(projVec);
          const pos = projectPoint(projVec);
          if (!pos) continue;
          keepBadges.add(db.room.id);
          const el = getOrCreateDomTag(
            badgeNodeMap,
            db.room.id,
            'pointer-events-none absolute left-0 top-0 -translate-x-1/2 -translate-y-full rounded-md border border-white/20 bg-slate-950/85 px-2 py-0.5 text-[10px] font-bold text-slate-100 shadow whitespace-nowrap',
          );
          const occ = st.occupancy[db.room.id] || 0;
          el.textContent = occ > 0 ? `${db.room.name} (${occ})` : db.room.name;
          el.style.transform = `translate3d(${Math.round(pos.sx)}px, ${Math.round(pos.sy)}px, 0) translate(-50%, -100%)`;
        }
      }

      // Helper for Actor Nameplate + Bubble
      const renderActorLabel = (id: string, label: string, isSelfLabel: boolean, headAnchor: THREE.Object3D, speech?: string) => {
        headAnchor.getWorldPosition(projVec);
        const pos = projectPoint(projVec);
        if (!pos) return;

        keepNames.add(id);
        const nameEl = getOrCreateDomTag(
          nameplateNodeMap,
          id,
          `pointer-events-none absolute left-0 top-0 rounded px-1.5 py-0.5 text-[10px] font-bold shadow whitespace-nowrap ${
            isSelfLabel ? 'bg-amber-500 text-slate-950' : 'bg-slate-950/85 text-white border border-white/15'
          }`,
        );
        nameEl.textContent = label;
        nameEl.style.transform = `translate3d(${Math.round(pos.sx)}px, ${Math.round(pos.sy - 6)}px, 0) translate(-50%, -100%)`;

        if (speech) {
          keepBubbles.add(id);
          const bEl = getOrCreateDomTag(
            bubbleNodeMap,
            id,
            'pointer-events-none absolute left-0 top-0 max-w-[180px] truncate rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-900 shadow-lg',
          );
          bEl.textContent = speech;
          bEl.style.transform = `translate3d(${Math.round(pos.sx)}px, ${Math.round(pos.sy - 28)}px, 0) translate(-50%, -100%)`;
        }
      };

      if (me && selfRig) {
        renderActorLabel(me.id, me.displayName.split(' ')[0], true, selfRig.headAnchor, recentChatMap.get(me.id));
      }
      for (const p of st.players) {
        if (p.id === st.selfId) continue;
        const entry = remoteRigs.get(p.id);
        if (entry) {
          renderActorLabel(p.id, p.displayName.split(' ')[0], false, entry.rig.headAnchor, recentChatMap.get(p.id));
        }
      }
      if (!st.insideRoom) {
        for (const npc of npcRigs) {
          if (npc.floor !== st.floor) continue;
          renderActorLabel(npc.id, npc.name, false, npc.rig.headAnchor);
        }
      }

      pruneDomTags(badgeNodeMap, keepBadges);
      pruneDomTags(nameplateNodeMap, keepNames);
      pruneDomTags(bubbleNodeMap, keepBubbles);

      if (isSoftwareGl) {
        afterDraw(() => {
          rafId = requestAnimationFrame(tick);
        });
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      domEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('wheel', onWheel);
      domEl.removeEventListener('contextmenu', onContextMenu);

      selfRig?.dispose();
      for (const entry of remoteRigs.values()) entry.rig.dispose();
      for (const npc of npcRigs) npc.rig.dispose();
      assets.dispose();
      renderer.dispose();
      if (domEl.parentNode === mount) mount.removeChild(domEl);
      while (overlay.firstChild) overlay.removeChild(overlay.firstChild);
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden select-none touch-none bg-[radial-gradient(circle_at_50%_35%,#2B244D_0%,#161830_52%,#0B1120_100%)]">
      <div ref={containerRef} className="absolute inset-0" />
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden" />
      <div className="pointer-events-none absolute bottom-16 left-3 hidden sm:block rounded-md bg-slate-950/60 px-2 py-1 text-[10px] font-medium text-slate-300/90">
        Click floor to walk · Right-drag or Shift+drag to tilt · Scroll to zoom
      </div>
    </div>
  );
};
