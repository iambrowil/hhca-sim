/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Building2,
  Compass,
  DoorOpen,
  Eye,
  Gamepad2,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Moon,
  Navigation,
  Send,
  Shield,
  SlidersHorizontal,
  Sun,
  Users,
  ZoomIn,
} from 'lucide-react';
import { AcademicsWellnessHub } from './components/AcademicsWellnessHub';
import { AdminStudio } from './components/AdminStudio';
import { CommunityHub } from './components/CommunityHub';
import { EntryGate } from './components/EntryGate';
import { MiniGameModal } from './components/MiniGameModal';
import { ModifiableJoystick } from './components/ModifiableJoystick';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { getOutsideDoorSpot, PixelCampusCanvas, type JoystickVector } from './components/PixelCampusCanvas';
import { ThreeBuildingExplorer } from './components/ThreeBuildingExplorer';
import { DEFAULT_BUILDING_CONFIG, getScheduleForGrade } from './data/campusCatalog';
import { useProximityVoice } from './hooks/useProximityVoice';
import { testFirestoreConnection } from './lib/firebase';
import {
  loadOfflineCampusCache,
  playPixelSfx,
  saveOfflineCampusCache,
  showLocalCampusNotification,
} from './lib/hardwareApis';
import { computeCampusRoute, computeEvacuationRoute, type WaypointStep } from './lib/pathfinding';
import {
  FLOOR_LABELS,
  FLOOR_ORDER,
  type BuildingConfig,
  type CampusRoom,
  type ChaosState,
  type ChatMessage,
  type DayPhase,
  type EmergencyState,
  type FloorId,
  type LivePlayer,
  type TradeSession,
  type UserAccount,
  type WeatherType,
} from './types/campus';

class AppErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6 text-center">
          <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Something went wrong</h2>
            <p className="mt-2 text-xs text-slate-600">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-[#0F2547] px-4 py-2 text-xs font-semibold text-white"
            >
              Reload Campus
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type MainSection = 'campus' | '3d' | 'community' | 'academics' | 'admin';

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [section, setSection] = useState<MainSection>('campus');

  // Bootstrap config
  const [building, setBuilding] = useState<BuildingConfig>(DEFAULT_BUILDING_CONFIG);
  const [adminClaimed, setAdminClaimed] = useState(false);
  const [vapidKey, setVapidKey] = useState('');
  const [demoStudents, setDemoStudents] = useState<Array<{ username: string; displayName: string; gradeLevel: UserAccount['gradeLevel']; house: string; code: string }>>([]);

  // Real-time campus state
  const [floor, setFloor] = useState<FloorId>('G');
  const [players, setPlayers] = useState<LivePlayer[]>([]);
  const [occupancy, setOccupancy] = useState<Record<string, number>>({});
  const [chaos, setChaos] = useState<ChaosState>({
    lowGravity: false,
    discoLights: false,
    giantMode: false,
    tinyMode: false,
    speedBoost: false,
    bannerText: null,
    bannerExpiresAt: 0,
    coinDrops: [],
    weatherOverride: null,
    phaseOverride: null,
  });
  const [emergency, setEmergency] = useState<EmergencyState>({
    active: false,
    type: 'normal',
    message: 'All campus zones normal.',
    assemblyPoint: 'Ground Floor Courtyard',
    triggeredAt: null,
  });
  const [timeWeather, setTimeWeather] = useState<{ phase: DayPhase; weather: WeatherType; clockLabel?: string }>({
    phase: 'morning',
    weather: 'sunny',
  });

  // Navigation, Chat, Voice & Mini-games
  const [targetRoomId, setTargetRoomId] = useState<string>('');
  const [chatChannel, setChatChannel] = useState<'global' | 'proximity' | 'dm'>('global');
  const [dmTarget, setDmTarget] = useState<{ id: string; name: string } | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [activeMiniGame, setActiveMiniGame] = useState<'basketball' | 'trivia' | 'canteen' | null>(null);
  const [activeTrade, setActiveTrade] = useState<TradeSession | null>(null);
  const [dpadDir, setDpadDir] = useState<{ dx: number; dy: number } | null>(null);
  const [joystickVec, setJoystickVec] = useState<JoystickVector | null>(null);
  const [showJoystickCustomizer, setShowJoystickCustomizer] = useState(false);
  const [insideRoom, setInsideRoom] = useState<CampusRoom | null>(null);
  const [cameraMode, setCameraMode] = useState<'closeup' | 'overview'>('closeup');
  const [dockFloor, setDockFloor] = useState<FloorId>('G');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [campusToast, setCampusToast] = useState<string | null>(null);

  useEffect(() => {
    setDockFloor(floor);
  }, [floor]);

  const wsRef = useRef<WebSocket | null>(null);
  const campusStageRef = useRef<HTMLDivElement | null>(null);
  const voiceSignalHandlerRef = useRef<((fromId: string, signal: unknown) => void) | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        await campusStageRef.current?.requestFullscreen?.();
      } catch {
        // Fallback fixed viewport fullscreen remains active cleanly on iFrames / Android WebViews
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => (prev ? false : prev));
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.code === 'KeyF') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.code === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [isFullscreen, toggleFullscreen]);

  // Initial connection check + bootstrap
  useEffect(() => {
    void testFirestoreConnection();
    fetch('/api/bootstrap')
      .then((r) => r.json())
      .then((data) => {
        if (data.building) setBuilding(data.building);
        setAdminClaimed(Boolean(data.adminClaimed));
        setVapidKey(data.vapidPublicKey || '');
        if (data.demoStudents) setDemoStudents(data.demoStudents);
        if (data.timeWeather) setTimeWeather(data.timeWeather);
        if (data.emergency) setEmergency(data.emergency);
        if (data.chaos) setChaos(data.chaos);
      })
      .catch(() => {
        const cached = loadOfflineCampusCache();
        if (cached?.building) setBuilding(cached.building);
      });
  }, []);

  // Cache offline schedule whenever authenticated
  useEffect(() => {
    if (!user) return;
    saveOfflineCampusCache({
      grade: user.gradeLevel,
      schedule: getScheduleForGrade(user.gradeLevel),
      building,
    });
  }, [user, building]);

  const sendWs = useCallback((event: string, data?: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ event, data }));
    }
  }, []);

  // WebSocket Lifecycle with auto-reconnect
  useEffect(() => {
    if (!token || !user) return;
    let closedByUser = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { event: string; data: unknown };
          switch (msg.event) {
            case 'init': {
              const d = msg.data as {
                players: LivePlayer[];
                occupancy: Record<string, number>;
                chaos: ChaosState;
                emergency: EmergencyState;
                building: BuildingConfig;
                chatHistory: ChatMessage[];
                timeWeather: { phase: DayPhase; weather: WeatherType; clockLabel?: string };
              };
              setPlayers(d.players);
              setOccupancy(d.occupancy);
              setChaos(d.chaos);
              setEmergency(d.emergency);
              setBuilding(d.building);
              setChatMessages(d.chatHistory);
              setTimeWeather(d.timeWeather);
              break;
            }
            case 'player:joined': {
              const p = msg.data as LivePlayer;
              setPlayers((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p]));
              break;
            }
            case 'player:left': {
              const { id } = msg.data as { id: string };
              setPlayers((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'player:moved': {
              const m = msg.data as { id: string; floor: FloorId; x: number; y: number; dir: LivePlayer['dir']; roomId: string | null };
              setPlayers((prev) => prev.map((p) => (p.id === m.id ? { ...p, ...m } : p)));
              break;
            }
            case 'player:updated': {
              const u = msg.data as LivePlayer;
              setPlayers((prev) => prev.map((p) => (p.id === u.id ? u : p)));
              break;
            }
            case 'players:sync': {
              setPlayers(msg.data as LivePlayer[]);
              break;
            }
            case 'occupancy:updated': {
              setOccupancy(msg.data as Record<string, number>);
              break;
            }
            case 'chaos:updated': {
              setChaos(msg.data as ChaosState);
              break;
            }
            case 'emergency:updated': {
              const em = msg.data as EmergencyState;
              setEmergency(em);
              if (em.active) {
                playPixelSfx('alert');
                showLocalCampusNotification('HHCA Emergency Alert', em.message);
              }
              break;
            }
            case 'building:updated': {
              setBuilding(msg.data as BuildingConfig);
              break;
            }
            case 'time:updated': {
              setTimeWeather(msg.data as { phase: DayPhase; weather: WeatherType; clockLabel?: string });
              break;
            }
            case 'chat:message': {
              const cm = msg.data as ChatMessage;
              setChatMessages((prev) => [...prev.slice(-80), cm]);
              break;
            }
            case 'self:updated': {
              setUser(msg.data as UserAccount);
              playPixelSfx('coin');
              break;
            }
            case 'trade:state': {
              const tr = msg.data as TradeSession;
              setActiveTrade(tr);
              if (tr.status === 'completed') {
                playPixelSfx('success');
                setCampusToast('Multiplayer trade completed!');
                setTimeout(() => setActiveTrade(null), 1500);
              } else if (tr.status === 'cancelled') {
                setActiveTrade(null);
              }
              break;
            }
            case 'voice:broadcast': {
              const bc = msg.data as { authorName: string; caption: string };
              setCampusToast(`Voice PA from ${bc.authorName}: ${bc.caption}`);
              setTimeout(() => setCampusToast(null), 4000);
              break;
            }
            case 'webrtc:signal': {
              const sig = msg.data as { fromId: string; signal: unknown };
              voiceSignalHandlerRef.current?.(sig.fromId, sig.signal);
              break;
            }
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!closedByUser) {
          reconnectTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [token, user?.id]);

  // WebRTC Proximity Voice
  const sendVoiceSignal = useCallback(
    (targetId: string, signal: unknown) => {
      sendWs('webrtc:signal', { targetId, signal });
    },
    [sendWs],
  );

  const { activePeers, micError, handleSignal } = useProximityVoice({
    selfId: user?.id || null,
    players,
    enabled: voiceEnabled,
    sendSignal: sendVoiceSignal,
  });

  useEffect(() => {
    voiceSignalHandlerRef.current = handleSignal as (fromId: string, signal: unknown) => void;
  }, [handleSignal]);

  const selfLive = useMemo(() => players.find((p) => p.id === user?.id), [players, user?.id]);
  const selfRoom = useMemo(
    () => building.rooms.find((r) => r.id === selfLive?.roomId) || null,
    [building.rooms, selfLive?.roomId],
  );

  // Compute A* Route or Emergency Evacuation Route
  const routeSteps: WaypointStep[] = useMemo(() => {
    const pos = selfLive ? { x: selfLive.x, y: selfLive.y } : { x: 6, y: 14 };
    if (emergency.active) {
      return computeEvacuationRoute(building, floor, pos);
    }
    if (targetRoomId) {
      const target = building.rooms.find((r) => r.id === targetRoomId);
      if (target) return computeCampusRoute(building, floor, pos, target);
    }
    return [];
  }, [building, floor, selfLive?.x, selfLive?.y, targetRoomId, emergency.active]);

  const changeFloor = (nextFloor: FloorId) => {
    setInsideRoom(null);
    setFloor(nextFloor);
    setDockFloor(nextFloor);
    const stairs = building.rooms.find((r) => r.floor === nextFloor && (r.category === 'stairs' || r.category === 'lobby'));
    const nx = stairs ? stairs.doorX : 25;
    const ny = stairs ? Math.max(1, stairs.doorY - 1.2) : 11;
    sendWs('player:move', { floor: nextFloor, x: nx, y: ny, dir: 'down' });
  };

  const teleportToRoom = (rm: CampusRoom) => {
    setFloor(rm.floor);
    setDockFloor(rm.floor);
    setInsideRoom(rm);
    playPixelSfx('step');
    sendWs('player:move', {
      floor: rm.floor,
      x: rm.x + rm.w / 2,
      y: rm.y + rm.h / 2,
      dir: 'up',
    });
    setCampusToast(`Teleported inside ${rm.name} (${rm.floor})`);
    setTimeout(() => setCampusToast(null), 2600);
  };

  const handleRoomAction = (roomId: string) => {
    const rm = building.rooms.find((r) => r.id === roomId);
    if (!rm) return;
    if (rm.minigameId) {
      setActiveMiniGame(rm.minigameId);
    } else if (rm.category === 'stairs' || rm.category === 'elevator') {
      const idx = FLOOR_ORDER.indexOf(floor);
      const next = FLOOR_ORDER[(idx + 1) % FLOOR_ORDER.length];
      changeFloor(next);
    }
  };

  const handleMiniGameFinish = async (score: number) => {
    if (!token) return;
    const res = await fetch('/api/minigame/reward', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ score }),
    });
    if (res.ok) {
      const data = await res.json();
      setUser(data.user);
      playPixelSfx('success');
      setCampusToast(`Earned +${data.coinsEarned} Coins & +${data.xpEarned} XP!`);
      setTimeout(() => setCampusToast(null), 3500);
    }
    setActiveMiniGame(null);
  };

  const sendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    sendWs('chat:send', {
      channel: chatChannel,
      text: chatInput,
      recipientId: chatChannel === 'dm' ? dmTarget?.id : undefined,
    });
    setChatInput('');
  };

  const sendQuickSpeech = (text: string) => {
    sendWs('chat:send', { channel: 'global', text });
    playPixelSfx('step');
  };

  const signOut = () => {
    wsRef.current?.close();
    setToken(null);
    setUser(null);
    setPlayers([]);
    setVoiceEnabled(false);
  };

  if (!token || !user) {
    return (
      <AppErrorBoundary>
        <EntryGate
          building={building}
          adminClaimed={adminClaimed}
          demoStudents={demoStudents}
          onAuthenticated={(tok, u) => {
            setToken(tok);
            setUser(u);
          }}
        />
        <OfflineIndicator />
      </AppErrorBoundary>
    );
  }

  const navItems: Array<{ id: MainSection; label: string }> = [
    { id: 'campus', label: 'Campus' },
    { id: '3d', label: '3D Building' },
    { id: 'community', label: 'Community' },
    { id: 'academics', label: 'Academics' },
    ...(user.role === 'admin' ? [{ id: 'admin' as const, label: 'Admin' }] : []),
  ];

  const onStairsOrElevator = selfRoom?.category === 'stairs' || selfRoom?.category === 'elevator';

  return (
    <AppErrorBoundary>
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-3">
            {/* Zone 1: Single-line Brand Wordmark */}
            <button
              onClick={() => setSection('campus')}
              className="text-base sm:text-lg font-bold tracking-tight text-[#0F2547] dark:text-white whitespace-nowrap shrink-0"
            >
              {building.shortName} Campus
            </button>

            {/* Zone 2: Clean Single-Line Text Nav Links (Desktop & Tablet) */}
            <nav className="hidden md:flex items-center gap-6 overflow-x-auto text-sm font-medium">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
                    section === item.id
                      ? 'text-[#0F2547] dark:text-amber-400 font-semibold border-b-2 border-amber-500'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            {/* Zone 3: 1 Primary Action */}
            <button
              onClick={signOut}
              className="rounded-lg bg-[#0F2547] px-3 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Sign Out ({user.username})
            </button>
          </div>
        </header>

        {/* Secondary Workspace Utility Bar */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-white">{user.displayName}</span>
              <span aria-hidden="true">·</span>
              <span>{user.gradeLevel}</span>
              <span aria-hidden="true">·</span>
              <span>House {user.house}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                {user.coins} Coins
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono font-semibold tabular-nums">{user.xp} XP</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">
                {timeWeather.phase} / {timeWeather.weather}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <PWAInstallButton />
              <button
                onClick={() => setDarkMode((d) => !d)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                aria-label="Toggle theme"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
                {darkMode ? 'Light' : 'Dark'}
              </button>
            </div>
          </div>
        </div>

        {/* Emergency & Admin Chaos Live Banners */}
        {emergency.active && (
          <div className="bg-red-600 text-white px-6 py-3">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 text-xs font-semibold">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  EMERGENCY ({emergency.type.replace('_', ' ').toUpperCase()}): {emergency.message} · Assembly:{' '}
                  {emergency.assemblyPoint}
                </span>
              </div>
              <button
                onClick={() => setSection('campus')}
                className="rounded bg-white px-2.5 py-1 text-red-700 font-bold"
              >
                Follow Exit Route
              </button>
            </div>
          </div>
        )}

        {chaos.bannerText && chaos.bannerExpiresAt > Date.now() && (
          <div className="bg-amber-500 text-slate-950 px-6 py-2 text-center text-xs font-bold">
            ADMIN EVENT: {chaos.bannerText}
          </div>
        )}

        {campusToast && (
          <div className="mx-auto max-w-[1440px] px-6 pt-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/50 px-4 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
              {campusToast}
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="mx-auto max-w-[1440px] px-3 py-4 sm:p-6 pb-24 md:pb-6">
          {section === 'campus' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
              {/* Left: 2D Pixel Campus & Navigation */}
              <div className="lg:col-span-8 space-y-3 sm:space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 sm:p-3">
                  {/* 5-Level Floor Switcher */}
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto">
                    {FLOOR_ORDER.map((f) => (
                      <button
                        key={f}
                        onClick={() => changeFloor(f)}
                        className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                          floor === f
                            ? 'bg-[#0F2547] text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  {/* A* Virtual Map Wayfinder + Fullscreen */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <Navigation className="h-4 w-4 text-blue-600 shrink-0" />
                      <select
                        value={targetRoomId}
                        onChange={(e) => setTargetRoomId(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium max-w-[175px] sm:max-w-[230px]"
                      >
                        <option value="">Navigate to room...</option>
                        {building.rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            [{r.floor}] {r.name}
                          </option>
                        ))}
                      </select>
                      {targetRoomId && (
                        <button
                          onClick={() => setTargetRoomId('')}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setCameraMode((m) => (m === 'closeup' ? 'overview' : 'closeup'))}
                      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        cameraMode === 'closeup'
                          ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-500/60 dark:bg-amber-950/50 dark:text-amber-200'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                      title="Switch between Close-Up RPG Camera and Full Floor Overview"
                    >
                      {cameraMode === 'closeup' ? <ZoomIn className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>{cameraMode === 'closeup' ? 'Close-Up' : 'Overview'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      className="flex items-center gap-1.5 rounded-lg bg-[#0F2547] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      title="Toggle Fullscreen (F)"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Fullscreen</span>
                    </button>
                  </div>
                </div>

                {/* Room Teleport Status, Wayfinder or Mini-Game Strip */}
                {(routeSteps.length > 0 || insideRoom || selfRoom?.minigameId || onStairsOrElevator) && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-4 py-2 text-xs">
                    <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                      <MapPin className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>
                        {insideRoom
                          ? `Inside Room: ${insideRoom.name} (${insideRoom.floor}) · Walk to green Exit Mat or press E`
                          : routeSteps.length > 0
                            ? routeSteps.map((s) => s.instruction).join(' → ')
                            : `Near: ${selfRoom?.name}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {insideRoom && (
                        <button
                          type="button"
                          onClick={() => {
                            const out = getOutsideDoorSpot(insideRoom, building.gridWidth, building.gridHeight);
                            setInsideRoom(null);
                            sendWs('player:move', { floor, x: out.x, y: out.y, dir: 'down' });
                          }}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                        >
                          <DoorOpen className="h-3.5 w-3.5" />
                          Exit Room
                        </button>
                      )}
                      {(insideRoom?.minigameId || selfRoom?.minigameId) && (
                        <button
                          onClick={() => setActiveMiniGame((insideRoom?.minigameId || selfRoom?.minigameId)!)}
                          className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          <Gamepad2 className="h-3.5 w-3.5" />
                          Play Mini-Game
                        </button>
                      )}
                      {onStairsOrElevator && (
                        <div className="flex items-center gap-1">
                          {FLOOR_ORDER.indexOf(floor) < FLOOR_ORDER.length - 1 && (
                            <button
                              onClick={() => changeFloor(FLOOR_ORDER[FLOOR_ORDER.indexOf(floor) + 1])}
                              className="rounded-lg bg-[#0F2547] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              Go Up ({FLOOR_ORDER[FLOOR_ORDER.indexOf(floor) + 1]})
                            </button>
                          )}
                          {FLOOR_ORDER.indexOf(floor) > 0 && (
                            <button
                              onClick={() => changeFloor(FLOOR_ORDER[FLOOR_ORDER.indexOf(floor) - 1])}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold"
                            >
                              Go Down ({FLOOR_ORDER[FLOOR_ORDER.indexOf(floor) - 1]})
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 2D Pixel Art World + Modifiable Joystick + Bottom Room Teleport Dock + Fullscreen Stage */}
                <div
                  ref={campusStageRef}
                  className={
                    isFullscreen
                      ? 'fixed inset-0 z-50 flex flex-col bg-slate-950 text-white'
                      : 'relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm'
                  }
                >
                  {isFullscreen && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2 text-xs">
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {FLOOR_ORDER.map((f) => (
                          <button
                            key={f}
                            onClick={() => changeFloor(f)}
                            className={`px-2.5 py-1 rounded-md font-semibold ${
                              floor === f ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                        {insideRoom && (
                          <button
                            onClick={() => {
                              const out = getOutsideDoorSpot(insideRoom, building.gridWidth, building.gridHeight);
                              setInsideRoom(null);
                              sendWs('player:move', { floor, x: out.x, y: out.y, dir: 'down' });
                            }}
                            className="ml-1 flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                          >
                            <DoorOpen className="h-3.5 w-3.5" />
                            Walk Hallway
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {['Hey!', "What's up?", 'GG!'].map((phrase) => (
                          <button
                            key={phrase}
                            type="button"
                            onClick={() => sendQuickSpeech(phrase)}
                            className="hidden sm:inline-flex rounded-md bg-slate-800 hover:bg-slate-700 px-2 py-1 font-medium text-slate-100"
                          >
                            {phrase}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setCameraMode((m) => (m === 'closeup' ? 'overview' : 'closeup'))}
                          className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                            cameraMode === 'closeup' ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
                          }`}
                          title="Switch Camera Zoom"
                        >
                          {cameraMode === 'closeup' ? <ZoomIn className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          <span className="hidden sm:inline">{cameraMode === 'closeup' ? 'Close-Up' : 'Overview'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !voiceEnabled;
                            setVoiceEnabled(next);
                            sendWs('voice:toggle', { enabled: next });
                          }}
                          className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                            voiceEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          {voiceEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                          <span className="hidden sm:inline">{voiceEnabled ? 'Mic On' : 'Voice'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowJoystickCustomizer((s) => !s)}
                          className="flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 font-semibold text-slate-100"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Joystick</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleFullscreen()}
                          className="flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 font-semibold text-white"
                        >
                          <Minimize2 className="h-3.5 w-3.5" />
                          Exit
                        </button>
                      </div>
                    </div>
                  )}

                  <div className={isFullscreen ? 'relative flex-1 min-h-0 flex items-center justify-center p-1 sm:p-2' : 'relative'}>
                    <PixelCampusCanvas
                      building={building}
                      floor={floor}
                      insideRoom={insideRoom}
                      selfId={user.id}
                      players={players}
                      occupancy={occupancy}
                      chaos={chaos}
                      emergency={emergency}
                      timeWeather={timeWeather}
                      routeSteps={routeSteps}
                      chatMessages={chatMessages}
                      onMove={(x, y, dir) => sendWs('player:move', { floor, x, y, dir })}
                      onEnterRoom={(rm) => {
                        setInsideRoom(rm);
                        playPixelSfx('step');
                        sendWs('player:move', {
                          floor: rm.floor,
                          x: rm.x + rm.w / 2,
                          y: rm.y + rm.h / 2,
                          dir: 'up',
                        });
                      }}
                      onExitRoom={(ex, ey) => {
                        setInsideRoom(null);
                        playPixelSfx('step');
                        sendWs('player:move', { floor, x: ex, y: ey, dir: 'down' });
                      }}
                      onFloorStep={changeFloor}
                      onCollectCoin={(dropId) => sendWs('chaos:collect_coin', { dropId })}
                      onRoomAction={handleRoomAction}
                      dpadDir={dpadDir}
                      joystickInput={joystickVec}
                      isFullscreen={isFullscreen}
                      cameraMode={cameraMode}
                    />
                    <ModifiableJoystick
                      onChange={setJoystickVec}
                      showCustomizer={showJoystickCustomizer}
                      onToggleCustomizer={() => setShowJoystickCustomizer((s) => !s)}
                    />
                    {!isFullscreen && (
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900/75 text-white shadow hover:bg-slate-900"
                        title="Fullscreen Campus (F)"
                        aria-label="Enter Fullscreen"
                      >
                        <Maximize2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  {/* rooms.xyz-style Bottom Room Teleport Dock (normal + fullscreen) */}
                  <div
                    className={`border-t px-2.5 sm:px-3 py-2 space-y-2 ${
                      isFullscreen
                        ? 'border-slate-800 bg-slate-900/95 text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wider shrink-0 mr-1 ${
                            isFullscreen ? 'text-amber-400' : 'text-[#0F2547] dark:text-amber-400'
                          }`}
                        >
                          Teleport To
                        </span>
                        {FLOOR_ORDER.map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setDockFloor(f)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-bold shrink-0 transition-colors ${
                              dockFloor === f
                                ? isFullscreen
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-[#0F2547] text-white dark:bg-amber-500 dark:text-slate-950'
                                : isFullscreen
                                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                  : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {f}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {insideRoom ? (
                          <button
                            type="button"
                            onClick={() => {
                              const out = getOutsideDoorSpot(insideRoom, building.gridWidth, building.gridHeight);
                              setInsideRoom(null);
                              playPixelSfx('step');
                              sendWs('player:move', { floor, x: out.x, y: out.y, dir: 'down' });
                            }}
                            className="flex min-h-[34px] items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <DoorOpen className="h-3.5 w-3.5" />
                            <span>Walk Hallway</span>
                          </button>
                        ) : (
                          <span className={`text-[11px] font-medium ${isFullscreen ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {FLOOR_LABELS[dockFloor]}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 touch-pan-x">
                      {building.rooms
                        .filter((r) => r.floor === dockFloor)
                        .map((rm) => {
                          const isCurrent = insideRoom?.id === rm.id;
                          const count = occupancy[rm.id] || 0;
                          const dotColor =
                            rm.category === 'canteen'
                              ? 'bg-amber-500'
                              : rm.category === 'court'
                                ? 'bg-orange-500'
                                : rm.category === 'lab'
                                  ? 'bg-cyan-500'
                                  : rm.category === 'library'
                                    ? 'bg-emerald-500'
                                    : rm.category === 'clinic'
                                      ? 'bg-rose-500'
                                      : rm.category === 'stairs' || rm.category === 'elevator'
                                        ? 'bg-violet-500'
                                        : 'bg-blue-500';
                          return (
                            <button
                              key={rm.id}
                              type="button"
                              onClick={() => teleportToRoom(rm)}
                              className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 flex items-center gap-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                                isCurrent
                                  ? isFullscreen
                                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-sm'
                                    : 'bg-[#0F2547] text-white border-[#0F2547] dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 shadow-sm'
                                  : isFullscreen
                                    ? 'bg-slate-800/90 text-slate-100 border-slate-700 hover:border-amber-400/60 hover:bg-slate-800'
                                    : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#0F2547] dark:hover:border-amber-400'
                              }`}
                            >
                              <span className={`h-2.5 w-2.5 rounded-sm shrink-0 ${dotColor}`} />
                              <span>{rm.name}</span>
                              <span
                                className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded ${
                                  isCurrent
                                    ? isFullscreen
                                      ? 'bg-slate-950/20 text-slate-950'
                                      : 'bg-white/20 text-white dark:bg-slate-950/20 dark:text-slate-950'
                                    : isFullscreen
                                      ? 'bg-slate-900 text-slate-300'
                                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {count}/{rm.capacity}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </div>

                {/* Comic Speech Quick-Bubbles + Touch D-pad + Joystick Customizer */}
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 mr-1">
                      {FLOOR_LABELS[floor]}
                    </span>
                    {['Hey!', "What's up?", 'Let’s study!', 'Follow me!'].map((phrase) => (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => sendQuickSpeech(phrase)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-slate-800"
                      >
                        {phrase}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowJoystickCustomizer((s) => !s)}
                      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-semibold transition-colors ${
                        showJoystickCustomizer
                          ? 'bg-[#0F2547] text-white border-[#0F2547]'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Customize Joystick
                    </button>
                    <div className="hidden sm:flex items-center gap-1">
                      {(
                        [
                          ['Left', { dx: -1, dy: 0 }, ArrowLeft],
                          ['Up', { dx: 0, dy: -1 }, ArrowUp],
                          ['Down', { dx: 0, dy: 1 }, ArrowDown],
                          ['Right', { dx: 1, dy: 0 }, ArrowRight],
                        ] as const
                      ).map(([label, dir, Icon]) => (
                        <button
                          key={label}
                          onPointerDown={() => setDpadDir(dir)}
                          onPointerUp={() => setDpadDir(null)}
                          onPointerLeave={() => setDpadDir(null)}
                          className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 active:bg-amber-100"
                          aria-label={`Walk ${label}`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Rail: Proximity Voice, Chat & Real-Time Occupancy */}
              <div className="lg:col-span-4 space-y-4">
                {/* WebRTC Proximity Voice Control */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold">Spatial Proximity Voice</h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        WebRTC audio connects automatically with nearby peers on {floor}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        const next = !voiceEnabled;
                        setVoiceEnabled(next);
                        sendWs('voice:toggle', { enabled: next });
                      }}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        voiceEnabled ? 'bg-emerald-600 text-white' : 'border border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {voiceEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                      {voiceEnabled ? 'Mic On' : 'Join Voice'}
                    </button>
                  </div>
                  {micError && <p className="text-[11px] text-amber-600">{micError}</p>}
                  {voiceEnabled && (
                    <p className="text-[11px] text-emerald-600 font-medium">
                      Connected nearby peers: {activePeers.length}
                    </p>
                  )}
                </div>

                {/* Chat System (Global, Proximity, Private DM) */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col h-[340px]">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 mb-3">
                    {(['global', 'proximity', 'dm'] as const).map((ch) => (
                      <button
                        key={ch}
                        onClick={() => setChatChannel(ch)}
                        className={`flex-1 rounded-md py-1 text-xs font-semibold capitalize ${
                          chatChannel === ch ? 'bg-[#0F2547] text-white' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {ch === 'dm' ? (dmTarget ? `DM: ${dmTarget.name.split(' ')[0]}` : 'DM') : ch}
                      </button>
                    ))}
                  </div>

                  {chatChannel === 'dm' && !dmTarget && (
                    <div className="mb-2 text-xs text-slate-500">
                      Pick a peer from Community → Directory or click an online peer below to DM.
                    </div>
                  )}

                  <div className="flex-1 overflow-y-auto space-y-2 pr-1 text-xs">
                    {chatMessages
                      .filter((m) => m.channel === chatChannel || (chatChannel === 'global' && m.channel === 'global'))
                      .map((m) => (
                        <div key={m.id} className="rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 py-2">
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-bold text-slate-800 dark:text-slate-200">
                              {m.senderName} · {m.senderGrade}
                            </span>
                            <span className="font-mono">
                              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-700 dark:text-slate-300">{m.text}</p>
                        </div>
                      ))}
                  </div>

                  <form onSubmit={sendChat} className="mt-3 flex gap-2">
                    <input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={
                        chatChannel === 'proximity'
                          ? `Say to nearby peers on ${floor}...`
                          : chatChannel === 'dm'
                            ? `Message ${dmTarget?.name || 'student'}...`
                            : 'Message HHCA Campus...'
                      }
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F2547] px-3 py-1.5 text-white"
                      aria-label="Send message"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>

                {/* Live Floor Occupancy Summary */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold">Live Occupancy · {floor}</h3>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">{players.length} Online</span>
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
                    {building.rooms
                      .filter((r) => r.floor === floor)
                      .map((r) => {
                        const occ = occupancy[r.id] || 0;
                        const pct = Math.min(100, Math.round((occ / r.capacity) * 100));
                        return (
                          <button
                            key={r.id}
                            onClick={() => setTargetRoomId(r.id)}
                            className="w-full text-left rounded-md p-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <div className="flex justify-between">
                              <span className="font-medium truncate pr-2">{r.name}</span>
                              <span className="font-mono tabular-nums text-slate-500">
                                {occ}/{r.capacity}
                              </span>
                            </div>
                            <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div className="h-full bg-amber-500" style={{ width: `${pct}%` }} />
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === '3d' && (
            <ThreeBuildingExplorer
              building={building}
              occupancy={occupancy}
              players={players}
              selfId={user.id}
              emergency={emergency}
              phase={timeWeather.phase}
              onWalkToRoom={(room: CampusRoom) => {
                setTargetRoomId(room.id);
                setSection('campus');
              }}
            />
          )}

          {section === 'community' && (
            <CommunityHub
              token={token}
              user={user}
              onUserUpdate={setUser}
              onStartDm={(peerId, peerName) => {
                setDmTarget({ id: peerId, name: peerName });
                setChatChannel('dm');
                setSection('campus');
              }}
              onStartTrade={(targetId) => sendWs('trade:start', { targetId })}
              activeTrade={activeTrade}
              onSendTradeOffer={(tradeId, coins, items, locked) =>
                sendWs('trade:offer', { tradeId, coins, items, locked })
              }
              onCancelTrade={(tradeId) => sendWs('trade:cancel', { tradeId })}
              onLocateFloor={(f) => {
                changeFloor(f);
                setSection('campus');
              }}
            />
          )}

          {section === 'academics' && (
            <AcademicsWellnessHub
              token={token}
              user={user}
              building={building}
              vapidPublicKey={vapidKey}
              onUserUpdate={setUser}
              onNavigateRoomId={(roomId) => {
                setTargetRoomId(roomId);
                setSection('campus');
              }}
              onStartDm={(peerId, peerName) => {
                setDmTarget({ id: peerId, name: peerName });
                setChatChannel('dm');
                setSection('campus');
              }}
            />
          )}

          {section === 'admin' && user.role === 'admin' && (
            <AdminStudio
              token={token}
              building={building}
              chaos={chaos}
              emergency={emergency}
              onBuildingSaved={setBuilding}
              onChaosAction={(action, extra) => sendWs('admin:abuse', { action, ...extra })}
            />
          )}
        </main>

        {/* Android & Mobile Sticky Bottom Thumb Nav */}
        {!isFullscreen && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-center justify-around gap-1">
              {(
                [
                  { id: 'campus', label: 'Campus', Icon: Compass },
                  { id: '3d', label: '3D Map', Icon: Building2 },
                  { id: 'community', label: 'Social', Icon: Users },
                  { id: 'academics', label: 'Study', Icon: BookOpen },
                  ...(user.role === 'admin' ? [{ id: 'admin' as const, label: 'Admin', Icon: Shield }] : []),
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => setSection(id)}
                  className={`flex flex-col items-center justify-center min-w-[56px] py-1 px-2 rounded-lg text-[10px] font-semibold transition-colors ${
                    section === id
                      ? 'text-[#0F2547] dark:text-amber-400 bg-amber-50 dark:bg-slate-800'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4 mb-0.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </nav>
        )}

        <MiniGameModal
          gameId={activeMiniGame}
          gradeLevel={user.gradeLevel}
          onClose={() => setActiveMiniGame(null)}
          onFinish={handleMiniGameFinish}
        />
        <OfflineIndicator />
      </div>
    </AppErrorBoundary>
  );
}
