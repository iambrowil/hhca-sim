/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Compass,
  DoorOpen,
  Eye,
  EyeOff,
  Hand,
  LogOut,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquareHeart,
  Minimize2,
  Moon,
  Navigation,
  PencilRuler,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  UserCog,
  Users,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AdminStudio } from './components/AdminStudio';
import { Campus3DCanvas } from './components/Campus3DCanvas';
import { CharacterStudioModal } from './components/CharacterStudioModal';
import { ChatHub } from './components/ChatHub';
import { DesignStudioModal } from './components/DesignStudioModal';
import { EntryGate } from './components/EntryGate';
import { FreedomWall } from './components/FreedomWall';
import { ModifiableJoystick } from './components/ModifiableJoystick';
import { OfflineIndicator } from './components/PWAControls';
import {
  getOutsideDoorSpot,
  PixelCampusCanvas,
  type JoystickVector,
  type NearbyPrompt,
} from './components/PixelCampusCanvas';
import { UpperLeftChatHud } from './components/UpperLeftChatHud';
import { DEFAULT_BUILDING_CONFIG, getScheduleForGrade } from './data/campusCatalog';
import { testFirestoreConnection } from './lib/firebase';
import { loadOfflineCampusCache, saveOfflineCampusCache } from './lib/hardwareApis';
import { computeCampusRoute, type WaypointStep } from './lib/pathfinding';
import {
  isSfxMuted,
  playCampusSfx,
  setSfxMuted,
  unlockCampusAudio,
} from './lib/soundEngine';
import {
  getBuildingFloors,
  type BuildingConfig,
  type CampusRoom,
  type ChaosState,
  type ChatMessage,
  type DayPhase,
  type DesignAccessRequest,
  type DesignSuggestion,
  type EmergencyState,
  type FloorId,
  type FreedomPost,
  type LivePlayer,
  type UserAccount,
  type WeatherType,
} from './types/campus';

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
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
        <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6 text-center text-white">
          <div className="max-w-md rounded-xl border border-white/15 bg-slate-900 p-6 shadow-xl">
            <h2 className="text-lg font-bold">Something went wrong</h2>
            <p className="mt-2 text-xs text-slate-300">{this.state.message}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950"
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

