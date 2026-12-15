import { FLOOR_ORDER, type BuildingConfig, type CampusRoom, type FloorId } from '../types/campus';

export interface WaypointStep {
  floor: FloorId;
  points: Array<{ x: number; y: number }>;
  instruction: string;
}

function buildWalkableGrid(building: BuildingConfig, floor: FloorId): boolean[][] {
  const w = building.gridWidth;
  const h = building.gridHeight;
  const grid: boolean[][] = Array.from({ length: h }, () => Array(w).fill(true));

  for (const r of building.rooms) {
    if (r.floor !== floor) continue;
    // Mark room perimeter walls as blocked except door tile and open lobby/court/stairs/elevator interiors
    for (let gy = Math.max(0, r.y); gy < Math.min(h, r.y + r.h); gy++) {
      for (let gx = Math.max(0, r.x); gx < Math.min(w, r.x + r.w); gx++) {
        const isEdge = gx === r.x || gx === r.x + r.w - 1 || gy === r.y || gy === r.y + r.h - 1;
        if (isEdge && r.category !== 'stairs' && r.category !== 'elevator' && r.category !== 'lobby' && r.category !== 'exit' && r.category !== 'court') {
          grid[gy][gx] = false;
        }
      }
    }
    // Open doorway
    const dx = Math.max(0, Math.min(w - 1, Math.round(r.doorX)));
    const dy = Math.max(0, Math.min(h - 1, Math.round(r.doorY)));
    grid[dy][dx] = true;
    if (dy + 1 < h) grid[dy + 1][dx] = true;
    if (dy - 1 >= 0) grid[dy - 1][dx] = true;
    if (dx + 1 < w) grid[dy][dx + 1] = true;
    if (dx - 1 >= 0) grid[dy][dx - 1] = true;
  }
  return grid;
}

function aStarFloor(
  grid: boolean[][],
  start: { x: number; y: number },
  goal: { x: number; y: number },
): Array<{ x: number; y: number }> {
  const h = grid.length;
  const w = grid[0].length;
  const sx = Math.max(0, Math.min(w - 1, Math.round(start.x)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(start.y)));
  const gx = Math.max(0, Math.min(w - 1, Math.round(goal.x)));
  const gy = Math.max(0, Math.min(h - 1, Math.round(goal.y)));

  grid[sy][sx] = true;
  grid[gy][gx] = true;

  const key = (x: number, y: number) => `${x},${y}`;
  const open: Array<{ x: number; y: number; g: number; f: number }> = [
    { x: sx, y: sy, g: 0, f: Math.abs(gx - sx) + Math.abs(gy - sy) },
  ];
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[key(sx, sy), 0]]);
  const closed = new Set<string>();

  while (open.length > 0) {
    open.sort((a, b) => a.f - b.f);
    const cur = open.shift()!;
    const cKey = key(cur.x, cur.y);
    if (cur.x === gx && cur.y === gy) {
      const path: Array<{ x: number; y: number }> = [{ x: gx + 0.5, y: gy + 0.5 }];
      let trace = cKey;
      while (cameFrom.has(trace)) {
        trace = cameFrom.get(trace)!;
        const [px, py] = trace.split(',').map(Number);
        path.unshift({ x: px + 0.5, y: py + 0.5 });
      }
      return path;
    }
    closed.add(cKey);

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h || !grid[ny][nx]) continue;
      const nKey = key(nx, ny);
      if (closed.has(nKey)) continue;
      const tentative = cur.g + 1;
      if (tentative < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, cKey);
        gScore.set(nKey, tentative);
        open.push({ x: nx, y: ny, g: tentative, f: tentative + Math.abs(gx - nx) + Math.abs(gy - ny) });
      }
    }
  }

  return [
    { x: sx + 0.5, y: sy + 0.5 },
    { x: gx + 0.5, y: gy + 0.5 },
  ];
}

export function computeCampusRoute(
  building: BuildingConfig,
  fromFloor: FloorId,
  fromPos: { x: number; y: number },
  targetRoom: CampusRoom,
  preferStairs = false,
): WaypointStep[] {
  const goalPos = { x: targetRoom.x + targetRoom.w / 2, y: targetRoom.y + targetRoom.h / 2 };

  if (fromFloor === targetRoom.floor) {
    const grid = buildWalkableGrid(building, fromFloor);
    return [
      {
        floor: fromFloor,
        points: aStarFloor(grid, fromPos, goalPos),
        instruction: `Walk directly to ${targetRoom.name} on ${fromFloor}`,
      },
    ];
  }

  const stairsOnFrom = building.rooms.find(
    (r) => r.floor === fromFloor && (preferStairs ? r.category === 'stairs' : r.category === 'stairs' || r.category === 'elevator'),
  );
  const stairsOnTo = building.rooms.find(
    (r) => r.floor === targetRoom.floor && (preferStairs ? r.category === 'stairs' : r.category === 'stairs' || r.category === 'elevator'),
  );

  const hubFrom = stairsOnFrom
    ? { x: stairsOnFrom.x + stairsOnFrom.w / 2, y: stairsOnFrom.y + stairsOnFrom.h / 2 }
    : { x: 25, y: 15 };
  const hubTo = stairsOnTo
    ? { x: stairsOnTo.x + stairsOnTo.w / 2, y: stairsOnTo.y + stairsOnTo.h / 2 }
    : { x: 25, y: 15 };

  const fromIdx = FLOOR_ORDER.indexOf(fromFloor);
  const toIdx = FLOOR_ORDER.indexOf(targetRoom.floor);
  const directionWord = toIdx > fromIdx ? 'up' : 'down';

  return [
    {
      floor: fromFloor,
      points: aStarFloor(buildWalkableGrid(building, fromFloor), fromPos, hubFrom),
      instruction: `Walk to ${stairsOnFrom?.name || 'Stairwell'} and go ${directionWord} to ${targetRoom.floor}`,
    },
    {
      floor: targetRoom.floor,
      points: aStarFloor(buildWalkableGrid(building, targetRoom.floor), hubTo, goalPos),
      instruction: `On ${targetRoom.floor}, proceed to ${targetRoom.name}`,
    },
  ];
}

export function computeEvacuationRoute(
  building: BuildingConfig,
  fromFloor: FloorId,
  fromPos: { x: number; y: number },
): WaypointStep[] {
  const groundExit =
    building.rooms.find((r) => r.floor === 'G' && r.category === 'exit') ||
    building.rooms.find((r) => r.floor === 'G');
  if (!groundExit) return [];
  // Always use stairs during fire/earthquake evacuation
  return computeCampusRoute(building, fromFloor, fromPos, groundExit, true);
}
