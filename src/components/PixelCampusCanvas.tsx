import React, { useEffect, useRef } from 'react';
import { CAMPUS_NPCS } from '../data/campusCatalog';
import type { WaypointStep } from '../lib/pathfinding';
import { playCampusSfx, unlockCampusAudio } from '../lib/soundEngine';
import {
  getBuildingFloors,
  type BuildingConfig,
  type CampusProp,
  type CampusRoom,
  type CampusWall,
  type ChaosState,
  type ChatMessage,
  type DayPhase,
  type EmergencyState,
  type FloorId,
  type LivePlayer,
  type WeatherType,
} from '../types/campus';

export interface JoystickVector {
  dx: number;
  dy: number;
  speedMultiplier?: number;
}

export interface NearbyPrompt {
  id: string;
  label: string;
  kind: 'door' | 'sit' | 'hoop' | 'board' | 'locker' | 'fountain' | 'piano' | 'canteen' | 'stairs' | 'minigame';
}

interface SolidRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type PropKind = 'sit' | 'hoop' | 'board' | 'locker' | 'fountain' | 'piano' | 'canteen';

interface InteractiveProp {
  id: string;
  kind: PropKind;
  label: string;
  x: number;
  y: number;
  seatX?: number;
  seatY?: number;
  seatDir?: LivePlayer['dir'];
  reach?: number;
}

interface FloatingParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text?: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

interface BasketballShot {
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  progress: number; // 0..1
  scored: boolean;
  swished: boolean;
}

interface PixelCampusCanvasProps {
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
  zoomScale?: number; // Multiplier around 3.2x close-up (default 1.0)
  onZoomScaleChange?: (next: number) => void;
}

const TILE = 32;
const PLAYER_RADIUS = 0.32;

const HOUSE_COLORS: Record<string, string> = {
  Sapphire: '#2563EB',
  Gold: '#F59E0B',
  Crimson: '#EF4444',
  Emerald: '#10B981',
};

export function getOutsideDoorSpot(room: CampusRoom, gridW: number, gridH: number): { x: number; y: number } {
  let ox = room.doorX;
  let oy = room.doorY;
  if (Math.abs(room.doorY - room.y) <= 0.6) {
    oy = room.doorY - 1.15;
  } else if (Math.abs(room.doorY - (room.y + room.h)) <= 0.6) {
    oy = room.doorY + 1.15;
  } else if (Math.abs(room.doorX - room.x) <= 0.6) {
    ox = room.doorX - 1.15;
  } else if (Math.abs(room.doorX - (room.x + room.w)) <= 0.6) {
    ox = room.doorX + 1.15;
  } else {
    oy = room.y > 10 ? room.y - 1.15 : room.y + room.h + 1.15;
  }
  return {
    x: Math.max(0.8, Math.min(gridW - 0.8, ox)),
    y: Math.max(0.8, Math.min(gridH - 0.8, oy)),
  };
}

function getInteriorColliders(room: CampusRoom): SolidRect[] {
  const boxes: SolidRect[] = [];
  if (room.category === 'classroom' || room.category === 'lab') {
    boxes.push({ x: 5.5, y: 5.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 13.75, y: 5.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 22, y: 5.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 5.5, y: 10.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 13.75, y: 10.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 22, y: 10.2, w: 4.5, h: 1.6 });
  } else if (room.category === 'library') {
    boxes.push({ x: 4, y: 3.4, w: 6, h: 1.5 });
    boxes.push({ x: 22, y: 3.4, w: 6, h: 1.5 });
    boxes.push({ x: 7, y: 9.2, w: 3.5, h: 2.2 });
    boxes.push({ x: 21.5, y: 9.2, w: 3.5, h: 2.2 });
  } else if (room.category === 'canteen') {
    boxes.push({ x: 4, y: 4.0, w: 24, h: 1.8 });
    boxes.push({ x: 6, y: 9.8, w: 4.2, h: 2.0 });
    boxes.push({ x: 21.8, y: 9.8, w: 4.2, h: 2.0 });
  } else if (room.category === 'lobby' || room.category === 'lounge') {
    boxes.push({ x: 5.5, y: 6.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 22, y: 6.2, w: 4.5, h: 1.6 });
    boxes.push({ x: 14.2, y: 9.2, w: 3.6, h: 2.0 });
  } else if (room.category === 'office' || room.category === 'counselor' || room.category === 'clinic') {
    boxes.push({ x: 12.5, y: 5.5, w: 7, h: 1.8 });
    if (room.category === 'clinic') {
      boxes.push({ x: 24, y: 6.5, w: 3.5, h: 4.5 });
    }
  }
  return boxes;
}

function wallToSolidBoxes(wall: CampusWall): SolidRect[] {
  const boxes: SolidRect[] = [];
  const halfT = Math.max(0.14, (wall.thickness || 0.3) / 2);
  const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  if (len < 0.05) return boxes;
  const steps = Math.max(2, Math.ceil(len * 3));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (wall.hasDoor && len >= 2 && t > 0.35 && t < 0.65) continue;
    const cx = wall.x1 + (wall.x2 - wall.x1) * t;
    const cy = wall.y1 + (wall.y2 - wall.y1) * t;
    boxes.push({ x: cx - halfT, y: cy - halfT, w: halfT * 2, h: halfT * 2 });
  }
  return boxes;
}

function getOverworldCustomWallsAndProps(
  building: BuildingConfig,
  floor: FloorId,
  floorRooms: CampusRoom[],
): { walls: CampusWall[]; props: CampusProp[] } {
  const isInsideAnyRoom = (mx: number, my: number) =>
    floorRooms.some(
      (r) =>
        r.category !== 'exit' &&
        mx > r.x + 0.08 &&
        mx < r.x + r.w - 0.08 &&
        my > r.y + 0.08 &&
        my < r.y + r.h - 0.08,
    );

  const walls = (building.walls || []).filter((w) => {
    if (w.floor !== floor || w.roomId) return false;
    const mx = (w.x1 + w.x2) / 2;
    const my = (w.y1 + w.y2) / 2;
    return !isInsideAnyRoom(mx, my);
  });

  const props = (building.props || []).filter((p) => {
    if (p.floor !== floor || p.roomId) return false;
    const mx = p.x + p.w / 2;
    const my = p.y + p.h / 2;
    return !isInsideAnyRoom(mx, my);
  });

  return { walls, props };
}

