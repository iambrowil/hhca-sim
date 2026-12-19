import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BrickWall,
  Check,
  Eraser,
  Flame,
  FlaskConical,
  Grid3X3,
  Layers,
  MousePointer,
  Plus,
  RotateCw,
  Save,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { FLOOR_PLAN_PROP_CATALOG } from '../data/campusCatalog';
import {
  getBuildingFloors,
  type BuildingConfig,
  type CampusProp,
  type CampusRoom,
  type CampusWall,
  type FloorConfig,
  type FloorId,
  type PropCategory,
  type PropCatalogItem,
  type RoomCategory,
  type WallStyle,
} from '../types/campus';

export type ArchitectTool = 'select' | 'room' | 'wall' | 'prop' | 'erase';

interface FloorPlanArchitectProps {
  mode: 'admin' | 'coedit';
  building: BuildingConfig;
  activeFloor: FloorId;
  onFloorChange: (f: FloorId) => void;
  onChange: (next: BuildingConfig) => void;
  onSave: () => Promise<void> | void;
  saving?: boolean;
  lockedRoomId?: string;
  initialSelectedRoomId?: string | null;
}

type Selection =
  | { kind: 'room'; id: string }
  | { kind: 'wall'; id: string }
  | { kind: 'prop'; id: string }
  | null;

type DragOp =
  | { kind: 'draw_room'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'draw_wall'; startX: number; startY: number; curX: number; curY: number }
  | { kind: 'move_room'; id: string; offsetX: number; offsetY: number; origDoorDx: number; origDoorDy: number }
  | { kind: 'resize_room'; id: string }
  | { kind: 'move_door'; id: string }
  | { kind: 'move_prop'; id: string; offsetX: number; offsetY: number }
  | { kind: 'move_wall'; id: string; origX1: number; origY1: number; origX2: number; origY2: number; startX: number; startY: number };

const ROOM_CATEGORIES: RoomCategory[] = [
  'classroom',
  'lab',
  'library',
  'canteen',
  'lobby',
  'office',
  'clinic',
  'counselor',
  'lounge',
  'court',
  'stairs',
  'elevator',
  'exit',
];

const WALL_STYLES: Array<{ id: WallStyle; label: string; stroke: string }> = [
  { id: 'concrete', label: 'Concrete Wall', stroke: '#1E293B' },
  { id: 'glass', label: 'Glass Partition', stroke: '#0284C7' },
  { id: 'partition', label: 'Interior Divider', stroke: '#64748B' },
  { id: 'safety_barrier', label: 'Safety Barrier', stroke: '#DC2626' },
];

const PROP_TABS: Array<{ id: PropCategory; label: string }> = [
  { id: 'fire_safety', label: 'Fire Safety' },
  { id: 'laboratory', label: 'Laboratories' },
  { id: 'classroom', label: 'Classrooms' },
  { id: 'furniture', label: 'Furniture' },
];

const GRID_W = 32;
const GRID_H = 20;

