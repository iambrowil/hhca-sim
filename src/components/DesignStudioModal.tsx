import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Compass,
  Flame,
  FlaskConical,
  KeyRound,
  Lightbulb,
  MapPin,
  PencilRuler,
  Send,
  ThumbsUp,
} from 'lucide-react';
import { playCampusSfx } from '../lib/soundEngine';
import {
  getBuildingFloors,
  type BuildingConfig,
  type CampusProp,
  type CampusWall,
  type DesignAccessRequest,
  type DesignSuggestion,
  type DesignSuggestionCategory,
  type FloorId,
  type UserAccount,
} from '../types/campus';
import { FloorPlanArchitect } from './FloorPlanArchitect';

interface DesignStudioModalProps {
  token: string;
  user: UserAccount;
  building: BuildingConfig;
  activeFloor: FloorId;
  requests: DesignAccessRequest[];
  suggestions: DesignSuggestion[];
  onBuildingUpdated: (b: BuildingConfig) => void;
  onRequestsChange: (reqs: DesignAccessRequest[]) => void;
  onSuggestionsChange: (sugs: DesignSuggestion[]) => void;
  onToast?: (msg: string) => void;
}

const SUGGESTION_CATEGORIES: DesignSuggestionCategory[] = [
  'Fire Safety',
  'Laboratory',
  'Accessibility',
  'Classroom Layout',
  'General',
];

