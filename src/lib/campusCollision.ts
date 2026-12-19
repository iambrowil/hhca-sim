import type {
  BuildingConfig,
  CampusProp,
  CampusRoom,
  CampusWall,
  FloorId,
  LivePlayer,
} from '../types/campus';

export interface SolidRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PropKind = 'sit' | 'hoop' | 'board' | 'locker' | 'fountain' | 'piano' | 'canteen';

export interface InteractiveProp {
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

export const PLAYER_RADIUS = 0.32;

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

export function getInteriorColliders(room: CampusRoom): SolidRect[] {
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

export function wallToSolidBoxes(wall: CampusWall): SolidRect[] {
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

export function getOverworldCustomWallsAndProps(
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

export function getRoomCustomWallsAndProps(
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
      if (py + ph > 16.6 && px < 18.2 && px + pw > 13.8) {
        py = Math.max(offY, 16.5 - ph);
      }
      return { ...p, x: px, y: py, w: pw, h: ph };
    });

  return { walls, props };
}

export function getOverworldProps(floor: FloorId, rooms: CampusRoom[]): InteractiveProp[] {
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
  return props.filter(
    (prop) =>
      !rooms.some(
        (r) => prop.x > r.x + 0.15 && prop.x < r.x + r.w - 0.15 && prop.y > r.y + 0.15 && prop.y < r.y + r.h - 0.15,
      ),
  );
}

export function getInteriorProps(room: CampusRoom): InteractiveProp[] {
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

export function pointHitsBox(px: number, py: number, r: number, box: SolidRect): boolean {
  return px + r > box.x && px - r < box.x + box.w && py + r > box.y && py - r < box.y + box.h;
}

export function resolveOverworldStep(
  px: number,
  py: number,
  nx: number,
  ny: number,
  rooms: CampusRoom[],
  extraWalls: CampusWall[],
  extraProps: CampusProp[],
): { x: number; y: number } {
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
}

export function resolveInteriorStep(
  px: number,
  py: number,
  nx: number,
  ny: number,
  room: CampusRoom,
  gridWidth: number,
  extraWalls: CampusWall[],
  extraProps: CampusProp[],
): { x: number; y: number } {
  const hasCustomFurniture = extraProps.some((p) => p.category !== 'fire_safety');
  const boxes: SolidRect[] = [
    ...(hasCustomFurniture ? [] : getInteriorColliders(room)),
    ...extraWalls.flatMap((w) => wallToSolidBoxes(w)),
    ...extraProps.filter((p) => p.solid).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h })),
  ];
  const minX = 1.9;
  const maxX = gridWidth - 1.9;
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
}