export const FloorPlanArchitect: React.FC<FloorPlanArchitectProps> = ({
  mode,
  building,
  activeFloor,
  onFloorChange,
  onChange,
  onSave,
  saving = false,
  lockedRoomId,
  initialSelectedRoomId = null,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const floors = useMemo(() => getBuildingFloors(building), [building]);

  const lockedRoom = useMemo(
    () => (lockedRoomId ? building.rooms.find((r) => r.id === lockedRoomId) || null : null),
    [building.rooms, lockedRoomId],
  );

  const effectiveFloor = lockedRoom ? lockedRoom.floor : activeFloor;
  const currentFloorObj = floors.find((f) => f.id === effectiveFloor) || floors[0];

  const [tool, setTool] = useState<ArchitectTool>(mode === 'coedit' ? 'prop' : 'select');
  const [snapStep, setSnapStep] = useState<0.5 | 1>(0.5);
  const [wallStyle, setWallStyle] = useState<WallStyle>('concrete');
  const [wallHasDoor, setWallHasDoor] = useState(false);
  const [propCategory, setPropCategory] = useState<PropCategory>('fire_safety');
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<PropCatalogItem>(FLOOR_PLAN_PROP_CATALOG[0]);
  const [placeRotation, setPlaceRotation] = useState<0 | 90 | 180 | 270>(0);
  const [hoverGrid, setHoverGrid] = useState<{ x: number; y: number } | null>(null);

  const [selection, setSelection] = useState<Selection>(() =>
    initialSelectedRoomId ? { kind: 'room', id: initialSelectedRoomId } : null,
  );
  const [dragOp, setDragOp] = useState<DragOp | null>(null);

  // Add/Rename Floor state
  const [addingFloor, setAddingFloor] = useState(false);
  const [newFloorId, setNewFloorId] = useState('');
  const [newFloorLabel, setNewFloorLabel] = useState('');
  const [newFloorOutdoor, setNewFloorOutdoor] = useState(false);
  const [floorError, setFloorError] = useState<string | null>(null);
  const [confirmDeleteFloor, setConfirmDeleteFloor] = useState<string | null>(null);

  const floorRooms = useMemo(
    () => building.rooms.filter((r) => r.floor === effectiveFloor),
    [building.rooms, effectiveFloor],
  );
  const floorWalls = useMemo(
    () => (building.walls || []).filter((w) => w.floor === effectiveFloor),
    [building.walls, effectiveFloor],
  );
  const floorProps = useMemo(
    () => (building.props || []).filter((p) => p.floor === effectiveFloor),
    [building.props, effectiveFloor],
  );

  const snap = (v: number) => Math.round(v / snapStep) * snapStep;

  const clientToGrid = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const rawX = ((clientX - rect.left) / Math.max(1, rect.width)) * GRID_W;
    const rawY = ((clientY - rect.top) / Math.max(1, rect.height)) * GRID_H;
    return {
      x: Math.max(0, Math.min(GRID_W, snap(rawX))),
      y: Math.max(0, Math.min(GRID_H, snap(rawY))),
    };
  };

  const clampToEditBounds = (x: number, y: number, w = 0, h = 0) => {
    if (mode === 'coedit' && lockedRoom) {
      const minX = lockedRoom.x + 0.25;
      const maxX = Math.max(minX, lockedRoom.x + lockedRoom.w - w - 0.25);
      const minY = lockedRoom.y + 0.25;
      const maxY = Math.max(minY, lockedRoom.y + lockedRoom.h - h - 0.25);
      return {
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y)),
      };
    }
    return {
      x: Math.max(0, Math.min(GRID_W - w, x)),
      y: Math.max(0, Math.min(GRID_H - h, y)),
    };
  };

  const findContainingRoom = (cx: number, cy: number): CampusRoom | undefined =>
    floorRooms.find((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);

  const canEditTarget = (itemRoomId?: string, cx?: number, cy?: number): boolean => {
    if (mode === 'admin') return true;
    if (!lockedRoom) return false;
    if (itemRoomId && itemRoomId === lockedRoom.id) return true;
    if (cx !== undefined && cy !== undefined) {
      return (
        cx >= lockedRoom.x &&
        cx <= lockedRoom.x + lockedRoom.w &&
        cy >= lockedRoom.y &&
        cy <= lockedRoom.y + lockedRoom.h
      );
    }
    return false;
  };

  // Floor Management Helpers
  const updateFloors = (nextFloors: FloorConfig[]) => {
    onChange({
      ...building,
      floors: nextFloors.map((f, idx) => ({ ...f, order: idx })),
    });
  };

  const handleAddFloor = (e: React.FormEvent) => {
    e.preventDefault();
    const id = newFloorId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const label = newFloorLabel.trim();
    if (!id || !label) {
      setFloorError('Enter both a short floor code (e.g. 4F) and label.');
      return;
    }
    if (floors.some((f) => f.id === id)) {
      setFloorError(`Floor "${id}" already exists.`);
      return;
    }
    const nextFloors: FloorConfig[] = [
      ...floors,
      {
        id,
        label,
        order: floors.length,
        outdoor: newFloorOutdoor,
        floorColor: newFloorOutdoor ? '#CBD5E1' : '#F5EAE0',
      },
    ];
    // Auto-place a stairwell on the new floor so students can reach it cleanly!
    const starterStairs: CampusRoom = {
      id: `rm_stairs_${id.toLowerCase()}_${Date.now().toString(36)}`,
      floor: id,
      name: `${label} Stairwell`,
      category: 'stairs',
      x: 24,
      y: 13,
      w: 4,
      h: 6,
      capacity: 30,
      colorHex: '#E2E8F0',
      doorX: 25,
      doorY: 13,
    };
    onChange({
      ...building,
      floors: nextFloors,
      rooms: [...building.rooms, starterStairs],
    });
    onFloorChange(id);
    setNewFloorId('');
    setNewFloorLabel('');
    setNewFloorOutdoor(false);
    setAddingFloor(false);
    setFloorError(null);
  };

  const moveFloorOrder = (id: string, delta: -1 | 1) => {
    const idx = floors.findIndex((f) => f.id === id);
    if (idx === -1) return;
    const swap = idx + delta;
    if (swap < 0 || swap >= floors.length) return;
    const copy = [...floors];
    [copy[idx], copy[swap]] = [copy[swap], copy[idx]];
    updateFloors(copy);
  };

  const deleteFloor = (id: string) => {
    if (floors.length <= 1) return;
    const nextFloors = floors.filter((f) => f.id !== id).map((f, i) => ({ ...f, order: i }));
    const nextRooms = building.rooms.filter((r) => r.floor !== id);
    const fallbackRooms =
      nextRooms.length > 0
        ? nextRooms
        : [
            {
              id: `rm_main_${Date.now().toString(36)}`,
              floor: nextFloors[0].id,
              name: 'Main Hall',
              category: 'lobby' as RoomCategory,
              x: 2,
              y: 12,
              w: 10,
              h: 6,
              capacity: 40,
              colorHex: '#DBEAFE',
              doorX: 7,
              doorY: 12,
            },
          ];
    onChange({
      ...building,
      floors: nextFloors,
      rooms: fallbackRooms,
      walls: (building.walls || []).filter((w) => w.floor !== id),
      props: (building.props || []).filter((p) => p.floor !== id),
    });
    setConfirmDeleteFloor(null);
    if (activeFloor === id) onFloorChange(nextFloors[0].id);
  };

  // Update helpers
  const updateRoom = (id: string, patch: Partial<CampusRoom>) => {
    onChange({
      ...building,
      rooms: building.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  const updateWall = (id: string, patch: Partial<CampusWall>) => {
    onChange({
      ...building,
      walls: (building.walls || []).map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  };

  const updateProp = (id: string, patch: Partial<CampusProp>) => {
    onChange({
      ...building,
      props: (building.props || []).map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  };

  const deleteSelected = (target: Selection) => {
    if (!target) return;
    if (target.kind === 'room') {
      if (mode !== 'admin' || building.rooms.length <= 1) return;
      onChange({
        ...building,
        rooms: building.rooms.filter((r) => r.id !== target.id),
      });
    } else if (target.kind === 'wall') {
      onChange({
        ...building,
        walls: (building.walls || []).filter((w) => w.id !== target.id),
      });
    } else if (target.kind === 'prop') {
      onChange({
        ...building,
        props: (building.props || []).filter((p) => p.id !== target.id),
      });
    }
    setSelection(null);
  };

  // Pointer Handlers on SVG Grid
  const handleGridPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToGrid(e.clientX, e.clientY);

    if (tool === 'room' && mode === 'admin') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragOp({ kind: 'draw_room', startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
      return;
    }

    if (tool === 'wall') {
      if (!canEditTarget(undefined, pt.x, pt.y)) return;
      const clamped = clampToEditBounds(pt.x, pt.y);
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragOp({ kind: 'draw_wall', startX: clamped.x, startY: clamped.y, curX: clamped.x, curY: clamped.y });
      return;
    }

    if (tool === 'prop') {
      const rot = placeRotation;
      const w = rot === 90 || rot === 270 ? selectedCatalogItem.defaultH : selectedCatalogItem.defaultW;
      const h = rot === 90 || rot === 270 ? selectedCatalogItem.defaultW : selectedCatalogItem.defaultH;
      const rawX = snap(pt.x - w / 2);
      const rawY = snap(pt.y - h / 2);
      if (mode === 'coedit' && !canEditTarget(undefined, pt.x, pt.y)) return;
      const pos = clampToEditBounds(rawX, rawY, w, h);
      const parentRoom = lockedRoom || findContainingRoom(pos.x + w / 2, pos.y + h / 2);
      const created: CampusProp = {
        id: `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        floor: effectiveFloor,
        roomId: parentRoom?.id,
        category: selectedCatalogItem.category,
        type: selectedCatalogItem.type,
        label: selectedCatalogItem.label,
        x: pos.x,
        y: pos.y,
        w,
        h,
        rotation: rot,
        solid: selectedCatalogItem.solid,
        colorHex: selectedCatalogItem.colorHex,
      };
      onChange({
        ...building,
        props: [...(building.props || []), created],
      });
      setSelection({ kind: 'prop', id: created.id });
      return;
    }

    if (tool === 'select') {
      setSelection(null);
    }
  };

  const handleGridPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToGrid(e.clientX, e.clientY);
    setHoverGrid(pt);
    if (!dragOp) return;

    if (dragOp.kind === 'draw_room') {
      setDragOp({ ...dragOp, curX: pt.x, curY: pt.y });
    } else if (dragOp.kind === 'draw_wall') {
      const clamped = clampToEditBounds(pt.x, pt.y);
      setDragOp({ ...dragOp, curX: clamped.x, curY: clamped.y });
    } else if (dragOp.kind === 'move_room' && mode === 'admin') {
      const rm = floorRooms.find((r) => r.id === dragOp.id);
      if (!rm) return;
      const nx = Math.max(0, Math.min(GRID_W - rm.w, snap(pt.x - dragOp.offsetX)));
      const ny = Math.max(0, Math.min(GRID_H - rm.h, snap(pt.y - dragOp.offsetY)));
      updateRoom(rm.id, {
        x: nx,
        y: ny,
        doorX: Math.max(0, Math.min(GRID_W, nx + dragOp.origDoorDx)),
        doorY: Math.max(0, Math.min(GRID_H, ny + dragOp.origDoorDy)),
      });
    } else if (dragOp.kind === 'resize_room' && mode === 'admin') {
      const rm = floorRooms.find((r) => r.id === dragOp.id);
      if (!rm) return;
      const nw = Math.max(2, Math.min(GRID_W - rm.x, snap(pt.x - rm.x)));
      const nh = Math.max(2, Math.min(GRID_H - rm.y, snap(pt.y - rm.y)));
      updateRoom(rm.id, {
        w: nw,
        h: nh,
        doorX: Math.max(rm.x, Math.min(rm.x + nw, rm.doorX)),
        doorY: Math.max(rm.y, Math.min(rm.y + nh, rm.doorY)),
      });
    } else if (dragOp.kind === 'move_door' && mode === 'admin') {
      const rm = floorRooms.find((r) => r.id === dragOp.id);
      if (!rm) return;
      updateRoom(rm.id, {
        doorX: Math.max(rm.x, Math.min(rm.x + rm.w, pt.x)),
        doorY: Math.max(rm.y, Math.min(rm.y + rm.h, pt.y)),
      });
    } else if (dragOp.kind === 'move_prop') {
      const prop = floorProps.find((p) => p.id === dragOp.id);
      if (!prop) return;
      const pos = clampToEditBounds(snap(pt.x - dragOp.offsetX), snap(pt.y - dragOp.offsetY), prop.w, prop.h);
      const parentRoom = lockedRoom || findContainingRoom(pos.x + prop.w / 2, pos.y + prop.h / 2);
      updateProp(prop.id, { x: pos.x, y: pos.y, roomId: parentRoom?.id });
    } else if (dragOp.kind === 'move_wall') {
      const dx = snap(pt.x - dragOp.startX);
      const dy = snap(pt.y - dragOp.startY);
      const p1 = clampToEditBounds(dragOp.origX1 + dx, dragOp.origY1 + dy);
      const p2 = clampToEditBounds(dragOp.origX2 + dx, dragOp.origY2 + dy);
      updateWall(dragOp.id, { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
  };

  const handleGridPointerUp = () => {
    if (!dragOp) return;
    if (dragOp.kind === 'draw_room') {
      const x = Math.min(dragOp.startX, dragOp.curX);
      const y = Math.min(dragOp.startY, dragOp.curY);
      const w = Math.abs(dragOp.curX - dragOp.startX);
      const h = Math.abs(dragOp.curY - dragOp.startY);
      if (w >= 2 && h >= 2) {
        const newRoom: CampusRoom = {
          id: `rm_${Date.now().toString(36)}`,
          floor: effectiveFloor,
          name: `New Room (${effectiveFloor})`,
          category: 'classroom',
          x,
          y,
          w,
          h,
          capacity: Math.max(8, Math.round(w * h * 0.6)),
          gradeRange: 'All K–12',
          colorHex: '#DBEAFE',
          doorX: snap(x + w / 2),
          doorY: y + h,
        };
        onChange({ ...building, rooms: [...building.rooms, newRoom] });
        setSelection({ kind: 'room', id: newRoom.id });
        setTool('select');
      }
    } else if (dragOp.kind === 'draw_wall') {
      const len = Math.hypot(dragOp.curX - dragOp.startX, dragOp.curY - dragOp.startY);
      if (len >= 0.5) {
        const midX = (dragOp.startX + dragOp.curX) / 2;
        const midY = (dragOp.startY + dragOp.curY) / 2;
        const parentRoom = lockedRoom || findContainingRoom(midX, midY);
        const newWall: CampusWall = {
          id: `w_${Date.now().toString(36)}`,
          floor: effectiveFloor,
          roomId: parentRoom?.id,
          x1: dragOp.startX,
          y1: dragOp.startY,
          x2: dragOp.curX,
          y2: dragOp.curY,
          thickness: 0.45,
          style: wallStyle,
          hasDoor: wallHasDoor,
        };
        onChange({ ...building, walls: [...(building.walls || []), newWall] });
        setSelection({ kind: 'wall', id: newWall.id });
      }
    }
    setDragOp(null);
  };

  const selectedRoom = selection?.kind === 'room' ? floorRooms.find((r) => r.id === selection.id) : undefined;
  const selectedWall = selection?.kind === 'wall' ? floorWalls.find((w) => w.id === selection.id) : undefined;
  const selectedProp = selection?.kind === 'prop' ? floorProps.find((p) => p.id === selection.id) : undefined;

  const paletteItems = FLOOR_PLAN_PROP_CATALOG.filter((item) => item.category === propCategory);

  return (
    <div className="space-y-3">
      {/* FLOOR MANAGER BAR (Admin) or LOCKED ROOM CONTEXT (Student Co-Edit) */}
      {mode === 'admin' ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <Layers className="h-4 w-4 text-amber-600 shrink-0" />
              {floors.map((fl, idx) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => {
                    onFloorChange(fl.id);
                    setSelection(null);
                  }}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    effectiveFloor === fl.id
                      ? 'bg-[#0F2547] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <span className="font-mono">{fl.id}</span>
                  <span className="opacity-80">· {fl.label}</span>
                  {idx > 0 && effectiveFloor === fl.id && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveFloorOrder(fl.id, -1);
                      }}
                      className="ml-1 rounded p-0.5 hover:bg-white/20"
                      title="Move floor earlier"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </span>
                  )}
                  {idx < floors.length - 1 && effectiveFloor === fl.id && (
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveFloorOrder(fl.id, 1);
                      }}
                      className="rounded p-0.5 hover:bg-white/20"
                      title="Move floor higher"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAddingFloor((v) => !v);
                  setFloorError(null);
                }}
                className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Floor
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void onSave()}
                className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5 text-amber-400" />
                {saving ? 'Publishing...' : 'Publish Floor Plan'}
              </button>
            </div>
          </div>

          {/* Inline Floor Settings */}
          {currentFloorObj && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-500">Floor Settings:</span>
                <input
                  value={currentFloorObj.label}
                  onChange={(e) =>
                    updateFloors(
                      floors.map((f) => (f.id === currentFloorObj.id ? { ...f, label: e.target.value } : f)),
                    )
                  }
                  className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs font-semibold w-44"
                  placeholder="Floor Name"
                />
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(currentFloorObj.outdoor)}
                    onChange={(e) =>
                      updateFloors(
                        floors.map((f) =>
                          f.id === currentFloorObj.id ? { ...f, outdoor: e.target.checked } : f,
                        ),
                      )
                    }
                  />
                  <span>Open-Air / Courtyard</span>
                </label>
                <label className="flex items-center gap-1">
                  <span className="text-slate-500">Surface</span>
                  <input
                    type="color"
                    value={currentFloorObj.floorColor || '#F5EAE0'}
                    onChange={(e) =>
                      updateFloors(
                        floors.map((f) =>
                          f.id === currentFloorObj.id ? { ...f, floorColor: e.target.value } : f,
                        ),
                      )
                    }
                    className="h-6 w-8 rounded cursor-pointer"
                  />
                </label>
              </div>
              {floors.length > 1 && (
                <div>
                  {confirmDeleteFloor === currentFloorObj.id ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-red-600 font-semibold">Delete {currentFloorObj.id}?</span>
                      <button
                        type="button"
                        onClick={() => deleteFloor(currentFloorObj.id)}
                        className="rounded bg-red-600 px-2 py-1 text-white font-semibold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteFloor(null)}
                        className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteFloor(currentFloorObj.id)}
                      className="flex items-center gap-1 rounded px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 font-semibold"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Floor
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {addingFloor && (
            <form
              onSubmit={handleAddFloor}
              className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs"
            >
              <input
                value={newFloorId}
                onChange={(e) => setNewFloorId(e.target.value)}
                placeholder="Code (e.g. 4F, B1)"
                className="rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 font-mono uppercase w-32"
              />
              <input
                value={newFloorLabel}
                onChange={(e) => setNewFloorLabel(e.target.value)}
                placeholder="Floor Label (e.g. 4th Floor STEM Wing)"
                className="flex-1 min-w-[180px] rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
              />
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newFloorOutdoor}
                  onChange={(e) => setNewFloorOutdoor(e.target.checked)}
                />
                <span>Open-Air</span>
              </label>
              <button
                type="submit"
                className="flex items-center gap-1 rounded bg-amber-600 px-3 py-1.5 font-bold text-white"
              >
                <Check className="h-3.5 w-3.5" />
                Create Floor
              </button>
              {floorError && <span className="text-red-600 font-medium">{floorError}</span>}
            </form>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-2.5">
          <div className="text-xs">
            <p className="font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4" />
              Co-Editing Approved Room: {lockedRoom?.name || 'Room'} ({effectiveFloor})
            </p>
            <p className="text-emerald-700 dark:text-emerald-300/80">
              Drag walls, partitions, fire safety stations, and lab equipment inside the highlighted boundary.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void onSave()}
            className="flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-600 disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Room Layout'}
          </button>
        </div>
      )}

      {/* DRAFTING TOOLBOX & EQUIPMENT PALETTE */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {(
              [
                ['select', 'Select / Drag', MousePointer, true],
                ['room', 'Draw Room', Square, mode === 'admin'],
                ['wall', 'Draw Wall', BrickWall, true],
                ['prop', 'Place Item', Flame, true],
                ['erase', 'Eraser', Eraser, true],
              ] as const
            )
              .filter(([, , , visible]) => visible)
              .map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTool(id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    tool === id
                      ? 'bg-[#0F2547] text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setSnapStep((s) => (s === 0.5 ? 1 : 0.5))}
              className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-mono tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Toggle grid snapping precision"
            >
              <Grid3X3 className="h-3.5 w-3.5 text-slate-500" />
              Snap {snapStep}u
            </button>
            <button
              type="button"
              onClick={() => setPlaceRotation((r) => (((r + 90) % 360) as 0 | 90 | 180 | 270))}
              className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-mono tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Rotate placed item"
            >
              <RotateCw className="h-3.5 w-3.5 text-slate-500" />
              {placeRotation}°
            </button>
          </div>
        </div>

        {/* Wall Options when Draw Wall is active */}
        {tool === 'wall' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-semibold text-slate-500">Wall Style:</span>
            <div className="flex flex-wrap items-center gap-1">
              {WALL_STYLES.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => setWallStyle(ws.id)}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-semibold border transition-colors ${
                    wallStyle === ws.id
                      ? 'border-[#0F2547] bg-[#0F2547] text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: ws.stroke }} />
                  {ws.label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 font-medium cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={wallHasDoor}
                onChange={(e) => setWallHasDoor(e.target.checked)}
              />
              <span>Include Walkthrough Gap / Door</span>
            </label>
          </div>
        )}

        {/* Categorized Fire Safety & Laboratory Equipment Palette */}
        {tool === 'prop' && (
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1">
              {PROP_TABS.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setPropCategory(cat.id);
                    const first = FLOOR_PLAN_PROP_CATALOG.find((i) => i.category === cat.id);
                    if (first) setSelectedCatalogItem(first);
                  }}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    propCategory === cat.id
                      ? cat.id === 'fire_safety'
                        ? 'bg-red-600 text-white'
                        : cat.id === 'laboratory'
                          ? 'bg-cyan-700 text-white'
                          : 'bg-[#0F2547] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {cat.id === 'fire_safety' && <Flame className="h-3 w-3" />}
                  {cat.id === 'laboratory' && <FlaskConical className="h-3 w-3" />}
                  {cat.label}
                </button>
              ))}
              <span className="ml-auto text-[11px] text-slate-500">
                Click anywhere on the grid to stamp selected equipment
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5">
              {paletteItems.map((item) => {
                const active = selectedCatalogItem.type === item.type;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => setSelectedCatalogItem(item)}
                    className={`text-left rounded-lg border p-2 text-xs transition-all ${
                      active
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 ring-1 ring-amber-500'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded-sm shrink-0 border border-black/15"
                        style={{ backgroundColor: item.colorHex }}
                      />
                      <span className="font-bold truncate">{item.shortLabel}</span>
                    </div>
                    <p className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-500">
                      {item.defaultW}×{item.defaultH} · {item.solid ? 'Solid' : 'Pass'}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* MAIN DRAFTING GRID CANVAS + INSPECTOR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-2 overflow-hidden">
          <div className="flex items-center justify-between px-2 pb-1.5 text-[11px] text-slate-300 font-mono tabular-nums">
            <span>
              FLOOR {effectiveFloor} · {floorRooms.length} ROOMS · {floorWalls.length} WALLS · {floorProps.length} ITEMS
            </span>
            <span>
              {hoverGrid ? `CURSOR X:${hoverGrid.x.toFixed(1)} Y:${hoverGrid.y.toFixed(1)}` : '32×20 ARCHITECTURAL GRID'}
            </span>
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${GRID_W} ${GRID_H}`}
            onPointerDown={handleGridPointerDown}
            onPointerMove={handleGridPointerMove}
            onPointerUp={handleGridPointerUp}
            onPointerLeave={() => {
              setHoverGrid(null);
              if (dragOp) handleGridPointerUp();
            }}
            className="w-full aspect-[32/20] rounded-lg select-none touch-none cursor-crosshair bg-slate-100 dark:bg-slate-900"
          >
            {/* Floor Surface */}
            <rect
              x={0}
              y={0}
              width={GRID_W}
              height={GRID_H}
              fill={currentFloorObj?.floorColor || '#F5EAE0'}
              fillOpacity={0.65}
            />

            {/* Grid Lines */}
            {Array.from({ length: GRID_W + 1 }, (_, i) => (
              <line
                key={`gx_${i}`}
                x1={i}
                y1={0}
                x2={i}
                y2={GRID_H}
                stroke={i % 4 === 0 ? 'rgba(15,23,42,0.22)' : 'rgba(15,23,42,0.08)'}
                strokeWidth={i % 4 === 0 ? 0.05 : 0.025}
              />
            ))}
            {Array.from({ length: GRID_H + 1 }, (_, j) => (
              <line
                key={`gy_${j}`}
                x1={0}
                y1={j}
                x2={GRID_W}
                y2={j}
                stroke={j % 4 === 0 ? 'rgba(15,23,42,0.22)' : 'rgba(15,23,42,0.08)'}
                strokeWidth={j % 4 === 0 ? 0.05 : 0.025}
              />
            ))}

            {/* Rooms Layer */}
            {floorRooms.map((rm) => {
              const isSelected = selection?.kind === 'room' && selection.id === rm.id;
              const isLockedTarget = mode === 'coedit' && lockedRoom?.id === rm.id;
              return (
                <g key={rm.id}>
                  <rect
                    x={rm.x}
                    y={rm.y}
                    width={rm.w}
                    height={rm.h}
                    rx={0.2}
                    fill={rm.colorHex || '#DBEAFE'}
                    fillOpacity={mode === 'coedit' && !isLockedTarget ? 0.35 : 0.88}
                    stroke={isSelected ? '#D97706' : isLockedTarget ? '#16A34A' : '#0F172A'}
                    strokeWidth={isSelected || isLockedTarget ? 0.16 : 0.09}
                    onPointerDown={(e) => {
                      if (tool === 'erase' && mode === 'admin') {
                        e.stopPropagation();
                        deleteSelected({ kind: 'room', id: rm.id });
                        return;
                      }
                      if (tool === 'select') {
                        e.stopPropagation();
                        setSelection({ kind: 'room', id: rm.id });
                        if (mode === 'admin') {
                          const pt = clientToGrid(e.clientX, e.clientY);
                          (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                          setDragOp({
                            kind: 'move_room',
                            id: rm.id,
                            offsetX: pt.x - rm.x,
                            offsetY: pt.y - rm.y,
                            origDoorDx: rm.doorX - rm.x,
                            origDoorDy: rm.doorY - rm.y,
                          });
                        }
                      }
                    }}
                  />
                  <text
                    x={rm.x + 0.35}
                    y={rm.y + 0.72}
                    fontSize={0.55}
                    fontWeight={700}
                    fill="#0F172A"
                    pointerEvents="none"
                  >
                    {rm.name.slice(0, Math.max(8, Math.floor(rm.w * 2.2)))}
                  </text>
                  <text
                    x={rm.x + 0.35}
                    y={rm.y + 1.25}
                    fontSize={0.38}
                    fontWeight={600}
                    fill="#475569"
                    pointerEvents="none"
                  >
                    {rm.category} · {rm.w}×{rm.h}
                  </text>

                  {/* Door Marker */}
                  <rect
                    x={rm.doorX - 0.45}
                    y={rm.doorY - 0.22}
                    width={0.9}
                    height={0.44}
                    rx={0.12}
                    fill="#F59E0B"
                    stroke="#78350F"
                    strokeWidth={0.07}
                    onPointerDown={(e) => {
                      if (tool === 'select' && mode === 'admin') {
                        e.stopPropagation();
                        setSelection({ kind: 'room', id: rm.id });
                        (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                        setDragOp({ kind: 'move_door', id: rm.id });
                      }
                    }}
                  />

                  {/* Corner Resize Handle */}
                  {isSelected && mode === 'admin' && (
                    <rect
                      x={rm.x + rm.w - 0.35}
                      y={rm.y + rm.h - 0.35}
                      width={0.55}
                      height={0.55}
                      rx={0.1}
                      fill="#D97706"
                      stroke="#FFFFFF"
                      strokeWidth={0.08}
                      className="cursor-nwse-resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                        setDragOp({ kind: 'resize_room', id: rm.id });
                      }}
                    />
                  )}
                </g>
              );
            })}

            {/* Dim non-editable area when in Student Co-Edit mode */}
            {mode === 'coedit' && lockedRoom && (
              <path
                fill="rgba(15, 23, 42, 0.55)"
                fillRule="evenodd"
                pointerEvents="none"
                d={`M 0 0 H ${GRID_W} V ${GRID_H} H 0 Z M ${lockedRoom.x} ${lockedRoom.y} V ${
                  lockedRoom.y + lockedRoom.h
                } H ${lockedRoom.x + lockedRoom.w} V ${lockedRoom.y} Z`}
              />
            )}

            {/* Custom Walls Layer */}
            {floorWalls.map((w) => {
              const isSel = selection?.kind === 'wall' && selection.id === w.id;
              const styleDef = WALL_STYLES.find((s) => s.id === w.style) || WALL_STYLES[0];
              const editable = canEditTarget(w.roomId, (w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2);
              return (
                <g key={w.id}>
                  <line
                    x1={w.x1}
                    y1={w.y1}
                    x2={w.x2}
                    y2={w.y2}
                    stroke={isSel ? '#F59E0B' : styleDef.stroke}
                    strokeWidth={w.thickness || 0.45}
                    strokeLinecap="round"
                    strokeDasharray={w.hasDoor ? '0.9 0.5' : w.style === 'safety_barrier' ? '0.5 0.3' : undefined}
                    opacity={w.style === 'glass' ? 0.72 : 1}
                    onPointerDown={(e) => {
                      if (!editable) return;
                      if (tool === 'erase') {
                        e.stopPropagation();
                        deleteSelected({ kind: 'wall', id: w.id });
                        return;
                      }
                      if (tool === 'select') {
                        e.stopPropagation();
                        setSelection({ kind: 'wall', id: w.id });
                        const pt = clientToGrid(e.clientX, e.clientY);
                        (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                        setDragOp({
                          kind: 'move_wall',
                          id: w.id,
                          origX1: w.x1,
                          origY1: w.y1,
                          origX2: w.x2,
                          origY2: w.y2,
                          startX: pt.x,
                          startY: pt.y,
                        });
                      }
                    }}
                  />
                  {/* Invisible wider hit target */}
                  <line
                    x1={w.x1}
                    y1={w.y1}
                    x2={w.x2}
                    y2={w.y2}
                    stroke="transparent"
                    strokeWidth={0.9}
                    onPointerDown={(e) => {
                      if (!editable) return;
                      if (tool === 'erase') {
                        e.stopPropagation();
                        deleteSelected({ kind: 'wall', id: w.id });
                      } else if (tool === 'select') {
                        e.stopPropagation();
                        setSelection({ kind: 'wall', id: w.id });
                        const pt = clientToGrid(e.clientX, e.clientY);
                        (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                        setDragOp({
                          kind: 'move_wall',
                          id: w.id,
                          origX1: w.x1,
                          origY1: w.y1,
                          origX2: w.x2,
                          origY2: w.y2,
                          startX: pt.x,
                          startY: pt.y,
                        });
                      }
                    }}
                  />
                </g>
              );
            })}

            {/* Placed Equipment / Props Layer */}
            {floorProps.map((prop) => {
              const isSel = selection?.kind === 'prop' && selection.id === prop.id;
              const editable = canEditTarget(prop.roomId, prop.x + prop.w / 2, prop.y + prop.h / 2);
              const fill =
                prop.colorHex ||
                (prop.category === 'fire_safety'
                  ? '#DC2626'
                  : prop.category === 'laboratory'
                    ? '#0891B2'
                    : '#B45309');
              return (
                <g
                  key={prop.id}
                  onPointerDown={(e) => {
                    if (!editable) return;
                    if (tool === 'erase') {
                      e.stopPropagation();
                      deleteSelected({ kind: 'prop', id: prop.id });
                      return;
                    }
                    if (tool === 'select') {
                      e.stopPropagation();
                      setSelection({ kind: 'prop', id: prop.id });
                      const pt = clientToGrid(e.clientX, e.clientY);
                      (svgRef.current as SVGSVGElement | null)?.setPointerCapture(e.pointerId);
                      setDragOp({
                        kind: 'move_prop',
                        id: prop.id,
                        offsetX: pt.x - prop.x,
                        offsetY: pt.y - prop.y,
                      });
                    }
                  }}
                >
                  <rect
                    x={prop.x}
                    y={prop.y}
                    width={prop.w}
                    height={prop.h}
                    rx={0.18}
                    fill={fill}
                    stroke={isSel ? '#FBBF24' : '#0F172A'}
                    strokeWidth={isSel ? 0.14 : 0.06}
                  />
                  <text
                    x={prop.x + prop.w / 2}
                    y={prop.y + prop.h / 2 + 0.14}
                    fontSize={Math.min(0.42, prop.w * 0.25)}
                    fontWeight={700}
                    fill="#FFFFFF"
                    textAnchor="middle"
                    pointerEvents="none"
                  >
                    {prop.label.slice(0, Math.max(4, Math.floor(prop.w * 3.5)))}
                  </text>
                </g>
              );
            })}

            {/* Live Draw Preview */}
            {dragOp?.kind === 'draw_room' && (
              <rect
                x={Math.min(dragOp.startX, dragOp.curX)}
                y={Math.min(dragOp.startY, dragOp.curY)}
                width={Math.abs(dragOp.curX - dragOp.startX)}
                height={Math.abs(dragOp.curY - dragOp.startY)}
                fill="rgba(245, 158, 11, 0.25)"
                stroke="#F59E0B"
                strokeWidth={0.12}
                strokeDasharray="0.3 0.2"
                pointerEvents="none"
              />
            )}
            {dragOp?.kind === 'draw_wall' && (
              <line
                x1={dragOp.startX}
                y1={dragOp.startY}
                x2={dragOp.curX}
                y2={dragOp.curY}
                stroke="#F59E0B"
                strokeWidth={0.45}
                strokeLinecap="round"
                pointerEvents="none"
              />
            )}
            {tool === 'prop' && hoverGrid && !dragOp && (
              <rect
                x={hoverGrid.x - (placeRotation === 90 || placeRotation === 270 ? selectedCatalogItem.defaultH : selectedCatalogItem.defaultW) / 2}
                y={hoverGrid.y - (placeRotation === 90 || placeRotation === 270 ? selectedCatalogItem.defaultW : selectedCatalogItem.defaultH) / 2}
                width={placeRotation === 90 || placeRotation === 270 ? selectedCatalogItem.defaultH : selectedCatalogItem.defaultW}
                height={placeRotation === 90 || placeRotation === 270 ? selectedCatalogItem.defaultW : selectedCatalogItem.defaultH}
                rx={0.18}
                fill={selectedCatalogItem.colorHex}
                fillOpacity={0.45}
                stroke="#F59E0B"
                strokeWidth={0.1}
                strokeDasharray="0.25 0.2"
                pointerEvents="none"
              />
            )}
          </svg>
        </div>

        {/* INSPECTOR PANEL */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
            <h3 className="text-sm font-bold">Element Inspector</h3>
            {selection && (
              <button
                type="button"
                onClick={() => deleteSelected(selection)}
                disabled={selection.kind === 'room' && (mode !== 'admin' || building.rooms.length <= 1)}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>

          {!selectedRoom && !selectedWall && !selectedProp && (
            <div className="py-6 text-center space-y-2 text-xs text-slate-500">
              <AlertTriangle className="h-6 w-6 mx-auto text-amber-500 opacity-80" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">No element selected</p>
              <p>
                Use <strong>Select / Drag</strong> to inspect or move rooms, walls, fire safety equipment, and lab
                benches, or pick a drawing tool above.
              </p>
            </div>
          )}

          {selectedRoom && (
            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-slate-500">Selected Room · {selectedRoom.floor}</p>
              <label className="block font-semibold">
                Room Name
                <input
                  disabled={mode !== 'admin'}
                  value={selectedRoom.name}
                  onChange={(e) => updateRoom(selectedRoom.id, { name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block font-semibold">
                  Category
                  <select
                    disabled={mode !== 'admin'}
                    value={selectedRoom.category}
                    onChange={(e) => updateRoom(selectedRoom.id, { category: e.target.value as RoomCategory })}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                  >
                    {ROOM_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block font-semibold">
                  Capacity
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    min={1}
                    max={200}
                    value={selectedRoom.capacity}
                    onChange={(e) => updateRoom(selectedRoom.id, { capacity: Number(e.target.value) || 20 })}
                    className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5 font-mono tabular-nums"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums">
                <label className="block">
                  X
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    step={0.5}
                    value={selectedRoom.x}
                    onChange={(e) => updateRoom(selectedRoom.id, { x: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  Y
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    step={0.5}
                    value={selectedRoom.y}
                    onChange={(e) => updateRoom(selectedRoom.id, { y: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  W
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    min={2}
                    step={0.5}
                    value={selectedRoom.w}
                    onChange={(e) => updateRoom(selectedRoom.id, { w: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  H
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    min={2}
                    step={0.5}
                    value={selectedRoom.h}
                    onChange={(e) => updateRoom(selectedRoom.id, { h: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2 items-end">
                <label className="block font-mono tabular-nums">
                  Door X
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    step={0.5}
                    value={selectedRoom.doorX}
                    onChange={(e) => updateRoom(selectedRoom.id, { doorX: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block font-mono tabular-nums">
                  Door Y
                  <input
                    disabled={mode !== 'admin'}
                    type="number"
                    step={0.5}
                    value={selectedRoom.doorY}
                    onChange={(e) => updateRoom(selectedRoom.id, { doorY: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block font-semibold">
                  Tint
                  <input
                    disabled={mode !== 'admin'}
                    type="color"
                    value={selectedRoom.colorHex}
                    onChange={(e) => updateRoom(selectedRoom.id, { colorHex: e.target.value })}
                    className="mt-1 h-8 w-full rounded cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}

          {selectedWall && (
            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-slate-500">Selected Wall / Partition</p>
              <label className="block font-semibold">
                Material Style
                <select
                  value={selectedWall.style}
                  onChange={(e) => updateWall(selectedWall.id, { style: e.target.value as WallStyle })}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                >
                  {WALL_STYLES.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(selectedWall.hasDoor)}
                  onChange={(e) => updateWall(selectedWall.id, { hasDoor: e.target.checked })}
                />
                <span>Walkthrough Opening / Doorway</span>
              </label>
              <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums">
                <label className="block">
                  X1
                  <input
                    type="number"
                    step={0.5}
                    value={selectedWall.x1}
                    onChange={(e) => updateWall(selectedWall.id, { x1: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  Y1
                  <input
                    type="number"
                    step={0.5}
                    value={selectedWall.y1}
                    onChange={(e) => updateWall(selectedWall.id, { y1: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  X2
                  <input
                    type="number"
                    step={0.5}
                    value={selectedWall.x2}
                    onChange={(e) => updateWall(selectedWall.id, { x2: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  Y2
                  <input
                    type="number"
                    step={0.5}
                    value={selectedWall.y2}
                    onChange={(e) => updateWall(selectedWall.id, { y2: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
              </div>
            </div>
          )}

          {selectedProp && (
            <div className="space-y-2.5 text-xs">
              <p className="font-semibold text-slate-500">
                Selected Equipment · {selectedProp.category.replace('_', ' ')}
              </p>
              <label className="block font-semibold">
                Label
                <input
                  value={selectedProp.label}
                  onChange={(e) => updateProp(selectedProp.id, { label: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                />
              </label>
              <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums">
                <label className="block">
                  X
                  <input
                    type="number"
                    step={0.5}
                    value={selectedProp.x}
                    onChange={(e) => updateProp(selectedProp.id, { x: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  Y
                  <input
                    type="number"
                    step={0.5}
                    value={selectedProp.y}
                    onChange={(e) => updateProp(selectedProp.id, { y: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  W
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    value={selectedProp.w}
                    onChange={(e) => updateProp(selectedProp.id, { w: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
                <label className="block">
                  H
                  <input
                    type="number"
                    step={0.5}
                    min={0.5}
                    value={selectedProp.h}
                    onChange={(e) => updateProp(selectedProp.id, { h: Number(e.target.value) })}
                    className="mt-1 w-full rounded border border-slate-300 dark:border-slate-700 bg-transparent px-1.5 py-1"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={selectedProp.solid}
                    onChange={(e) => updateProp(selectedProp.id, { solid: e.target.checked })}
                  />
                  <span>Solid Collision</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    updateProp(selectedProp.id, {
                      rotation: (((selectedProp.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                      w: selectedProp.h,
                      h: selectedProp.w,
                    })
                  }
                  className="flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCw className="h-3 w-3" />
                  Rotate ({selectedProp.rotation}°)
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
