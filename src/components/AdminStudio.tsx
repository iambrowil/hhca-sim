import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Coins,
  Copy,
  Mail,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Zap,
} from 'lucide-react';
import { syncSchoolConfigToFirestore } from '../lib/firebase';
import {
  FLOOR_LABELS,
  FLOOR_ORDER,
  K12_GRADES,
  type BuildingConfig,
  type CampusRoom,
  type ChaosState,
  type EmergencyState,
  type FloorId,
  type GradeLevel,
  type HouseName,
  type RoomCategory,
  type UserAccount,
} from '../types/campus';

interface AdminStudioProps {
  token: string;
  building: BuildingConfig;
  chaos: ChaosState;
  emergency: EmergencyState;
  onBuildingSaved: (b: BuildingConfig) => void;
  onChaosAction: (action: string, extra?: Record<string, unknown>) => void;
}

export const AdminStudio: React.FC<AdminStudioProps> = ({
  token,
  building,
  chaos,
  emergency,
  onBuildingSaved,
  onChaosAction,
}) => {
  const [tab, setTab] = useState<'roster' | 'architect' | 'chaos' | 'emergency'>('roster');
  const [roster, setRoster] = useState<UserAccount[]>([]);
  const [draftBuilding, setDraftBuilding] = useState<BuildingConfig>(building);
  const [editFloor, setEditFloor] = useState<FloorId>('G');
  const [notice, setNotice] = useState<string | null>(null);

  // Add Student form
  const [stuName, setStuName] = useState('');
  const [stuUser, setStuUser] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [stuGrade, setStuGrade] = useState<GradeLevel>('Grade 7');
  const [stuHouse, setStuHouse] = useState<HouseName>('Sapphire');

  // Chaos Banner + Push Announcement
  const [chaosBanner, setChaosBanner] = useState('Admin Surprise Event: Coin Rain Across All Floors!');
  const [pushTitle, setPushTitle] = useState('HHCA Campus Bulletin');
  const [pushBody, setPushBody] = useState('');
  const [evacMsg, setEvacMsg] = useState('Fire Drill: Proceed calmly via the nearest stairwell to the Ground Floor Courtyard.');

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  useEffect(() => {
    setDraftBuilding(building);
  }, [building]);

  const loadRoster = async () => {
    const res = await fetch('/api/admin/roster', { headers });
    if (res.ok) setRoster((await res.json()).roster);
  };

  useEffect(() => {
    void loadRoster();
  }, []);

  const toast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const buildMagicLink = (u: UserAccount) => {
    const origin = window.location.origin;
    return `${origin}/?code=${encodeURIComponent(u.inviteCode || '')}&user=${encodeURIComponent(u.username)}`;
  };

  const openEmailDispatch = (u: UserAccount) => {
    const link = buildMagicLink(u);
    const subject = encodeURIComponent(`Your HHCA Virtual Campus One-Tap Login Code (${u.gradeLevel})`);
    const body = encodeURIComponent(
      `Hello ${u.displayName},\n\nWelcome to HHCA Virtual Campus!\n\nUsername: ${u.username}\nOne-Tap Code: ${u.inviteCode}\n\nTap this link for 1-tap login:\n${link}\n\n— Principal & Admin`,
    );
    window.location.href = `mailto:${encodeURIComponent(u.email)}?subject=${subject}&body=${body}`;
  };

  const copyInvite = async (u: UserAccount) => {
    await navigator.clipboard.writeText(buildMagicLink(u));
    toast(`Copied 1-tap link for ${u.displayName}`);
  };

  const saveBuilding = async () => {
    const res = await fetch('/api/admin/building', {
      method: 'POST',
      headers,
      body: JSON.stringify({ building: draftBuilding }),
    });
    if (res.ok) {
      const data = await res.json();
      onBuildingSaved(data.building);
      // Optional cloud mirror to Firestore if Admin is signed in via Google
      try {
        await syncSchoolConfigToFirestore({
          schoolName: draftBuilding.schoolName,
          motto: draftBuilding.motto,
          primaryColor: draftBuilding.primaryColor,
          accentColor: draftBuilding.accentColor,
          roomCount: draftBuilding.rooms.length,
        });
      } catch {
        // Ignore if signed in via local Admin passcode rather than Google Auth
      }
      toast('Building layout updated live across 2D Pixel & 3D Explorer!');
    }
  };

  const updateRoom = (id: string, patch: Partial<CampusRoom>) => {
    setDraftBuilding((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  const addRoom = () => {
    const newRoom: CampusRoom = {
      id: `rm_${Date.now().toString(36)}`,
      floor: editFloor,
      name: `New Room (${editFloor})`,
      category: 'classroom',
      x: 10,
      y: 10,
      w: 6,
      h: 5,
      capacity: 28,
      gradeRange: 'K–12',
      colorHex: '#DBEAFE',
      doorX: 13,
      doorY: 15,
    };
    setDraftBuilding((prev) => ({ ...prev, rooms: [...prev.rooms, newRoom] }));
  };

  const deleteRoom = (id: string) => {
    setDraftBuilding((prev) => ({ ...prev, rooms: prev.rooms.filter((r) => r.id !== id) }));
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1.5 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['roster', 'K–12 Roster & Email Codes', UserCheck],
            ['architect', 'Building & Floor Architect', Building2],
            ['chaos', 'Admin Abuse Chaos Console', Zap],
            ['emergency', 'Evacuation & Push Alerts', AlertTriangle],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === id ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* ROSTER & ONE-TAP EMAIL CODES */}
      {tab === 'roster' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/admin/roster/add', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                  displayName: stuName,
                  username: stuUser,
                  email: stuEmail,
                  gradeLevel: stuGrade,
                  house: stuHouse,
                }),
              });
              if (res.ok) {
                setStuName(''); setStuUser(''); setStuEmail('');
                toast('Student added and 1-tap code generated!');
                void loadRoster();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Add Pre-Approved K–12 Student</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate a unique 1-tap code and dispatch it directly to their registered email.
            </p>
            <input required value={stuName} onChange={(e) => setStuName(e.target.value)} placeholder="Student Full Name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required value={stuUser} onChange={(e) => setStuUser(e.target.value)} placeholder="Username (e.g. clara_g5)" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required type="email" value={stuEmail} onChange={(e) => setStuEmail(e.target.value)} placeholder="Registered Email" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <select value={stuGrade} onChange={(e) => setStuGrade(e.target.value as GradeLevel)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-sm">
                {K12_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
              <select value={stuHouse} onChange={(e) => setStuHouse(e.target.value as HouseName)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-sm">
                {(['Sapphire', 'Gold', 'Crimson', 'Emerald'] as const).map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </div>
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">
              Add & Generate Code
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold mb-3">HHCA Roster & Invite Dispatch</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {roster
                .filter((u) => u.role === 'student')
                .map((u) => (
                  <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold">
                        {u.displayName} <span className="font-mono text-xs text-slate-400">(@{u.username})</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {u.gradeLevel} · {u.email} · Code: <span className="font-mono font-bold text-amber-600">{u.inviteCode}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!u.approved ? (
                        <button
                          onClick={async () => {
                            await fetch(`/api/admin/roster/${u.id}/approve`, { method: 'POST', headers });
                            toast(`Approved ${u.displayName}!`);
                            void loadRoster();
                          }}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve & Code
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => copyInvite(u)}
                            className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy Link
                          </button>
                          <button
                            onClick={() => openEmailDispatch(u)}
                            className="flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Send Email
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* BUILDING & FLOOR PLAN ARCHITECT */}
      {tab === 'architect' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <label className="block text-xs font-semibold">
              School Name
              <input
                value={draftBuilding.schoolName}
                onChange={(e) => setDraftBuilding({ ...draftBuilding, schoolName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold">
              School Motto
              <input
                value={draftBuilding.motto}
                onChange={(e) => setDraftBuilding({ ...draftBuilding, motto: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
            </label>
            <div className="flex gap-3">
              <label className="block text-xs font-semibold flex-1">
                Primary
                <input
                  type="color"
                  value={draftBuilding.primaryColor}
                  onChange={(e) => setDraftBuilding({ ...draftBuilding, primaryColor: e.target.value })}
                  className="mt-1 h-9 w-full rounded cursor-pointer"
                />
              </label>
              <label className="block text-xs font-semibold flex-1">
                Accent
                <input
                  type="color"
                  value={draftBuilding.accentColor}
                  onChange={(e) => setDraftBuilding({ ...draftBuilding, accentColor: e.target.value })}
                  className="mt-1 h-9 w-full rounded cursor-pointer"
                />
              </label>
            </div>
            <button
              onClick={saveBuilding}
              className="rounded-lg bg-[#0F2547] py-2.5 px-4 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Publish 2D & 3D Changes
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                {FLOOR_ORDER.map((f) => (
                  <button
                    key={f}
                    onClick={() => setEditFloor(f)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md ${
                      editFloor === f ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f} · {FLOOR_LABELS[f]}
                  </button>
                ))}
              </div>
              <button
                onClick={addRoom}
                className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Room on {editFloor}
              </button>
            </div>

            <div className="space-y-2.5">
              {draftBuilding.rooms
                .filter((r) => r.floor === editFloor)
                .map((room) => (
                  <div key={room.id} className="grid grid-cols-2 sm:grid-cols-8 gap-2 items-center rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                    <input
                      value={room.name}
                      onChange={(e) => updateRoom(room.id, { name: e.target.value })}
                      className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 font-semibold"
                    />
                    <select
                      value={room.category}
                      onChange={(e) => updateRoom(room.id, { category: e.target.value as RoomCategory })}
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                    >
                      {['classroom', 'lobby', 'office', 'canteen', 'library', 'lab', 'clinic', 'counselor', 'lounge', 'court', 'stairs', 'elevator', 'exit'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1">
                      <span>X</span>
                      <input type="number" min={0} max={30} value={room.x} onChange={(e) => updateRoom(room.id, { x: Number(e.target.value) })} className="w-full rounded border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono" />
                    </label>
                    <label className="flex items-center gap-1">
                      <span>Y</span>
                      <input type="number" min={0} max={18} value={room.y} onChange={(e) => updateRoom(room.id, { y: Number(e.target.value) })} className="w-full rounded border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono" />
                    </label>
                    <label className="flex items-center gap-1">
                      <span>W</span>
                      <input type="number" min={2} max={24} value={room.w} onChange={(e) => updateRoom(room.id, { w: Number(e.target.value) })} className="w-full rounded border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono" />
                    </label>
                    <label className="flex items-center gap-1">
                      <span>Cap</span>
                      <input type="number" min={1} max={120} value={room.capacity} onChange={(e) => updateRoom(room.id, { capacity: Number(e.target.value) })} className="w-full rounded border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono" />
                    </label>
                    <div className="flex items-center justify-end gap-2">
                      <input type="color" value={room.colorHex} onChange={(e) => updateRoom(room.id, { colorHex: e.target.value })} className="h-7 w-9 rounded" />
                      <button onClick={() => deleteRoom(room.id)} className="p-1 text-red-500 hover:bg-red-50 rounded" aria-label="Delete room">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* ADMIN ABUSE CHAOS CONSOLE */}
      {tab === 'chaos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-600" />
                Live Server Admin Abuse Controls
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Trigger instant Roblox-style server-wide events across every connected student screen.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <button
                onClick={() => onChaosAction('coin_rain')}
                className="flex items-center justify-center gap-2 rounded-lg bg-amber-500 py-3 px-3 text-xs font-bold text-white hover:bg-amber-600"
              >
                <Coins className="h-4 w-4" />
                Spawn Coin Rain
              </button>
              <button
                onClick={() => onChaosAction('toggle_gravity')}
                className={`rounded-lg py-3 px-3 text-xs font-bold border ${chaos.lowGravity ? 'bg-[#0F2547] text-white border-[#0F2547]' : 'border-slate-300 dark:border-slate-700'}`}
              >
                Low Gravity: {chaos.lowGravity ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onChaosAction('toggle_disco')}
                className={`rounded-lg py-3 px-3 text-xs font-bold border ${chaos.discoLights ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-300 dark:border-slate-700'}`}
              >
                Disco Corridor: {chaos.discoLights ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onChaosAction('toggle_speed')}
                className={`rounded-lg py-3 px-3 text-xs font-bold border ${chaos.speedBoost ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}
              >
                2x Speed Boost: {chaos.speedBoost ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onChaosAction('giant')}
                className={`rounded-lg py-3 px-3 text-xs font-bold border ${chaos.giantMode ? 'bg-amber-700 text-white border-amber-700' : 'border-slate-300 dark:border-slate-700'}`}
              >
                Giant Avatars: {chaos.giantMode ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onChaosAction('tiny')}
                className={`rounded-lg py-3 px-3 text-xs font-bold border ${chaos.tinyMode ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'}`}
              >
                Tiny Avatars: {chaos.tinyMode ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => onChaosAction('freeze_all')}
                className="rounded-lg border border-slate-300 dark:border-slate-700 py-3 px-3 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Freeze / Unfreeze Students
              </button>
              <button
                onClick={() => onChaosAction('reset_all')}
                className="col-span-2 rounded-lg border border-red-300 dark:border-red-900 py-3 px-3 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                Reset All Chaos & Weather Overrides
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-base font-bold">Server-Wide Banner & Atmosphere</h3>
            <div className="flex gap-2">
              <input
                value={chaosBanner}
                onChange={(e) => setChaosBanner(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <button
                onClick={() => onChaosAction('banner', { text: chaosBanner })}
                className="rounded-lg bg-[#0F2547] px-3 py-2 text-xs font-semibold text-white shrink-0"
              >
                Shake & Broadcast
              </button>
            </div>
            <div>
              <p className="text-xs font-semibold mb-1.5">Weather Override</p>
              <div className="flex flex-wrap gap-1.5">
                {(['sunny', 'golden', 'rainy', 'stormy'] as const).map((w) => (
                  <button
                    key={w}
                    onClick={() => onChaosAction('weather', { weather: w })}
                    className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs capitalize"
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold mb-1.5">Day-Night Cycle Override</p>
              <div className="flex flex-wrap gap-1.5">
                {(['morning', 'afternoon', 'evening', 'night'] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => onChaosAction('phase', { phase: p })}
                    className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1 text-xs capitalize"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EMERGENCY EVACUATION & PUSH ALERTS */}
      {tab === 'emergency' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-base font-bold text-red-600 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" />
              Emergency Evacuation Planner & Live Drill
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Activating a drill highlights glowing stairwell exit paths across both the 2D Pixel Campus and 3D Building Explorer and dispatches Web Push alerts.
            </p>
            <textarea
              rows={3}
              value={evacMsg}
              onChange={(e) => setEvacMsg(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  await fetch('/api/admin/emergency', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ active: true, type: 'fire_drill', message: evacMsg }),
                  });
                  toast('Fire Drill activated across campus!');
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white"
              >
                Trigger Fire Drill
              </button>
              <button
                onClick={async () => {
                  await fetch('/api/admin/emergency', {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ active: true, type: 'earthquake_drill', message: evacMsg }),
                  });
                  toast('Earthquake Drill activated!');
                }}
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white"
              >
                Earthquake Drill
              </button>
              {emergency.active && (
                <button
                  onClick={async () => {
                    await fetch('/api/admin/emergency', {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ active: false, type: 'normal' }),
                    });
                    toast('Emergency cleared — all zones normal.');
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
                >
                  Clear All Alerts
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/admin/announce-push', {
                method: 'POST',
                headers,
                body: JSON.stringify({ title: pushTitle, body: pushBody }),
              });
              if (res.ok) {
                setPushBody('');
                toast('Official Push Notification & Global Chat Bulletin sent!');
              }
            }}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h3 className="text-base font-bold">Campus Push Notification Dispatch</h3>
            <input required value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Notification Title" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <textarea required rows={3} value={pushBody} onChange={(e) => setPushBody(e.target.value)} placeholder="Important announcement or event reminder..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <button type="submit" className="flex items-center justify-center gap-2 w-full rounded-lg bg-[#0F2547] py-2.5 text-sm font-semibold text-white">
              <Send className="h-4 w-4" />
              Send Push & Campus Announcement
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