export const DesignStudioModal: React.FC<DesignStudioModalProps> = ({
  token,
  user,
  building,
  activeFloor,
  requests,
  suggestions,
  onBuildingUpdated,
  onRequestsChange,
  onSuggestionsChange,
  onToast,
}) => {
  const floors = useMemo(() => getBuildingFloors(building), [building]);
  const [tab, setTab] = useState<'blueprints' | 'suggest' | 'requests'>('blueprints');
  const [viewFloor, setViewFloor] = useState<FloorId>(activeFloor);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');

  // Co-edit visual mode state
  const [coEditRoomId, setCoEditRoomId] = useState<string | null>(null);
  const [coEditDraft, setCoEditDraft] = useState<BuildingConfig>(building);
  const [savingCoEdit, setSavingCoEdit] = useState(false);

  // Request Access form
  const [reqRoomIds, setReqRoomIds] = useState<string[]>([]);
  const [reqReason, setReqReason] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);

  // Suggestion form
  const [sugFloor, setSugFloor] = useState<FloorId>(activeFloor);
  const [sugRoomId, setSugRoomId] = useState<string>('');
  const [sugCategory, setSugCategory] = useState<DesignSuggestionCategory>('Fire Safety');
  const [sugTitle, setSugTitle] = useState('');
  const [sugDesc, setSugDesc] = useState('');
  const [sugPin, setSugPin] = useState<{ x: number; y: number } | null>(null);
  const [sugFilter, setSugFilter] = useState<'ALL' | DesignSuggestionCategory>('ALL');
  const [submittingSug, setSubmittingSug] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);

  const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const approvedRoomSet = useMemo(() => {
    const set = new Set<string>();
    if (user.role === 'admin') {
      for (const r of building.rooms) set.add(r.id);
      return set;
    }
    for (const r of requests) {
      if (r.studentId === user.id && r.status === 'approved') {
        for (const rid of r.approvedRoomIds) set.add(rid);
      }
    }
    return set;
  }, [requests, user.id, user.role, building.rooms]);

  const floorRooms = useMemo(
    () => building.rooms.filter((r) => r.floor === viewFloor),
    [building.rooms, viewFloor],
  );
  const floorWalls = useMemo(
    () => (building.walls || []).filter((w) => w.floor === viewFloor),
    [building.walls, viewFloor],
  );
  const floorProps = useMemo(
    () => (building.props || []).filter((p) => p.floor === viewFloor),
    [building.props, viewFloor],
  );

  const selectedRoom = building.rooms.find((r) => r.id === selectedRoomId) || floorRooms[0] || null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    onToast?.(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const startCoEdit = (roomId: string) => {
    setCoEditDraft(building);
    setCoEditRoomId(roomId);
    playCampusSfx('ui_open');
  };

  const saveCoEdit = async () => {
    if (!coEditRoomId) return;
    const room = building.rooms.find((r) => r.id === coEditRoomId);
    if (!room) return;
    setSavingCoEdit(true);
    try {
      const inRoom = (x: number, y: number) =>
        x >= room.x && x <= room.x + room.w && y >= room.y && y <= room.y + room.h;
      const roomWalls: CampusWall[] = (coEditDraft.walls || []).filter(
        (w) =>
          w.floor === room.floor &&
          (w.roomId === room.id || (inRoom(w.x1, w.y1) && inRoom(w.x2, w.y2))),
      );
      const roomProps: CampusProp[] = (coEditDraft.props || []).filter(
        (p) =>
          p.floor === room.floor &&
          (p.roomId === room.id || inRoom(p.x + p.w / 2, p.y + p.h / 2)),
      );

      const res = await fetch(`/api/designs/coedit/${encodeURIComponent(coEditRoomId)}`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ walls: roomWalls, props: roomProps }),
      });
      if (res.ok) {
        const data = await res.json();
        onBuildingUpdated(data.building);
        playCampusSfx('success');
        flashNotice(`Published live layout updates for ${room.name}!`);
        setCoEditRoomId(null);
      } else {
        const err = await res.json().catch(() => ({}));
        flashNotice(err.error || 'Could not save room layout.');
      }
    } finally {
      setSavingCoEdit(false);
    }
  };

  const submitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetIds = reqRoomIds.length > 0 ? reqRoomIds : selectedRoom ? [selectedRoom.id] : [];
    if (targetIds.length === 0 || !reqReason.trim()) return;
    setSubmittingReq(true);
    try {
      const res = await fetch('/api/designs/requests', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ roomIds: targetIds, reason: reqReason }),
      });
      if (res.ok) {
        const data = await res.json();
        onRequestsChange([data.request, ...requests]);
        setReqReason('');
        setReqRoomIds([]);
        playCampusSfx('success');
        flashNotice('Room design access request sent to Admin!');
        setTab('requests');
      }
    } finally {
      setSubmittingReq(false);
    }
  };

  const submitSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sugTitle.trim() || !sugDesc.trim()) return;
    setSubmittingSug(true);
    try {
      const res = await fetch('/api/designs/suggestions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          floorId: sugFloor,
          roomId: sugRoomId || undefined,
          category: sugCategory,
          title: sugTitle,
          description: sugDesc,
          pinX: sugPin?.x,
          pinY: sugPin?.y,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        onSuggestionsChange(data.suggestions);
        setSugTitle('');
        setSugDesc('');
        setSugPin(null);
        playCampusSfx('wall_pin');
        flashNotice('Improvement suggestion posted for campus review!');
      }
    } finally {
      setSubmittingSug(false);
    }
  };

  const toggleUpvote = async (id: string) => {
    const res = await fetch(`/api/designs/suggestions/${encodeURIComponent(id)}/upvote`, {
      method: 'POST',
      headers: authHeaders,
    });
    if (res.ok) {
      const data = await res.json();
      onSuggestionsChange(data.suggestions);
      playCampusSfx('ui_click');
    }
  };

  if (coEditRoomId) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setCoEditRoomId(null)}
          className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Campus Blueprints
        </button>

        <FloorPlanArchitect
          mode="coedit"
          building={coEditDraft}
          activeFloor={viewFloor}
          onFloorChange={setViewFloor}
          onChange={setCoEditDraft}
          onSave={saveCoEdit}
          saving={savingCoEdit}
          lockedRoomId={coEditRoomId}
        />
      </div>
    );
  }

  const filteredSuggestions = suggestions.filter(
    (s) => sugFilter === 'ALL' || s.category === sugFilter,
  );

  const myRequests = requests.filter((r) => r.studentId === user.id);

  return (
    <div className="space-y-4">
      {notice && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => setTab('blueprints')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap ${
            tab === 'blueprints' ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <PencilRuler className="h-3.5 w-3.5" />
          Blueprints & Co-Edit
        </button>
        <button
          type="button"
          onClick={() => setTab('suggest')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap ${
            tab === 'suggest' ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Lightbulb className="h-3.5 w-3.5" />
          Suggest Improvements ({suggestions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('requests')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap ${
            tab === 'requests' ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5" />
          My Access ({approvedRoomSet.size} Rooms)
        </button>
      </div>

      {/* TAB 1: BLUEPRINTS & REQUEST ACCESS / CO-EDIT */}
      {tab === 'blueprints' && (
        <div className="space-y-4">
          {/* Floor Selector */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Compass className="h-4 w-4 text-amber-600 shrink-0" />
            {floors.map((fl) => (
              <button
                key={fl.id}
                type="button"
                onClick={() => {
                  setViewFloor(fl.id);
                  setSelectedRoomId('');
                }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  viewFloor === fl.id
                    ? 'bg-[#0F2547] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {fl.id} · {fl.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Blueprint Preview SVG */}
            <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-300 px-1">
                <span>BLUEPRINT · FLOOR {viewFloor}</span>
                <span>{floorRooms.length} ROOMS · {floorProps.length} FIXTURES</span>
              </div>
              <svg viewBox="0 0 32 20" className="w-full aspect-[32/20] rounded-lg bg-slate-100 dark:bg-slate-900">
                {Array.from({ length: 33 }, (_, i) => (
                  <line key={`gx_${i}`} x1={i} y1={0} x2={i} y2={20} stroke="rgba(15,23,42,0.08)" strokeWidth={0.03} />
                ))}
                {Array.from({ length: 21 }, (_, j) => (
                  <line key={`gy_${j}`} x1={0} y1={j} x2={32} y2={j} stroke="rgba(15,23,42,0.08)" strokeWidth={0.03} />
                ))}

                {floorRooms.map((rm) => {
                  const isSel = selectedRoom?.id === rm.id;
                  const canEdit = approvedRoomSet.has(rm.id);
                  return (
                    <g
                      key={rm.id}
                      className="cursor-pointer"
                      onClick={() => {
                        setSelectedRoomId(rm.id);
                        playCampusSfx('ui_click');
                      }}
                    >
                      <rect
                        x={rm.x}
                        y={rm.y}
                        width={rm.w}
                        height={rm.h}
                        rx={0.2}
                        fill={rm.colorHex || '#DBEAFE'}
                        stroke={isSel ? '#D97706' : canEdit ? '#16A34A' : '#0F172A'}
                        strokeWidth={isSel || canEdit ? 0.16 : 0.08}
                      />
                      <text x={rm.x + 0.35} y={rm.y + 0.72} fontSize={0.5} fontWeight={700} fill="#0F172A">
                        {rm.name.slice(0, Math.max(8, Math.floor(rm.w * 2)))}
                      </text>
                      {canEdit && (
                        <text x={rm.x + 0.35} y={rm.y + 1.25} fontSize={0.36} fontWeight={700} fill="#15803D">
                          CO-EDIT UNLOCKED
                        </text>
                      )}
                      <circle cx={rm.doorX} cy={rm.doorY} r={0.28} fill="#F59E0B" />
                    </g>
                  );
                })}

                {floorWalls.map((w) => (
                  <line
                    key={w.id}
                    x1={w.x1}
                    y1={w.y1}
                    x2={w.x2}
                    y2={w.y2}
                    stroke={w.style === 'safety_barrier' ? '#DC2626' : w.style === 'glass' ? '#0284C7' : '#1E293B'}
                    strokeWidth={w.thickness || 0.4}
                    strokeDasharray={w.hasDoor ? '0.8 0.5' : undefined}
                    strokeLinecap="round"
                  />
                ))}

                {floorProps.map((p) => (
                  <rect
                    key={p.id}
                    x={p.x}
                    y={p.y}
                    width={p.w}
                    height={p.h}
                    rx={0.14}
                    fill={
                      p.colorHex ||
                      (p.category === 'fire_safety'
                        ? '#DC2626'
                        : p.category === 'laboratory'
                          ? '#0891B2'
                          : '#B45309')
                    }
                    stroke="#0F172A"
                    strokeWidth={0.05}
                  />
                ))}
              </svg>
              <div className="flex flex-wrap items-center gap-4 px-1 text-[11px] text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Flame className="h-3 w-3 text-red-400" />
                  Fire Safety ({floorProps.filter((p) => p.category === 'fire_safety').length})
                </span>
                <span className="flex items-center gap-1.5">
                  <FlaskConical className="h-3 w-3 text-cyan-400" />
                  Laboratory Gear ({floorProps.filter((p) => p.category === 'laboratory').length})
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  Green Border = Approved Co-Edit
                </span>
              </div>
            </div>

            {/* Room Details + Co-Edit Launch OR Request Design Access */}
            <div className="lg:col-span-5 space-y-3">
              {selectedRoom && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500">
                        {selectedRoom.floor} · {selectedRoom.category} · Cap {selectedRoom.capacity}
                      </p>
                      <h3 className="text-sm font-bold">{selectedRoom.name}</h3>
                    </div>
                    {approvedRoomSet.has(selectedRoom.id) && (
                      <button
                        type="button"
                        onClick={() => startCoEdit(selectedRoom.id)}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 shrink-0"
                      >
                        <PencilRuler className="h-3.5 w-3.5" />
                        Co-Edit Room
                      </button>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    Installed Fixtures:{' '}
                    {floorProps
                      .filter(
                        (p) =>
                          p.roomId === selectedRoom.id ||
                          (p.x >= selectedRoom.x &&
                            p.x <= selectedRoom.x + selectedRoom.w &&
                            p.y >= selectedRoom.y &&
                            p.y <= selectedRoom.y + selectedRoom.h),
                      )
                      .map((p) => p.label)
                      .join(' · ') || 'Standard room furnishings'}
                  </div>
                </div>
              )}

              {/* Request Design Access Form */}
              <form
                onSubmit={submitAccessRequest}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-amber-600" />
                  Request Room Design Access
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pick the room(s) you want to co-design. Once approved by Admin, you can place walls, fire safety
                  stations, and lab setups inside them.
                </p>

                <div className="max-h-36 overflow-y-auto space-y-1 rounded-lg border border-slate-200 dark:border-slate-800 p-2">
                  {floorRooms.map((rm) => {
                    const checked = reqRoomIds.includes(rm.id);
                    const already = approvedRoomSet.has(rm.id);
                    return (
                      <label
                        key={rm.id}
                        className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            disabled={already}
                            checked={checked || already}
                            onChange={(e) => {
                              if (e.target.checked) setReqRoomIds((prev) => [...prev, rm.id]);
                              else setReqRoomIds((prev) => prev.filter((x) => x !== rm.id));
                            }}
                          />
                          <span className="truncate font-medium">{rm.name}</span>
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {already ? 'Approved' : rm.category}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <textarea
                  required
                  rows={2}
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  placeholder="Describe what you'd like to design or improve in these rooms..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={submittingReq}
                  className="flex items-center justify-center gap-1.5 w-full rounded-lg bg-[#0F2547] py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submittingReq ? 'Sending Request...' : 'Submit Access Request'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUGGEST IMPROVEMENTS */}
      {tab === 'suggest' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={submitSuggestion}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <Lightbulb className="h-4 w-4 text-amber-500" />
              Suggest a Floor Plan Improvement
            </h3>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="font-semibold">
                Floor
                <select
                  value={sugFloor}
                  onChange={(e) => {
                    setSugFloor(e.target.value);
                    setSugRoomId('');
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                >
                  {floors.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      {fl.id} · {fl.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="font-semibold">
                Category
                <select
                  value={sugCategory}
                  onChange={(e) => setSugCategory(e.target.value as DesignSuggestionCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
                >
                  {SUGGESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-xs font-semibold">
              Room (Optional)
              <select
                value={sugRoomId}
                onChange={(e) => setSugRoomId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2"
              >
                <option value="">General Floor / Hallway</option>
                {building.rooms
                  .filter((r) => r.floor === sugFloor)
                  .map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      {rm.name}
                    </option>
                  ))}
              </select>
            </label>

            {/* Mini Click-to-Pin Blueprint */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="flex items-center gap-1 font-semibold">
                  <MapPin className="h-3 w-3 text-red-500" />
                  Tap map to pin exact spot (optional)
                </span>
                {sugPin && (
                  <button type="button" onClick={() => setSugPin(null)} className="underline">
                    Clear Pin ({sugPin.x.toFixed(1)}, {sugPin.y.toFixed(1)})
                  </button>
                )}
              </div>
              <svg
                viewBox="0 0 32 20"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const px = Math.round(((e.clientX - rect.left) / rect.width) * 32 * 2) / 2;
                  const py = Math.round(((e.clientY - rect.top) / rect.height) * 20 * 2) / 2;
                  setSugPin({ x: px, y: py });
                }}
                className="w-full aspect-[32/20] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 cursor-crosshair"
              >
                {building.rooms
                  .filter((r) => r.floor === sugFloor)
                  .map((rm) => (
                    <rect
                      key={rm.id}
                      x={rm.x}
                      y={rm.y}
                      width={rm.w}
                      height={rm.h}
                      fill={rm.colorHex || '#DBEAFE'}
                      stroke="#334155"
                      strokeWidth={0.08}
                    />
                  ))}
                {sugPin && <circle cx={sugPin.x} cy={sugPin.y} r={0.65} fill="#DC2626" stroke="#FFFFFF" strokeWidth={0.18} />}
              </svg>
            </div>

            <input
              required
              value={sugTitle}
              onChange={(e) => setSugTitle(e.target.value)}
              placeholder="Suggestion title (e.g. Add emergency exit light near stairs)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <textarea
              required
              rows={3}
              value={sugDesc}
              onChange={(e) => setSugDesc(e.target.value)}
              placeholder="Explain why this layout or equipment improvement helps students..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={submittingSug}
              className="flex items-center justify-center gap-1.5 w-full rounded-lg bg-[#0F2547] py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {submittingSug ? 'Posting...' : 'Post Improvement Suggestion'}
            </button>
          </form>

          {/* Suggestions Feed */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Campus Design Suggestions</h3>
              <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                {(['ALL', ...SUGGESTION_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSugFilter(cat)}
                    className={`rounded px-2 py-1 text-[11px] font-semibold ${
                      sugFilter === cat ? 'bg-white dark:bg-slate-950 shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {filteredSuggestions.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No suggestions in this category yet. Be the first to propose an upgrade!
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredSuggestions.map((s) => {
                  const upvoted = s.upvotes.includes(user.id);
                  const roomName = s.roomId ? building.rooms.find((r) => r.id === s.roomId)?.name : null;
                  return (
                    <div key={s.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-bold text-slate-900 dark:text-slate-100">{s.category}</span>
                          <span>·</span>
                          <span>Floor {s.floorId}</span>
                          {roomName && (
                            <>
                              <span>·</span>
                              <span>{roomName}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="font-semibold uppercase text-amber-600">{s.status}</span>
                        </div>
                        <p className="text-sm font-bold">{s.title}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{s.description}</p>
                        <p className="text-[11px] text-slate-400">
                          By {s.authorName} ({s.gradeLevel})
                        </p>
                        {s.adminReply && (
                          <p className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200">
                            Admin Note: {s.adminReply}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleUpvote(s.id)}
                        className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold tabular-nums shrink-0 transition-colors ${
                          upvoted
                            ? 'border-amber-500 bg-amber-500/15 text-amber-600'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" />
                        <span>{s.upvotes.length}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MY ACCESS REQUESTS & UNLOCKED ROOMS */}
      {tab === 'requests' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-amber-600" />
              My Design Access Requests
            </h3>
            <button
              type="button"
              onClick={() => setTab('blueprints')}
              className="text-xs font-semibold text-amber-600 hover:underline"
            >
              + New Request
            </button>
          </div>

          {myRequests.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              You have not requested room co-edit access yet. Browse Blueprints & Co-Edit to request a room!
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {myRequests.map((req) => (
                <div key={req.id} className="py-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold">
                      Status:{' '}
                      <span
                        className={
                          req.status === 'approved'
                            ? 'text-emerald-600'
                            : req.status === 'declined'
                              ? 'text-red-600'
                              : 'text-amber-600'
                        }
                      >
                        {req.status.toUpperCase()}
                      </span>
                    </span>
                    <span className="font-mono text-slate-400">{new Date(req.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{req.reason}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {(req.status === 'approved' ? req.approvedRoomIds : req.roomIds).map((rid) => {
                      const rm = building.rooms.find((r) => r.id === rid);
                      if (!rm) return null;
                      return req.status === 'approved' ? (
                        <button
                          key={rid}
                          type="button"
                          onClick={() => startCoEdit(rid)}
                          className="flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-600"
                        >
                          <PencilRuler className="h-3 w-3" />
                          Co-Edit {rm.name}
                        </button>
                      ) : (
                        <span key={rid} className="text-xs font-medium text-slate-500">
                          {rm.name} ({rm.floor})
                        </span>
                      );
                    })}
                  </div>
                  {req.adminNote && (
                    <p className="rounded bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300">
                      Admin Note: {req.adminNote}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
