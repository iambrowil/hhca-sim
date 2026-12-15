import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Hammer,
  Home,
  Megaphone,
  Mic,
  PackageSearch,
  ShoppingBag,
  Square,
  ThumbsUp,
  Trophy,
  Users,
} from 'lucide-react';
import { SHOP_CATALOG } from '../data/campusCatalog';
import { playPixelSfx } from '../lib/hardwareApis';
import {
  FLOOR_ORDER,
  K12_GRADES,
  type ClubItem,
  type FloorId,
  type GradeLevel,
  type LostFoundItem,
  type TextbookListing,
  type TownHallPost,
  type TradeSession,
  type UserAccount,
  type VoiceBroadcast,
} from '../types/campus';

interface CommunityHubProps {
  token: string;
  user: UserAccount;
  onUserUpdate: (u: UserAccount) => void;
  onStartDm: (peerId: string, peerName: string) => void;
  onStartTrade: (targetId: string) => void;
  activeTrade: TradeSession | null;
  onSendTradeOffer: (tradeId: string, coins: number, items: Record<string, number>, locked: boolean) => void;
  onCancelTrade: (tradeId: string) => void;
  onLocateFloor: (floor: FloorId) => void;
}

type SubTab = 'shop' | 'dorm' | 'clubs' | 'market' | 'lostfound' | 'voice' | 'directory';

