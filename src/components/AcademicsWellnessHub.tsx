import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Fingerprint,
  GraduationCap,
  HeartHandshake,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Users2,
} from 'lucide-react';
import { DAILY_QUESTS } from '../data/campusCatalog';
import {
  authenticatePasskeyBiometric,
  enableCampusNotifications,
  isWebAuthnSupported,
  loadOfflineCampusCache,
  playPixelSfx,
  registerPasskeyBiometric,
  saveOfflineCampusCache,
} from '../lib/hardwareApis';
import {
  FLOOR_ORDER,
  type AttendanceRecord,
  type BuildingConfig,
  type CounselorBooking,
  type FloorId,
  type MoodCheckIn,
  type ReviewSession,
  type ScheduleSlot,
  type UserAccount,
} from '../types/campus';

interface AcademicsWellnessHubProps {
  token: string;
  user: UserAccount;
  building: BuildingConfig;
  vapidPublicKey: string;
  onUserUpdate: (u: UserAccount) => void;
  onNavigateRoomId: (roomId: string) => void;
  onStartDm: (peerId: string, peerName: string) => void;
}

export const AcademicsWellnessHub: React.FC<AcademicsWellnessHubProps> = ({
  token,
  user,
  building,
  vapidPublicKey,
  onUserUpdate,
  onNavigateRoomId,
  onStartDm,
}) => {
  const [subTab, setSubTab] = useState<'schedule' | 'study' | 'reviews' | 'wellness'>('schedule');
  const [schedule, setSchedule] = useState<ScheduleSlot[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [reviewSessions, setReviewSessions] = useState<ReviewSession[]>([]);
  const [studyMatches, setStudyMatches] = useState<
    Array<Partial<UserAccount> & { sharedCourses: string[]; matchScore: number }>
  >([]);
  const [bookings, setBookings] = useState<CounselorBooking[]>([]);
  const [moods, setMoods] = useState<MoodCheckIn[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  // Course input
  const [newCourse, setNewCourse] = useState('');

  // Review session creation + flashcard viewer
  const [revTitle, setRevTitle] = useState('');
  const [revSubject, setRevSubject] = useState('Mathematics');
  const [revFloor, setRevFloor] = useState<FloorId>('2F');
  const [activeFlashSession, setActiveFlashSession] = useState<ReviewSession | null>(null);
  const [cardIdx, setCardIdx] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);

  // Wellness forms
  const [moodChoice, setMoodChoice] = useState<MoodCheckIn['mood']>('good');
  const [moodNote, setMoodNote] = useState('');
  const [bookSlot, setBookSlot] = useState('Fri 10:00 AM · Mezzanine Suite');
  const [bookTopic, setBookTopic] = useState('');

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const toast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const loadAll = async () => {
    try {
      const [acRes, attRes, welRes] = await Promise.all([
        fetch('/api/academics', { headers }),
        fetch('/api/attendance', { headers }),
        fetch('/api/wellness', { headers }),
      ]);
      if (acRes.ok) {
        const ac = await acRes.json();
        setSchedule(ac.schedule);
        setReviewSessions(ac.reviewSessions);
        setStudyMatches(ac.studyMatches);
        saveOfflineCampusCache({ grade: user.gradeLevel, schedule: ac.schedule, building });
      }
      if (attRes.ok) setAttendance((await attRes.json()).logs);
      if (welRes.ok) {
        const w = await welRes.json();
        setBookings(w.bookings);
        setMoods(w.moods);
      }
    } catch {
      const cached = loadOfflineCampusCache();
      if (cached) setSchedule(cached.schedule);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [subTab]);

  const handleRegisterPasskey = async () => {
    if (!isWebAuthnSupported()) {
      toast('Biometric WebAuthn not available on this device; use Kiosk Check-In.');
      return;
    }
    try {
      const chRes = await fetch('/api/auth/webauthn/challenge', {
        method: 'POST',
        headers,
        body: JSON.stringify({ username: user.username }),
      });
      const { challenge } = await chRes.json();
      const credId = await registerPasskeyBiometric(user.username, user.displayName, challenge);
      const regRes = await fetch('/api/auth/webauthn/register', {
        method: 'POST',
        headers,
        body: JSON.stringify({ credentialId: credId }),
      });
      if (regRes.ok) {
        onUserUpdate({ ...user, webauthnCredId: credId });
        playPixelSfx('success');
        toast('Device Biometric Passkey linked to your student ID!');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Passkey registration cancelled.');
    }
  };

  const handleAttendanceCheckin = async (method: 'webauthn' | 'kiosk_pin') => {
    if (method === 'webauthn' && isWebAuthnSupported() && user.webauthnCredId) {
      try {
        const chRes = await fetch('/api/auth/webauthn/challenge', {
          method: 'POST',
          headers,
          body: JSON.stringify({ username: user.username }),
        });
        const { challenge } = await chRes.json();
        await authenticatePasskeyBiometric(challenge, user.webauthnCredId);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Biometric verification cancelled.');
        return;
      }
    }

    const res = await fetch('/api/attendance/checkin', {
      method: 'POST',
      headers,
      body: JSON.stringify({ method, floor: 'G' }),
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdate(data.user);
      playPixelSfx('coin');
      toast(
        data.bonusCoins > 0
          ? `Attendance verified! +${data.bonusCoins} Coins & +${data.bonusXp} XP`
          : 'Biometric attendance timestamp logged.',
      );
      void loadAll();
    }
  };

  const enableNotifications = async () => {
    const res = await enableCampusNotifications(token, vapidPublicKey);
    setPushStatus(res);
    toast(res === 'granted' ? 'Campus Push Notifications enabled!' : 'Browser notification permission declined.');
  };

  const addCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourse.trim()) return;
    const updated = Array.from(new Set([...user.courses, newCourse.trim()]));
    const res = await fetch('/api/academics/courses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ courses: updated }),
    });
    if (res.ok) {
      onUserUpdate((await res.json()).user);
      setNewCourse('');
      void loadAll();
    }
  };

  const removeCourse = async (course: string) => {
    const updated = user.courses.filter((c) => c !== course);
    const res = await fetch('/api/academics/courses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ courses: updated }),
    });
    if (res.ok) {
      onUserUpdate((await res.json()).user);
      void loadAll();
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1.5 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['schedule', 'Schedule, Attendance & Quests', CalendarClock],
            ['study', 'Study Group Matcher', Users2],
            ['reviews', 'Review Sessions & Flashcards', GraduationCap],
            ['wellness', 'Mental Health & Counselor', HeartHandshake],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setSubTab(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              subTab === id ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* SCHEDULE, BIOMETRIC ATTENDANCE & QUESTS */}
      {subTab === 'schedule' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold">Offline-Ready Class Schedule ({user.gradeLevel})</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Saved automatically for offline PWA viewing · Click any class to navigate
                  </p>
                </div>
                <button
                  onClick={enableNotifications}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                >
                  <Bell className="h-3.5 w-3.5 text-amber-600" />
                  {pushStatus === 'granted' ? 'Alerts Enabled' : 'Enable Push Alerts'}
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {schedule.map((slot) => (
                  <div key={slot.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{slot.subject}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono tabular-nums">{slot.time}</span> · {slot.roomName} ({slot.floor}) · {slot.teacher}
                      </p>
                    </div>
                    <button
                      onClick={() => onNavigateRoomId(slot.roomId)}
                      className="rounded-md bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-semibold hover:bg-amber-100 dark:hover:bg-slate-700 shrink-0"
                    >
                      Guide
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Daily Quests */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-base font-bold mb-3 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-600" />
                Daily Campus Quests
              </h3>
              <div className="space-y-2.5">
                {DAILY_QUESTS.map((q) => {
                  const done = user.completedQuestIds.includes(q.id);
                  return (
                    <div key={q.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold">{q.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {q.description} · +{q.rewardCoins}c / +{q.rewardXp} XP
                        </p>
                      </div>
                      {done ? (
                        <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600 shrink-0">
                          <CheckCircle2 className="h-4 w-4" /> Claimed
                        </span>
                      ) : (
                        <button
                          onClick={async () => {
                            const res = await fetch('/api/quests/complete', {
                              method: 'POST',
                              headers,
                              body: JSON.stringify({ questId: q.id }),
                            });
                            if (res.ok) {
                              playPixelSfx('success');
                              onUserUpdate((await res.json()).user);
                              toast(`Quest completed! +${q.rewardCoins} Coins`);
                            }
                          }}
                          className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shrink-0"
                        >
                          Claim
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            {/* Biometric WebAuthn Attendance */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold flex items-center gap-2">
                  <Fingerprint className="h-5 w-5 text-amber-600" />
                  Biometric Security Check-In
                </h3>
                <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums">
                  {user.streakDays}d Streak
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Register your device biometric passkey (FaceID / TouchID / Windows Hello) for verified campus attendance.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleRegisterPasskey}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {user.webauthnCredId ? 'Re-Link Passkey' : 'Register Passkey'}
                </button>
                <button
                  onClick={() => handleAttendanceCheckin(user.webauthnCredId ? 'webauthn' : 'kiosk_pin')}
                  className="rounded-lg bg-[#0F2547] py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {user.webauthnCredId ? 'Biometric Check-In' : 'Kiosk Check-In'}
                </button>
              </div>

              {/* Guardian Dismissal Pass */}
              <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-3 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-blue-600" />
                    Ground Gate Guardian Pickup PIN
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    For K–6 Courtyard dismissal verification
                  </p>
                </div>
                <span className="font-mono text-base font-bold tracking-widest text-[#0F2547] dark:text-amber-400">
                  {user.guardianPin}
                </span>
              </div>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                <p className="text-xs font-semibold mb-2">Recent Security Logs</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                  {attendance.length === 0 ? (
                    <p className="text-slate-400">No check-ins logged today yet.</p>
                  ) : (
                    attendance.slice(0, 8).map((a) => (
                      <div key={a.id} className="flex items-center justify-between py-1">
                        <span>{a.displayName} · {a.method.toUpperCase()}</span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STUDY GROUP MATCHER */}
      {subTab === 'study' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 h-fit">
            <h3 className="text-base font-bold">Your Enrolled Courses</h3>
            <form onSubmit={addCourse} className="flex gap-2">
              <input
                value={newCourse}
                onChange={(e) => setNewCourse(e.target.value)}
                placeholder="e.g. Calculus, Biology..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-sm"
              />
              <button type="submit" className="rounded-lg bg-[#0F2547] px-3 py-1.5 text-xs font-semibold text-white">
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {user.courses.map((c) => (
                <div key={c} className="py-2 flex items-center justify-between text-sm">
                  <span>{c}</span>
                  <button onClick={() => removeCourse(c)} className="text-xs text-red-500 hover:underline">
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold mb-3">Matched K–12 Study Partners</h3>
            {studyMatches.length === 0 ? (
              <p className="text-sm text-slate-500">Add more courses to find peers studying the same subjects.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {studyMatches.map((m) => (
                  <div key={m.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between">
                    <div>
                      <p className="text-sm font-bold">{m.displayName}</p>
                      <p className="text-xs text-slate-500">{m.gradeLevel} · House {m.house}</p>
                      <p className="text-xs text-emerald-600 font-medium mt-2">
                        Shared: {m.sharedCourses.length > 0 ? m.sharedCourses.join(', ') : 'Same Grade Level'}
                      </p>
                    </div>
                    <button
                      onClick={() => onStartDm(m.id!, m.displayName || 'Study Peer')}
                      className="mt-3 w-full rounded-lg bg-[#0F2547] py-1.5 text-xs font-semibold text-white"
                    >
                      Invite to Study Group
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* REVIEW SESSIONS & FLASHCARDS */}
      {subTab === 'reviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/academics/reviews', {
                method: 'POST',
                headers,
                body: JSON.stringify({ title: revTitle, subject: revSubject, floor: revFloor }),
              });
              if (res.ok) {
                setRevTitle('');
                toast('Review session scheduled!');
                void loadAll();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Host a Review Session</h3>
            <input required value={revTitle} onChange={(e) => setRevTitle(e.target.value)} placeholder="Session Title" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required value={revSubject} onChange={(e) => setRevSubject(e.target.value)} placeholder="Subject" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <select value={revFloor} onChange={(e) => setRevFloor(e.target.value as FloorId)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {FLOOR_ORDER.map((f) => <option key={f} value={f}>Floor {f}</option>)}
            </select>
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">Create Session</button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {activeFlashSession && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-slate-900 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">{activeFlashSession.title} · Flashcard Drill</h4>
                  <button onClick={() => setActiveFlashSession(null)} className="text-xs font-semibold text-slate-500">Close</button>
                </div>
                <button
                  onClick={() => setCardFlipped((f) => !f)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-6 text-center min-h-[120px] flex flex-col items-center justify-center"
                >
                  <span className="text-[11px] font-mono text-slate-400 mb-2">
                    Card {(cardIdx % activeFlashSession.flashcards.length) + 1}/{activeFlashSession.flashcards.length} · Click to Flip
                  </span>
                  <p className="text-base font-bold text-slate-900 dark:text-white">
                    {cardFlipped
                      ? activeFlashSession.flashcards[cardIdx % activeFlashSession.flashcards.length].a
                      : activeFlashSession.flashcards[cardIdx % activeFlashSession.flashcards.length].q}
                  </p>
                </button>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => {
                      setCardFlipped(false);
                      setCardIdx((i) => i + 1);
                    }}
                    className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Next Card
                  </button>
                </div>
              </div>
            )}

            {reviewSessions.map((rev) => (
              <div key={rev.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {rev.subject} · {rev.gradeRange} · {rev.timeLabel} · Floor {rev.floor}
                  </p>
                  <h4 className="text-sm font-bold mt-0.5">{rev.title}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">Host: {rev.hostName} · {rev.participants.length} joined</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setActiveFlashSession(rev);
                      setCardIdx(0);
                      setCardFlipped(false);
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                  >
                    Practice Cards
                  </button>
                  <button
                    onClick={async () => {
                      const res = await fetch(`/api/academics/reviews/${rev.id}/join`, { method: 'POST', headers });
                      if (res.ok) {
                        const data = await res.json();
                        onUserUpdate(data.user);
                        playPixelSfx('success');
                        toast('Joined review session (+20 Coins, +25 XP)!');
                        void loadAll();
                      }
                    }}
                    className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Join (+20c)
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MENTAL HEALTH CHECK-IN & COUNSELOR BOOKING */}
      {subTab === 'wellness' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/wellness/mood', {
                method: 'POST',
                headers,
                body: JSON.stringify({ mood: moodChoice, note: moodNote }),
              });
              if (res.ok) {
                setMoodNote('');
                toast('Private wellness check-in saved.');
                void loadAll();
              }
            }}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold">Confidential Mental Health Check-In</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Only visible to you. Take a mindful moment before classes.
              </p>
            </div>
            <div className="grid grid-cols-5 gap-1.5 text-xs">
              {(['great', 'good', 'okay', 'stressed', 'overwhelmed'] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setMoodChoice(m)}
                  className={`rounded-lg py-2 font-semibold capitalize border ${
                    moodChoice === m
                      ? 'bg-[#0F2547] text-white border-[#0F2547]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={moodNote}
              onChange={(e) => setMoodNote(e.target.value)}
              placeholder="Optional reflection note..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">
              Log Check-In
            </button>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
              <p className="text-xs font-semibold">Recent Mood Log</p>
              {moods.slice(0, 4).map((m) => (
                <div key={m.id} className="text-xs flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span className="capitalize font-semibold">{m.mood} {m.note ? `— ${m.note}` : ''}</span>
                  <span className="font-mono text-slate-400">{new Date(m.createdAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/wellness/book', {
                method: 'POST',
                headers,
                body: JSON.stringify({ slotLabel: bookSlot, topic: bookTopic }),
              });
              if (res.ok) {
                setBookTopic('');
                toast('Guidance counselor session booked for Mezzanine Suite!');
                void loadAll();
              }
            }}
            className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold">Book Guidance Counselor (Mezzanine Suite)</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Confidential academic, social, or personal support with Counselor Cruz.
              </p>
            </div>
            <select value={bookSlot} onChange={(e) => setBookSlot(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              <option>Mon 09:30 AM · Mezzanine Suite</option>
              <option>Tue 13:30 PM · Mezzanine Suite</option>
              <option>Wed 11:00 AM · Mezzanine Suite</option>
              <option>Fri 10:00 AM · Mezzanine Suite</option>
            </select>
            <input
              required
              value={bookTopic}
              onChange={(e) => setBookTopic(e.target.value)}
              placeholder="What would you like to talk about?"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <button type="submit" className="w-full rounded-lg bg-amber-600 py-2 text-sm font-semibold text-white">
              Book Appointment
            </button>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
              <p className="text-xs font-semibold">Scheduled Appointments</p>
              {bookings.map((b) => (
                <div key={b.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs flex items-center justify-between">
                  <div>
                    <p className="font-semibold">{b.slotLabel}</p>
                    <p className="text-slate-500">{b.topic}</p>
                  </div>
                  <span className="font-mono text-emerald-600 font-semibold capitalize">{b.status}</span>
                </div>
              ))}
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