function getRoomCustomWallsAndProps(
  building: BuildingConfig,
  room: CampusRoom,
): { walls: CampusWall[]; props: CampusProp[] } {
  const rw = Math.max(1, room.w);
  const rh = Math.max(1, room.h);
  const intW = 27.6;
  const intH = 13.4;
  const offX = 2.2;
  const offY = 3.3;

  const belongsToRoom = (mx: number, my: number, taggedId?: string) => {
    if (taggedId) return taggedId === room.id;
    return mx >= room.x - 0.05 && mx <= room.x + rw + 0.05 && my >= room.y - 0.05 && my <= room.y + rh + 0.05;
  };

  const mapX = (wx: number) => offX + Math.max(0, Math.min(1, (wx - room.x) / rw)) * intW;
  const mapY = (wy: number) => offY + Math.max(0, Math.min(1, (wy - room.y) / rh)) * intH;

  const walls: CampusWall[] = (building.walls || [])
    .filter((w) => w.floor === room.floor && belongsToRoom((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2, w.roomId))
    .map((w) => ({
      ...w,
      x1: mapX(w.x1),
      y1: mapY(w.y1),
      x2: mapX(w.x2),
      y2: mapY(w.y2),
      thickness: Math.max(0.26, Math.min(0.45, (w.thickness || 0.3) * 1.15)),
    }));

  const scaleX = Math.min(2.2, intW / rw);
  const scaleY = Math.min(2.2, intH / rh);

  const props: CampusProp[] = (building.props || [])
    .filter((p) => p.floor === room.floor && belongsToRoom(p.x + p.w / 2, p.y + p.h / 2, p.roomId))
    .map((p) => {
      const pw = Math.max(0.95, Math.min(4.6, p.w * scaleX));
      const ph = Math.max(0.95, Math.min(3.8, p.h * scaleY));
      const px = Math.max(offX, Math.min(offX + intW - pw, mapX(p.x)));
      let py = Math.max(offY, Math.min(offY + intH - ph, mapY(p.y)));
      // Keep exit door pocket clear around x=14..18, y=17+
      if (py + ph > 16.6 && px < 18.2 && px + pw > 13.8) {
        py = Math.max(offY, 16.5 - ph);
      }
      return { ...p, x: px, y: py, w: pw, h: ph };
    });

  return { walls, props };
}

function getOverworldProps(floor: FloorId, rooms: CampusRoom[]): InteractiveProp[] {
  const props: InteractiveProp[] = [];
  if (floor === 'G') {
    props.push(
      { id: 'g_fountain', kind: 'fountain', label: 'Splash Courtyard Fountain', x: 16.0, y: 10.6, reach: 1.9 },
      { id: 'g_bench_l', kind: 'sit', label: 'Sit on Courtyard Bench', x: 12.2, y: 9.0, seatX: 12.2, seatY: 8.85, seatDir: 'down', reach: 1.5 },
      { id: 'g_bench_r', kind: 'sit', label: 'Sit on Courtyard Bench', x: 19.8, y: 9.0, seatX: 19.8, seatY: 8.85, seatDir: 'down', reach: 1.5 },
      { id: 'g_board', kind: 'board', label: 'Read Campus Bulletin Board', x: 16.0, y: 8.3, reach: 1.7 },
      { id: 'g_locker_l', kind: 'locker', label: 'Open Hallway Locker', x: 7.0, y: 8.6, reach: 1.5 },
      { id: 'g_locker_r', kind: 'locker', label: 'Open Hallway Locker', x: 25.0, y: 8.6, reach: 1.5 },
    );
  } else if (floor === 'RD') {
    props.push(
      { id: 'rd_hoop_l', kind: 'hoop', label: 'Shoot Basketball!', x: 9.5, y: 10.6, reach: 2.6 },
      { id: 'rd_hoop_r', kind: 'hoop', label: 'Shoot Basketball!', x: 22.5, y: 10.6, reach: 2.6 },
      { id: 'rd_bench', kind: 'sit', label: 'Sit on Roofdeck Bench', x: 16.0, y: 8.8, seatX: 16.0, seatY: 8.7, seatDir: 'down', reach: 1.5 },
      { id: 'rd_board', kind: 'board', label: 'Check Roofdeck Notice Board', x: 16.0, y: 12.2, reach: 1.7 },
    );
  } else {
    props.push(
      { id: `${floor}_board`, kind: 'board', label: `Open ${floor} Bulletin Board`, x: 16.0, y: 8.6, reach: 1.7 },
      { id: `${floor}_bench_l`, kind: 'sit', label: 'Sit on Hallway Bench', x: 11.8, y: 9.4, seatX: 11.8, seatY: 9.25, seatDir: 'down', reach: 1.5 },
      { id: `${floor}_bench_r`, kind: 'sit', label: 'Sit on Hallway Bench', x: 20.2, y: 9.4, seatX: 20.2, seatY: 9.25, seatDir: 'down', reach: 1.5 },
      { id: `${floor}_lock_1`, kind: 'locker', label: 'Open Student Locker', x: 6.4, y: 8.7, reach: 1.5 },
      { id: `${floor}_lock_2`, kind: 'locker', label: 'Open Student Locker', x: 25.6, y: 8.7, reach: 1.5 },
    );
  }
  // Avoid overlapping props right inside solid room boxes
  return props.filter(
    (prop) =>
      !rooms.some(
        (r) => prop.x > r.x + 0.15 && prop.x < r.x + r.w - 0.15 && prop.y > r.y + 0.15 && prop.y < r.y + r.h - 0.15,
      ),
  );
}

function getInteriorProps(room: CampusRoom): InteractiveProp[] {
  const props: InteractiveProp[] = [];
  if (room.category === 'classroom' || room.category === 'lab') {
    props.push(
      { id: `${room.id}_wb`, kind: 'board', label: 'Read / Pin to Whiteboard', x: 16.0, y: 3.3, reach: 2.1 },
      { id: `${room.id}_s1`, kind: 'sit', label: 'Sit at Front Desk', x: 7.75, y: 7.4, seatX: 7.75, seatY: 7.15, seatDir: 'up', reach: 1.5 },
      { id: `${room.id}_s2`, kind: 'sit', label: 'Sit at Center Desk', x: 16.0, y: 7.4, seatX: 16.0, seatY: 7.15, seatDir: 'up', reach: 1.5 },
      { id: `${room.id}_s3`, kind: 'sit', label: 'Sit at Right Desk', x: 24.25, y: 7.4, seatX: 24.25, seatY: 7.15, seatDir: 'up', reach: 1.5 },
      { id: `${room.id}_s4`, kind: 'sit', label: 'Sit at Back Desk', x: 16.0, y: 12.4, seatX: 16.0, seatY: 12.15, seatDir: 'up', reach: 1.5 },
    );
  } else if (room.category === 'library') {
    props.push(
      { id: `${room.id}_wb`, kind: 'board', label: 'Check Reading Wall', x: 16.0, y: 3.3, reach: 2.1 },
      { id: `${room.id}_s1`, kind: 'sit', label: 'Sit at Study Table', x: 8.75, y: 12.0, seatX: 8.75, seatY: 11.75, seatDir: 'up', reach: 1.6 },
      { id: `${room.id}_s2`, kind: 'sit', label: 'Sit at Study Table', x: 23.25, y: 12.0, seatX: 23.25, seatY: 11.75, seatDir: 'up', reach: 1.6 },
    );
  } else if (room.category === 'canteen') {
    props.push(
      { id: `${room.id}_snack`, kind: 'canteen', label: 'Grab Campus Snack', x: 16.0, y: 6.4, reach: 2.0 },
      { id: `${room.id}_t1`, kind: 'sit', label: 'Sit at Cafeteria Table', x: 8.1, y: 12.4, seatX: 8.1, seatY: 12.15, seatDir: 'up', reach: 1.6 },
      { id: `${room.id}_t2`, kind: 'sit', label: 'Sit at Cafeteria Table', x: 23.9, y: 12.4, seatX: 23.9, seatY: 12.15, seatDir: 'up', reach: 1.6 },
    );
  } else if (room.category === 'court') {
    props.push(
      { id: `${room.id}_hoop_l`, kind: 'hoop', label: 'Shoot Left Hoop!', x: 5.0, y: 9.8, reach: 3.5 },
      { id: `${room.id}_hoop_r`, kind: 'hoop', label: 'Shoot Right Hoop!', x: 27.0, y: 9.8, reach: 3.5 },
    );
  } else if (room.category === 'lobby' || room.category === 'lounge') {
    props.push(
      { id: `${room.id}_piano`, kind: 'piano', label: 'Play Campus Piano ♪', x: 26.8, y: 4.5, reach: 2.0 },
      { id: `${room.id}_board`, kind: 'board', label: 'Check Lounge Board', x: 16.0, y: 3.3, reach: 2.1 },
      { id: `${room.id}_sofa`, kind: 'sit', label: 'Sit on Lounge Sofa', x: 7.75, y: 8.4, seatX: 7.75, seatY: 8.15, seatDir: 'up', reach: 1.6 },
      { id: `${room.id}_sofa2`, kind: 'sit', label: 'Sit on Lounge Sofa', x: 24.25, y: 8.4, seatX: 24.25, seatY: 8.15, seatDir: 'up', reach: 1.6 },
    );
  } else {
    props.push(
      { id: `${room.id}_board`, kind: 'board', label: 'Inspect Notice Board', x: 16.0, y: 3.3, reach: 2.1 },
      { id: `${room.id}_chair`, kind: 'sit', label: 'Sit in Chair', x: 16.0, y: 7.9, seatX: 16.0, seatY: 7.65, seatDir: 'up', reach: 1.6 },
    );
  }
  return props;
}

function pointHitsBox(px: number, py: number, r: number, box: SolidRect): boolean {
  return px + r > box.x && px - r < box.x + box.w && py + r > box.y && py - r < box.y + box.h;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawStyledTree(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  kind: 'oak' | 'pine',
  scale = 1,
  snowy = false,
  timeSec = 0,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  const sway = Math.sin(timeSec * 1.6 + cx * 0.05) * 1.2;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 14, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#78350F';
  drawRoundedRect(ctx, -3.5, 2, 7, 11, 2);
  ctx.fill();

  ctx.translate(sway, 0);
  if (kind === 'pine') {
    const layers = [
      { y: -1, w: 24, h: 10, c: snowy ? '#BAE6FD' : '#15803D' },
      { y: -9, w: 19, h: 10, c: snowy ? '#E0F2FE' : '#16A34A' },
      { y: -17, w: 13, h: 9, c: snowy ? '#F0F9FF' : '#22C55E' },
    ];
    for (const l of layers) {
      ctx.fillStyle = l.c;
      ctx.beginPath();
      ctx.moveTo(0, l.y - l.h);
      ctx.lineTo(-l.w / 2, l.y + 3);
      ctx.lineTo(l.w / 2, l.y + 3);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.fillStyle = snowy ? '#BAE6FD' : '#16A34A';
    ctx.beginPath();
    ctx.arc(0, -6, 13, 0, Math.PI * 2);
    ctx.arc(-8, -3, 8.5, 0, Math.PI * 2);
    ctx.arc(8, -3, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = snowy ? '#F0F9FF' : '#4ADE80';
    ctx.beginPath();
    ctx.arc(-2, -10, 7.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStreetLamp(ctx: CanvasRenderingContext2D, x: number, y: number, lit: boolean) {
  ctx.save();
  if (lit) {
    const glow = ctx.createRadialGradient(x, y - 21, 2, x, y - 21, 34);
    glow.addColorStop(0, 'rgba(253, 224, 71, 0.45)');
    glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 21, 34, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#1E293B';
  drawRoundedRect(ctx, x - 2, y - 18, 4, 22, 2);
  ctx.fill();
  drawRoundedRect(ctx, x - 5, y + 2, 10, 4, 2);
  ctx.fill();
  ctx.fillStyle = lit ? '#FEF08A' : '#E2E8F0';
  drawRoundedRect(ctx, x - 4.5, y - 25, 9, 8, 3);
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawPropVisual(
  ctx: CanvasRenderingContext2D,
  prop: InteractiveProp,
  highlighted: boolean,
  timeSec: number,
  pulseAt: number,
) {
  const px = prop.x * TILE;
  const py = prop.y * TILE;
  const activeBurst = Math.max(0, 1 - (timeSec - pulseAt) * 1.4);

  ctx.save();
  ctx.translate(px, py);

  if (highlighted) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 2, 16 + Math.sin(timeSec * 7) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (prop.kind === 'fountain') {
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.ellipse(0, 2, 24, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.ellipse(0, 2, 19, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    // Animated water ripples
    const rPhase = (timeSec * 0.9) % 1;
    ctx.strokeStyle = `rgba(224, 242, 254, ${1 - rPhase})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 2, 5 + rPhase * 13, 3 + rPhase * 7, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#E2E8F0';
    drawRoundedRect(ctx, -4, -9, 8, 12, 3);
    ctx.fill();
    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath();
    ctx.arc(0, -10 + Math.sin(timeSec * 8) * 1.5, 4 + activeBurst * 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (prop.kind === 'sit') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    drawRoundedRect(ctx, -15, 2, 30, 8, 3);
    ctx.fill();
    ctx.fillStyle = '#92400E';
    drawRoundedRect(ctx, -14, -5, 28, 10, 3);
    ctx.fill();
    ctx.fillStyle = '#D97706';
    drawRoundedRect(ctx, -14, -10, 28, 5, 2);
    ctx.fill();
  } else if (prop.kind === 'board') {
    ctx.fillStyle = '#78350F';
    drawRoundedRect(ctx, -16, -13, 32, 20, 4);
    ctx.fill();
    ctx.fillStyle = '#FEF3C7';
    drawRoundedRect(ctx, -13, -10, 26, 14, 2);
    ctx.fill();
    ctx.fillStyle = '#F43F5E';
    ctx.fillRect(-10, -7, 8, 6);
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(1, -8, 9, 5);
    ctx.fillStyle = '#34D399';
    ctx.fillRect(-4, -1, 11, 4);
  } else if (prop.kind === 'locker') {
    const bounce = activeBurst * 4;
    ctx.fillStyle = '#1E3A8A';
    drawRoundedRect(ctx, -13, -14, 26, 22, 3);
    ctx.fill();
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 1;
    ctx.strokeRect(-11, -12 + bounce * 0.2, 10, 18);
    ctx.strokeRect(1, -12, 10, 18);
    ctx.fillStyle = '#FBBF24';
    ctx.fillRect(-3, -4, 2, 4);
    ctx.fillRect(9, -4, 2, 4);
  } else if (prop.kind === 'hoop') {
    // Basketball hoop & bounceable ball
    ctx.fillStyle = '#334155';
    drawRoundedRect(ctx, -3, -24, 6, 26, 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, -14, -32, 28, 16, 3);
    ctx.fill();
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 2;
    ctx.strokeRect(-7, -28, 14, 9);
    // Rim
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, -16, 8, 3, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Net shimmer
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-6, -15);
    ctx.lineTo(-3, -7);
    ctx.lineTo(3, -7);
    ctx.lineTo(6, -15);
    ctx.stroke();
    // Waiting basketball on floor
    ctx.fillStyle = '#EA580C';
    ctx.beginPath();
    ctx.arc(0, 6 + Math.abs(Math.sin(timeSec * 3.5)) * -2, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (prop.kind === 'piano') {
    ctx.fillStyle = '#0F172A';
    drawRoundedRect(ctx, -18, -12, 36, 20, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, -15, -2, 30, 8, 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    for (let kx = -12; kx <= 10; kx += 5) {
      ctx.fillRect(kx, -2, 3, 5);
    }
    if (activeBurst > 0) {
      ctx.fillStyle = '#F59E0B';
      ctx.font = '700 12px "Public Sans", sans-serif';
      ctx.fillText('♪', -6, -18 - (1 - activeBurst) * 14);
      ctx.fillText('♫', 6, -22 - (1 - activeBurst) * 16);
    }
  } else if (prop.kind === 'canteen') {
    ctx.fillStyle = '#F59E0B';
    drawRoundedRect(ctx, -14, -8, 28, 14, 5);
    ctx.fill();
    ctx.fillStyle = '#FEF3C7';
    ctx.font = '700 10px "Public Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SNACKS', 0, 2);
  }

  ctx.restore();
}

function drawPottedPlant(ctx: CanvasRenderingContext2D, px: number, py: number, variant = 0) {
  ctx.fillStyle = variant % 2 === 0 ? '#C26D4A' : '#94A3B8';
  drawRoundedRect(ctx, px, py + 8, 11, 8, 2);
  ctx.fill();
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.arc(px + 5.5, py + 4, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#15803D';
  ctx.beginPath();
  ctx.arc(px + 5.5, py + 1, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawDeskWithMonitor(ctx: CanvasRenderingContext2D, px: number, py: number, w = 30, lightDesk = false) {
  ctx.fillStyle = '#334155';
  drawRoundedRect(ctx, px + w / 2 - 6, py + 15, 12, 8, 2);
  ctx.fill();
  ctx.fillStyle = lightDesk ? '#F1F5F9' : '#E7B98A';
  drawRoundedRect(ctx, px, py + 2, w, 13, 3);
  ctx.fill();
  ctx.fillStyle = lightDesk ? '#CBD5E1' : '#C9935B';
  ctx.fillRect(px + 1, py + 13, w - 2, 3);
  ctx.fillStyle = '#1E293B';
  drawRoundedRect(ctx, px + w / 2 - 8, py - 3, 16, 10, 2);
  ctx.fill();
  ctx.fillStyle = '#7DD3FC';
  ctx.fillRect(px + w / 2 - 6, py - 1, 12, 6);
}

function drawBookshelf(ctx: CanvasRenderingContext2D, px: number, py: number, w = 28) {
  ctx.fillStyle = '#7C5338';
  drawRoundedRect(ctx, px, py, w, 22, 3);
  ctx.fill();
  ctx.fillStyle = '#523420';
  ctx.fillRect(px + 2, py + 2, w - 4, 7);
  ctx.fillRect(px + 2, py + 11, w - 4, 7);
  const colors = ['#EF4444', '#3B82F6', '#F59E0B', '#10B981', '#EC4899', '#8B5CF6'];
  for (let i = 0; i < Math.floor((w - 6) / 4); i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(px + 3 + i * 4, py + 3, 3, 6);
    ctx.fillStyle = colors[(i + 2) % colors.length];
    ctx.fillRect(px + 3 + i * 4, py + 12, 3, 6);
  }
}

function drawCustomWallVisual(ctx: CanvasRenderingContext2D, wall: CampusWall) {
  const x1 = wall.x1 * TILE;
  const y1 = wall.y1 * TILE;
  const x2 = wall.x2 * TILE;
  const y2 = wall.y2 * TILE;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const thickPx = Math.max(6, (wall.thickness || 0.3) * TILE);

  ctx.save();
  ctx.lineCap = 'round';

  const drawSegment = (ax: number, ay: number, bx: number, by: number) => {
    // Soft shadow
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.26)';
    ctx.lineWidth = thickPx + 3;
    ctx.beginPath();
    ctx.moveTo(ax, ay + 2.5);
    ctx.lineTo(bx, by + 2.5);
    ctx.stroke();

    if (wall.style === 'glass') {
      ctx.strokeStyle = '#0369A1';
      ctx.lineWidth = thickPx;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.lineWidth = Math.max(3, thickPx - 4);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else if (wall.style === 'safety_barrier') {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = thickPx;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = Math.max(3, thickPx - 3);
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (wall.style === 'partition') {
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = thickPx;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(2.5, thickPx - 4);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = thickPx + 2;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      ctx.strokeStyle = '#475569';
      ctx.lineWidth = Math.max(3, thickPx - 2);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  };

  if (wall.hasDoor && len >= TILE * 2) {
    const gap = Math.min(len * 0.36, 36);
    const tA = (len / 2 - gap / 2) / len;
    const tB = (len / 2 + gap / 2) / len;
    const mxA = x1 + dx * tA;
    const myA = y1 + dy * tA;
    const mxB = x1 + dx * tB;
    const myB = y1 + dy * tB;
    drawSegment(x1, y1, mxA, myA);
    drawSegment(mxB, myB, x2, y2);

    // Door threshold markers
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(mxA, myA, 3.2, 0, Math.PI * 2);
    ctx.arc(mxB, myB, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    drawSegment(x1, y1, x2, y2);
  }

  ctx.restore();
}

function drawCampusFixtureVisual(ctx: CanvasRenderingContext2D, prop: CampusProp) {
  const px = prop.x * TILE;
  const py = prop.y * TILE;
  const pw = prop.w * TILE;
  const ph = prop.h * TILE;
  const cx = px + pw / 2;
  const cy = py + ph / 2;

  ctx.save();
  ctx.translate(cx, cy);
  if (prop.rotation) {
    ctx.rotate((prop.rotation * Math.PI) / 180);
  }
  const hw = pw / 2;
  const hh = ph / 2;

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
  drawRoundedRect(ctx, -hw + 1.5, -hh + 2.5, pw, ph, 4);
  ctx.fill();

  switch (prop.type) {
    case 'fire_extinguisher': {
      ctx.fillStyle = '#E2E8F0';
      drawRoundedRect(ctx, -hw + 2, -hh + 2, pw - 4, ph - 4, 4);
      ctx.fill();
      ctx.fillStyle = '#DC2626';
      drawRoundedRect(ctx, -5.5, -7, 11, 14, 4);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-2.5, -9, 5, 3);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(3, -8, 4, 2.5);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-3.5, -2, 7, 3);
      break;
    }
    case 'fire_alarm': {
      ctx.fillStyle = '#B91C1C';
      drawRoundedRect(ctx, -7, -8, 14, 16, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(-3.5, -2.5, 7, 6);
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(0, -5.5, 2.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fire_hose': {
      ctx.fillStyle = '#991B1B';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.fillStyle = '#BAE6FD';
      drawRoundedRect(ctx, -hw + 4, -hh + 4, pw - 8, ph - 8, 2);
      ctx.fill();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(hw, hh) * 0.45, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'emergency_exit': {
      ctx.fillStyle = '#065F46';
      drawRoundedRect(ctx, -hw + 1, -hh + 2, pw - 2, ph - 4, 4);
      ctx.fill();
      ctx.strokeStyle = '#6EE7B7';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 8px "Public Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('EXIT', 0, 3);
      break;
    }
    case 'sprinkler_panel': {
      ctx.fillStyle = '#DC2626';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 3);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-hw + 4, -2, pw - 8, 4);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      break;
    }
    case 'first_aid': {
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(-5, -1.8, 10, 3.6);
      ctx.fillRect(-1.8, -5, 3.6, 10);
      break;
    }
    case 'lab_bench': {
      ctx.fillStyle = '#1E293B';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.fillStyle = '#334155';
      drawRoundedRect(ctx, -hw + 4, -hh + 4, pw - 8, ph - 8, 2);
      ctx.fill();
      // Sink & flasks
      ctx.fillStyle = '#94A3B8';
      drawRoundedRect(ctx, -hw + 6, -hh + 6, Math.min(16, pw * 0.28), ph - 12, 2);
      ctx.fill();
      ctx.fillStyle = '#06B6D4';
      ctx.beginPath();
      ctx.arc(hw * 0.25, -2, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#10B981';
      ctx.beginPath();
      ctx.arc(hw * 0.55, 2, 3.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fume_hood': {
      ctx.fillStyle = '#E2E8F0';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      drawRoundedRect(ctx, -hw + 5, -hh + 4, pw - 10, ph - 10, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.fillRect(-hw + 6, -hh + 5, pw - 12, ph - 12);
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-hw + 6, hh - 5, pw - 12, 3);
      break;
    }
    case 'microscope_desk': {
      ctx.fillStyle = '#D97706';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      drawRoundedRect(ctx, -6, -6, 12, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(6, -3, 6, 4);
      break;
    }
    case 'safety_shower': {
      ctx.fillStyle = '#065F46';
      drawRoundedRect(ctx, -hw + 2, -hh + 2, pw - 4, ph - 4, 6);
      ctx.fill();
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(hw, hh) * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E0F2FE';
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(hw, hh) * 0.25, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'robotics_table': {
      ctx.fillStyle = '#1D4ED8';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-hw + 5, -hh + 5, pw - 10, ph - 10);
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-hw + 6, -hh + 6, pw - 12, ph - 12);
      ctx.fillStyle = '#F59E0B';
      drawRoundedRect(ctx, -7, -5, 14, 10, 2);
      ctx.fill();
      break;
    }
    case 'chem_cabinet': {
      ctx.fillStyle = '#FACC15';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 3);
      ctx.fill();
      ctx.strokeStyle = '#78350F';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-6, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'pc_station': {
      drawDeskWithMonitor(ctx, -hw + 1, -hh + 1, pw - 2, true);
      break;
    }
    case 'student_desk':
    case 'teacher_desk': {
      drawDeskWithMonitor(ctx, -hw + 1, -hh + 1, pw - 2, prop.type === 'teacher_desk');
      break;
    }
    case 'whiteboard': {
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 3);
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(-hw + 5, -2, pw * 0.55, 2.5);
      break;
    }
    case 'bookshelf': {
      drawBookshelf(ctx, -hw + 1, -hh + 1, pw - 2);
      break;
    }
    case 'reading_table': {
      ctx.fillStyle = '#B45309';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 6);
      ctx.fill();
      ctx.fillStyle = '#FEF3C7';
      ctx.fillRect(-hw + 7, -hh + 5, 11, 8);
      ctx.fillRect(hw - 18, hh - 13, 11, 8);
      break;
    }
    case 'locker_bank': {
      ctx.fillStyle = '#1E3A8A';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 3);
      ctx.fill();
      ctx.strokeStyle = '#60A5FA';
      ctx.lineWidth = 1;
      for (let lx = -hw + 5; lx < hw - 6; lx += 10) {
        ctx.strokeRect(lx, -hh + 4, 8, ph - 8);
      }
      break;
    }
    case 'lounge_sofa': {
      ctx.fillStyle = '#7C3AED';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 6);
      ctx.fill();
      ctx.fillStyle = '#A78BFA';
      drawRoundedRect(ctx, -hw + 5, -hh + 5, pw - 10, ph - 10, 4);
      ctx.fill();
      break;
    }
    case 'medical_bed': {
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 5);
      ctx.fill();
      ctx.fillStyle = '#14B8A6';
      drawRoundedRect(ctx, -hw + 3, -hh + 12, pw - 6, ph - 15, 3);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      drawRoundedRect(ctx, -hw + 5, -hh + 3, pw - 10, 7, 3);
      ctx.fill();
      break;
    }
    case 'pillar': {
      ctx.fillStyle = '#475569';
      drawRoundedRect(ctx, -hw + 1, -hh + 1, pw - 2, ph - 2, 4);
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case 'indoor_plant':
    default: {
      drawPottedPlant(ctx, -6, -8, 0);
      break;
    }
  }

  ctx.restore();
}

function drawOverworldRoomBlock(
  ctx: CanvasRenderingContext2D,
  r: CampusRoom,
  occupancyCount: number,
  nearDoor: boolean,
  timeSec: number,
  litWindows: boolean,
) {
  const rx = r.x * TILE;
  const ry = r.y * TILE;
  const rw = r.w * TILE;
  const rh = r.h * TILE;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
  drawRoundedRect(ctx, rx + 4, ry + 6, rw, rh, 6);
  ctx.fill();

  if (r.category === 'court') {
    ctx.fillStyle = '#D97706';
    drawRoundedRect(ctx, rx, ry, rw, rh, 6);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx + 12, ry + 12, rw - 24, rh - 24);
    ctx.beginPath();
    ctx.moveTo(rx + rw / 2, ry + 12);
    ctx.lineTo(rx + rw / 2, ry + rh - 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx + rw / 2, ry + rh / 2, 32, 0, Math.PI * 2);
    ctx.stroke();
  } else if (r.category === 'exit') {
    ctx.fillStyle = '#DCFCE7';
    drawRoundedRect(ctx, rx, ry, rw, rh, 6);
    ctx.fill();
    drawStyledTree(ctx, rx + 32, ry + 34, 'pine', 0.9, false, timeSec);
    drawStyledTree(ctx, rx + rw - 32, ry + 36, 'oak', 0.95, false, timeSec);
  } else {
    ctx.fillStyle = r.colorHex || '#E2E8F0';
    drawRoundedRect(ctx, rx, ry, rw, rh, 6);
    ctx.fill();

    const roofColor =
      r.category === 'canteen'
        ? '#9A3412'
        : r.category === 'library'
          ? '#1E40AF'
          : r.category === 'clinic'
            ? '#BE185D'
            : r.category === 'stairs' || r.category === 'elevator'
              ? '#475569'
              : '#1E293B';
    ctx.fillStyle = roofColor;
    drawRoundedRect(ctx, rx, ry, rw, 26, 6);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(rx + 4, ry + 3, rw - 8, 4);

    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(rx + 2, ry + rh - 14, rw - 4, 12);

    for (let wx = rx + 20; wx < rx + rw - 36; wx += 58) {
      ctx.fillStyle = '#334155';
      drawRoundedRect(ctx, wx, ry + 32, 26, 20, 3);
      ctx.fill();
      ctx.fillStyle = litWindows ? '#FDE047' : '#93C5FD';
      ctx.fillRect(wx + 2, ry + 34, 10, 16);
      ctx.fillRect(wx + 14, ry + 34, 10, 16);
    }
  }

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3.5;
  drawRoundedRect(ctx, rx + 1, ry + 1, rw - 2, rh - 2, 6);
  ctx.stroke();

  const dx = r.doorX * TILE;
  const dy = r.doorY * TILE;

  ctx.fillStyle = nearDoor ? '#FBBF24' : '#FDE68A';
  drawRoundedRect(ctx, dx - 16, dy - 7, 32, 14, 4);
  ctx.fill();
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#78350F';
  drawRoundedRect(ctx, dx - 14, dy - 17, 28, 18, 4);
  ctx.fill();
  ctx.fillStyle = nearDoor ? '#D97706' : '#B45309';
  drawRoundedRect(ctx, dx - 11, dy - 14, 22, 14, 2);
  ctx.fill();
  ctx.fillStyle = '#FCD34D';
  ctx.beginPath();
  ctx.arc(dx + 6, dy - 7, 2, 0, Math.PI * 2);
  ctx.fill();

  if (nearDoor) {
    const pulse = 1 + Math.sin(timeSec * 8) * 0.1;
    ctx.save();
    ctx.translate(dx, dy - 26 * pulse);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    drawRoundedRect(ctx, -44, -10, 88, 17, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#FDE047';
    ctx.font = '700 9px "Public Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('[E] ENTER DOOR', 0, 1.5);
    ctx.restore();
  }

  ctx.save();
  ctx.font = '600 10px "Public Sans", sans-serif';
  const badgeText = `${r.name.slice(0, 22)} · ${occupancyCount}/${r.capacity}`;
  const bw = Math.min(rw - 12, ctx.measureText(badgeText).width + 16);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  drawRoundedRect(ctx, rx + 8, ry + 5, bw, 17, 6);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'left';
  ctx.fillText(badgeText, rx + 15, ry + 17);
  ctx.restore();
}

function drawZoomedRoomInterior(
  ctx: CanvasRenderingContext2D,
  room: CampusRoom,
  W: number,
  H: number,
  timeSec: number,
  skipDefaultFurniture = false,
) {
  ctx.fillStyle = room.colorHex || '#F1F5F9';
  ctx.fillRect(0, 0, W, H);

  if (room.category === 'canteen') {
    ctx.fillStyle = '#FEF3C7';
    for (let tx = 0; tx < W; tx += 32) {
      for (let ty = 0; ty < H; ty += 32) {
        if ((tx / 32 + ty / 32) % 2 === 0) ctx.fillRect(tx, ty, 32.5, 32.5);
      }
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let tx = 32; tx < W - 32; tx += 32) {
      for (let ty = 96; ty < H - 32; ty += 32) {
        ctx.fillRect(tx, ty, 3, 3);
      }
    }
  }

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, W, 88);
  ctx.fillRect(0, 0, 48, H);
  ctx.fillRect(W - 48, 0, 48, H);
  ctx.fillRect(0, H - 40, W, 40);
  ctx.fillStyle = '#475569';
  ctx.fillRect(48, 68, W - 96, 20);

  for (let wx = 96; wx < W - 160; wx += 180) {
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, wx, 18, 76, 44, 4);
    ctx.fill();
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(wx + 4, 22, 32, 36);
    ctx.fillRect(wx + 40, 22, 32, 36);
  }

  if (room.category === 'classroom' || room.category === 'lab') {
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, W / 2 - 110, 14, 220, 52, 6);
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(W / 2 - 90, 28, 120, 4);
    ctx.fillStyle = '#16A34A';
    ctx.fillRect(W / 2 - 90, 42, 160, 4);

    if (!skipDefaultFurniture) {
      const xs = [5.5, 13.75, 22];
      const ys = [5.2, 10.2];
      for (const gx of xs) {
        for (const gy of ys) {
          drawDeskWithMonitor(ctx, gx * TILE, gy * TILE, 4.5 * TILE, room.category === 'lab');
        }
      }
    }
  } else if (room.category === 'library') {
    if (!skipDefaultFurniture) {
      drawBookshelf(ctx, 4 * TILE, 3.4 * TILE, 6 * TILE);
      drawBookshelf(ctx, 22 * TILE, 3.4 * TILE, 6 * TILE);
      [7, 21.5].forEach((tx) => {
        ctx.fillStyle = '#D97706';
        drawRoundedRect(ctx, tx * TILE, 9.2 * TILE, 3.5 * TILE, 2.2 * TILE, 6);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        drawRoundedRect(ctx, tx * TILE + 12, 9.2 * TILE + 12, 24, 16, 3);
        ctx.fill();
      });
    }
  } else if (room.category === 'canteen') {
    if (!skipDefaultFurniture) {
      ctx.fillStyle = '#9A3412';
      drawRoundedRect(ctx, 4 * TILE, 4 * TILE, 24 * TILE, 1.8 * TILE, 6);
      ctx.fill();
      ctx.fillStyle = '#FED7AA';
      drawRoundedRect(ctx, 4 * TILE + 8, 4 * TILE + 8, 24 * TILE - 16, 1.8 * TILE - 16, 4);
      ctx.fill();
      [6, 21.8].forEach((tx) => {
        ctx.fillStyle = '#FDBA74';
        drawRoundedRect(ctx, tx * TILE, 9.8 * TILE, 4.2 * TILE, 2 * TILE, 6);
        ctx.fill();
      });
    }
  } else if (room.category === 'court') {
    ctx.fillStyle = '#D97706';
    drawRoundedRect(ctx, 64, 96, W - 128, H - 160, 8);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.strokeRect(84, 112, W - 168, H - 192);
    ctx.beginPath();
    ctx.moveTo(W / 2, 112);
    ctx.lineTo(W / 2, H - 80);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 68, 0, Math.PI * 2);
    ctx.stroke();
  } else if (room.category === 'stairs' || room.category === 'elevator') {
    ctx.fillStyle = '#1E3A8A';
    drawRoundedRect(ctx, 9 * TILE, 7 * TILE, 4 * TILE, 3 * TILE, 12);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 13px "Public Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('▲ FLOOR UP', 11 * TILE, 8.7 * TILE);

    ctx.fillStyle = '#B45309';
    drawRoundedRect(ctx, 19 * TILE, 7 * TILE, 4 * TILE, 3 * TILE, 12);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('▼ FLOOR DOWN', 21 * TILE, 8.7 * TILE);
  } else if (!skipDefaultFurniture) {
    drawBookshelf(ctx, 3 * TILE, 3 * TILE, 4 * TILE);
    drawDeskWithMonitor(ctx, 12.5 * TILE, 5.5 * TILE, 7 * TILE, true);
    drawPottedPlant(ctx, 27 * TILE, 3.5 * TILE, 0);
    if (room.category === 'clinic') {
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, 24 * TILE, 6.5 * TILE, 3.5 * TILE, 4.5 * TILE, 6);
      ctx.fill();
      ctx.fillStyle = '#99F6E4';
      drawRoundedRect(ctx, 24 * TILE + 8, 6.5 * TILE + 8, 3.5 * TILE - 16, 40, 4);
      ctx.fill();
    }
  }

  if (room.minigameId) {
    const pulse = 0.85 + Math.sin(timeSec * 5) * 0.15;
    ctx.save();
    ctx.fillStyle = `rgba(217, 119, 6, ${pulse})`;
    drawRoundedRect(ctx, 13.5 * TILE, 12.6 * TILE, 5 * TILE, 1.5 * TILE, 10);
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 11px "Public Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★ ACTIVITY STATION [E]', 16 * TILE, 13.5 * TILE);
    ctx.restore();
  }

  ctx.fillStyle = '#16A34A';
  drawRoundedRect(ctx, 14.3 * TILE, 17.5 * TILE, 3.4 * TILE, 1.3 * TILE, 8);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11px "Public Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('EXIT DOOR [E]', 16 * TILE, 18.3 * TILE);
}

function drawComicSpeechBubble(ctx: CanvasRenderingContext2D, cx: number, topY: number, text: string) {
  ctx.save();
  ctx.font = '700 10.5px "Public Sans", sans-serif';
  const clean = text.slice(0, 30);
  const tw = ctx.measureText(clean).width;
  const bw = Math.max(46, tw + 18);
  const bh = 22;
  const bx = cx - bw / 2;
  const by = topY - bh - 7;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  drawRoundedRect(ctx, bx, by, bw, bh, 10);
  ctx.fill();
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.beginPath();
  ctx.moveTo(cx - 4.5, by + bh - 1);
  ctx.lineTo(cx, by + bh + 5.5);
  ctx.lineTo(cx + 4.5, by + bh - 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.fillText(clean, cx, by + 14.5);
  ctx.restore();
}

// Modern smooth stylized chibi vector avatar with articulated limbs, blinking eyes, & sit/wave poses
function drawModernChibiAvatar(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  player: LivePlayer,
  isSelf: boolean,
  isMoving: boolean,
  isSitting: boolean,
  isWaving: boolean,
  lowGravity: boolean,
  speechText: string | null,
  timeSec: number,
  zoomFactor = 1,
) {
  const s = (player.scaleMultiplier || 1) * zoomFactor;
  const walkCycle = isMoving && !isSitting ? Math.sin(timeSec * 14) : 0;
  const strideBob = isMoving && !isSitting ? Math.abs(Math.cos(timeSec * 14)) * -2.2 : Math.sin(timeSec * 2.4 + px * 0.05) * 0.7;
  const gravY = lowGravity ? Math.abs(Math.sin(timeSec * 3.5 + px * 0.1)) * -12 : 0;
  const sitDrop = isSitting ? 3.5 : 0;
  const x = px;
  const y = py + strideBob + gravY + sitDrop;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 12 - sitDrop * 0.5, isSitting ? 10.5 : 9.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSelf) {
    const pulse = 1 + Math.sin(timeSec * 4) * 0.06;
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 11.5 - sitDrop * 0.4, 13 * pulse, 5.5 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hovering Companion Pet
  if (player.avatar.pet) {
    const petOffset = player.dir === 'left' ? 16 : -16;
    const petBob = Math.sin(timeSec * 5.2) * 2.4;
    ctx.save();
    ctx.translate(petOffset, 1 + petBob);
    ctx.fillStyle = player.avatar.pet === 'pet_robo' ? '#0EA5E9' : '#B45309';
    drawRoundedRect(ctx, -5, -5, 10, 9, 4);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-2, -1, 1.3, 0, Math.PI * 2);
    ctx.arc(2, -1, 1.3, 0, Math.PI * 2);
    ctx.fill();
    if (player.avatar.pet === 'pet_robo') {
      ctx.strokeStyle = '#BAE6FD';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, -8);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hero Cape
  if (player.avatar.accessory === 'acc_cape') {
    const flutter = Math.sin(timeSec * 9) * (isMoving ? 2.5 : 0.8);
    ctx.fillStyle = '#DC2626';
    drawRoundedRect(ctx, -9.5 - flutter * 0.3, -4, 19, 13.5, 4);
    ctx.fill();
  }

  // Legs & Rounded Sneakers
  if (isSitting) {
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, -6, 3, 5, 6.5, 2.5);
    ctx.fill();
    drawRoundedRect(ctx, 1, 3, 5, 6.5, 2.5);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    drawRoundedRect(ctx, -6.5, 7.5, 5.5, 3, 1.5);
    ctx.fill();
    drawRoundedRect(ctx, 1, 7.5, 5.5, 3, 1.5);
    ctx.fill();
  } else {
    const legSwing = walkCycle * 2.6;
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, -5.8, 4.5 + legSwing * 0.5, 4.8, 7.2, 2.2);
    ctx.fill();
    drawRoundedRect(ctx, 1, 4.5 - legSwing * 0.5, 4.8, 7.2, 2.2);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    drawRoundedRect(ctx, -6.2, 9.6 + legSwing * 0.5, 5.4, 2.8, 1.4);
    ctx.fill();
    drawRoundedRect(ctx, 0.8, 9.6 - legSwing * 0.5, 5.4, 2.8, 1.4);
    ctx.fill();
  }

  // Backpack behind torso
  if (player.avatar.accessory === 'acc_backpack') {
    ctx.fillStyle = '#2563EB';
    const bx = player.dir === 'right' ? -10.5 : 5.5;
    drawRoundedRect(ctx, bx, -4, 5, 9.5, 2.5);
    ctx.fill();
  }

  // Articulated Arms
  const armSwing = isSitting ? 0 : walkCycle * 2.4;
  const waveLift = isWaving ? -9 + Math.sin(timeSec * 18) * 3.5 : 0;
  ctx.fillStyle = player.avatar.uniformColor || '#0F2547';
  drawRoundedRect(ctx, -9.8, -4.5 - armSwing * 0.5, 3.6, 8.2, 1.8);
  ctx.fill();
  drawRoundedRect(ctx, 6.2, -4.5 + armSwing * 0.5 + waveLift * 0.6, 3.6, 8.2, 1.8);
  ctx.fill();
  ctx.fillStyle = player.avatar.skinTone || '#F1C27D';
  ctx.beginPath();
  ctx.arc(-8, 4 - armSwing * 0.5, 2, 0, Math.PI * 2);
  ctx.arc(8, 4 + armSwing * 0.5 + waveLift, 2, 0, Math.PI * 2);
  ctx.fill();

  // Modern Uniform Torso with House Trim & Collar
  ctx.fillStyle = player.avatar.uniformColor || '#0F2547';
  drawRoundedRect(ctx, -7, -5.5, 14, 11.5, 4);
  ctx.fill();
  // Soft top highlight
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  drawRoundedRect(ctx, -6.2, -5.2, 12.4, 4, 2.5);
  ctx.fill();
  // House stripe / tie
  ctx.fillStyle = HOUSE_COLORS[player.house] || '#F59E0B';
  drawRoundedRect(ctx, -1.6, -4.5, 3.2, 7.5, 1.5);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(-4, -5.5);
  ctx.lineTo(0, -2.5);
  ctx.lineTo(4, -5.5);
  ctx.closePath();
  ctx.fill();

  // Chibi Rounded Head
  ctx.fillStyle = player.avatar.skinTone || '#F1C27D';
  drawRoundedRect(ctx, -7.2, -18, 14.4, 12.8, 6);
  ctx.fill();

  // Soft cheek blush & expression
  if (player.dir !== 'up') {
    const eyeShift = player.dir === 'left' ? -2.1 : player.dir === 'right' ? 2.1 : 0;
    ctx.fillStyle = 'rgba(244, 114, 182, 0.32)';
    ctx.beginPath();
    ctx.ellipse(-4.2 + eyeShift * 0.7, -9.2, 1.9, 1.1, 0, 0, Math.PI * 2);
    ctx.ellipse(4.2 + eyeShift * 0.7, -9.2, 1.9, 1.1, 0, 0, Math.PI * 2);
    ctx.fill();

    // Natural eye blink every ~3.4 seconds
    const blinkCycle = (timeSec + Math.abs(px * 0.017)) % 3.4;
    const isBlinking = blinkCycle > 3.26;
    if (isBlinking) {
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-4.2 + eyeShift, -11.4);
      ctx.lineTo(-1.4 + eyeShift, -11.4);
      ctx.moveTo(1.4 + eyeShift, -11.4);
      ctx.lineTo(4.2 + eyeShift, -11.4);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.ellipse(-2.8 + eyeShift, -11.4, 1.5, 1.9, 0, 0, Math.PI * 2);
      ctx.ellipse(2.8 + eyeShift, -11.4, 1.5, 1.9, 0, 0, Math.PI * 2);
      ctx.fill();
      // Specular iris catchlights
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-3.2 + eyeShift, -12.1, 0.65, 0, Math.PI * 2);
      ctx.arc(2.4 + eyeShift, -12.1, 0.65, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle smile
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(eyeShift * 0.7, -8.3, 1.8, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  // Layered Modern Hairstyles
  const hairCol = player.avatar.hairColor || '#1E293B';
  ctx.fillStyle = hairCol;
  drawRoundedRect(ctx, -7.8, -19.8, 15.6, 5.8, 4);
  ctx.fill();
  if (player.avatar.hairStyle === 'bob') {
    drawRoundedRect(ctx, -8.2, -17.5, 3, 10, 2);
    ctx.fill();
    drawRoundedRect(ctx, 5.2, -17.5, 3, 10, 2);
    ctx.fill();
  } else if (player.avatar.hairStyle === 'ponytail') {
    drawRoundedRect(ctx, -7.8, -17.5, 2.6, 8, 1.5);
    ctx.fill();
    drawRoundedRect(ctx, 5.2, -17.5, 2.6, 8, 1.5);
    ctx.fill();
    const tailX = player.dir === 'right' ? -10.5 : 7.5;
    drawRoundedRect(ctx, tailX, -15 + walkCycle * 0.8, 3.6, 8.5, 2);
    ctx.fill();
  } else if (player.avatar.hairStyle === 'spiky') {
    ctx.beginPath();
    ctx.moveTo(-6, -18.5);
    ctx.lineTo(-3.5, -23);
    ctx.lineTo(-0.5, -19);
    ctx.lineTo(2, -23.2);
    ctx.lineTo(5, -19);
    ctx.lineTo(7, -22);
    ctx.lineTo(7.5, -18.5);
    ctx.closePath();
    ctx.fill();
  } else if (player.avatar.hairStyle === 'curly') {
    for (const cx of [-6, -2, 2, 6]) {
      ctx.beginPath();
      ctx.arc(cx, -18.5, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Glasses
  if (player.avatar.accessory === 'acc_glasses' && player.dir !== 'up') {
    const eyeShift = player.dir === 'left' ? -2 : player.dir === 'right' ? 2 : 0;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.25)';
    drawRoundedRect(ctx, -5 + eyeShift, -13.3, 4.4, 3.6, 1.4);
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, 0.6 + eyeShift, -13.3, 4.4, 3.6, 1.4);
    ctx.fill();
    ctx.stroke();
  }

  // Hats
  if (player.avatar.hat === 'hat_varsity') {
    ctx.fillStyle = '#0F2547';
    drawRoundedRect(ctx, -7.8, -22, 15.6, 4.2, 2.5);
    ctx.fill();
    ctx.fillStyle = '#F59E0B';
    const brimX = player.dir === 'left' ? -10 : -4;
    drawRoundedRect(ctx, brimX, -20.5, 12, 2.2, 1.2);
    ctx.fill();
  } else if (player.avatar.hat === 'hat_grad') {
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, -9.5, -22.2, 19, 3.4, 1.5);
    ctx.fill();
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(6.5, -19.5, 1.8, 5.5);
  } else if (player.avatar.hat === 'hat_crown') {
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(-6, -19.5);
    ctx.lineTo(-6.5, -24.5);
    ctx.lineTo(-2.5, -21.5);
    ctx.lineTo(0, -25.5);
    ctx.lineTo(2.5, -21.5);
    ctx.lineTo(6.5, -24.5);
    ctx.lineTo(6, -19.5);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();

  // Frosted Glass Nameplate Pill
  ctx.save();
  ctx.font = '600 10px "Public Sans", sans-serif';
  ctx.textAlign = 'left';
  const shortName = player.displayName.split(' ')[0];
  const gradeShort = player.gradeLevel === 'Staff' ? 'Admin' : player.gradeLevel.replace('Grade ', 'G');
  const label = `${shortName} · ${gradeShort}`;
  const textW = ctx.measureText(label).width;
  const pillW = textW + 22;
  const pillH = 17;
  const pillX = x - pillW / 2;
  const pillY = y - 34 * s - 10;

  ctx.fillStyle = isSelf ? 'rgba(15, 37, 71, 0.85)' : 'rgba(15, 23, 42, 0.78)';
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 8.5);
  ctx.fill();
  ctx.strokeStyle = isSelf ? 'rgba(251, 191, 36, 0.55)' : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = player.voiceEnabled ? '#38BDF8' : '#22C55E';
  ctx.beginPath();
  ctx.arc(pillX + 8.5, pillY + pillH / 2, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(label, pillX + 14.5, pillY + 11.8);
  ctx.restore();

  if (speechText) {
    drawComicSpeechBubble(ctx, x, pillY, speechText);
  }
}

export const PixelCampusCanvas: React.FC<PixelCampusCanvasProps> = ({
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportSizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 1280, h: 720, dpr: 1 });
  const keysRef = useRef<Record<string, boolean>>({});
  const walkTargetRef = useRef<{ x: number; y: number } | null>(null);
  const doorCooldownUntilRef = useRef<number>(0);
  const teleportFlashRef = useRef<number>(0);
  const prevInsideIdRef = useRef<string | null>(null);
  const camRef = useRef<{ x: number; y: number; zoom: number; scale: number }>({ x: 0, y: 0, zoom: 3.2, scale: 0 });
  const sittingPropIdRef = useRef<string | null>(null);
  const waveUntilRef = useRef<number>(0);
  const propPulseRef = useRef<Record<string, number>>({});
  const particlesRef = useRef<FloatingParticle[]>([]);
  const shotsRef = useRef<BasketballShot[]>([]);
  const nearbyPromptRef = useRef<NearbyPrompt | null>(null);
  const interactActionRef = useRef<(() => void) | null>(null);
  const lastInteractSeqRef = useRef<number>(interactTriggerSeq);
  const lastWaveSeqRef = useRef<number>(emoteWaveSeq);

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
  };

  // Trigger wave emote when HUD emote button is pressed
  useEffect(() => {
    if (emoteWaveSeq !== lastWaveSeqRef.current) {
      lastWaveSeqRef.current = emoteWaveSeq;
      waveUntilRef.current = performance.now() + 1800;
      playCampusSfx('ui_click');
    }
  }, [emoteWaveSeq]);

  // Trigger nearby interaction when HUD action button is pressed
  useEffect(() => {
    if (interactTriggerSeq !== lastInteractSeqRef.current) {
      lastInteractSeqRef.current = interactTriggerSeq;
      unlockCampusAudio();
      interactActionRef.current?.();
    }
  }, [interactTriggerSeq]);

  // Full-viewport ResizeObserver for razor-sharp edge-to-edge Roblox-like rendering
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.round(rect.width));
      const h = Math.max(240, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      viewportSizeRef.current = { w, h, dpr };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      unlockCampusAudio();
      keysRef.current[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyE' || e.code === 'Space') {
        e.preventDefault();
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastNetworkEmit = 0;
    let lastStepSfxAt = 0;
    const localPos = { x: 6, y: 10.7, dir: 'down' as LivePlayer['dir'], floor };

    const rainDrops = Array.from({ length: 85 }, () => ({
      x: Math.random() * building.gridWidth * TILE,
      y: Math.random() * building.gridHeight * TILE,
      speed: 240 + Math.random() * 140,
    }));

    const spawnParticles = (gx: number, gy: number, color: string, count: number, text?: string) => {
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / Math.max(1, count) + Math.random() * 0.6;
        const spd = 20 + Math.random() * 40;
        particlesRef.current.push({
          x: gx * TILE,
          y: gy * TILE,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 24,
          color,
          life: 0.9,
          maxLife: 0.9,
          size: 3 + Math.random() * 2,
          text: i === 0 ? text : undefined,
        });
      }
    };

    const resolveOverworldStep = (
      px: number,
      py: number,
      nx: number,
      ny: number,
      rooms: CampusRoom[],
      extraWalls: CampusWall[],
      extraProps: CampusProp[],
    ): { x: number; y: number } => {
      const isDoorPocket = (tx: number, ty: number, r: CampusRoom) =>
        Math.hypot(tx - r.doorX, ty - r.doorY) < 0.7;

      const extraBoxes: SolidRect[] = [
        ...extraWalls.flatMap((w) => wallToSolidBoxes(w)),
        ...extraProps.filter((p) => p.solid).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
      ];

      let outX = nx;
      for (const r of rooms) {
        if (!isDoorPocket(outX, py, r) && pointHitsBox(outX, py, PLAYER_RADIUS, r)) {
          outX = px;
          break;
        }
      }
      if (outX !== px) {
        for (const b of extraBoxes) {
          if (pointHitsBox(outX, py, PLAYER_RADIUS * 0.85, b)) {
            outX = px;
            break;
          }
        }
      }

      let outY = ny;
      for (const r of rooms) {
        if (!isDoorPocket(outX, outY, r) && pointHitsBox(outX, outY, PLAYER_RADIUS, r)) {
          outY = py;
          break;
        }
      }
      if (outY !== py) {
        for (const b of extraBoxes) {
          if (pointHitsBox(outX, outY, PLAYER_RADIUS * 0.85, b)) {
            outY = py;
            break;
          }
        }
      }
      return { x: outX, y: outY };
    };

    const resolveInteriorStep = (
      px: number,
      py: number,
      nx: number,
      ny: number,
      room: CampusRoom,
      extraWalls: CampusWall[],
      extraProps: CampusProp[],
    ): { x: number; y: number } => {
      const hasCustomFurniture = extraProps.some((p) => p.category !== 'fire_safety');
      const boxes: SolidRect[] = [
        ...(hasCustomFurniture ? [] : getInteriorColliders(room)),
        ...extraWalls.flatMap((w) => wallToSolidBoxes(w)),
        ...extraProps.filter((p) => p.solid).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
      ];
      const minX = 1.9;
      const maxX = building.gridWidth - 1.9;
      const minY = 3.1;
      const maxY = 18.2;

      let outX = Math.max(minX, Math.min(maxX, nx));
      for (const b of boxes) {
        if (pointHitsBox(outX, py, PLAYER_RADIUS, b)) {
          outX = px;
          break;
        }
      }
      let outY = Math.max(minY, Math.min(maxY, ny));
      for (const b of boxes) {
        if (pointHitsBox(outX, outY, PLAYER_RADIUS, b)) {
          outY = py;
          break;
        }
      }
      return { x: outX, y: outY };
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const st = stateRef.current;
      const timeSec = now / 1000;
      const floorRooms = st.building.rooms.filter((r) => r.floor === st.floor);
      const overworldCustom = getOverworldCustomWallsAndProps(st.building, st.floor, floorRooms);
      const interiorCustom = st.insideRoom
        ? getRoomCustomWallsAndProps(st.building, st.insideRoom)
        : { walls: [] as CampusWall[], props: [] as CampusProp[] };
      const activeProps = st.insideRoom ? getInteriorProps(st.insideRoom) : getOverworldProps(st.floor, floorRooms);

      // Handle Room Entry / Exit Teleport Positioning
      let snapCamera = false;
      const currentInsideId = st.insideRoom ? st.insideRoom.id : null;
      if (prevInsideIdRef.current !== currentInsideId) {
        const prevId = prevInsideIdRef.current;
        prevInsideIdRef.current = currentInsideId;
        sittingPropIdRef.current = null;
        walkTargetRef.current = null;
        teleportFlashRef.current = 1;
        doorCooldownUntilRef.current = now + 950;
        snapCamera = true;

        if (st.insideRoom) {
          localPos.x = 16;
          localPos.y = 15.8;
          localPos.dir = 'up';
        } else if (prevId) {
          const prevRoom = st.building.rooms.find((r) => r.id === prevId);
          if (prevRoom) {
            const out = getOutsideDoorSpot(prevRoom, st.building.gridWidth, st.building.gridHeight);
            localPos.x = out.x;
            localPos.y = out.y;
            localPos.dir = 'down';
          }
        }
      }

      const me = st.players.find((p) => p.id === st.selfId);
      if (localPos.floor !== st.floor) {
        localPos.floor = st.floor;
        sittingPropIdRef.current = null;
        snapCamera = true;
        if (!st.insideRoom && me && me.floor === st.floor) {
          localPos.x = me.x;
          localPos.y = me.y;
        }
        walkTargetRef.current = null;
      }

      if (!st.insideRoom && !sittingPropIdRef.current) {
        for (const r of floorRooms) {
          if (pointHitsBox(localPos.x, localPos.y, PLAYER_RADIUS * 0.8, r)) {
            const safe = getOutsideDoorSpot(r, st.building.gridWidth, st.building.gridHeight);
            localPos.x = safe.x;
            localPos.y = safe.y;
            break;
          }
        }
      }

      let activeInputMoving = false;

      if (me && !me.frozen) {
        let dx = 0;
        let dy = 0;
        let speedScale = 1;
        const k = keysRef.current;
        if (k['KeyW'] || k['ArrowUp']) dy -= 1;
        if (k['KeyS'] || k['ArrowDown']) dy += 1;
        if (k['KeyA'] || k['ArrowLeft']) dx -= 1;
        if (k['KeyD'] || k['ArrowRight']) dx += 1;
        if (st.dpadDir) {
          dx += st.dpadDir.dx;
          dy += st.dpadDir.dy;
        }
        if (st.joystickInput && (st.joystickInput.dx !== 0 || st.joystickInput.dy !== 0)) {
          dx += st.joystickInput.dx;
          dy += st.joystickInput.dy;
          speedScale = st.joystickInput.speedMultiplier ?? 1;
        }

        if (dx !== 0 || dy !== 0) {
          if (sittingPropIdRef.current) {
            sittingPropIdRef.current = null;
            playCampusSfx('stand');
          }
          walkTargetRef.current = null;
          activeInputMoving = true;
          const len = Math.hypot(dx, dy);
          const mag = st.joystickInput && !st.dpadDir && !Object.values(k).some(Boolean) ? Math.min(1, len) : 1;
          const baseSpeed = (st.chaos.speedBoost ? 9.5 : 5.6) * speedScale;
          const rawX = Math.max(0.7, Math.min(st.building.gridWidth - 0.7, localPos.x + (dx / len) * mag * baseSpeed * dt));
          const rawY = Math.max(0.7, Math.min(st.building.gridHeight - 0.7, localPos.y + (dy / len) * mag * baseSpeed * dt));

          const resolved = st.insideRoom
            ? resolveInteriorStep(
                localPos.x,
                localPos.y,
                rawX,
                rawY,
                st.insideRoom,
                interiorCustom.walls,
                interiorCustom.props,
              )
            : resolveOverworldStep(
                localPos.x,
                localPos.y,
                rawX,
                rawY,
                floorRooms,
                overworldCustom.walls,
                overworldCustom.props,
              );

          localPos.x = resolved.x;
          localPos.y = resolved.y;
          if (Math.abs(dx) > Math.abs(dy)) localPos.dir = dx > 0 ? 'right' : 'left';
          else localPos.dir = dy > 0 ? 'down' : 'up';
        } else if (walkTargetRef.current) {
          if (sittingPropIdRef.current) {
            sittingPropIdRef.current = null;
            playCampusSfx('stand');
          }
          const tdx = walkTargetRef.current.x - localPos.x;
          const tdy = walkTargetRef.current.y - localPos.y;
          const dist = Math.hypot(tdx, tdy);
          if (dist < 0.2) {
            walkTargetRef.current = null;
          } else {
            activeInputMoving = true;
            const baseSpeed = st.chaos.speedBoost ? 9.5 : 5.6;
            const rawX = localPos.x + (tdx / dist) * baseSpeed * dt;
            const rawY = localPos.y + (tdy / dist) * baseSpeed * dt;
            const resolved = st.insideRoom
              ? resolveInteriorStep(
                  localPos.x,
                  localPos.y,
                  rawX,
                  rawY,
                  st.insideRoom,
                  interiorCustom.walls,
                  interiorCustom.props,
                )
              : resolveOverworldStep(
                  localPos.x,
                  localPos.y,
                  rawX,
                  rawY,
                  floorRooms,
                  overworldCustom.walls,
                  overworldCustom.props,
                );
            if (Math.hypot(resolved.x - localPos.x, resolved.y - localPos.y) < 0.004) {
              walkTargetRef.current = null;
            } else {
              localPos.x = resolved.x;
              localPos.y = resolved.y;
              if (Math.abs(tdx) > Math.abs(tdy)) localPos.dir = tdx > 0 ? 'right' : 'left';
              else localPos.dir = tdy > 0 ? 'down' : 'up';
            }
          }
        }

        // Surface-aware stride footsteps SFX
        if (activeInputMoving && !sittingPropIdRef.current && now - lastStepSfxAt > 275) {
          lastStepSfxAt = now;
          const floorObj = getBuildingFloors(st.building).find((f) => f.id === st.floor);
          if (st.insideRoom?.category === 'court' || floorObj?.outdoor) {
            playCampusSfx('step_court');
          } else if (st.insideRoom?.category === 'library' || st.insideRoom?.category === 'lounge' || st.insideRoom?.category === 'lobby') {
            playCampusSfx('step_wood');
          } else if (
            !st.insideRoom &&
            st.floor === 'G' &&
            (localPos.y < 8.1 || localPos.y > 12.9) &&
            (localPos.x < 10.4 || localPos.x > 23.6)
          ) {
            playCampusSfx('step_grass');
          } else {
            playCampusSfx('step_tile');
          }
        }

        // Auto Door / Stairs Triggers
        if (now > doorCooldownUntilRef.current && !sittingPropIdRef.current) {
          if (st.insideRoom) {
            if (Math.abs(localPos.x - 16) < 1.65 && localPos.y > 17.2) {
              doorCooldownUntilRef.current = now + 950;
              teleportFlashRef.current = 1;
              const out = getOutsideDoorSpot(st.insideRoom, st.building.gridWidth, st.building.gridHeight);
              playCampusSfx('door_exit');
              callbacksRef.current.onExitRoom(out.x, out.y);
            } else if (st.insideRoom.category === 'stairs' || st.insideRoom.category === 'elevator') {
              const order = getBuildingFloors(st.building).map((f) => f.id);
              const idx = order.indexOf(st.floor);
              if (Math.hypot(localPos.x - 11, localPos.y - 8.5) < 1.6 && idx < order.length - 1) {
                doorCooldownUntilRef.current = now + 1100;
                teleportFlashRef.current = 1;
                playCampusSfx('teleport');
                callbacksRef.current.onFloorStep(order[idx + 1]);
              } else if (Math.hypot(localPos.x - 21, localPos.y - 8.5) < 1.6 && idx > 0) {
                doorCooldownUntilRef.current = now + 1100;
                teleportFlashRef.current = 1;
                playCampusSfx('teleport');
                callbacksRef.current.onFloorStep(order[idx - 1]);
              }
            } else if (st.insideRoom.minigameId && Math.hypot(localPos.x - 16, localPos.y - 13.3) < 1.45) {
              doorCooldownUntilRef.current = now + 1800;
              playCampusSfx('success');
              callbacksRef.current.onRoomAction(st.insideRoom.id);
            }
          } else {
            for (const r of floorRooms) {
              if (Math.hypot(localPos.x - r.doorX, localPos.y - r.doorY) < 0.72) {
                doorCooldownUntilRef.current = now + 950;
                teleportFlashRef.current = 1;
                playCampusSfx('door_open');
                callbacksRef.current.onEnterRoom(r);
                break;
              }
            }
          }
        }

        if (activeInputMoving && now - lastNetworkEmit > 55) {
          lastNetworkEmit = now;
          if (st.insideRoom) {
            const normX = localPos.x / st.building.gridWidth;
            const normY = localPos.y / st.building.gridHeight;
            const wx = st.insideRoom.x + 0.5 + normX * Math.max(1, st.insideRoom.w - 1);
            const wy = st.insideRoom.y + 0.5 + normY * Math.max(1, st.insideRoom.h - 1);
            callbacksRef.current.onMove(wx, wy, localPos.dir);
          } else {
            callbacksRef.current.onMove(localPos.x, localPos.y, localPos.dir);
          }
        }

        if (!st.insideRoom) {
          for (const drop of st.chaos.coinDrops) {
            if (drop.floor === st.floor && Math.hypot(drop.x - localPos.x, drop.y - localPos.y) < 0.9) {
              playCampusSfx('coin');
              spawnParticles(drop.x, drop.y, '#F59E0B', 8, `+${drop.value}`);
              callbacksRef.current.onCollectCoin(drop.id);
            }
          }
        }
      }

      // Evaluate closest Interactive Prop or Doorway for [E] Prompt & Handler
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
          const d = Math.hypot(localPos.x - prop.x, localPos.y - prop.y);
          if (d <= (prop.reach ?? 1.7) && d < closestDist) {
            closestDist = d;
            closestProp = prop;
          }
        }

        if (closestProp) {
          const prop = closestProp;
          bestPrompt = { id: prop.id, label: prop.label, kind: prop.kind };
          bestHandler = () => {
            propPulseRef.current[prop.id] = timeSec;
            if (prop.kind === 'sit' && prop.seatX !== undefined && prop.seatY !== undefined) {
              sittingPropIdRef.current = prop.id;
              localPos.x = prop.seatX;
              localPos.y = prop.seatY;
              localPos.dir = prop.seatDir || 'down';
              walkTargetRef.current = null;
              playCampusSfx('sit');
              spawnParticles(localPos.x, localPos.y - 0.5, '#F59E0B', 5);
            } else if (prop.kind === 'hoop') {
              playCampusSfx('hoop_shoot');
              const scored = Math.random() > 0.22;
              shotsRef.current.push({
                startX: localPos.x,
                startY: localPos.y - 0.6,
                targetX: prop.x,
                targetY: prop.y - 0.55,
                progress: 0,
                scored,
                swished: false,
              });
            } else if (prop.kind === 'board') {
              playCampusSfx('board_peek');
              spawnParticles(prop.x, prop.y, '#38BDF8', 6);
              callbacksRef.current.onBoardInteract?.(st.insideRoom ? st.insideRoom.name : `Floor ${st.floor} Board`);
            } else if (prop.kind === 'locker') {
              playCampusSfx('locker');
              spawnParticles(prop.x, prop.y, '#60A5FA', 6, 'Click!');
              callbacksRef.current.onToast?.('Checked hallway locker!');
            } else if (prop.kind === 'fountain') {
              playCampusSfx('fountain');
              spawnParticles(prop.x, prop.y, '#38BDF8', 12, 'Splash!');
              callbacksRef.current.onToast?.('Splashed cool water at the HHCA Courtyard Fountain.');
            } else if (prop.kind === 'piano') {
              playCampusSfx('piano');
              spawnParticles(prop.x, prop.y - 0.6, '#F59E0B', 5, '♪ ♫');
            } else if (prop.kind === 'canteen') {
              playCampusSfx('canteen_snack');
              spawnParticles(prop.x, prop.y - 0.4, '#F97316', 8, 'Yum!');
              callbacksRef.current.onToast?.('Grabbed a warm snack from the Canteen counter!');
            }
          };
        } else if (st.insideRoom) {
          if (st.insideRoom.minigameId && Math.hypot(localPos.x - 16, localPos.y - 13.3) < 2.2) {
            const roomId = st.insideRoom.id;
            bestPrompt = { id: 'station', label: 'Use Room Activity', kind: 'minigame' };
            bestHandler = () => {
              playCampusSfx('success');
              callbacksRef.current.onRoomAction(roomId);
            };
          } else if (Math.hypot(localPos.x - 16, localPos.y - 17.8) < 2.5) {
            const r = st.insideRoom;
            bestPrompt = { id: 'exit_door', label: 'Exit to Hallway', kind: 'door' };
            bestHandler = () => {
              const out = getOutsideDoorSpot(r, st.building.gridWidth, st.building.gridHeight);
              doorCooldownUntilRef.current = performance.now() + 900;
              teleportFlashRef.current = 1;
              playCampusSfx('door_exit');
              callbacksRef.current.onExitRoom(out.x, out.y);
            };
          }
        } else {
          const nearDoorRoom = floorRooms.find(
            (r) => Math.hypot(localPos.x - r.doorX, localPos.y - r.doorY) < 1.9,
          );
          if (nearDoorRoom) {
            bestPrompt = { id: `door_${nearDoorRoom.id}`, label: `Enter ${nearDoorRoom.name}`, kind: 'door' };
            bestHandler = () => {
              doorCooldownUntilRef.current = performance.now() + 900;
              teleportFlashRef.current = 1;
              playCampusSfx('door_open');
              callbacksRef.current.onEnterRoom(nearDoorRoom);
            };
          }
        }
      }

      interactActionRef.current = bestHandler;
      if (
        nearbyPromptRef.current?.id !== bestPrompt?.id ||
        nearbyPromptRef.current?.label !== bestPrompt?.label
      ) {
        nearbyPromptRef.current = bestPrompt;
        callbacksRef.current.onNearbyPromptChange?.(bestPrompt);
      }

      // Viewport & Camera Setup (full-bleed edge-to-edge canvas with 3.2x close-up camera!)
      const { w: viewCssW, h: viewCssH, dpr } = viewportSizeRef.current;
      const W = st.building.gridWidth * TILE;
      const H = st.building.gridHeight * TILE;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.clearRect(0, 0, viewCssW, viewCssH);

      const containScale = Math.min(viewCssW / W, viewCssH / H);
      const coverScale = Math.max(viewCssW / W, viewCssH / H);
      const clampedZoomScale = Math.max(0.6, Math.min(1.5, st.zoomScale));
      const targetScale =
        st.cameraMode === 'overview'
          ? containScale
          : coverScale * (st.insideRoom ? 2.45 : 3.2) * clampedZoomScale;

      const cam = camRef.current;
      const isFirstScale = cam.scale <= 0;
      const camAlpha = snapCamera || isFirstScale ? 1 : Math.min(1, dt * 10);
      cam.scale = isFirstScale ? targetScale : cam.scale + (targetScale - cam.scale) * camAlpha;
      if (Math.abs(targetScale - cam.scale) < 0.002) cam.scale = targetScale;

      const effectiveScale = cam.scale;
      cam.zoom = effectiveScale / Math.max(0.1, coverScale);

      const visibleWorldW = viewCssW / effectiveScale;
      const visibleWorldH = viewCssH / effectiveScale;

      const targetCamPxX =
        visibleWorldW >= W
          ? (W - visibleWorldW) / 2
          : Math.max(0, Math.min(W - visibleWorldW, localPos.x * TILE - visibleWorldW / 2));
      const targetCamPxY =
        visibleWorldH >= H
          ? (H - visibleWorldH) / 2
          : Math.max(0, Math.min(H - visibleWorldH, localPos.y * TILE - visibleWorldH / 2));

      cam.x = isFirstScale ? targetCamPxX : cam.x + (targetCamPxX - cam.x) * camAlpha;
      cam.y = isFirstScale ? targetCamPxY : cam.y + (targetCamPxY - cam.y) * camAlpha;
      if (Math.abs(targetCamPxX - cam.x) < 0.05) cam.x = targetCamPxX;
      if (Math.abs(targetCamPxY - cam.y) < 0.05) cam.y = targetCamPxY;

      // Dark slate backdrop when Overview mode shows letterbox around map
      ctx.fillStyle = '#0B1324';
      ctx.fillRect(0, 0, viewCssW, viewCssH);

      const recentChatMap = new Map<string, string>();
      const cutoff = Date.now() - 5500;
      for (const m of st.chatMessages) {
        if (m.createdAt >= cutoff) {
          recentChatMap.set(m.senderId, m.text);
        }
      }

      // World Space Transform
      ctx.save();
      ctx.scale(effectiveScale, effectiveScale);
      ctx.translate(-cam.x, -cam.y);

      const isWavingNow = now < waveUntilRef.current;

      if (st.insideRoom) {
        const hasCustomFurniture = interiorCustom.props.some((p) => p.category !== 'fire_safety');
        drawZoomedRoomInterior(ctx, st.insideRoom, W, H, timeSec, hasCustomFurniture);

        // Draw Admin/Co-Editor Custom Walls & Fire-Safety/Lab Fixtures inside Room
        for (const w of interiorCustom.walls) {
          drawCustomWallVisual(ctx, w);
        }
        for (const fixture of interiorCustom.props) {
          drawCampusFixtureVisual(ctx, fixture);
        }

        // Draw Interactive Interior Props
        for (const prop of activeProps) {
          drawPropVisual(ctx, prop, bestPrompt?.id === prop.id, timeSec, propPulseRef.current[prop.id] || -10);
        }

        const roomPeers = st.players
          .filter((p) => p.roomId === st.insideRoom?.id || p.id === st.selfId)
          .map((p) => {
            if (p.id === st.selfId) {
              return { ...p, x: localPos.x, y: localPos.y, dir: localPos.dir };
            }
            const relX = Math.max(0.1, Math.min(0.9, (p.x - st.insideRoom!.x) / Math.max(1, st.insideRoom!.w)));
            const relY = Math.max(0.15, Math.min(0.85, (p.y - st.insideRoom!.y) / Math.max(1, st.insideRoom!.h)));
            return { ...p, x: relX * st.building.gridWidth, y: relY * st.building.gridHeight };
          })
          .sort((a, b) => a.y - b.y);

        for (const p of roomPeers) {
          const isSelf = p.id === st.selfId;
          drawModernChibiAvatar(
            ctx,
            p.x * TILE,
            p.y * TILE,
            p,
            isSelf,
            isSelf && activeInputMoving,
            isSelf && Boolean(sittingPropIdRef.current),
            isSelf && isWavingNow,
            st.chaos.lowGravity,
            recentChatMap.get(p.id) || null,
            timeSec,
            1.2,
          );
        }
      } else {
        const snowy = st.timeWeather.weather === 'rainy' || st.timeWeather.weather === 'stormy';
        const currentFloorCfg = getBuildingFloors(st.building).find((f) => f.id === st.floor);
        if (currentFloorCfg?.outdoor || st.floor === 'RD') {
          ctx.fillStyle = currentFloorCfg?.floorColor || '#CBD5E1';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = 'rgba(255,255,255,0.28)';
          for (let px = 0; px < W; px += 48) {
            ctx.fillRect(px, 0, 1, H);
          }
        } else if (st.floor === 'G') {
          ctx.fillStyle = snowy ? '#E0F2FE' : currentFloorCfg?.floorColor || '#D4F1DC';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#EFE0B9';
          ctx.fillRect(TILE * 0.8, TILE * 8.2, W - TILE * 1.6, TILE * 4.6);
          ctx.fillRect(TILE * 10.6, TILE * 0.8, TILE * 12.8, H - TILE * 1.6);
          ctx.fillStyle = '#E2CEA0';
          for (let px = TILE; px < W - TILE; px += 24) {
            for (let py = TILE * 8.4; py < TILE * 12.6; py += 16) {
              drawRoundedRect(ctx, px + ((py / 16) % 2) * 8, py, 14, 10, 3);
              ctx.fill();
            }
          }
          drawStyledTree(ctx, W - 20, 48, 'pine', 0.9, snowy, timeSec);
          drawStyledTree(ctx, W - 20, 220, 'oak', 0.9, snowy, timeSec);
          drawStyledTree(ctx, 20, 190, 'pine', 0.85, snowy, timeSec);
          drawStreetLamp(ctx, 9.6 * TILE, 9.5 * TILE, st.timeWeather.phase !== 'morning');
          drawStreetLamp(ctx, 23 * TILE, 11.4 * TILE, st.timeWeather.phase !== 'morning');
        } else {
          ctx.fillStyle = currentFloorCfg?.floorColor || '#F5EAE0';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.05)';
          for (let py = 0; py < H; py += 16) {
            ctx.fillRect(0, py, W, 1);
            const offset = (py / 16) % 2 === 0 ? 0 : 28;
            for (let px = offset; px < W; px += 56) {
              ctx.fillRect(px, py, 1, 16);
            }
          }
        }

        for (const r of floorRooms) {
          const nearDoor = Math.hypot(localPos.x - r.doorX, localPos.y - r.doorY) < 1.9;
          drawOverworldRoomBlock(
            ctx,
            r,
            st.occupancy[r.id] || 0,
            nearDoor,
            timeSec,
            st.timeWeather.phase === 'evening' || st.timeWeather.phase === 'night',
          );
        }

        // Draw Admin/Architect Custom Hallway Walls & Fire-Safety/Lab Fixtures
        for (const w of overworldCustom.walls) {
          drawCustomWallVisual(ctx, w);
        }
        for (const fixture of overworldCustom.props) {
          drawCampusFixtureVisual(ctx, fixture);
        }

        // Draw Hallway / Courtyard Interactive Props
        for (const prop of activeProps) {
          drawPropVisual(ctx, prop, bestPrompt?.id === prop.id, timeSec, propPulseRef.current[prop.id] || -10);
        }

        if (walkTargetRef.current) {
          const tx = walkTargetRef.current.x * TILE;
          const ty = walkTargetRef.current.y * TILE;
          const pulse = 5.5 + Math.sin(timeSec * 8) * 2;
          ctx.strokeStyle = '#F59E0B';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(tx, ty, pulse, 0, Math.PI * 2);
          ctx.stroke();
        }

        const activeStep = st.routeSteps.find((s) => s.floor === st.floor);
        if (activeStep && activeStep.points.length > 1) {
          ctx.save();
          ctx.strokeStyle = st.emergency.active ? '#DC2626' : '#2563EB';
          ctx.lineWidth = 4;
          ctx.setLineDash([8, 6]);
          ctx.lineDashOffset = -timeSec * 28;
          ctx.beginPath();
          activeStep.points.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x * TILE, pt.y * TILE);
            else ctx.lineTo(pt.x * TILE, pt.y * TILE);
          });
          ctx.stroke();
          ctx.restore();
        }

        for (const drop of st.chaos.coinDrops) {
          if (drop.floor !== st.floor) continue;
          const bob = Math.sin(timeSec * 5 + drop.x) * 3;
          ctx.fillStyle = '#F59E0B';
          ctx.beginPath();
          ctx.arc(drop.x * TILE, drop.y * TILE + bob, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#78350F';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        for (const npc of CAMPUS_NPCS) {
          if (npc.floor !== st.floor) continue;
          const nx = npc.x * TILE;
          const ny = npc.y * TILE + Math.sin(timeSec * 2 + nx) * 1.3;
          ctx.fillStyle = '#0F2547';
          drawRoundedRect(ctx, nx - 7, ny - 6, 14, 14, 4);
          ctx.fill();
          ctx.fillStyle = '#F1C27D';
          drawRoundedRect(ctx, nx - 6.5, ny - 17, 13, 11, 5);
          ctx.fill();
          ctx.fillStyle = '#F59E0B';
          drawRoundedRect(ctx, nx - 7, ny - 19, 14, 3.5, 2);
          ctx.fill();
          ctx.save();
          ctx.font = '600 9.5px "Public Sans", sans-serif';
          const npcLabel = `${npc.name} · NPC`;
          const nw = ctx.measureText(npcLabel).width + 14;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
          drawRoundedRect(ctx, nx - nw / 2, ny - 37, nw, 15, 7);
          ctx.fill();
          ctx.fillStyle = '#FDE68A';
          ctx.textAlign = 'center';
          ctx.fillText(npcLabel, nx, ny - 26.5);
          ctx.restore();
        }

        const floorPlayers = st.players
          .filter((p) => p.floor === st.floor)
          .map((p) => (p.id === st.selfId ? { ...p, x: localPos.x, y: localPos.y, dir: localPos.dir } : p))
          .sort((a, b) => a.y - b.y);

        for (const p of floorPlayers) {
          const isSelf = p.id === st.selfId;
          drawModernChibiAvatar(
            ctx,
            p.x * TILE,
            p.y * TILE,
            p,
            isSelf,
            isSelf && activeInputMoving,
            isSelf && Boolean(sittingPropIdRef.current),
            isSelf && isWavingNow,
            st.chaos.lowGravity,
            recentChatMap.get(p.id) || null,
            timeSec,
            1,
          );
        }
      }

      // Live Animated Basketball Shots
      const nextShots: BasketballShot[] = [];
      for (const shot of shotsRef.current) {
        shot.progress += dt * 1.45;
        if (shot.progress >= 0.88 && !shot.swished) {
          shot.swished = true;
          if (shot.scored) {
            playCampusSfx('hoop_swish');
            spawnParticles(shot.targetX, shot.targetY, '#F59E0B', 12, 'SWISH!');
            callbacksRef.current.onToast?.('Swish! Nice basketball shot!');
          } else {
            spawnParticles(shot.targetX, shot.targetY, '#94A3B8', 6, 'Clank!');
          }
        }
        if (shot.progress < 1.05) {
          const t = Math.min(1, shot.progress);
          const bx = (shot.startX + (shot.targetX - shot.startX) * t) * TILE;
          const arcLift = Math.sin(t * Math.PI) * 58;
          const by = (shot.startY + (shot.targetY - shot.startY) * t) * TILE - arcLift;
          ctx.fillStyle = '#EA580C';
          ctx.beginPath();
          ctx.arc(bx, by, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#7C2D12';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          nextShots.push(shot);
        }
      }
      shotsRef.current = nextShots;

      // Floating Sparkle & Feedback Particles
      const nextParticles: FloatingParticle[] = [];
      for (const pt of particlesRef.current) {
        pt.life -= dt;
        if (pt.life <= 0) continue;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 40 * dt;
        const alpha = Math.max(0, pt.life / pt.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
        if (pt.text) {
          ctx.font = '700 10px "Public Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = 2.5;
          ctx.strokeText(pt.text, pt.x, pt.y - 6);
          ctx.fillText(pt.text, pt.x, pt.y - 6);
        }
        ctx.restore();
        nextParticles.push(pt);
      }
      particlesRef.current = nextParticles;

      ctx.restore();

      // Screen-Space Atmosphere, Weather & Teleport Transitions
      if (st.timeWeather.phase === 'evening') {
        ctx.fillStyle = 'rgba(217, 119, 6, 0.12)';
        ctx.fillRect(0, 0, viewCssW, viewCssH);
      } else if (st.timeWeather.phase === 'night') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.30)';
        ctx.fillRect(0, 0, viewCssW, viewCssH);
      }

      if ((st.timeWeather.weather === 'rainy' || st.timeWeather.weather === 'stormy') && !st.insideRoom) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
        ctx.lineWidth = 1.5;
        for (const r of rainDrops) {
          r.y = (r.y + r.speed * dt) % viewCssH;
          r.x = (r.x - 40 * dt + viewCssW) % viewCssW;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x - 4, r.y + 10);
          ctx.stroke();
        }
      }

      if (st.chaos.discoLights) {
        const hue = (timeSec * 160) % 360;
        ctx.fillStyle = `hsla(${hue}, 85%, 55%, 0.16)`;
        ctx.fillRect(0, 0, viewCssW, viewCssH);
      }

      if (st.emergency.active) {
        const pulse = (Math.sin(timeSec * 6) + 1) * 0.5;
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, viewCssW - 8, viewCssH - 8);
      }

      if (teleportFlashRef.current > 0.01) {
        ctx.fillStyle = `rgba(15, 23, 42, ${teleportFlashRef.current * 0.85})`;
        ctx.fillRect(0, 0, viewCssW, viewCssH);
        teleportFlashRef.current = Math.max(0, teleportFlashRef.current - dt * 4.5);
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [building.gridWidth, building.gridHeight]);

  const handleCanvasPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    unlockCampusAudio();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickCssX = e.clientX - rect.left;
    const clickCssY = e.clientY - rect.top;
    const cam = camRef.current;
    const gx = (cam.x + clickCssX / cam.scale) / TILE;
    const gy = (cam.y + clickCssY / cam.scale) / TILE;

    // If user clicked directly on/near an active prop inside reach, trigger it!
    const st = stateRef.current;
    const floorRooms = st.building.rooms.filter((r) => r.floor === st.floor);
    const props = st.insideRoom ? getInteriorProps(st.insideRoom) : getOverworldProps(st.floor, floorRooms);
    const clickedProp = props.find((p) => Math.hypot(p.x - gx, p.y - gy) < 1.15);
    if (clickedProp && nearbyPromptRef.current?.id === clickedProp.id) {
      interactActionRef.current?.();
      return;
    }

    walkTargetRef.current = { x: gx, y: gy };
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!onZoomScaleChange) return;
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    const next = Math.max(0.65, Math.min(1.5, Math.round((zoomScale + delta) * 20) / 20));
    onZoomScaleChange(next);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden bg-[#0B1324] select-none ${
        chaos.bannerText && chaos.bannerExpiresAt > Date.now() ? 'animate-chaos-shake' : ''
      }`}
      style={{ touchAction: 'none' }}
    >
      <canvas
        ref={canvasRef}
        onClick={handleCanvasPointer}
        onWheel={handleWheel}
        style={{ touchAction: 'none' }}
        className="w-full h-full block cursor-crosshair"
      />
    </div>
  );
};
