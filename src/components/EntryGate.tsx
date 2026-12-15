import React, { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { signInWithGoogleFirebase } from '../lib/firebase';
import { authenticatePasskeyBiometric, isWebAuthnSupported } from '../lib/hardwareApis';
import { K12_GRADES, type BuildingConfig, type GradeLevel, type UserAccount } from '../types/campus';

interface DemoStudentChip {
  username: string;
  displayName: string;
  gradeLevel: GradeLevel;
  house: string;
  code: string;
}

interface EntryGateProps {
  building: BuildingConfig;
  adminClaimed: boolean;
  demoStudents: DemoStudentChip[];
  onAuthenticated: (token: string, user: UserAccount) => void;
}

export const EntryGate: React.FC<EntryGateProps> = ({
  building,
  adminClaimed,
  demoStudents,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<'onetap' | 'request' | 'admin'>('onetap');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Registration request state
  const [reqName, setReqName] = useState('');
  const [reqUsername, setReqUsername] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [reqGrade, setReqGrade] = useState<GradeLevel>('Grade 7');

  // Admin claim/passcode state
  const [adminPasscode, setAdminPasscode] = useState('');

  // Auto-read ?code= and ?user= magic invite link on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlCode = params.get('code');
    const urlUser = params.get('user');
    if (urlCode) {
      setCode(urlCode);
      if (urlUser) setUsername(urlUser);
      // Automatically attempt 1-tap entry if link includes code
      void submitOneTap(urlCode, urlUser || '');
    }
  }, []);

  const submitOneTap = async (overrideCode?: string, overrideUser?: string) => {
    setError(null);
    setBusy(true);
    try {
      const resp = await fetch('/api/auth/one-tap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: (overrideCode ?? code).trim(),
          username: (overrideUser ?? username).trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'One-tap sign-in failed.');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyLogin = async () => {
    if (!isWebAuthnSupported()) {
      setError('Biometric passkeys are not supported in this browser.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const chRes = await fetch('/api/auth/webauthn/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username || 'global' }),
      });
      const { challenge } = await chRes.json();
      const assertion = await authenticatePasskeyBiometric(challenge);
      const loginRes = await fetch('/api/auth/webauthn/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...assertion, username: username || 'global' }),
      });
      const data = await loginRes.json();
      if (!loginRes.ok) throw new Error(data.error || 'Passkey sign-in failed.');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey authentication cancelled.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const resp = await fetch('/api/auth/request-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: reqName,
          username: reqUsername,
          email: reqEmail,
          gradeLevel: reqGrade,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Registration request failed.');
      setNotice('Request submitted! Once the Admin approves you, your one-tap code will be sent to your email.');
      setReqName('');
      setReqUsername('');
      setReqEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit request.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await signInWithGoogleFirebase();
      if (!res) throw new Error('Google Sign-In unavailable in this window.');
      const resp = await fetch('/api/auth/admin-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: res.idToken }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Google sign-in rejected.');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed or popup blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const resp = await fetch('/api/auth/admin-passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: adminPasscode }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Invalid Admin passcode.');
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center py-10 px-4">
      <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left: Visual Campus Hero */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="p-6 sm:p-8">
            <div className="flex items-center gap-4">
              <img
                src="/src/assets/images/hhca_crest_emblem_1797352073424.jpg"
                alt="HHCA Crest"
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-xl border border-slate-200 dark:border-slate-700 object-cover"
              />
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F2547] dark:text-white text-balance">
                  {building.schoolName}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {building.motto} · Ground, Mezzanine, 2nd, 3rd & Roofdeck Court
                </p>
              </div>
            </div>

            <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 aspect-video bg-slate-100 dark:bg-slate-800">
              <img
                src="/src/assets/images/hhca_campus_hero_1797352073376.jpg"
                alt="HHCA 4-Storey Pixel Building and Roofdeck Basketball Court"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 border-t border-slate-100 dark:border-slate-800 pt-5 text-xs">
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">5 Interactive Levels</p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">2D Pixel + 3D Floor Plans</p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">Kinder – Grade 12</p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">One-Tap Invite Codes</p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">WebAuthn & WebRTC</p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">Passkeys & Spatial Voice</p>
              </div>
              <div>
                <p className="font-semibold text-slate-900 dark:text-white">Offline Schedules</p>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">PWA & Evacuation Maps</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right: One-Tap Login / Registration / Admin Gate */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
          <div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              <button
                onClick={() => { setTab('onetap'); setError(null); setNotice(null); }}
                className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'onetap' ? 'bg-white dark:bg-slate-900 text-[#0F2547] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                One-Tap Code
              </button>
              <button
                onClick={() => { setTab('request'); setError(null); setNotice(null); }}
                className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'request' ? 'bg-white dark:bg-slate-900 text-[#0F2547] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Register K–12
              </button>
              <button
                onClick={() => { setTab('admin'); setError(null); setNotice(null); }}
                className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'admin' ? 'bg-white dark:bg-slate-900 text-[#0F2547] dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Admin / Staff
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {notice && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}

            {tab === 'onetap' && (
              <div className="mt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Student One-Tap Entry</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter the username and invite code sent to your email, or tap a pre-approved K–12 student below.
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Username (optional with unique code)
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. maya_g12"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      One-Tap Invite Code
                    </label>
                    <input
                      type="text"
                      value={code}
                      onChange={(e) => setCode(e.target.value.toUpperCase())}
                      placeholder="HHCA-1201"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <button
                    disabled={busy || !code.trim()}
                    onClick={() => submitOneTap()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2547] py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4" />
                    Enter Campus
                  </button>

                  {isWebAuthnSupported() && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handlePasskeyLogin}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Fingerprint className="h-4 w-4 text-amber-600" />
                      Sign In with Biometric Passkey
                    </button>
                  )}
                </div>

                {/* Instant One-Tap K-12 Roster Preview */}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                    Quick One-Tap Student Cards
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {demoStudents.map((stu) => (
                      <button
                        key={stu.username}
                        disabled={busy}
                        onClick={() => submitOneTap(stu.code, stu.username)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 text-left hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-slate-800 transition-colors"
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{stu.displayName}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {stu.gradeLevel} · <span className="font-mono">{stu.code}</span>
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'request' && (
              <form onSubmit={handleRequestAccess} className="mt-6 space-y-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">K–12 Student Registration</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Submit your school email. When approved by Admin, your 1-tap code is dispatched to you.
                  </p>
                </div>
                <input
                  required
                  value={reqName}
                  onChange={(e) => setReqName(e.target.value)}
                  placeholder="Full Name"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  required
                  value={reqUsername}
                  onChange={(e) => setReqUsername(e.target.value)}
                  placeholder="Desired Username (e.g. alex_g8)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  required
                  type="email"
                  value={reqEmail}
                  onChange={(e) => setReqEmail(e.target.value)}
                  placeholder="Registered Email"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <select
                  value={reqGrade}
                  onChange={(e) => setReqGrade(e.target.value as GradeLevel)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {K12_GRADES.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Request Admin Approval
                </button>
              </form>
            )}

            {tab === 'admin' && (
              <div className="mt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">Admin & Faculty Portal</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Sign in with verified Google account or claim your server-hashed Admin passcode.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAdminGoogle}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2547] py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                  Sign In with Google (Admin / Roster)
                </button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="mx-3 text-[11px] text-slate-400">or Admin Passcode</span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>

                <form onSubmit={handleAdminPasscode} className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {adminClaimed ? 'Enter Admin Passcode' : 'First-Run Setup: Claim Admin Passcode'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    placeholder={adminClaimed ? 'Enter claimed passcode' : 'Choose new Admin passcode (min 4 chars)'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {adminClaimed ? 'Verify Admin Passcode' : 'Claim & Enter Admin Studio'}
                  </button>
                </form>
              </div>
            )}
          </div>

          <p className="mt-6 text-[11px] text-slate-400 text-center">
            HHCA K–12 Unified Campus · Kinder to Grade 12
          </p>
        </div>
      </div>
    </div>
  );
};