export const CommunityHub: React.FC<CommunityHubProps> = ({
  token,
  user,
  onUserUpdate,
  onStartDm,
  onStartTrade,
  activeTrade,
  onSendTradeOffer,
  onCancelTrade,
  onLocateFloor,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('shop');
  const [clubs, setClubs] = useState<ClubItem[]>([]);
  const [listings, setListings] = useState<TextbookListing[]>([]);
  const [lostFound, setLostFound] = useState<LostFoundItem[]>([]);
  const [posts, setPosts] = useState<TownHallPost[]>([]);
  const [broadcasts, setBroadcasts] = useState<VoiceBroadcast[]>([]);
  const [directory, setDirectory] = useState<Array<Partial<UserAccount> & { online?: boolean; floor?: FloorId | null }>>([]);
  const [leaderboard, setLeaderboard] = useState<{
    topStudents: Array<Partial<UserAccount>>;
    topAdmins: Array<Partial<UserAccount>>;
    houses: Record<string, number>;
  }>({ topStudents: [], topAdmins: [], houses: {} });
  const [feedback, setFeedback] = useState<string | null>(null);

  // Forms
  const [clubName, setClubName] = useState('');
  const [clubDesc, setClubDesc] = useState('');
  const [clubRules, setClubRules] = useState('');
  const [clubColor, setClubColor] = useState('#0F2547');

  const [bookTitle, setBookTitle] = useState('');
  const [bookSubject, setBookSubject] = useState('Mathematics');
  const [bookGrade, setBookGrade] = useState<GradeLevel>(user.gradeLevel);
  const [bookPrice, setBookPrice] = useState(60);

  const [lfTitle, setLfTitle] = useState('');
  const [lfDesc, setLfDesc] = useState('');
  const [lfFloor, setLfFloor] = useState<FloorId>('G');
  const [lfType, setLfType] = useState<'lost' | 'found'>('found');

  const [thTitle, setThTitle] = useState('');
  const [thBody, setThBody] = useState('');
  const [thCat, setThCat] = useState<TownHallPost['category']>('Proposal');

  // Voice PA recording
  const [recording, setRecording] = useState(false);
  const [voiceCaption, setVoiceCaption] = useState('');
  const [voiceFloor, setVoiceFloor] = useState<FloorId | 'ALL'>('ALL');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recStartRef = useRef<number>(0);

  // Dorm editor selection
  const [selectedDormItem, setSelectedDormItem] = useState('dorm_desk');
  const [dirFilter, setDirFilter] = useState('');

  // Trade local draft
  const [tradeCoins, setTradeCoins] = useState(0);
  const [tradeItemId, setTradeItemId] = useState('');
  const [tradeItemQty, setTradeItemQty] = useState(1);

  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

  const loadData = async () => {
    try {
      const [cRes, mRes, lfRes, thRes, dRes, lbRes] = await Promise.all([
        fetch('/api/clubs', { headers }),
        fetch('/api/marketplace', { headers }),
        fetch('/api/lost-found', { headers }),
        fetch('/api/town-hall', { headers }),
        fetch('/api/directory', { headers }),
        fetch('/api/leaderboard', { headers }),
      ]);
      if (cRes.ok) setClubs((await cRes.json()).clubs);
      if (mRes.ok) setListings((await mRes.json()).listings);
      if (lfRes.ok) setLostFound((await lfRes.json()).items);
      if (thRes.ok) {
        const th = await thRes.json();
        setPosts(th.posts);
        setBroadcasts(th.broadcasts);
      }
      if (dRes.ok) setDirectory((await dRes.json()).users);
      if (lbRes.ok) setLeaderboard(await lbRes.json());
    } catch {
      // offline fallback
    }
  };

  useEffect(() => {
    void loadData();
  }, [subTab]);

  const toast = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const buyItem = async (itemId: string) => {
    const res = await fetch('/api/shop/buy', { method: 'POST', headers, body: JSON.stringify({ itemId }) });
    const data = await res.json();
    if (!res.ok) return toast(data.error);
    playPixelSfx('coin');
    onUserUpdate(data.user);
    toast('Item purchased and added to your locker!');
  };

  const craftItem = async (itemId: string) => {
    const res = await fetch('/api/craft', { method: 'POST', headers, body: JSON.stringify({ itemId }) });
    const data = await res.json();
    if (!res.ok) return toast(data.error);
    playPixelSfx('success');
    onUserUpdate(data.user);
    toast('Crafted & equipped upgraded gear (+45 XP)!');
  };

  const updateAvatar = async (patch: Partial<UserAccount['avatar']>) => {
    const res = await fetch('/api/avatar', {
      method: 'POST',
      headers,
      body: JSON.stringify({ avatar: { ...user.avatar, ...patch } }),
    });
    const data = await res.json();
    if (res.ok) onUserUpdate(data.user);
  };

  const placeDormTile = async (gx: number, gy: number) => {
    const existingIdx = user.dormItems.findIndex((d) => d.x === gx && d.y === gy);
    let next = [...user.dormItems];
    if (existingIdx !== -1) {
      next.splice(existingIdx, 1);
    } else {
      if ((user.inventory[selectedDormItem] || 0) <= 0) {
        toast('Buy this furniture piece in the Shop first!');
        return;
      }
      next.push({ instanceId: `${Date.now()}`, itemId: selectedDormItem, x: gx, y: gy });
    }
    const res = await fetch('/api/dorm/save', { method: 'POST', headers, body: JSON.stringify({ dormItems: next }) });
    const data = await res.json();
    if (res.ok) onUserUpdate(data.user);
  };

  const startRecordingPa = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      recStartRef.current = Date.now();
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const durationSec = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
          const res = await fetch('/api/voice-broadcast', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              caption: voiceCaption || 'Campus PA Voice Memo',
              floor: voiceFloor,
              audioDataUrl: reader.result,
              durationSec,
            }),
          });
          if (res.ok) {
            playPixelSfx('success');
            toast('Voice broadcast sent to campus!');
            setVoiceCaption('');
            void loadData();
          } else {
            const err = await res.json();
            toast(err.error || 'Could not send voice memo.');
          }
        };
        reader.readAsDataURL(blob);
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
      setTimeout(() => {
        if (mr.state === 'recording') stopRecordingPa();
      }, 14_000);
    } catch {
      toast('Microphone permission needed to record a PA voice message.');
    }
  };

  const stopRecordingPa = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const ownedDormCatalog = SHOP_CATALOG.filter((i) => i.category === 'dorm');
  const craftableCatalog = SHOP_CATALOG.filter((i) => i.craftRecipe);

  return (
    <div className="space-y-6">
      {feedback && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/50 px-4 py-2.5 text-sm font-medium text-amber-900 dark:text-amber-200">
          {feedback}
        </div>
      )}

      {/* Active Trade Escrow Panel */}
      {activeTrade && activeTrade.status === 'active' && (
        <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-blue-600" />
              Live Trade: {activeTrade.initiatorName} ↔ {activeTrade.targetName}
            </h3>
            <button onClick={() => onCancelTrade(activeTrade.id)} className="text-xs font-semibold text-red-600">
              Cancel Trade
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg bg-white dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800 space-y-2">
              <p className="font-semibold text-slate-800 dark:text-slate-200">Your Offer</p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={user.coins}
                  value={tradeCoins}
                  onChange={(e) => setTradeCoins(Number(e.target.value))}
                  className="w-24 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono"
                />
                <span>Coins</span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={tradeItemId}
                  onChange={(e) => setTradeItemId(e.target.value)}
                  className="flex-1 rounded border border-slate-300 dark:border-slate-700 px-2 py-1"
                >
                  <option value="">Select inventory item...</option>
                  {Object.entries(user.inventory)
                    .filter(([, q]) => q > 0)
                    .map(([id, q]) => (
                      <option key={id} value={id}>
                        {SHOP_CATALOG.find((s) => s.id === id)?.name || id} (x{q})
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={tradeItemQty}
                  onChange={(e) => setTradeItemQty(Number(e.target.value))}
                  className="w-14 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() =>
                    onSendTradeOffer(
                      activeTrade.id,
                      tradeCoins,
                      tradeItemId ? { [tradeItemId]: tradeItemQty } : {},
                      false,
                    )
                  }
                  className="rounded bg-slate-200 dark:bg-slate-800 px-3 py-1.5 font-semibold"
                >
                  Update Offer
                </button>
                <button
                  onClick={() =>
                    onSendTradeOffer(
                      activeTrade.id,
                      tradeCoins,
                      tradeItemId ? { [tradeItemId]: tradeItemQty } : {},
                      true,
                    )
                  }
                  className="rounded bg-emerald-600 text-white px-3 py-1.5 font-semibold"
                >
                  Lock & Confirm
                </button>
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800 space-y-1">
              <p className="font-semibold text-slate-800 dark:text-slate-200">Current Table State</p>
              {Object.entries(activeTrade.offers).map(([uid, off]) => (
                <p key={uid} className="text-slate-600 dark:text-slate-300 font-mono">
                  {uid === user.id ? 'You' : 'Partner'}: {off.coins} coins · {Object.keys(off.items).length} item types ·{' '}
                  {off.locked ? 'LOCKED' : 'editing'}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Segmented Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1.5 border border-slate-200 dark:border-slate-800">
        {(
          [
            ['shop', 'Avatar, Shop & Craft', ShoppingBag],
            ['dorm', 'Dorm Studio', Home],
            ['clubs', 'Clubs', Users],
            ['market', 'Textbooks', BookOpen],
            ['lostfound', 'Lost & Found', PackageSearch],
            ['voice', 'Town Hall & Voice PA', Megaphone],
            ['directory', 'Directory, Rank & Trade', Trophy],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setSubTab(id)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              subTab === id
                ? 'bg-[#0F2547] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* SHOP, AVATAR & CRAFTING */}
      {subTab === 'shop' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-base font-bold">Pixel Avatar Studio</h3>
            <div className="space-y-3 text-xs">
              <div>
                <span className="font-semibold block mb-1">Hair Style</span>
                <div className="flex flex-wrap gap-1.5">
                  {(['short', 'bob', 'spiky', 'ponytail', 'curly'] as const).map((h) => (
                    <button
                      key={h}
                      onClick={() => updateAvatar({ hairStyle: h })}
                      className={`rounded-md px-2.5 py-1 border ${
                        user.avatar.hairStyle === h
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 font-semibold'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="font-semibold block mb-1">Skin</span>
                  <input
                    type="color"
                    value={user.avatar.skinTone}
                    onChange={(e) => updateAvatar({ skinTone: e.target.value })}
                    className="h-8 w-full rounded cursor-pointer"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold block mb-1">Hair</span>
                  <input
                    type="color"
                    value={user.avatar.hairColor}
                    onChange={(e) => updateAvatar({ hairColor: e.target.value })}
                    className="h-8 w-full rounded cursor-pointer"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold block mb-1">Uniform</span>
                  <input
                    type="color"
                    value={user.avatar.uniformColor}
                    onChange={(e) => updateAvatar({ uniformColor: e.target.value })}
                    className="h-8 w-full rounded cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <h4 className="text-sm font-bold flex items-center gap-1.5 mb-2">
                <Hammer className="h-4 w-4 text-amber-600" />
                3F Maker Lab Crafting
              </h4>
              <div className="space-y-2.5">
                {craftableCatalog.map((item) => (
                  <div key={item.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold">{item.name}</span>
                      <span className="text-amber-600 font-semibold">{item.statBonus}</span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-1">
                      Needs:{' '}
                      {Object.entries(item.craftRecipe || {})
                        .map(([m, q]) => `${SHOP_CATALOG.find((s) => s.id === m)?.name || m} (${user.inventory[m] || 0}/${q})`)
                        .join(' · ')}
                    </p>
                    <button
                      onClick={() => craftItem(item.id)}
                      className="mt-2 w-full rounded-md bg-[#0F2547] py-1.5 font-semibold text-white hover:bg-slate-800"
                    >
                      Craft Gear
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold">Campus Outfit, Pet & Material Shop</h3>
              <span className="font-mono text-sm font-bold text-amber-600 tabular-nums">{user.coins} Coins</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SHOP_CATALOG.filter((i) => i.priceCoins > 0).map((item) => {
                const owned = user.inventory[item.id] || 0;
                return (
                  <div key={item.id} className="flex flex-col justify-between rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="h-3.5 w-3.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="text-xs text-slate-400 capitalize">{item.category}</span>
                      </div>
                      <h4 className="mt-2 text-sm font-bold text-slate-900 dark:text-white">{item.name}</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.description}</p>
                      {item.statBonus && <p className="text-[11px] font-semibold text-emerald-600 mt-1">{item.statBonus}</p>}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      <span className="font-mono text-xs font-bold tabular-nums">{item.priceCoins}c · Owned: {owned}</span>
                      <button
                        onClick={() => buyItem(item.id)}
                        className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                      >
                        Buy
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* DORM BUILDER */}
      {subTab === 'dorm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <img
              src="/src/assets/images/hhca_dorm_preview_1797352073863.jpg"
              alt="Cozy Pixel Dorm Room"
              referrerPolicy="no-referrer"
              className="h-40 w-full rounded-lg object-cover border border-slate-200 dark:border-slate-800"
            />
            <div>
              <h3 className="text-base font-bold">Personal Dorm Decorator</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Select owned furniture below, then click any tile on the 8×6 dorm floor to place or remove it.
              </p>
            </div>
            <div className="space-y-2">
              {ownedDormCatalog.map((item) => {
                const count = user.inventory[item.id] || 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedDormItem(item.id)}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                      selectedDormItem === item.id
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 font-semibold'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span>{item.name}</span>
                    <span className="font-mono tabular-nums">x{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold mb-3">{user.displayName}&apos;s Dorm Suite (8×6 Grid)</h3>
            <div className="grid grid-cols-8 gap-1.5 bg-amber-900/15 dark:bg-slate-950 p-3 rounded-xl border border-amber-900/20">
              {Array.from({ length: 48 }).map((_, idx) => {
                const gx = idx % 8;
                const gy = Math.floor(idx / 8);
                const placed = user.dormItems.find((d) => d.x === gx && d.y === gy);
                const meta = placed ? SHOP_CATALOG.find((s) => s.id === placed.itemId) : null;
                return (
                  <button
                    key={idx}
                    onClick={() => placeDormTile(gx, gy)}
                    className="aspect-square rounded-md border border-amber-900/15 dark:border-slate-800 flex flex-col items-center justify-center p-1 text-[10px] font-semibold hover:border-amber-500 transition-colors"
                    style={{ backgroundColor: meta ? meta.color : 'rgba(255,255,255,0.65)' }}
                    title={meta ? `${meta.name} (click to remove)` : 'Empty tile (click to place)'}
                  >
                    {meta ? (
                      <span className="text-white drop-shadow-sm truncate w-full text-center">
                        {meta.name.split(' ')[0]}
                      </span>
                    ) : (
                      <span className="text-slate-300">+</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* CLUBS */}
      {subTab === 'clubs' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/clubs', {
                method: 'POST',
                headers,
                body: JSON.stringify({ name: clubName, description: clubDesc, rules: clubRules, crestColor: clubColor }),
              });
              if (res.ok) {
                setClubName(''); setClubDesc(''); setClubRules('');
                toast('Club created!');
                void loadData();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Start a Campus Club</h3>
            <input required value={clubName} onChange={(e) => setClubName(e.target.value)} placeholder="Club Name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required value={clubDesc} onChange={(e) => setClubDesc(e.target.value)} placeholder="Short Description" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <textarea required rows={3} value={clubRules} onChange={(e) => setClubRules(e.target.value)} placeholder="Custom Club Rules..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <label className="flex items-center justify-between text-xs font-semibold">
              <span>Crest Color</span>
              <input type="color" value={clubColor} onChange={(e) => setClubColor(e.target.value)} className="h-7 w-14 rounded" />
            </label>
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">Create Club</button>
          </form>

          <div className="lg:col-span-8 space-y-4">
            {clubs.map((club) => {
              const joined = club.members.includes(user.id);
              return (
                <div key={club.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="h-9 w-9 rounded-lg shrink-0" style={{ backgroundColor: club.crestColor }} />
                      <div>
                        <h4 className="text-base font-bold">{club.name}</h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Led by {club.ownerName} · {club.members.length} members
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await fetch(`/api/clubs/${club.id}/join`, { method: 'POST', headers });
                        void loadData();
                      }}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                        joined ? 'border border-slate-300 dark:border-slate-700' : 'bg-amber-600 text-white'
                      }`}
                    >
                      {joined ? 'Leave Club' : 'Join Club'}
                    </button>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{club.description}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Rules: {club.rules}</p>
                  {club.announcements[0] && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs">
                      Latest: <span className="font-semibold">{club.announcements[0].author}:</span> {club.announcements[0].text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* USED TEXTBOOK MARKETPLACE */}
      {subTab === 'market' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/marketplace', {
                method: 'POST',
                headers,
                body: JSON.stringify({ title: bookTitle, subject: bookSubject, gradeLevel: bookGrade, priceCoins: bookPrice }),
              });
              if (res.ok) {
                setBookTitle('');
                toast('Textbook listed on HHCA Exchange!');
                void loadData();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Sell Used Textbook</h3>
            <input required value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} placeholder="Book Title" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input required value={bookSubject} onChange={(e) => setBookSubject(e.target.value)} placeholder="Subject" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <select value={bookGrade} onChange={(e) => setBookGrade(e.target.value as GradeLevel)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {K12_GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <input type="number" min={5} max={5000} value={bookPrice} onChange={(e) => setBookPrice(Number(e.target.value))} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono" />
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">List Textbook</button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {listings.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.gradeLevel} · {item.subject} · {item.condition}
                  </p>
                  <h4 className="mt-1 text-sm font-bold">{item.title}</h4>
                  <p className="text-xs text-slate-500 mt-1">Seller: {item.sellerName}</p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3">
                  <span className="font-mono text-sm font-bold text-amber-600 tabular-nums">{item.priceCoins} Coins</span>
                  {item.status === 'open' && item.sellerId !== user.id ? (
                    <button
                      onClick={async () => {
                        const res = await fetch(`/api/marketplace/${item.id}/buy`, { method: 'POST', headers });
                        const data = await res.json();
                        if (!res.ok) return toast(data.error);
                        playPixelSfx('coin');
                        onUserUpdate(data.user);
                        toast('Textbook purchased!');
                        void loadData();
                      }}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Buy Book
                    </button>
                  ) : (
                    <span className="text-xs font-semibold text-slate-400">
                      {item.status === 'sold' ? `Sold to ${item.buyerName}` : 'Your Listing'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* LOST & FOUND */}
      {subTab === 'lostfound' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await fetch('/api/lost-found', {
                method: 'POST',
                headers,
                body: JSON.stringify({ title: lfTitle, description: lfDesc, floor: lfFloor, locationNote: lfFloor, type: lfType }),
              });
              if (res.ok) {
                setLfTitle(''); setLfDesc('');
                toast('Posted to Lost & Found Board!');
                void loadData();
              }
            }}
            className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold">Report Lost or Found Item</h3>
            <div className="flex gap-2 text-xs">
              {(['found', 'lost'] as const).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => setLfType(t)}
                  className={`flex-1 rounded-lg py-1.5 font-semibold border ${lfType === t ? 'bg-[#0F2547] text-white border-[#0F2547]' : 'border-slate-300 dark:border-slate-700'}`}
                >
                  {t === 'found' ? 'I Found Something' : 'I Lost Something'}
                </button>
              ))}
            </div>
            <input required value={lfTitle} onChange={(e) => setLfTitle(e.target.value)} placeholder="Item Name" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <select value={lfFloor} onChange={(e) => setLfFloor(e.target.value as FloorId)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
              {FLOOR_ORDER.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <textarea rows={2} value={lfDesc} onChange={(e) => setLfDesc(e.target.value)} placeholder="Where was it seen?" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">Post Item</button>
          </form>

          <div className="lg:col-span-8 space-y-3">
            {lostFound.map((item) => (
              <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">
                    {item.type.toUpperCase()} · Floor {item.floor} · Reported by {item.reporterName}
                  </p>
                  <h4 className="text-sm font-bold mt-0.5">{item.title}</h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{item.description}</p>
                </div>
                {item.status === 'open' ? (
                  <button
                    onClick={async () => {
                      await fetch(`/api/lost-found/${item.id}/claim`, { method: 'POST', headers });
                      void loadData();
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold shrink-0"
                  >
                    Mark Claimed
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-emerald-600 shrink-0">Claimed by {item.claimedBy}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TOWN HALL & VOICE PA BROADCASTS */}
      {subTab === 'voice' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            {/* Voice Intercom PA Recorder */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-base font-bold flex items-center gap-2">
                <Mic className="h-4 w-4 text-amber-600" />
                Student Voice PA Broadcast
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Record a real audio voice message (up to 15s) to broadcast across a floor or the whole campus.
              </p>
              <input
                value={voiceCaption}
                onChange={(e) => setVoiceCaption(e.target.value)}
                placeholder="Broadcast caption (e.g. Robotics meeting now!)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
              <select
                value={voiceFloor}
                onChange={(e) => setVoiceFloor(e.target.value as FloorId | 'ALL')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="ALL">All Campus Floors</option>
                {FLOOR_ORDER.map((f) => <option key={f} value={f}>Floor {f} Only</option>)}
              </select>
              {!recording ? (
                <button
                  onClick={startRecordingPa}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700"
                >
                  <Mic className="h-4 w-4" />
                  Record & Broadcast Voice
                </button>
              ) : (
                <button
                  onClick={stopRecordingPa}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 py-2.5 text-sm font-semibold text-white"
                >
                  <Square className="h-4 w-4" />
                  Stop & Send Broadcast
                </button>
              )}
            </div>

            {/* Town Hall Proposal Form */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await fetch('/api/town-hall', {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ title: thTitle, body: thBody, category: thCat }),
                });
                if (res.ok) {
                  setThTitle(''); setThBody('');
                  toast('Published to Student Town Hall!');
                  void loadData();
                }
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <h3 className="text-base font-bold">Student Town Hall Podium</h3>
              <select value={thCat} onChange={(e) => setThCat(e.target.value as TownHallPost['category'])} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm">
                <option value="Proposal">Campus Proposal</option>
                <option value="Announcement">Student Announcement</option>
                <option value="Shoutout">Peer Shoutout</option>
              </select>
              <input required value={thTitle} onChange={(e) => setThTitle(e.target.value)} placeholder="Headline" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
              <textarea required rows={3} value={thBody} onChange={(e) => setThBody(e.target.value)} placeholder="Share your voice with HHCA..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
              <button type="submit" className="w-full rounded-lg bg-[#0F2547] py-2 text-sm font-semibold text-white">Post Announcement</button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {broadcasts.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h4 className="text-sm font-bold">Recent Voice Broadcasts</h4>
                {broadcasts.map((b) => (
                  <div key={b.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/70 p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold">{b.authorName} · {b.gradeLevel}</span>
                      <span className="text-slate-500">Target: {b.floor} · {b.durationSec}s</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300">{b.caption}</p>
                    <audio controls src={b.audioDataUrl} className="w-full h-8" />
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3">
              {posts.map((p) => (
                <div key={p.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">{p.category} · {p.authorName} ({p.gradeLevel})</p>
                    <h4 className="text-sm font-bold mt-0.5">{p.title}</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{p.body}</p>
                  </div>
                  <button
                    onClick={async () => {
                      await fetch(`/api/town-hall/${p.id}/upvote`, { method: 'POST', headers });
                      void loadData();
                    }}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono font-semibold shrink-0"
                  >
                    <ThumbsUp className="h-3.5 w-3.5 text-amber-600" />
                    {p.upvotes.length}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* DIRECTORY, LEADERBOARD & TRADING */}
      {subTab === 'directory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-bold">K–12 Student & Staff Directory</h3>
              <input
                value={dirFilter}
                onChange={(e) => setDirFilter(e.target.value)}
                placeholder="Search name or grade..."
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
              />
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {directory
                .filter((u) =>
                  `${u.displayName} ${u.gradeLevel} ${u.house}`.toLowerCase().includes(dirFilter.toLowerCase()),
                )
                .map((u) => (
                  <div key={u.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {u.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {u.gradeLevel} · House {u.house} · {u.online ? `On Floor ${u.floor}` : 'Offline'}
                      </p>
                    </div>
                    {u.id !== user.id && (
                      <div className="flex items-center gap-1.5">
                        {u.online && u.floor && (
                          <button
                            onClick={() => onLocateFloor(u.floor!)}
                            className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold"
                          >
                            Find ({u.floor})
                          </button>
                        )}
                        <button
                          onClick={() => onStartDm(u.id!, u.displayName || 'Peer')}
                          className="rounded-md bg-[#0F2547] px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          DM
                        </button>
                        {u.online && (
                          <button
                            onClick={() => onStartTrade(u.id!)}
                            className="rounded-md bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white"
                          >
                            Trade
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-base font-bold mb-3">HHCA House Cup Standings</h3>
              <div className="space-y-2 text-xs">
                {Object.entries(leaderboard.houses)
                  .sort((a, b) => b[1] - a[1])
                  .map(([house, pts]) => (
                    <div key={house} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="font-semibold">House {house}</span>
                      <span className="font-mono font-bold tabular-nums">{pts} XP</span>
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-base font-bold mb-3">Top K–12 Scholars & Admins</h3>
              <div className="space-y-2 text-xs">
                {leaderboard.topStudents.map((s, idx) => (
                  <div key={s.id} className="flex items-center justify-between py-1">
                    <span>
                      <span className="font-mono text-slate-400 mr-2">{idx + 1}.</span>
                      <span className="font-semibold">{s.displayName}</span> · {s.gradeLevel}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-amber-600">{s.xp} XP</span>
                  </div>
                ))}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-2 mt-2">
                  <p className="text-[11px] font-semibold text-slate-400 mb-1">Active Admins</p>
                  {leaderboard.topAdmins.map((a) => (
                    <div key={a.id} className="flex items-center justify-between py-1">
                      <span className="font-semibold">{a.displayName}</span>
                      <span className="font-mono tabular-nums">{a.xp} XP</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
