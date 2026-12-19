import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  KeyRound,
  Mail,
  MessageSquareHeart,
  PencilRuler,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { syncSchoolConfigToFirestore } from '../lib/firebase';
import {
  K12_GRADES,
  type BuildingConfig,
  type ChaosState,
  type DesignAccessRequest,
  type DesignSuggestion,
  type DesignSuggestionStatus,
  type FloorId,
  type FreedomPost,
  type GradeLevel,
  type HouseName,
  type UserAccount,
} from '../types/campus';
import { FloorPlanArchitect } from './FloorPlanArchitect';

interface AdminStudioProps {
  token: string;
  building: BuildingConfig;
  chaos: ChaosState;
  freedomPosts: FreedomPost[];
  designRequests: DesignAccessRequest[];
  designSuggestions: DesignSuggestion[];
  onBuildingSaved: (b: BuildingConfig) => void;
  onRequestsChange: (reqs: DesignAccessRequest[]) => void;
  onSuggestionsChange: (sugs: DesignSuggestion[]) => void;
  onChaosAction: (action: string, extra?: Record<string, unknown>) => void;
  onDeleteFreedomPost: (id: string) => void;
}

export const AdminStudio: React.FC<AdminStudioProps> = ({
  token,
  building,
  chaos,
  freedomPosts,
  designRequests,
  designSuggestions,
  onBuildingSaved,
  onRequestsChange,
  onSuggestionsChange,
  onChaosAction,
  onDeleteFreedomPost,
}) => {
  const [tab, setTab] = useState<'architect' | 'requests' | 'roster' | 'moderation' | 'events'>('architect');
  const [roster, setRoster] = useState<UserAccount[]>([]);
  const [draftBuilding, setDraftBuilding] = useState<BuildingConfig>(building);
  const [editFloor, setEditFloor] = useState<FloorId>('G');
  const [focusRoomId, setFocusRoomId] = useState<string | null>(null);
  const [savingBuilding, setSavingBuilding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Admin review state for access requests & suggestions
  const [approvedPickMap, setApprovedPickMap] = useState<Record<string, string[]>>({});
  const [adminNoteMap, setAdminNoteMap] = useState<Record<string, string>>({});
  const [sugReplyMap, setSugReplyMap] = useState<Record<string, string>>({});

  // Add Student form
  const [stuName, setStuName] = useState('');
  const [stuUser, setStuUser] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [stuGrade, setStuGrade] = useState<GradeLevel>('Grade 7');
  const [stuHouse, setStuHouse] = useState<HouseName>('Sapphire');

  // Campus Banner + Push Announcement
  const [chaosBanner, setChaosBanner] = useState('Campus Event: Double Energy Across All Floors!');
  const [pushTitle, setPushTitle] = useState('HHCA Campus Bulletin');
  const [pushBody, setPushBody] = useState('');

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
      `Hello ${u.displayName},\n\nWelcome to HHCA Virtual Campus!\n\nUsername: ${u.username}\nOne-Tap Code: ${u.inviteCode}\n\nTap this link for 1-tap login:\n${link}`,
    );
    window.location.href = `mailto:${encodeURIComponent(u.email)}?subject=${subject}&body=${body}`;
  };

  const copyInvite = async (u: UserAccount) => {
    await navigator.clipboard.writeText(buildMagicLink(u));
    toast(`Copied 1-tap link for ${u.displayName}`);
  };

  const saveBuilding = async () => {
    setSavingBuilding(true);
    try {
      const res = await fetch('/api/admin/building', {
        method: 'POST',
        headers,
        body: JSON.stringify({ building: draftBuilding }),
      });
      if (res.ok) {
        const data = await res.json();
        onBuildingSaved(data.building);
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
        toast('Floor plan, walls & equipment published live to all students!');
      }
    } finally {
      setSavingBuilding(false);
    }
  };

  const reviewDesignRequest = async (reqItem: DesignAccessRequest, status: 'approved' | 'declined') => {
    const picked = approvedPickMap[reqItem.id] ?? reqItem.roomIds;
    const note = adminNoteMap[reqItem.id] ?? '';
    const res = await fetch(`/api/designs/requests/${encodeURIComponent(reqItem.id)}/review`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ status, approvedRoomIds: picked, adminNote: note }),
    });
    if (res.ok) {
      const data = await res.json();
      onRequestsChange(designRequests.map((r) => (r.id === reqItem.id ? data.request : r)));
      toast(
        status === 'approved'
          ? `Approved ${reqItem.studentName} to co-edit ${picked.length} room(s)!`
          : `Updated request from ${reqItem.studentName}.`,
      );
    }
  };

  const updateSuggestionStatus = async (sug: DesignSuggestion, status: DesignSuggestionStatus) => {
    const adminReply = sugReplyMap[sug.id] ?? sug.adminReply ?? '';
    const res = await fetch(`/api/designs/suggestions/${encodeURIComponent(sug.id)}/status`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ status, adminReply }),
    });
    if (res.ok) {
      const data = await res.json();
      onSuggestionsChange(data.suggestions);
      toast(`Marked "${sug.title}" as ${status}.`);
    }
  };

  const pendingReqCount = designRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-5">
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1.5 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['architect', 'Floor Plan Architect', Building2],
            ['requests', `Requests & Ideas (${pendingReqCount})`, KeyRound],
            ['roster', 'Student Codes & Approvals', UserCheck],
            ['moderation', `Freedom Wall (${freedomPosts.length})`, MessageSquareHeart],
            ['events', 'Campus Events & Alerts', Zap],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === id ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* FREE-FORM FLOOR PLAN ARCHITECT */}
      {tab === 'architect' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <label className="block text-xs font-semibold">
              School Name
              <input
                value={draftBuilding.schoolName}
                onChange={(e) => setDraftBuilding({ ...draftBuilding, schoolName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold md:col-span-2">
              Short Tagline
              <input
                value={draftBuilding.motto}
                onChange={(e) => setDraftBuilding({ ...draftBuilding, motto: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-sm"
              />
            </label>
            <div className="flex gap-2">
              <label className="block text-xs font-semibold flex-1">
                Primary
                <input
                  type="color"
                  value={draftBuilding.primaryColor}
                  onChange={(e) => setDraftBuilding({ ...draftBuilding, primaryColor: e.target.value })}
                  className="mt-1 h-8 w-full rounded cursor-pointer"
                />
              </label>
              <label className="block text-xs font-semibold flex-1">
                Accent
                <input
                  type="color"
                  value={draftBuilding.accentColor}
                  onChange={(e) => setDraftBuilding({ ...draftBuilding, accentColor: e.target.value })}
                  className="mt-1 h-8 w-full rounded cursor-pointer"
                />
              </label>
            </div>
          </div>

          <FloorPlanArchitect
            mode="admin"
            building={draftBuilding}
            activeFloor={editFloor}
            onFloorChange={setEditFloor}
            onChange={setDraftBuilding}
            onSave={saveBuilding}
            saving={savingBuilding}
            initialSelectedRoomId={focusRoomId}
          />
        </div>
      )}

      {/* STUDENT DESIGN REQUESTS & IMPROVEMENT SUGGESTIONS */}
      {tab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Co-Edit Access Requests */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-amber-600" />
                Student Room Co-Edit Requests
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">{designRequests.length} total</span>
            </div>

            {designRequests.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No design access requests yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {designRequests.map((req) => {
                  const pickedIds = approvedPickMap[req.id] ?? (req.status === 'approved' ? req.approvedRoomIds : req.roomIds);
                  return (
                    <div key={req.id} className="py-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-sm">
                          {req.studentName}{' '}
                          <span className="text-xs font-normal text-slate-500">· {req.gradeLevel}</span>
                        </p>
                        <span
                          className={`font-bold uppercase ${
                            req.status === 'approved'
                              ? 'text-emerald-600'
                              : req.status === 'declined'
                                ? 'text-red-600'
                                : 'text-amber-600'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{req.reason}</p>

                      <div className="flex flex-wrap gap-1.5">
                        {req.roomIds.map((rid) => {
                          const rm = building.rooms.find((r) => r.id === rid);
                          if (!rm) return null;
                          const checked = pickedIds.includes(rid);
                          return (
                            <label
                              key={rid}
                              className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...pickedIds, rid]
                                    : pickedIds.filter((x) => x !== rid);
                                  setApprovedPickMap((prev) => ({ ...prev, [req.id]: next }));
                                }}
                              />
                              <span className="font-medium">
                                {rm.name} ({rm.floor})
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      <input
                        value={adminNoteMap[req.id] ?? req.adminNote ?? ''}
                        onChange={(e) => setAdminNoteMap((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder="Optional Admin note (e.g. Approved for Science Lab layout)"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void reviewDesignRequest(req, 'approved')}
                          className="flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-600"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {req.status === 'approved' ? 'Update Approved Rooms' : 'Approve Co-Edit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void reviewDesignRequest(req, 'declined')}
                          className="flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-900 px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <X className="h-3.5 w-3.5" />
                          {req.status === 'approved' ? 'Revoke Access' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Student Improvement Suggestions */}
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <PencilRuler className="h-4 w-4 text-sky-600" />
                Student Improvement Suggestions
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">{designSuggestions.length} ideas</span>
            </div>

            {designSuggestions.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">No design suggestions submitted yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {designSuggestions.map((sug) => {
                  const rm = sug.roomId ? building.rooms.find((r) => r.id === sug.roomId) : null;
                  return (
                    <div key={sug.id} className="py-3 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[11px] text-slate-500">
                            {sug.category} · Floor {sug.floorId}
                            {rm ? ` · ${rm.name}` : ''} · ▲ {sug.upvotes.length}
                          </p>
                          <p className="text-sm font-bold">{sug.title}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditFloor(sug.floorId);
                            setFocusRoomId(sug.roomId || null);
                            setTab('architect');
                          }}
                          className="rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                        >
                          Open in Architect
                        </button>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{sug.description}</p>
                      <input
                        value={sugReplyMap[sug.id] ?? sug.adminReply ?? ''}
                        onChange={(e) => setSugReplyMap((prev) => ({ ...prev, [sug.id]: e.target.value }))}
                        placeholder="Admin response note..."
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1.5"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['open', 'planned', 'implemented', 'declined'] as DesignSuggestionStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void updateSuggestionStatus(sug, st)}
                            className={`rounded-md px-2.5 py-1 font-semibold capitalize border ${
                              sug.status === st
                                ? 'bg-[#0F2547] text-white border-[#0F2547]'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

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
                setStuName('');
                setStuUser('');
                setStuEmail('');
                toast('Student added and 1-tap code generated!');
                void loadRoster();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Add Approved K–12 Student</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate a unique 1-tap code and share it with the student.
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
                          type="button"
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
                            type="button"
                            onClick={() => copyInvite(u)}
                            className="flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy Link
                          </button>
                          <button
                            type="button"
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

      {/* FREEDOM WALL MODERATION */}
      {tab === 'moderation' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold">Freedom Wall Moderation</h3>
            <span className="text-xs text-slate-500 tabular-nums">{freedomPosts.length} posts</span>
          </div>
          {freedomPosts.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No Freedom Wall notes yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {freedomPosts.map((post) => (
                <div key={post.id} className="py-3 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-bold text-slate-900 dark:text-white">{post.displayAuthor}</span>
                      <span>·</span>
                      <span>{post.category}</span>
                      <span>·</span>
                      <span className="font-mono">{new Date(post.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200">{post.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteFreedomPost(post.id);
                      toast('Removed post from Freedom Wall.');
                    }}
                    className="flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-900/60 px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CAMPUS EVENTS & ALERTS */}
      {tab === 'events' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-600" />
              Live Campus Mode Controls
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button type="button" onClick={() => onChaosAction('toggle_gravity')} className={`rounded-lg py-2.5 px-3 text-xs font-bold border ${chaos.lowGravity ? 'bg-[#0F2547] text-white border-[#0F2547]' : 'border-slate-300 dark:border-slate-700'}`}>
                Low Gravity: {chaos.lowGravity ? 'ON' : 'OFF'}
              </button>
              <button type="button" onClick={() => onChaosAction('toggle_disco')} className={`rounded-lg py-2.5 px-3 text-xs font-bold border ${chaos.discoLights ? 'bg-indigo-600 text-white border-indigo-600' : 'border-slate-300 dark:border-slate-700'}`}>
                Disco Lights: {chaos.discoLights ? 'ON' : 'OFF'}
              </button>
              <button type="button" onClick={() => onChaosAction('toggle_speed')} className={`rounded-lg py-2.5 px-3 text-xs font-bold border ${chaos.speedBoost ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}>
                2x Speed: {chaos.speedBoost ? 'ON' : 'OFF'}
              </button>
              <button type="button" onClick={() => onChaosAction('giant')} className={`rounded-lg py-2.5 px-3 text-xs font-bold border ${chaos.giantMode ? 'bg-amber-700 text-white border-amber-700' : 'border-slate-300 dark:border-slate-700'}`}>
                Giant Sprites: {chaos.giantMode ? 'ON' : 'OFF'}
              </button>
              <button type="button" onClick={() => onChaosAction('tiny')} className={`rounded-lg py-2.5 px-3 text-xs font-bold border ${chaos.tinyMode ? 'bg-sky-600 text-white border-sky-600' : 'border-slate-300 dark:border-slate-700'}`}>
                Tiny Sprites: {chaos.tinyMode ? 'ON' : 'OFF'}
              </button>
              <button type="button" onClick={() => onChaosAction('reset_all')} className="rounded-lg border border-red-300 dark:border-red-900 py-2.5 px-3 text-xs font-bold text-red-600">
                Reset All
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={chaosBanner}
                onChange={(e) => setChaosBanner(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <button type="button" onClick={() => onChaosAction('banner', { text: chaosBanner })} className="rounded-lg bg-[#0F2547] px-3 py-2 text-xs font-semibold text-white shrink-0">
                Show Banner
              </button>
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
                toast('Announcement sent to Community Chat!');
              }
            }}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h3 className="text-base font-bold">Campus Announcement</h3>
            <input required value={pushTitle} onChange={(e) => setPushTitle(e.target.value)} placeholder="Title" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <textarea required rows={3} value={pushBody} onChange={(e) => setPushBody(e.target.value)} placeholder="Important campus message..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <button type="submit" className="flex items-center justify-center gap-2 w-full rounded-lg bg-[#0F2547] py-2.5 text-sm font-semibold text-white">
              <Send className="h-4 w-4" />
              Broadcast Announcement
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