type SideDrawerKind = 'chat' | 'freedom' | 'peers' | 'designs' | 'avatar' | 'admin' | null;

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [muted, setMuted] = useState(() => isSfxMuted());
  const [hudVisible, setHudVisible] = useState(true);
  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [isAdminRoute, setIsAdminRoute] = useState(
    () => window.location.pathname.replace(/\/+$/, '') === '/admin',
  );
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [drawer, setDrawer] = useState<SideDrawerKind>(null);
  const [unreadChat, setUnreadChat] = useState(0);

  // Bootstrap config
  const [building, setBuilding] = useState<BuildingConfig>(DEFAULT_BUILDING_CONFIG);
  const [adminClaimed, setAdminClaimed] = useState(false);
  const [demoStudents, setDemoStudents] = useState<
    Array<{
      username: string;
      displayName: string;
      gradeLevel: UserAccount['gradeLevel'];
      house: string;
      code: string;
    }>
  >([]);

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
  const [emergency] = useState<EmergencyState>({
    active: false,
    type: 'normal',
    message: 'All campus zones normal.',
    assemblyPoint: 'Ground Floor Courtyard',
    triggeredAt: null,
  });
  const [timeWeather, setTimeWeather] = useState<{
    phase: DayPhase;
    weather: WeatherType;
    clockLabel?: string;
  }>({
    phase: 'morning',
    weather: 'sunny',
  });

  // Navigation, Chat, Freedom Wall & Game HUD state
  const [targetRoomId, setTargetRoomId] = useState<string>('');
  const [dmTarget, setDmTarget] = useState<{ id: string; name: string } | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [freedomPosts, setFreedomPosts] = useState<FreedomPost[]>([]);
  const [designRequests, setDesignRequests] = useState<DesignAccessRequest[]>([]);
  const [designSuggestions, setDesignSuggestions] = useState<DesignSuggestion[]>([]);
  const [boardContextLabel, setBoardContextLabel] = useState<string | null>(null);

  const [joystickVec, setJoystickVec] = useState<JoystickVector | null>(null);
  const [showJoystickCustomizer, setShowJoystickCustomizer] = useState(false);
  const [showQuickEmotes, setShowQuickEmotes] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(true);
  const [insideRoom, setInsideRoom] = useState<CampusRoom | null>(null);
  const [cameraMode, setCameraMode] = useState<'closeup' | 'overview'>('closeup');
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [dockFloor, setDockFloor] = useState<FloorId>('G');
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [campusToast, setCampusToast] = useState<string | null>(null);
  const [nearbyPrompt, setNearbyPrompt] = useState<NearbyPrompt | null>(null);
  const [interactTriggerSeq, setInteractTriggerSeq] = useState(0);
  const [emoteWaveSeq, setEmoteWaveSeq] = useState(0);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drawerRef = useRef<SideDrawerKind>(drawer);
  drawerRef.current = drawer;

  const showToast = useCallback((msg: string) => {
    setCampusToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setCampusToast(null), 2600);
  }, []);

  const floors = useMemo(() => getBuildingFloors(building), [building]);

  useEffect(() => {
    if (!floors.some((f) => f.id === floor)) {
      const fallback = floors[0]?.id || 'G';
      setFloor(fallback);
      setDockFloor(fallback);
      setInsideRoom(null);
    }
  }, [floors, floor]);

  useEffect(() => {
    setDockFloor(floor);
  }, [floor]);

  useEffect(() => {
    if (!hudVisible) {
      setJoystickVec(null);
      setShowQuickEmotes(false);
      setShowJoystickCustomizer(false);
    }
  }, [hudVisible]);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.replace(/\/+$/, '') === '/admin');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const gameRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSfxMuted(next);
    if (!next) {
      unlockCampusAudio();
      playCampusSfx('ui_click');
    }
  };

  const toggleHudVisibility = useCallback(() => {
    unlockCampusAudio();
    setHudVisible((prev) => {
      const next = !prev;
      playCampusSfx(next ? 'ui_open' : 'ui_close');
      return next;
    });
  }, []);

  const openDrawer = useCallback((next: SideDrawerKind) => {
    unlockCampusAudio();
    setDrawer((prev) => {
      const resolved = prev === next ? null : next;
      playCampusSfx(resolved ? 'ui_open' : 'ui_close');
      if (resolved === 'chat') setUnreadChat(0);
      if (resolved !== 'freedom') setBoardContextLabel(null);
      return resolved;
    });
  }, []);

  const toggleNativeFullscreen = useCallback(async () => {
    unlockCampusAudio();
    playCampusSfx('ui_click');
    if (!document.fullscreenElement) {
      try {
        await (gameRootRef.current || document.documentElement).requestFullscreen?.();
      } catch {
        // Iframe / mobile WebView keeps full-viewport dvh layout automatically
      }
    } else {
      try {
        await document.exitFullscreen();
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.code === 'KeyF') {
        e.preventDefault();
        void toggleNativeFullscreen();
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        toggleHudVisibility();
      } else if (e.code === 'Escape' && drawerRef.current) {
        setDrawer(null);
        playCampusSfx('ui_close');
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [toggleNativeFullscreen, toggleHudVisibility]);

  // Initial connection check + bootstrap
  useEffect(() => {
    void testFirestoreConnection();
    fetch('/api/bootstrap')
      .then((r) => r.json())
      .then((data) => {
        if (data.building) setBuilding(data.building);
        setAdminClaimed(Boolean(data.adminClaimed));
        if (data.demoStudents) setDemoStudents(data.demoStudents);
        if (data.timeWeather) setTimeWeather(data.timeWeather);
        if (data.chaos) setChaos(data.chaos);
      })
      .catch(() => {
        const cached = loadOfflineCampusCache();
        if (cached?.building) setBuilding(cached.building);
      });
  }, []);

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

  // WebSocket Lifecycle with auto-reconnect & live SFX notifications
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
                building: BuildingConfig;
                chatHistory: ChatMessage[];
                freedomWall?: FreedomPost[];
                designRequests?: DesignAccessRequest[];
                designSuggestions?: DesignSuggestion[];
                timeWeather: { phase: DayPhase; weather: WeatherType; clockLabel?: string };
              };
              setPlayers(d.players);
              setOccupancy(d.occupancy);
              setChaos(d.chaos);
              setBuilding(d.building);
              setChatMessages(d.chatHistory);
              if (d.freedomWall) setFreedomPosts(d.freedomWall);
              if (d.designRequests) setDesignRequests(d.designRequests);
              if (d.designSuggestions) setDesignSuggestions(d.designSuggestions);
              setTimeWeather(d.timeWeather);
              break;
            }
            case 'player:joined': {
              const p = msg.data as LivePlayer;
              setPlayers((prev) =>
                prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p],
              );
              break;
            }
            case 'player:left': {
              const { id } = msg.data as { id: string };
              setPlayers((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'player:moved': {
              const m = msg.data as {
                id: string;
                floor: FloorId;
                x: number;
                y: number;
                dir: LivePlayer['dir'];
                roomId: string | null;
              };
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
            case 'building:updated': {
              setBuilding(msg.data as BuildingConfig);
              break;
            }
            case 'time:updated': {
              setTimeWeather(
                msg.data as { phase: DayPhase; weather: WeatherType; clockLabel?: string },
              );
              break;
            }
            case 'chat:message': {
              const cm = msg.data as ChatMessage;
              setChatMessages((prev) => (prev.some((x) => x.id === cm.id) ? prev : [...prev.slice(-120), cm]));
              if (cm.senderId !== user.id) {
                playCampusSfx('chat_pop');
                if (drawerRef.current !== 'chat') {
                  setUnreadChat((n) => n + 1);
                }
              }
              break;
            }
            case 'freedom:created': {
              const fp = msg.data as FreedomPost;
              setFreedomPosts((prev) => (prev.some((x) => x.id === fp.id) ? prev : [fp, ...prev]));
              if (fp.authorId !== user.id) playCampusSfx('wall_pin');
              break;
            }
            case 'freedom:updated': {
              const fp = msg.data as FreedomPost;
              setFreedomPosts((prev) => prev.map((x) => (x.id === fp.id ? fp : x)));
              break;
            }
            case 'freedom:deleted': {
              const { id } = msg.data as { id: string };
              setFreedomPosts((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'design:requests_updated': {
              const req = msg.data as DesignAccessRequest | DesignAccessRequest[];
              if (Array.isArray(req)) {
                setDesignRequests(req);
              } else if (req && req.id) {
                setDesignRequests((prev) =>
                  prev.some((r) => r.id === req.id) ? prev.map((r) => (r.id === req.id ? req : r)) : [req, ...prev],
                );
                if (req.studentId === user.id && req.status === 'approved') {
                  playCampusSfx('success');
                  showToast('Your room design co-edit request was approved!');
                }
              }
              break;
            }
            case 'design:suggestions_updated': {
              const sug = msg.data as DesignSuggestion | DesignSuggestion[];
              if (Array.isArray(sug)) {
                setDesignSuggestions(sug);
              } else if (sug && sug.id) {
                setDesignSuggestions((prev) =>
                  prev.some((s) => s.id === sug.id) ? prev.map((s) => (s.id === sug.id ? sug : s)) : [sug, ...prev],
                );
              }
              break;
            }
            case 'self:updated': {
              setUser(msg.data as UserAccount);
              playCampusSfx('coin');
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

  const selfLive = useMemo(() => players.find((p) => p.id === user?.id), [players, user?.id]);
  const selfRoom = useMemo(
    () => building.rooms.find((r) => r.id === selfLive?.roomId) || null,
    [building.rooms, selfLive?.roomId],
  );

  const routeSteps: WaypointStep[] = useMemo(() => {
    const pos = selfLive ? { x: selfLive.x, y: selfLive.y } : { x: 6, y: 14 };
    if (targetRoomId) {
      const target = building.rooms.find((r) => r.id === targetRoomId);
      if (target) return computeCampusRoute(building, floor, pos, target);
    }
    return [];
  }, [building, floor, selfLive?.x, selfLive?.y, targetRoomId]);

  const myApprovedRoomsCount = useMemo(() => {
    if (!user?.id) return 0;
    const ids = new Set<string>();
    for (const req of designRequests) {
      if (req.studentId === user.id && req.status === 'approved') {
        for (const rid of req.approvedRoomIds) ids.add(rid);
      }
    }
    return ids.size;
  }, [designRequests, user?.id]);

  const pendingRequestsCount = useMemo(
    () => designRequests.filter((r) => r.status === 'pending').length,
    [designRequests],
  );

  const changeFloor = (nextFloor: FloorId) => {
    unlockCampusAudio();
    playCampusSfx('teleport');
    setInsideRoom(null);
    setFloor(nextFloor);
    setDockFloor(nextFloor);
    const stairs = building.rooms.find(
      (r) => r.floor === nextFloor && (r.category === 'stairs' || r.category === 'lobby'),
    );
    const nx = stairs ? stairs.doorX : 25;
    const ny = stairs ? Math.max(1, stairs.doorY - 1.2) : 11;
    sendWs('player:move', { floor: nextFloor, x: nx, y: ny, dir: 'down' });
  };

  const teleportToRoom = (rm: CampusRoom) => {
    unlockCampusAudio();
    playCampusSfx('teleport');
    setFloor(rm.floor);
    setDockFloor(rm.floor);
    setInsideRoom(rm);
    sendWs('player:move', {
      floor: rm.floor,
      x: rm.x + rm.w / 2,
      y: rm.y + rm.h / 2,
      dir: 'up',
    });
    showToast(`Entered ${rm.name} (${rm.floor})`);
  };

  const handleRoomAction = (roomId: string) => {
    const rm = building.rooms.find((r) => r.id === roomId);
    if (!rm) return;
    if (rm.category === 'stairs' || rm.category === 'elevator') {
      const order = floors.map((f) => f.id);
      const idx = order.indexOf(floor);
      const next = order[(idx + 1) % order.length] || floor;
      changeFloor(next);
    } else if (rm.category === 'canteen') {
      playCampusSfx('canteen_snack');
      showToast('Enjoyed a quick snack break at the HHCA Canteen!');
    } else {
      playCampusSfx('success');
      showToast(`Used activity station inside ${rm.name}!`);
    }
  };

  const sendQuickSpeech = (text: string) => {
    unlockCampusAudio();
    playCampusSfx('chat_pop');
    sendWs('chat:send', { channel: 'global', text });
    setShowQuickEmotes(false);
  };

  const deleteFreedomPostAsAdmin = async (postId: string) => {
    if (!token) return;
    const res = await fetch(`/api/freedom-wall/${postId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      playCampusSfx('ui_click');
      setFreedomPosts((prev) => prev.filter((p) => p.id !== postId));
    }
  };

  const signOut = () => {
    playCampusSfx('ui_close');
    wsRef.current?.close();
    setToken(null);
    setUser(null);
    setPlayers([]);
    setDrawer(null);
  };

  if (!token || !user) {
    return (
      <AppErrorBoundary>
        <EntryGate
          building={building}
          adminClaimed={adminClaimed}
          demoStudents={demoStudents}
          isAdminRoute={isAdminRoute}
          onOpenAdminRoute={() => {
            window.history.pushState({}, '', '/admin');
            setIsAdminRoute(true);
          }}
          onExitAdminRoute={() => {
            window.history.pushState({}, '', '/');
            setIsAdminRoute(false);
          }}
          onAuthenticated={(tok, u) => {
            unlockCampusAudio();
            playCampusSfx('success');
            setToken(tok);
            setUser(u);
            setDrawer(u.role === 'admin' ? 'admin' : null);
          }}
        />
        <OfflineIndicator />
      </AppErrorBoundary>
    );
  }

  const onStairsOrElevator = selfRoom?.category === 'stairs' || selfRoom?.category === 'elevator';
  const zoomDisplayPct = Math.round((cameraMode === 'overview' ? 1 : 3.2 * zoomScale) * 100);
  const currentFloorLabel = floors.find((f) => f.id === floor)?.label || floor;
  const zoneLabel = insideRoom ? insideRoom.name : `${building.shortName} · ${currentFloorLabel}`;
  const floorOrderIds = floors.map((f) => f.id);

  return (
    <AppErrorBoundary>
      <div
        ref={gameRootRef}
        className="relative h-dvh w-screen overflow-hidden bg-[#0B1324] text-slate-100 select-none"
      >
        {/* Full-Viewport Edge-to-Edge Game Stage (3D Diorama Default + 2D Toggle) */}
        <div className="absolute inset-0">
          {viewMode === '3d' ? (
            <Campus3DCanvas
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
                sendWs('player:move', {
                  floor: rm.floor,
                  x: rm.x + rm.w / 2,
                  y: rm.y + rm.h / 2,
                  dir: 'up',
                });
              }}
              onExitRoom={(ex, ey) => {
                setInsideRoom(null);
                sendWs('player:move', { floor, x: ex, y: ey, dir: 'down' });
              }}
              onFloorStep={changeFloor}
              onCollectCoin={(dropId) => sendWs('chaos:collect_coin', { dropId })}
              onRoomAction={handleRoomAction}
              onBoardInteract={(title) => {
                setBoardContextLabel(title);
                setDrawer('freedom');
              }}
              onToast={showToast}
              onNearbyPromptChange={setNearbyPrompt}
              interactTriggerSeq={interactTriggerSeq}
              emoteWaveSeq={emoteWaveSeq}
              dpadDir={null}
              joystickInput={joystickVec}
              isFullscreen={true}
              cameraMode={cameraMode}
              zoomScale={zoomScale}
              onZoomScaleChange={setZoomScale}
            />
          ) : (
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
                sendWs('player:move', {
                  floor: rm.floor,
                  x: rm.x + rm.w / 2,
                  y: rm.y + rm.h / 2,
                  dir: 'up',
                });
              }}
              onExitRoom={(ex, ey) => {
                setInsideRoom(null);
                sendWs('player:move', { floor, x: ex, y: ey, dir: 'down' });
              }}
              onFloorStep={changeFloor}
              onCollectCoin={(dropId) => sendWs('chaos:collect_coin', { dropId })}
              onRoomAction={handleRoomAction}
              onBoardInteract={(title) => {
                setBoardContextLabel(title);
                setDrawer('freedom');
              }}
              onToast={showToast}
              onNearbyPromptChange={setNearbyPrompt}
              interactTriggerSeq={interactTriggerSeq}
              emoteWaveSeq={emoteWaveSeq}
              dpadDir={null}
              joystickInput={joystickVec}
              isFullscreen={true}
              cameraMode={cameraMode}
              zoomScale={zoomScale}
              onZoomScaleChange={setZoomScale}
            />
          )}

          {/* Customizable Floating Touch Joystick (hidden cleanly when HUD is hidden) */}
          {hudVisible && (
            <ModifiableJoystick
              onChange={setJoystickVec}
              showCustomizer={showJoystickCustomizer}
              onToggleCustomizer={() => {
                playCampusSfx('ui_click');
                setShowJoystickCustomizer((s) => !s);
              }}
            />
          )}
        </div>

        {/* Minimal Show HUD Button when HUD is Hidden */}
        {!hudVisible && (
          <button
            type="button"
            onClick={toggleHudVisibility}
            className="fixed top-2.5 right-2.5 z-30 flex items-center gap-1.5 rounded-xl border border-white/20 bg-slate-950/85 px-3 py-2 text-xs font-bold text-white shadow-lg hover:bg-slate-900 transition-opacity opacity-85 hover:opacity-100"
            title="Show HUD & Buttons (H)"
          >
            <Eye className="h-4 w-4 text-amber-300" />
            <span>Show HUD</span>
          </button>
        )}

        {hudVisible && (
          <>
            {/* UPPER-LEFT LIVE CHATS HUD (Tabs: World | Private) */}
            <UpperLeftChatHud
              token={token}
              user={user}
              floor={floor}
              zoneLabel={zoneLabel}
              players={players}
              chatMessages={chatMessages}
              dmTarget={dmTarget}
              onSelectDmTarget={setDmTarget}
              onSendWorld={(text) => sendWs('chat:send', { channel: 'global', text })}
              onOpenFullChat={() => openDrawer('chat')}
            />

            {/* TOP-CENTER NOTICES / WAYFINDER / TOASTS */}
            <div className="pointer-events-none fixed top-2.5 left-1/2 -translate-x-1/2 z-30 hidden lg:flex flex-col items-center gap-1.5 max-w-md">
              {chaos.bannerText && chaos.bannerExpiresAt > Date.now() && (
                <div className="pointer-events-auto rounded-lg bg-amber-500 px-3.5 py-1 text-xs font-bold text-slate-950 shadow-lg">
                  CAMPUS NOTICE: {chaos.bannerText}
                </div>
              )}
              {campusToast && (
                <div className="rounded-lg border border-amber-400/40 bg-slate-950/92 px-3.5 py-1.5 text-xs font-semibold text-amber-300 shadow-lg">
                  {campusToast}
                </div>
              )}
              {routeSteps.length > 0 && !insideRoom && (
                <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-sky-400/30 bg-slate-950/90 px-3 py-1.5 text-xs text-sky-200 shadow-lg">
                  <Navigation className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span className="truncate max-w-[260px]">
                    {routeSteps.map((s) => s.instruction).join(' → ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTargetRoomId('')}
                    className="text-slate-400 hover:text-white"
                    aria-label="Clear route"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* TOP-RIGHT COMPACT CONTROLS (Hide HUD · Mute · Theme · Fullscreen · Exit) */}
            <div className="fixed top-2.5 right-2.5 z-30 flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/90 p-1.5 shadow-lg">
              <button
                type="button"
                onClick={toggleHudVisibility}
                className="flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-bold text-amber-200 hover:bg-white/20"
                title="Hide HUD & Side Buttons (H)"
                aria-label="Hide HUD"
              >
                <EyeOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Hide HUD</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  muted
                    ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                    : 'bg-white/10 text-emerald-300 hover:bg-white/20'
                }`}
                title={muted ? 'Unmute Sounds' : 'Mute Sounds'}
                aria-label={muted ? 'Unmute Sounds' : 'Mute Sounds'}
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setDarkMode((d) => !d);
                }}
                className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20"
                title="Toggle Drawer Theme"
                aria-label="Toggle theme"
              >
                {darkMode ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => void toggleNativeFullscreen()}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20"
                title="Browser Fullscreen (F)"
                aria-label="Toggle Browser Fullscreen"
              >
                {isNativeFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={signOut}
                className="flex h-8 items-center gap-1 rounded-lg bg-red-600/90 px-2.5 text-[11px] font-bold text-white hover:bg-red-500"
                title="Sign Out"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit</span>
              </button>
            </div>

            {/* Mobile Toast Banner */}
            {campusToast && (
              <div className="lg:hidden pointer-events-none fixed top-16 right-2.5 z-30 flex justify-end">
                <div className="rounded-lg border border-amber-400/40 bg-slate-950/92 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow-lg">
                  {campusToast}
                </div>
              </div>
            )}

            {/* RIGHT SIDE FLOATING HUD RAIL (Compact, centered cleanly between Top-Right & Bottom-Right) */}
            <aside
              aria-label="Social & Campus Drawers"
              className="fixed right-2.5 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-1.5 rounded-xl border border-white/15 bg-slate-950/90 p-1.5 shadow-xl"
            >
              <button
                type="button"
                onClick={() => openDrawer('chat')}
                className={`relative flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                  drawer === 'chat'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-200 hover:bg-white/15'
                }`}
                title="Full Private & Community Chat Inbox"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Chat</span>
                {unreadChat > 0 && drawer !== 'chat' && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white tabular-nums">
                    {unreadChat > 9 ? '9+' : unreadChat}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => openDrawer('freedom')}
                className={`flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                  drawer === 'freedom'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-200 hover:bg-white/15'
                }`}
                title="Student Freedom Wall"
              >
                <MessageSquareHeart className="h-4 w-4" />
                <span>Wall</span>
              </button>

              <button
                type="button"
                onClick={() => openDrawer('peers')}
                className={`relative flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                  drawer === 'peers'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-200 hover:bg-white/15'
                }`}
                title="Online Classmates & GPS Finder"
              >
                <Users className="h-4 w-4" />
                <span className="tabular-nums">{players.length}</span>
              </button>

              <button
                type="button"
                onClick={() => openDrawer('designs')}
                className={`relative flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                  drawer === 'designs'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-sky-200 hover:bg-white/15'
                }`}
                title="Campus Blueprints, Room Co-Edit & Suggestions"
              >
                <PencilRuler className="h-4 w-4" />
                <span>Design</span>
                {myApprovedRoomsCount > 0 && drawer !== 'designs' && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-slate-950 tabular-nums">
                    {myApprovedRoomsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => openDrawer('avatar')}
                className={`flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                  drawer === 'avatar'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-amber-200 hover:bg-white/15'
                }`}
                title="Customize 3D Character & Outfits"
              >
                <UserCog className="h-4 w-4" />
                <span>Avatar</span>
              </button>

              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => openDrawer('admin')}
                  className={`relative flex min-h-[44px] min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                    drawer === 'admin'
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-amber-300 hover:bg-white/15'
                  }`}
                  title="Admin Floor Plan Architect & Campus Studio"
                >
                  <Shield className="h-4 w-4" />
                  <span>Admin</span>
                  {pendingRequestsCount > 0 && drawer !== 'admin' && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-bold text-slate-950 tabular-nums">
                      {pendingRequestsCount}
                    </span>
                  )}
                </button>
              )}

              {/* Quick Speech Bubbles Popover Trigger */}
              <div className="relative pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    playCampusSfx('ui_click');
                    setShowQuickEmotes((s) => !s);
                  }}
                  className={`flex min-h-[42px] w-full flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-bold transition-all ${
                    showQuickEmotes
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-200 hover:bg-white/15'
                  }`}
                  title="Quick Speech Bubbles"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Say</span>
                </button>

                {showQuickEmotes && (
                  <div className="absolute right-14 bottom-0 flex flex-col gap-1 rounded-xl border border-white/15 bg-slate-950/95 p-2 shadow-2xl min-w-[130px]">
                    {['Hey!', "What's up?", "Let's study!", 'Follow me!', 'GG!'].map((phrase) => (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => sendQuickSpeech(phrase)}
                        className="rounded-lg bg-white/10 px-3 py-1.5 text-left text-xs font-semibold text-white hover:bg-amber-500 hover:text-slate-950 transition-colors"
                      >
                        {phrase}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </aside>

            {/* LOWER-RIGHT CAMERA ZOOM, 3D/2D TOGGLE, WAVE & JOYSTICK CAPSULE (Zero overlap!) */}
            <div className="fixed bottom-2.5 right-2.5 z-30 flex items-center gap-1 rounded-xl border border-white/15 bg-slate-950/90 p-1 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setViewMode((v) => (v === '3d' ? '2d' : '3d'));
                }}
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-extrabold transition-colors ${
                  viewMode === '3d'
                    ? 'bg-indigo-500 text-white shadow'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
                title="Switch 3D Diorama / 2D Blueprint View"
              >
                <Box className="h-3.5 w-3.5" />
                <span>{viewMode === '3d' ? '3D' : '2D'}</span>
              </button>
              <div className="h-5 w-px bg-white/15 mx-0.5" />
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setCameraMode('closeup');
                  setZoomScale((z) => Math.min(1.5, Math.round((z + 0.15) * 20) / 20));
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 hover:bg-white/15"
                title="Zoom Closer"
                aria-label="Zoom In"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setCameraMode((m) => (m === 'closeup' ? 'overview' : 'closeup'));
                }}
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-bold tabular-nums transition-colors ${
                  cameraMode === 'closeup'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                }`}
                title="Toggle Close-Up / Overview Map"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{cameraMode === 'overview' ? 'MAP' : `${(zoomDisplayPct / 100).toFixed(1)}x`}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setCameraMode('closeup');
                  setZoomScale((z) => Math.max(0.65, Math.round((z - 0.15) * 20) / 20));
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 hover:bg-white/15"
                title="Zoom Out"
                aria-label="Zoom Out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <div className="h-5 w-px bg-white/15 mx-0.5" />
              <button
                type="button"
                onClick={() => setEmoteWaveSeq((s) => s + 1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-amber-300 hover:bg-white/15"
                title="Wave Emote"
                aria-label="Wave Emote"
              >
                <Hand className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playCampusSfx('ui_click');
                  setShowJoystickCustomizer((s) => !s);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  showJoystickCustomizer
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-200 hover:bg-white/15'
                }`}
                title="Customize Touch Joystick"
                aria-label="Customize Joystick"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            </div>

            {/* CENTER-BOTTOM INTERACTIVE PROMPT PILL & SLIM FLOORS / TELEPORT DOCK */}
            <div className="pointer-events-none fixed bottom-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 w-[calc(100vw-220px)] sm:w-auto sm:max-w-[540px] lg:max-w-[660px]">
              {/* Interactive Context Action Button (Keyboard [E] OR Direct Tap!) */}
              <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2">
                {nearbyPrompt && (
                  <button
                    type="button"
                    onClick={() => setInteractTriggerSeq((s) => s + 1)}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-xl hover:bg-amber-400 active:scale-95 transition-transform"
                  >
                    <span className="rounded bg-slate-950 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                      E
                    </span>
                    <span>{nearbyPrompt.label}</span>
                  </button>
                )}

                {insideRoom && (
                  <button
                    type="button"
                    onClick={() => {
                      const out = getOutsideDoorSpot(insideRoom, building.gridWidth, building.gridHeight);
                      setInsideRoom(null);
                      playCampusSfx('door_exit');
                      sendWs('player:move', { floor, x: out.x, y: out.y, dir: 'down' });
                    }}
                    className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-600/95 px-3 py-1.5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500"
                  >
                    <DoorOpen className="h-3.5 w-3.5" />
                    <span>Exit Room</span>
                  </button>
                )}

                {onStairsOrElevator && !insideRoom && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-slate-950/92 p-1 shadow-lg">
                    {floorOrderIds.indexOf(floor) >= 0 && floorOrderIds.indexOf(floor) < floorOrderIds.length - 1 && (
                      <button
                        type="button"
                        onClick={() => changeFloor(floorOrderIds[floorOrderIds.indexOf(floor) + 1])}
                        className="rounded-lg bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                      >
                        Up ({floorOrderIds[floorOrderIds.indexOf(floor) + 1]})
                      </button>
                    )}
                    {floorOrderIds.indexOf(floor) > 0 && (
                      <button
                        type="button"
                        onClick={() => changeFloor(floorOrderIds[floorOrderIds.indexOf(floor) - 1])}
                        className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white"
                      >
                        Down ({floorOrderIds[floorOrderIds.indexOf(floor) - 1]})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Slim Collapsible Floor & Room Quick-Teleport Strip */}
              <div className="pointer-events-auto w-full rounded-xl border border-white/15 bg-slate-950/90 px-2 py-1.5 shadow-2xl">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1 overflow-x-auto">
                    <Compass className="h-3.5 w-3.5 text-amber-400 shrink-0 mr-0.5" />
                    {floors.map((fl) => (
                      <button
                        key={fl.id}
                        type="button"
                        onClick={() => {
                          if (floor !== fl.id) {
                            changeFloor(fl.id);
                          } else {
                            playCampusSfx('ui_click');
                            setDockFloor(fl.id);
                            setDockExpanded(true);
                          }
                        }}
                        className={`min-h-[28px] rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 transition-colors ${
                          dockFloor === fl.id
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {fl.id}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playCampusSfx('ui_click');
                      setDockExpanded((e) => !e);
                    }}
                    className="flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-300 hover:bg-white/10 shrink-0"
                    title={dockExpanded ? 'Hide Room List' : 'Show Room List'}
                  >
                    <span className="hidden sm:inline">{dockExpanded ? 'Hide' : 'Rooms'}</span>
                    {dockExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {dockExpanded && (
                  <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 touch-pan-x">
                    {building.rooms
                      .filter((r) => r.floor === dockFloor)
                      .map((rm) => {
                        const isCurrent = insideRoom?.id === rm.id;
                        const count = occupancy[rm.id] || 0;
                        const dotColor =
                          rm.category === 'canteen'
                            ? 'bg-amber-400'
                            : rm.category === 'court'
                              ? 'bg-orange-400'
                              : rm.category === 'lab'
                                ? 'bg-cyan-400'
                                : rm.category === 'library'
                                  ? 'bg-emerald-400'
                                  : rm.category === 'clinic'
                                    ? 'bg-rose-400'
                                    : rm.category === 'stairs' || rm.category === 'elevator'
                                      ? 'bg-violet-400'
                                      : 'bg-blue-400';
                        return (
                          <button
                            key={rm.id}
                            type="button"
                            onClick={() => teleportToRoom(rm)}
                            className={`min-h-[34px] shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 flex items-center gap-1.5 text-[11px] font-semibold transition-all active:scale-95 ${
                              isCurrent
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'bg-white/10 text-slate-100 border-white/10 hover:bg-white/20'
                            }`}
                          >
                            <span className={`h-2 w-2 rounded-sm shrink-0 ${dotColor}`} />
                            <span>{rm.name}</span>
                            <span
                              className={`text-[10px] font-mono tabular-nums px-1 rounded ${
                                isCurrent ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-950/50 text-slate-300'
                              }`}
                            >
                              {count}/{rm.capacity}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* SLIDE-OVER RIGHT SIDE DRAWERS (Chat · Freedom Wall · Peers/Finder · Avatar · Admin Studio) */}
        {drawer && (
          <div
            onClick={() => openDrawer(drawer)}
            className="fixed inset-0 z-40 bg-slate-950/55 flex justify-end p-2 sm:p-3"
          >
            <section
              onClick={(e) => e.stopPropagation()}
              aria-label="Campus Side Drawer"
              className={`h-full flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden ${
                drawer === 'peers'
                  ? 'w-full sm:w-[390px]'
                  : drawer === 'admin' || drawer === 'designs' || drawer === 'avatar'
                    ? 'w-full sm:w-[700px] lg:w-[1000px]'
                    : 'w-full sm:w-[560px] lg:w-[760px]'
              }`}
            >
              {/* Drawer Top Header */}
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  {drawer === 'chat' && <MessageCircle className="h-4 w-4 text-[#0F2547] dark:text-amber-400" />}
                  {drawer === 'freedom' && (
                    <MessageSquareHeart className="h-4 w-4 text-[#0F2547] dark:text-amber-400" />
                  )}
                  {drawer === 'peers' && <Users className="h-4 w-4 text-[#0F2547] dark:text-amber-400" />}
                  {drawer === 'designs' && <PencilRuler className="h-4 w-4 text-sky-600 dark:text-sky-400" />}
                  {drawer === 'avatar' && <UserCog className="h-4 w-4 text-amber-500" />}
                  {drawer === 'admin' && <Shield className="h-4 w-4 text-amber-500" />}
                  <h2 className="text-sm font-bold truncate">
                    {drawer === 'chat'
                      ? 'Private & Community Chat'
                      : drawer === 'freedom'
                        ? boardContextLabel
                          ? `Freedom Wall · ${boardContextLabel}`
                          : 'HHCA Freedom Wall'
                        : drawer === 'peers'
                          ? `Classmates & Wayfinder (${players.length} Online)`
                          : drawer === 'designs'
                            ? 'Campus Blueprints, Room Co-Edit & Suggestions'
                            : drawer === 'avatar'
                              ? '3D Character Design Studio'
                              : 'Admin Floor Plan Architect & Studio'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => openDrawer(drawer)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Close drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Drawer Scrollable Body */}
              <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
                {drawer === 'chat' && (
                  <ChatHub
                    token={token}
                    user={user}
                    floor={floor}
                    players={players}
                    chatMessages={chatMessages}
                    initialPeer={dmTarget}
                    onSendCommunity={(ch, text) => sendWs('chat:send', { channel: ch, text })}
                  />
                )}

                {drawer === 'freedom' && (
                  <FreedomWall
                    token={token}
                    user={user}
                    posts={freedomPosts}
                    onPostsChange={setFreedomPosts}
                  />
                )}

                {drawer === 'peers' && (
                  <div className="space-y-5">
                    {/* GPS Room Wayfinder */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <Navigation className="h-4 w-4 text-blue-600" />
                        <h3 className="text-sm font-bold">GPS Room Finder</h3>
                      </div>
                      <select
                        value={targetRoomId}
                        onChange={(e) => {
                          setTargetRoomId(e.target.value);
                          playCampusSfx('ui_click');
                        }}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
                      >
                        <option value="">Select destination room...</option>
                        {building.rooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            [{r.floor}] {r.name}
                          </option>
                        ))}
                      </select>
                      {routeSteps.length > 0 && (
                        <div className="rounded-lg bg-sky-50 dark:bg-sky-950/40 px-3 py-2 text-xs text-sky-900 dark:text-sky-200 flex items-center justify-between gap-2">
                          <span>{routeSteps.map((s) => s.instruction).join(' → ')}</span>
                          <button
                            type="button"
                            onClick={() => setTargetRoomId('')}
                            className="font-bold underline shrink-0"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Online Classmates List */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                      <h3 className="text-sm font-bold">Online on Campus ({players.length})</h3>
                      <div className="space-y-1.5">
                        {players.map((p) => {
                          const isMe = p.id === user.id;
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-bold truncate">
                                  {p.displayName} {isMe && <span className="text-amber-600">(You)</span>}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {p.gradeLevel} · Floor {p.floor}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {!isMe && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        changeFloor(p.floor);
                                        setDrawer(null);
                                      }}
                                      className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      Visit {p.floor}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDmTarget({ id: p.id, name: p.displayName });
                                        setDrawer('chat');
                                        playCampusSfx('ui_open');
                                      }}
                                      className="rounded-md bg-[#0F2547] px-2.5 py-1 text-[11px] font-semibold text-white"
                                    >
                                      DM
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Current Floor Rooms */}
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-amber-500" />
                          Rooms on Floor {floor}
                        </h3>
                      </div>
                      <div className="space-y-1">
                        {building.rooms
                          .filter((r) => r.floor === floor)
                          .map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                teleportToRoom(r);
                                setDrawer(null);
                              }}
                              className="w-full text-left rounded-lg px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between text-xs"
                            >
                              <span className="font-medium truncate pr-2">{r.name}</span>
                              <span className="font-mono tabular-nums text-slate-500">
                                {occupancy[r.id] || 0}/{r.capacity}
                              </span>
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                )}

                {drawer === 'designs' && (
                  <DesignStudioModal
                    token={token}
                    user={user}
                    building={building}
                    activeFloor={floor}
                    requests={designRequests}
                    suggestions={designSuggestions}
                    onBuildingUpdated={setBuilding}
                    onRequestsChange={setDesignRequests}
                    onSuggestionsChange={setDesignSuggestions}
                    onToast={showToast}
                  />
                )}

                {drawer === 'avatar' && (
                  <CharacterStudioModal
                    token={token}
                    user={user}
                    onUserUpdated={setUser}
                    onToast={showToast}
                  />
                )}

                {drawer === 'admin' && user.role === 'admin' && (
                  <AdminStudio
                    token={token}
                    building={building}
                    chaos={chaos}
                    freedomPosts={freedomPosts}
                    designRequests={designRequests}
                    designSuggestions={designSuggestions}
                    onBuildingSaved={setBuilding}
                    onRequestsChange={setDesignRequests}
                    onSuggestionsChange={setDesignSuggestions}
                    onChaosAction={(action, extra) => sendWs('admin:abuse', { action, ...extra })}
                    onDeleteFreedomPost={(id) => void deleteFreedomPostAsAdmin(id)}
                  />
                )}
              </div>
            </section>
          </div>
        )}

        <OfflineIndicator />
      </div>
    </AppErrorBoundary>
  );
}
