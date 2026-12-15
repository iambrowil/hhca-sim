import React, { useEffect, useRef } from 'react';
import { CAMPUS_NPCS } from '../data/campusCatalog';
import type { WaypointStep } from '../lib/pathfinding';
import type {
  BuildingConfig,
  CampusRoom,
  ChaosState,
  ChatMessage,
  DayPhase,
  EmergencyState,
  FloorId,
  LivePlayer,
  WeatherType,
} from '../types/campus';

export interface JoystickVector {
  dx: number;
  dy: number;
  speedMultiplier?: number;
}

interface SolidRect {
  x: number;
  y: number;
  w: number;
  h: number;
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
  dpadDir: { dx: number; dy: number } | null;
  joystickInput?: JoystickVector | null;
  isFullscreen?: boolean;
  cameraMode?: 'closeup' | 'overview';
}

const TILE = 32;
const PLAYER_RADIUS = 0.32;

const HOUSE_COLORS: Record<string, string> = {
  Sapphire: '#2563EB',
  Gold: '#D97706',
  Crimson: '#DC2626',
  Emerald: '#16A34A',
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

function pointHitsBox(px: number, py: number, r: number, box: SolidRect): boolean {
  return (
    px + r > box.x &&
    px - r < box.x + box.w &&
    py + r > box.y &&
    py - r < box.y + box.h
  );
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawPixelTree(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  kind: 'oak' | 'pine',
  scale = 1,
  snowy = false,
) {
  ctx.save();
  ctx.translate(Math.round(cx), Math.round(cy));
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (kind === 'pine') {
    ctx.fillStyle = '#7C4A2D';
    ctx.fillRect(-3, 5, 6, 8);
    ctx.fillStyle = '#1E5F4E';
    ctx.fillRect(-11, -1, 22, 8);
    ctx.fillRect(-9, -8, 18, 8);
    ctx.fillRect(-6, -15, 12, 8);
    ctx.fillRect(-3, -20, 6, 6);
    ctx.fillStyle = snowy ? '#E0F2FE' : '#3CA374';
    ctx.fillRect(-8, -1, 12, 4);
    ctx.fillRect(-6, -8, 10, 4);
    ctx.fillRect(-3, -15, 6, 4);
  } else {
    ctx.fillStyle = '#854D27';
    ctx.fillRect(-4, 2, 8, 11);
    ctx.fillStyle = '#4D9E52';
    ctx.fillRect(-13, -12, 26, 16);
    ctx.fillRect(-10, -17, 20, 6);
    ctx.fillStyle = snowy ? '#F0F9FF' : '#7AD465';
    ctx.fillRect(-10, -15, 18, 7);
  }
  ctx.restore();
}

function drawStreetLamp(ctx: CanvasRenderingContext2D, x: number, y: number, lit: boolean) {
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(x - 2, y - 18, 4, 22);
  ctx.fillRect(x - 5, y + 2, 10, 4);
  ctx.fillStyle = lit ? '#FDE047' : '#E2E8F0';
  ctx.fillRect(x - 4, y - 24, 8, 7);
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 4, y - 24, 8, 7);
}

function drawPottedPlant(ctx: CanvasRenderingContext2D, px: number, py: number, variant = 0) {
  ctx.fillStyle = variant % 2 === 0 ? '#C26D4A' : '#94A3B8';
  ctx.fillRect(px, py + 8, 10, 8);
  ctx.fillStyle = '#22C55E';
  ctx.fillRect(px - 2, py, 14, 8);
  ctx.fillStyle = '#15803D';
  ctx.fillRect(px + 1, py - 3, 8, 6);
}

function drawDeskWithMonitor(ctx: CanvasRenderingContext2D, px: number, py: number, w = 30, lightDesk = false) {
  ctx.fillStyle = '#334155';
  ctx.fillRect(px + w / 2 - 5, py + 15, 10, 7);
  ctx.fillStyle = lightDesk ? '#F1F5F9' : '#E7B98A';
  ctx.fillRect(px, py + 2, w, 13);
  ctx.fillStyle = lightDesk ? '#CBD5E1' : '#C9935B';
  ctx.fillRect(px, py + 13, w, 3);
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(px + w / 2 - 7, py - 2, 14, 9);
  ctx.fillStyle = '#93C5FD';
  ctx.fillRect(px + w / 2 - 5, py, 10, 5);
}

function drawBookshelf(ctx: CanvasRenderingContext2D, px: number, py: number, w = 28) {
  ctx.fillStyle = '#7C5338';
  ctx.fillRect(px, py, w, 22);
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

  // Drop shadow on floor
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.fillRect(rx + 4, ry + 6, rw, rh);

  if (r.category === 'court') {
    ctx.fillStyle = '#D97706';
    ctx.fillRect(rx, ry, rw, rh);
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
    ctx.fillRect(rx, ry, rw, rh);
    drawPixelTree(ctx, rx + 32, ry + 34, 'pine', 0.9);
    drawPixelTree(ctx, rx + rw - 32, ry + 36, 'oak', 0.95);
  } else {
    // 2.5D RPG Building / Room Exterior Block with Solid Thick Walls & Roof Trim
    ctx.fillStyle = r.colorHex || '#E2E8F0';
    ctx.fillRect(rx, ry, rw, rh);

    // Solid roof / top wall cap
    const roofColor =
      r.category === 'canteen'
        ? '#9A3412'
        : r.category === 'library'
          ? '#1E40AF'
          : r.category === 'clinic'
            ? '#BE185D'
            : r.category === 'stairs' || r.category === 'elevator'
              ? '#475569'
              : '#334155';
    ctx.fillStyle = roofColor;
    ctx.fillRect(rx, ry, rw, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(rx + 2, ry + 2, rw - 4, 5);

    // Shaded wall facade below roof
    ctx.fillStyle = '#CBD5E1';
    ctx.fillRect(rx, ry + rh - 14, rw, 14);

    // Glowing RPG Windows
    for (let wx = rx + 20; wx < rx + rw - 36; wx += 58) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(wx, ry + 32, 26, 20);
      ctx.fillStyle = litWindows ? '#FDE047' : '#93C5FD';
      ctx.fillRect(wx + 2, ry + 34, 10, 16);
      ctx.fillRect(wx + 14, ry + 34, 10, 16);
    }

    // Wooden barrels / planters outside large rooms
    if (rw >= 180) {
      ctx.fillStyle = '#92400E';
      ctx.fillRect(rx + rw - 20, ry + 30, 12, 14);
      ctx.fillStyle = '#D97706';
      ctx.fillRect(rx + rw - 20, ry + 34, 12, 2);
    }
  }

  // Thick Solid Wall Perimeter (clearly marks impassable walls!)
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 4;
  ctx.strokeRect(rx + 1, ry + 1, rw - 2, rh - 2);

  // Interactive Wooden/Portal Doorway at (doorX, doorY)
  const dx = r.doorX * TILE;
  const dy = r.doorY * TILE;
  const pulse = nearDoor ? 1 + Math.sin(timeSec * 9) * 0.15 : 1;

  // Golden Doormat outside door
  ctx.fillStyle = nearDoor ? '#FBBF24' : '#FDE68A';
  ctx.fillRect(dx - 16, dy - 7, 32, 14);
  ctx.strokeStyle = '#92400E';
  ctx.lineWidth = 2;
  ctx.strokeRect(dx - 16, dy - 7, 32, 14);

  // Solid wooden RPG door frame
  ctx.fillStyle = '#78350F';
  ctx.fillRect(dx - 14, dy - 16, 28, 18);
  ctx.fillStyle = '#B45309';
  ctx.fillRect(dx - 11, dy - 14, 22, 14);
  ctx.fillStyle = '#FCD34D';
  ctx.fillRect(dx + 5, dy - 8, 3, 3); // doorknob

  if (nearDoor) {
    ctx.save();
    ctx.translate(dx, dy - 26 * pulse);
    ctx.fillStyle = '#0F2547';
    drawRoundedRect(ctx, -40, -10, 80, 16, 6);
    ctx.fill();
    ctx.fillStyle = '#FDE047';
    ctx.font = '700 9px "Public Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ENTER DOOR →', 0, 1);
    ctx.restore();
  }

  // Room label + live occupancy badge
  ctx.save();
  ctx.font = '600 10px "Public Sans", sans-serif';
  const badgeText = `${r.name.slice(0, 22)} · ${occupancyCount}/${r.capacity}`;
  const bw = Math.min(rw - 12, ctx.measureText(badgeText).width + 16);
  ctx.fillStyle = 'rgba(15, 37, 71, 0.9)';
  drawRoundedRect(ctx, rx + 8, ry + 5, bw, 17, 5);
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
) {
  // Base warm interior floor
  ctx.fillStyle = room.colorHex || '#F1F5F9';
  ctx.fillRect(0, 0, W, H);

  if (room.category === 'canteen') {
    ctx.fillStyle = '#FEF3C7';
    for (let tx = 0; tx < W; tx += 32) {
      for (let ty = 0; ty < H; ty += 32) {
        if (((tx / 32) + (ty / 32)) % 2 === 0) ctx.fillRect(tx, ty, 32, 32);
      }
    }
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.32)';
    for (let tx = 32; tx < W - 32; tx += 32) {
      for (let ty = 96; ty < H - 32; ty += 32) {
        ctx.fillRect(tx, ty, 4, 4);
      }
    }
  }

  // Solid 2.5D perimeter walls around entire room
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, W, 88); // Top wall
  ctx.fillRect(0, 0, 48, H); // Left wall
  ctx.fillRect(W - 48, 0, 48, H); // Right wall
  ctx.fillRect(0, H - 40, W, 40); // Bottom wall
  ctx.fillStyle = '#475569';
  ctx.fillRect(48, 68, W - 96, 20); // Baseboard wall face

  // Windows & Whiteboard on top wall
  for (let wx = 96; wx < W - 160; wx += 180) {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(wx, 18, 76, 44);
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(wx + 4, 22, 32, 36);
    ctx.fillRect(wx + 40, 22, 32, 36);
  }

  if (room.category === 'classroom' || room.category === 'lab') {
    // Central whiteboard
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(W / 2 - 110, 14, 220, 52);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 3;
    ctx.strokeRect(W / 2 - 110, 14, 220, 52);
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(W / 2 - 90, 28, 120, 4);
    ctx.fillStyle = '#16A34A';
    ctx.fillRect(W / 2 - 90, 42, 160, 4);

    // 6 student desk clusters matching solid colliders
    const xs = [5.5, 13.75, 22];
    const ys = [5.2, 10.2];
    for (const gx of xs) {
      for (const gy of ys) {
        drawDeskWithMonitor(ctx, gx * TILE, gy * TILE, 4.5 * TILE, room.category === 'lab');
      }
    }
  } else if (room.category === 'library') {
    drawBookshelf(ctx, 4 * TILE, 3.4 * TILE, 6 * TILE);
    drawBookshelf(ctx, 22 * TILE, 3.4 * TILE, 6 * TILE);
    [7, 21.5].forEach((tx) => {
      ctx.fillStyle = '#D97706';
      ctx.fillRect(tx * TILE, 9.2 * TILE, 3.5 * TILE, 2.2 * TILE);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(tx * TILE + 12, 9.2 * TILE + 12, 24, 16);
    });
  } else if (room.category === 'canteen') {
    ctx.fillStyle = '#9A3412';
    ctx.fillRect(4 * TILE, 4 * TILE, 24 * TILE, 1.8 * TILE);
    ctx.fillStyle = '#FED7AA';
    ctx.fillRect(4 * TILE + 8, 4 * TILE + 8, 24 * TILE - 16, 1.8 * TILE - 16);
    [6, 21.8].forEach((tx) => {
      ctx.fillStyle = '#FDBA74';
      ctx.fillRect(tx * TILE, 9.8 * TILE, 4.2 * TILE, 2 * TILE);
    });
  } else if (room.category === 'court') {
    ctx.fillStyle = '#D97706';
    ctx.fillRect(64, 96, W - 128, H - 160);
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
    // Up & Down Floor Teleport Pads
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
  } else {
    // Lobby / Lounge / Office / Counselor / Clinic
    drawBookshelf(ctx, 3 * TILE, 3 * TILE, 4 * TILE);
    drawDeskWithMonitor(ctx, 12.5 * TILE, 5.5 * TILE, 7 * TILE, true);
    drawPottedPlant(ctx, 27 * TILE, 3.5 * TILE, 0);
    if (room.category === 'clinic') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(24 * TILE, 6.5 * TILE, 3.5 * TILE, 4.5 * TILE);
      ctx.fillStyle = '#99F6E4';
      ctx.fillRect(24 * TILE + 8, 6.5 * TILE + 8, 3.5 * TILE - 16, 40);
    }
  }

  // Interactive Mini-Game Station inside eligible rooms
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
    ctx.fillText('★ MINI-GAME STATION [E]', 16 * TILE, 13.5 * TILE);
    ctx.restore();
  }

  // Glowing EXIT DOOR MAT at bottom wall center
  ctx.fillStyle = '#16A34A';
  drawRoundedRect(ctx, 14.3 * TILE, 17.5 * TILE, 3.4 * TILE, 1.3 * TILE, 8);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 11px "Public Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('EXIT TO HALLWAY', 16 * TILE, 18.3 * TILE);
}

function drawComicSpeechBubble(ctx: CanvasRenderingContext2D, cx: number, topY: number, text: string) {
  ctx.save();
  ctx.font = '700 11px "Public Sans", sans-serif';
  const clean = text.slice(0, 28);
  const tw = ctx.measureText(clean).width;
  const bw = Math.max(42, tw + 18);
  const bh = 22;
  const bx = Math.round(cx - bw / 2);
  const by = Math.round(topY - bh - 8);

  // Bubble body
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, bx, by, bw, bh, 9);
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Pointer tail
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(cx - 5, by + bh - 1);
  ctx.lineTo(cx, by + bh + 6);
  ctx.lineTo(cx + 5, by + bh - 1);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(cx - 5, by + bh);
  ctx.lineTo(cx, by + bh + 6);
  ctx.lineTo(cx + 5, by + bh);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.fillText(clean, cx, by + 14);
  ctx.restore();
}

function drawPixelAvatar(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  player: LivePlayer,
  isSelf: boolean,
  bob: number,
  lowGravity: boolean,
  speechText: string | null,
  timeSec: number,
  zoomFactor = 1,
) {
  const s = (player.scaleMultiplier || 1) * zoomFactor;
  const gravY = lowGravity ? Math.abs(Math.sin(timeSec * 3.5 + px * 0.1)) * -12 : 0;
  const x = Math.round(px);
  const y = Math.round(py + bob + gravY);

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);

  // Ground shadow
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 9, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isSelf) {
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 11, 13, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (player.avatar.pet) {
    const petOffset = player.dir === 'left' ? 15 : -15;
    const petBob = Math.sin(timeSec * 6) * 2;
    ctx.fillStyle = player.avatar.pet === 'pet_robo' ? '#0284C7' : '#92400E';
    ctx.fillRect(petOffset - 4, 2 + petBob, 8, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(petOffset - 2, 4 + petBob, 2, 2);
    ctx.fillRect(petOffset + 1, 4 + petBob, 2, 2);
  }

  if (player.avatar.accessory === 'acc_cape') {
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(-9, -4, 18, 13);
  }

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(-6, 5, 5, 7);
  ctx.fillRect(1, 5, 5, 7);

  ctx.fillStyle = player.avatar.uniformColor || '#0F2547';
  ctx.fillRect(-7, -5, 14, 11);
  ctx.fillStyle = HOUSE_COLORS[player.house] || '#F59E0B';
  ctx.fillRect(-7, -5, 14, 3);

  if (player.avatar.accessory === 'acc_backpack') {
    ctx.fillStyle = '#2563EB';
    ctx.fillRect(player.dir === 'right' ? -10 : 6, -4, 4, 9);
  }

  ctx.fillStyle = player.avatar.skinTone || '#F1C27D';
  ctx.fillRect(-6, -15, 12, 10);

  ctx.fillStyle = player.avatar.hairColor || '#1E293B';
  ctx.fillRect(-7, -17, 14, 4);
  if (player.avatar.hairStyle === 'bob' || player.avatar.hairStyle === 'ponytail') {
    ctx.fillRect(-7, -14, 2, 7);
    ctx.fillRect(5, -14, 2, 7);
  } else if (player.avatar.hairStyle === 'spiky') {
    ctx.fillRect(-5, -19, 3, 2);
    ctx.fillRect(1, -19, 3, 2);
  }

  ctx.fillStyle = '#0F172A';
  if (player.dir !== 'up') {
    const eyeShift = player.dir === 'left' ? -2 : player.dir === 'right' ? 2 : 0;
    ctx.fillRect(-3 + eyeShift, -11, 2, 2);
    ctx.fillRect(2 + eyeShift, -11, 2, 2);
  }

  if (player.avatar.accessory === 'acc_glasses') {
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.strokeRect(-4, -12, 4, 3);
    ctx.strokeRect(1, -12, 4, 3);
  }

  if (player.avatar.hat === 'hat_varsity') {
    ctx.fillStyle = '#0F2547';
    ctx.fillRect(-7, -19, 14, 3);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-4, -19, 10, 2);
  } else if (player.avatar.hat === 'hat_grad') {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(-9, -19, 18, 3);
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(6, -17, 2, 5);
  } else if (player.avatar.hat === 'hat_crown') {
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-6, -21, 12, 4);
    ctx.fillRect(-6, -23, 3, 2);
    ctx.fillRect(-1, -23, 3, 2);
    ctx.fillRect(3, -23, 3, 2);
  }

  ctx.restore();

  // Gather-style nametag pill
  ctx.save();
  ctx.font = '600 10px "Public Sans", sans-serif';
  ctx.textAlign = 'left';
  const shortName = player.displayName.split(' ')[0];
  const gradeShort = player.gradeLevel === 'Staff' ? 'Admin' : player.gradeLevel.replace('Grade ', 'G');
  const label = `${shortName} · ${gradeShort}`;
  const textW = ctx.measureText(label).width;
  const pillW = textW + 22;
  const pillH = 16;
  const pillX = Math.round(x - pillW / 2);
  const pillY = Math.round(y - 32 * s - 10);

  ctx.fillStyle = isSelf ? 'rgba(15, 37, 71, 0.92)' : 'rgba(17, 24, 39, 0.88)';
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 8);
  ctx.fill();

  ctx.fillStyle = player.voiceEnabled ? '#38BDF8' : '#22C55E';
  ctx.beginPath();
  ctx.arc(pillX + 8, pillY + pillH / 2, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(label, pillX + 14, pillY + 11);
  ctx.restore();

  // RPG Comic Speech Bubble when player just spoke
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
  dpadDir,
  joystickInput,
  isFullscreen = false,
  cameraMode = 'closeup',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const keysRef = useRef<Record<string, boolean>>({});
  const walkTargetRef = useRef<{ x: number; y: number } | null>(null);
  const doorCooldownUntilRef = useRef<number>(0);
  const teleportFlashRef = useRef<number>(0);
  const prevInsideIdRef = useRef<string | null>(null);
  const camRef = useRef<{ x: number; y: number; zoom: number }>({ x: 0, y: 0, zoom: 2.35 });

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
  };

  const callbacksRef = useRef({
    onMove,
    onEnterRoom,
    onExitRoom,
    onFloorStep,
    onCollectCoin,
    onRoomAction,
  });
  callbacksRef.current = {
    onMove,
    onEnterRoom,
    onExitRoom,
    onFloorStep,
    onCollectCoin,
    onRoomAction,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      keysRef.current[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyE' || e.code === 'Space') {
        const st = stateRef.current;
        if (st.insideRoom) {
          if (st.insideRoom.minigameId) {
            callbacksRef.current.onRoomAction(st.insideRoom.id);
          } else {
            const out = getOutsideDoorSpot(st.insideRoom, st.building.gridWidth, st.building.gridHeight);
            doorCooldownUntilRef.current = performance.now() + 900;
            teleportFlashRef.current = 1;
            callbacksRef.current.onExitRoom(out.x, out.y);
          }
        } else {
          const me = st.players.find((p) => p.id === st.selfId);
          if (me) {
            const near = st.building.rooms.find(
              (r) => r.floor === st.floor && Math.hypot(me.x - r.doorX, me.y - r.doorY) < 1.8,
            );
            if (near) {
              doorCooldownUntilRef.current = performance.now() + 900;
              teleportFlashRef.current = 1;
              callbacksRef.current.onEnterRoom(near);
            }
          }
        }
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
    const localPos = { x: 6, y: 10.7, dir: 'down' as LivePlayer['dir'], floor };

    const rainDrops = Array.from({ length: 70 }, () => ({
      x: Math.random() * building.gridWidth * TILE,
      y: Math.random() * building.gridHeight * TILE,
      speed: 240 + Math.random() * 140,
    }));

    const resolveOverworldStep = (
      px: number,
      py: number,
      nx: number,
      ny: number,
      rooms: CampusRoom[],
    ): { x: number; y: number } => {
      // Allow doorway pocket near doorX/doorY to trigger teleport smoothly
      const isDoorPocket = (tx: number, ty: number, r: CampusRoom) =>
        Math.hypot(tx - r.doorX, ty - r.doorY) < 0.7;

      let outX = nx;
      for (const r of rooms) {
        if (!isDoorPocket(outX, py, r) && pointHitsBox(outX, py, PLAYER_RADIUS, r)) {
          outX = px;
          break;
        }
      }

      let outY = ny;
      for (const r of rooms) {
        if (!isDoorPocket(outX, outY, r) && pointHitsBox(outX, outY, PLAYER_RADIUS, r)) {
          outY = py;
          break;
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
    ): { x: number; y: number } => {
      const boxes = getInteriorColliders(room);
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

      // Handle Room Entry / Exit Teleport Positioning
      let snapCamera = false;
      const currentInsideId = st.insideRoom ? st.insideRoom.id : null;
      if (prevInsideIdRef.current !== currentInsideId) {
        const prevId = prevInsideIdRef.current;
        prevInsideIdRef.current = currentInsideId;
        walkTargetRef.current = null;
        teleportFlashRef.current = 1;
        doorCooldownUntilRef.current = now + 950;
        snapCamera = true;

        if (st.insideRoom) {
          // Spawn inside room just above Exit Door Mat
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

      // Sync external floor jump & guarantee spawn isn't inside solid wall
      const me = st.players.find((p) => p.id === st.selfId);
      if (localPos.floor !== st.floor) {
        localPos.floor = st.floor;
        snapCamera = true;
        if (!st.insideRoom && me && me.floor === st.floor) {
          localPos.x = me.x;
          localPos.y = me.y;
        }
        walkTargetRef.current = null;
      }

      if (!st.insideRoom) {
        // Ensure never trapped inside solid building wall on spawn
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

      // Movement step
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
          walkTargetRef.current = null;
          activeInputMoving = true;
          const len = Math.hypot(dx, dy);
          const mag = st.joystickInput && !st.dpadDir && !Object.values(k).some(Boolean) ? Math.min(1, len) : 1;
          const baseSpeed = (st.chaos.speedBoost ? 9.5 : 5.6) * speedScale;
          const rawX = Math.max(0.7, Math.min(st.building.gridWidth - 0.7, localPos.x + (dx / len) * mag * baseSpeed * dt));
          const rawY = Math.max(0.7, Math.min(st.building.gridHeight - 0.7, localPos.y + (dy / len) * mag * baseSpeed * dt));

          const resolved = st.insideRoom
            ? resolveInteriorStep(localPos.x, localPos.y, rawX, rawY, st.insideRoom)
            : resolveOverworldStep(localPos.x, localPos.y, rawX, rawY, floorRooms);

          localPos.x = resolved.x;
          localPos.y = resolved.y;
          if (Math.abs(dx) > Math.abs(dy)) localPos.dir = dx > 0 ? 'right' : 'left';
          else localPos.dir = dy > 0 ? 'down' : 'up';
        } else if (walkTargetRef.current) {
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
              ? resolveInteriorStep(localPos.x, localPos.y, rawX, rawY, st.insideRoom)
              : resolveOverworldStep(localPos.x, localPos.y, rawX, rawY, floorRooms);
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

        // Check Door Teleportation Triggers
        if (now > doorCooldownUntilRef.current) {
          if (st.insideRoom) {
            // Walk onto Exit Door Mat -> teleport back to hallway outside room door
            if (Math.abs(localPos.x - 16) < 1.65 && localPos.y > 17.2) {
              doorCooldownUntilRef.current = now + 950;
              teleportFlashRef.current = 1;
              const out = getOutsideDoorSpot(st.insideRoom, st.building.gridWidth, st.building.gridHeight);
              callbacksRef.current.onExitRoom(out.x, out.y);
            } else if (st.insideRoom.category === 'stairs' || st.insideRoom.category === 'elevator') {
              const order: FloorId[] = ['G', 'M', '2F', '3F', 'RD'];
              const idx = order.indexOf(st.floor);
              if (Math.hypot(localPos.x - 11, localPos.y - 8.5) < 1.6 && idx < order.length - 1) {
                doorCooldownUntilRef.current = now + 1100;
                teleportFlashRef.current = 1;
                callbacksRef.current.onFloorStep(order[idx + 1]);
              } else if (Math.hypot(localPos.x - 21, localPos.y - 8.5) < 1.6 && idx > 0) {
                doorCooldownUntilRef.current = now + 1100;
                teleportFlashRef.current = 1;
                callbacksRef.current.onFloorStep(order[idx - 1]);
              }
            } else if (
              st.insideRoom.minigameId &&
              Math.hypot(localPos.x - 16, localPos.y - 13.3) < 1.5
            ) {
              doorCooldownUntilRef.current = now + 1800;
              callbacksRef.current.onRoomAction(st.insideRoom.id);
            }
          } else {
            // Walk into any Room's Doorway -> teleport into that room!
            for (const r of floorRooms) {
              if (Math.hypot(localPos.x - r.doorX, localPos.y - r.doorY) < 0.72) {
                doorCooldownUntilRef.current = now + 950;
                teleportFlashRef.current = 1;
                callbacksRef.current.onEnterRoom(r);
                break;
              }
            }
          }
        }

        if (activeInputMoving && now - lastNetworkEmit > 55) {
          lastNetworkEmit = now;
          if (st.insideRoom) {
            // Map interior coords to room's world coords so occupancy & proximity stay exact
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
              callbacksRef.current.onCollectCoin(drop.id);
            }
          }
        }
      }

      const W = st.building.gridWidth * TILE;
      const H = st.building.gridHeight * TILE;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, W, H);

      // Update smooth clamped RPG camera
      const targetZoom = st.cameraMode === 'overview' ? 1 : st.insideRoom ? 1.7 : 2.35;
      const cam = camRef.current;
      const camAlpha = snapCamera ? 1 : Math.min(1, dt * 10);
      cam.zoom = cam.zoom + (targetZoom - cam.zoom) * camAlpha;
      const viewW = st.building.gridWidth / cam.zoom;
      const viewH = st.building.gridHeight / cam.zoom;
      const tCamX = Math.max(0, Math.min(st.building.gridWidth - viewW, localPos.x - viewW / 2));
      const tCamY = Math.max(0, Math.min(st.building.gridHeight - viewH, localPos.y - viewH / 2));
      cam.x = cam.x + (tCamX - cam.x) * camAlpha;
      cam.y = cam.y + (tCamY - cam.y) * camAlpha;

      const recentChatMap = new Map<string, string>();
      const cutoff = Date.now() - 5500;
      for (const m of st.chatMessages) {
        if (m.createdAt >= cutoff) {
          recentChatMap.set(m.senderId, m.text);
        }
      }

      // Apply Close-Up Camera Transform to World
      ctx.save();
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x * TILE, -cam.y * TILE);

      if (st.insideRoom) {
        // FULL-CANVAS ZOOMED RPG ROOM INTERIOR VIEW
        drawZoomedRoomInterior(ctx, st.insideRoom, W, H, timeSec);

        // Players inside this room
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
          const bob = isSelf && activeInputMoving ? Math.sin(timeSec * 14) * 2 : 0;
          drawPixelAvatar(
            ctx,
            p.x * TILE,
            p.y * TILE,
            p,
            isSelf,
            bob,
            st.chaos.lowGravity,
            recentChatMap.get(p.id) || null,
            timeSec,
            1.28,
          );
        }
      } else {
        // HALLWAY / FLOOR OVERWORLD WITH SOLID ROOMS & RPG STREET PROPS
        const snowy = st.timeWeather.weather === 'rainy' || st.timeWeather.weather === 'stormy';
        if (st.floor === 'RD') {
          ctx.fillStyle = '#CBD5E1';
          ctx.fillRect(0, 0, W, H);
        } else if (st.floor === 'G') {
          // Crisp cobblestone RPG path surrounded by lawn/snow edges
          ctx.fillStyle = snowy ? '#E0F2FE' : '#DCEFE2';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#EAD7A7';
          ctx.fillRect(TILE * 0.8, TILE * 8.2, W - TILE * 1.6, TILE * 4.6);
          ctx.fillRect(TILE * 10.6, TILE * 0.8, TILE * 12.8, H - TILE * 1.6);
          // Cobblestone tile pattern on path
          ctx.fillStyle = '#DFC78F';
          for (let px = TILE; px < W - TILE; px += 24) {
            for (let py = TILE * 8.4; py < TILE * 12.6; py += 16) {
              ctx.fillRect(px + ((py / 16) % 2) * 8, py, 14, 10);
            }
          }
          drawPixelTree(ctx, W - 16, 48, 'pine', 0.85, snowy);
          drawPixelTree(ctx, W - 16, 220, 'oak', 0.85, snowy);
          drawPixelTree(ctx, 16, 190, 'pine', 0.8, snowy);
          drawStreetLamp(ctx, 9.6 * TILE, 9.5 * TILE, st.timeWeather.phase !== 'morning');
          drawStreetLamp(ctx, 23 * TILE, 11.4 * TILE, st.timeWeather.phase !== 'morning');
        } else {
          ctx.fillStyle = '#F5EAE0';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = '#ECDDD0';
          for (let py = 0; py < H; py += 16) {
            ctx.fillRect(0, py, W, 1);
            const offset = (py / 16) % 2 === 0 ? 0 : 28;
            for (let px = offset; px < W; px += 56) {
              ctx.fillRect(px, py, 1, 16);
            }
          }
        }

        // Draw Solid 2.5D Room Buildings
        for (const r of floorRooms) {
          const nearDoor = Math.hypot(localPos.x - r.doorX, localPos.y - r.doorY) < 1.8;
          drawOverworldRoomBlock(
            ctx,
            r,
            st.occupancy[r.id] || 0,
            nearDoor,
            timeSec,
            st.timeWeather.phase === 'evening' || st.timeWeather.phase === 'night',
          );
        }

        // Walk destination ring
        if (walkTargetRef.current) {
          const tx = walkTargetRef.current.x * TILE;
          const ty = walkTargetRef.current.y * TILE;
          const pulse = 5 + Math.sin(timeSec * 8) * 2;
          ctx.strokeStyle = '#D97706';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(tx, ty, pulse, 0, Math.PI * 2);
          ctx.stroke();
        }

        // A* / Evac Route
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

        // Chaos Coin Drops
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

        // Campus NPCs in hallway
        for (const npc of CAMPUS_NPCS) {
          if (npc.floor !== st.floor) continue;
          const nx = npc.x * TILE;
          const ny = npc.y * TILE + Math.sin(timeSec * 2 + nx) * 1.5;
          ctx.fillStyle = '#0F2547';
          ctx.fillRect(nx - 7, ny - 6, 14, 14);
          ctx.fillStyle = '#F1C27D';
          ctx.fillRect(nx - 6, ny - 16, 12, 10);
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(nx - 7, ny - 18, 14, 3);
          ctx.save();
          ctx.font = '600 10px "Public Sans", sans-serif';
          const npcLabel = `${npc.name} · NPC`;
          const nw = ctx.measureText(npcLabel).width + 14;
          ctx.fillStyle = 'rgba(15, 37, 71, 0.85)';
          drawRoundedRect(ctx, nx - nw / 2, ny - 36, nw, 15, 7);
          ctx.fill();
          ctx.fillStyle = '#FDE68A';
          ctx.textAlign = 'center';
          ctx.fillText(npcLabel, nx, ny - 25);
          ctx.restore();
        }

        // Players on current floor
        const floorPlayers = st.players
          .filter((p) => p.floor === st.floor)
          .map((p) => (p.id === st.selfId ? { ...p, x: localPos.x, y: localPos.y, dir: localPos.dir } : p))
          .sort((a, b) => a.y - b.y);

        for (const p of floorPlayers) {
          const isSelf = p.id === st.selfId;
          const bob = isSelf && activeInputMoving ? Math.sin(timeSec * 14) * 2 : 0;
          drawPixelAvatar(
            ctx,
            p.x * TILE,
            p.y * TILE,
            p,
            isSelf,
            bob,
            st.chaos.lowGravity,
            recentChatMap.get(p.id) || null,
            timeSec,
            1,
          );
        }
      }

      // Restore world camera transform before drawing screen-space overlays & HUD
      ctx.restore();

      if (st.insideRoom) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
        drawRoundedRect(ctx, 14, 12, 340, 28, 8);
        ctx.fill();
        ctx.fillStyle = '#FDE047';
        ctx.font = '700 12px "Public Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`INSIDE: ${st.insideRoom.name} (${st.insideRoom.floor})`, 24, 30);
        ctx.restore();
      }

      // Lighting & Weather Pass
      if (st.timeWeather.phase === 'evening') {
        ctx.fillStyle = 'rgba(217, 119, 6, 0.14)';
        ctx.fillRect(0, 0, W, H);
      } else if (st.timeWeather.phase === 'night') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
        ctx.fillRect(0, 0, W, H);
      }

      if ((st.timeWeather.weather === 'rainy' || st.timeWeather.weather === 'stormy') && !st.insideRoom) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.5;
        for (const r of rainDrops) {
          r.y = (r.y + r.speed * dt) % H;
          r.x = (r.x - 40 * dt + W) % W;
          ctx.beginPath();
          ctx.moveTo(r.x, r.y);
          ctx.lineTo(r.x - 4, r.y + 10);
          ctx.stroke();
        }
      }

      if (st.chaos.discoLights) {
        const hue = (timeSec * 160) % 360;
        ctx.fillStyle = `hsla(${hue}, 85%, 55%, 0.18)`;
        ctx.fillRect(0, 0, W, H);
      }

      if (st.emergency.active) {
        const pulse = (Math.sin(timeSec * 6) + 1) * 0.5;
        ctx.strokeStyle = `rgba(220, 38, 38, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, W - 8, H - 8);
      }

      // Brief RPG Teleport Fade Flash when entering/exiting doors
      if (teleportFlashRef.current > 0.01) {
        ctx.fillStyle = `rgba(15, 23, 42, ${teleportFlashRef.current * 0.85})`;
        ctx.fillRect(0, 0, W, H);
        teleportFlashRef.current = Math.max(0, teleportFlashRef.current - dt * 4.5);
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [building.gridWidth, building.gridHeight, floor]);

  const handleCanvasPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const canvasPxX = ((e.clientX - rect.left) / rect.width) * (building.gridWidth * TILE);
    const canvasPxY = ((e.clientY - rect.top) / rect.height) * (building.gridHeight * TILE);
    const cam = camRef.current;
    const gx = canvasPxX / (TILE * cam.zoom) + cam.x;
    const gy = canvasPxY / (TILE * cam.zoom) + cam.y;
    walkTargetRef.current = { x: gx, y: gy };
  };

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-[#0F172A] shadow-sm select-none ${
        isFullscreen ? 'h-full flex items-center justify-center rounded-none border-0' : ''
      } ${chaos.bannerText && chaos.bannerExpiresAt > Date.now() ? 'animate-chaos-shake' : ''}`}
      style={{ touchAction: 'none' }}
    >
      <canvas
        ref={canvasRef}
        width={building.gridWidth * TILE}
        height={building.gridHeight * TILE}
        onClick={handleCanvasPointer}
        style={{ touchAction: 'none' }}
        className={`${
          isFullscreen ? 'max-h-full max-w-full w-auto h-auto' : 'w-full h-auto'
        } block cursor-crosshair pixelated`}
      />
    </div>
  );
};
