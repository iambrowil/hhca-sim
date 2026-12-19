import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import * as webpush from 'web-push';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_BUILDING_CONFIG,
  DAILY_QUESTS,
  SHOP_CATALOG,
  getScheduleForGrade,
} from './src/data/campusCatalog.ts';
import {
  DEFAULT_FLOORS,
  getBuildingFloors,
  type AttendanceRecord,
  type BuildingConfig,
  type CampusProp,
  type CampusWall,
  type ChaosState,
  type ChatMessage,
  type ClubItem,
  type CounselorBooking,
  type DayPhase,
  type DesignAccessRequest,
  type DesignSuggestion,
  type DesignSuggestionCategory,
  type DesignSuggestionStatus,
  type EmergencyState,
  type FloorConfig,
  type FloorId,
  type FreedomNoteColor,
  type FreedomPost,
  type FreedomReactionKey,
  type GradeLevel,
  type HouseName,
  type LivePlayer,
  type LostFoundItem,
  type MoodCheckIn,
  type ReviewSession,
  type TextbookListing,
  type TownHallPost,
  type TradeSession,
  type UserAccount,
  type VoiceBroadcast,
  type WeatherType,
} from './src/types/campus.ts';

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.resolve(DATA_DIR, 'hhca-campus.json');
const ADMIN_EMAIL = 'iambrowil@gmail.com';

// Read Firebase public client config for ID token verification via Google Identity Toolkit
let firebaseApiKey = '';
try {
  const fbPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(fbPath)) {
    const parsed = JSON.parse(fs.readFileSync(fbPath, 'utf-8'));
    firebaseApiKey = String(parsed.apiKey || '');
  }
} catch {
  // ignore
}

// Configure Web Push VAPID keys (runtime generated if env not provided)
const vapidKeys =
  process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
    : webpush.generateVAPIDKeys();

try {
  webpush.setVapidDetails('mailto:admin@hhca.edu', vapidKeys.publicKey, vapidKeys.privateKey);
} catch {
  // ignore in constrained environments
}

interface PersistedCampusState {
  adminClaimHash: string | null;
  building: BuildingConfig;
  users: Record<string, UserAccount>;
  clubs: ClubItem[];
  marketplace: TextbookListing[];
  lostFound: LostFoundItem[];
  townHall: TownHallPost[];
  voiceBroadcasts: VoiceBroadcast[];
  bookings: CounselorBooking[];
  moods: MoodCheckIn[];
  reviewSessions: ReviewSession[];
  attendance: AttendanceRecord[];
  chatHistory: ChatMessage[];
  privateMessages: ChatMessage[];
  freedomWall: FreedomPost[];
  designRequests: DesignAccessRequest[];
  designSuggestions: DesignSuggestion[];
  pushSubscriptions: Array<{ userId: string; subscription: webpush.PushSubscription }>;
}

const PROFANITY_LIST = ['badword', 'stupid', 'idiot', 'hate', 'shut up'];
function cleanText(raw: unknown, maxLen = 300): string {
  const s = String(raw ?? '').trim().slice(0, maxLen);
  let filtered = s;
  for (const w of PROFANITY_LIST) {
    filtered = filtered.replace(new RegExp(`\\b${w}\\b`, 'gi'), '***');
  }
  return filtered;
}

function makeCode(seed?: string): string {
  if (seed) return seed;
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'HHCA-';
  for (let i = 0; i < 4; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

function createInitialState(): PersistedCampusState {
  const demoUsers: Record<string, UserAccount> = {
    stu_maya: {
      id: 'stu_maya',
      username: 'maya_g12',
      displayName: 'Maya Santos',
      email: 'maya.santos@hhca.edu',
      gradeLevel: 'Grade 12',
      house: 'Sapphire',
      role: 'student',
      approved: true,
      inviteCode: 'HHCA-1201',
      coins: 320,
      xp: 640,
      streakDays: 6,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['Calculus', 'Physics', 'Literature'],
      avatar: {
        skinTone: '#F1C27D',
        hairStyle: 'ponytail',
        hairColor: '#1E293B',
        uniformColor: '#0F2547',
        hat: 'hat_varsity',
        accessory: 'acc_glasses',
        pet: 'pet_owl',
      },
      inventory: { hat_varsity: 1, acc_glasses: 1, pet_owl: 1, dorm_desk: 1, dorm_plant: 1, mat_chalk: 3, mat_thread: 2, mat_chip: 2 },
      equippedGear: ['hat_varsity', 'acc_glasses', 'pet_owl'],
      dormItems: [
        { instanceId: 'd1', itemId: 'dorm_desk', x: 1, y: 1 },
        { instanceId: 'd2', itemId: 'dorm_plant', x: 3, y: 1 },
      ],
      completedQuestIds: ['q_checkin'],
      guardianPin: '4821',
    },
    stu_leo: {
      id: 'stu_leo',
      username: 'leo_g6',
      displayName: 'Leo Villanueva',
      email: 'leo.v@hhca.edu',
      gradeLevel: 'Grade 6',
      house: 'Gold',
      role: 'student',
      approved: true,
      inviteCode: 'HHCA-0602',
      coins: 245,
      xp: 410,
      streakDays: 4,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['General Math', 'Earth Science', 'Reading'],
      avatar: {
        skinTone: '#C68642',
        hairStyle: 'spiky',
        hairColor: '#0F172A',
        uniformColor: '#1E3A8A',
        hat: null,
        accessory: 'acc_backpack',
        pet: null,
      },
      inventory: { acc_backpack: 1, dorm_hoop: 1, mat_wood: 2, mat_thread: 2 },
      equippedGear: ['acc_backpack'],
      dormItems: [{ instanceId: 'd3', itemId: 'dorm_hoop', x: 4, y: 0 }],
      completedQuestIds: [],
      guardianPin: '9104',
    },
    stu_mia: {
      id: 'stu_mia',
      username: 'mia_kinder',
      displayName: 'Mia Cruz',
      email: 'mia.parent@hhca.edu',
      gradeLevel: 'Kinder',
      house: 'Emerald',
      role: 'student',
      approved: true,
      inviteCode: 'HHCA-K003',
      coins: 150,
      xp: 190,
      streakDays: 3,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['Phonics', 'Numbers', 'Art'],
      avatar: {
        skinTone: '#FFDBAC',
        hairStyle: 'bob',
        hairColor: '#78350F',
        uniformColor: '#0F2547',
        hat: null,
        accessory: null,
        pet: null,
      },
      inventory: { dorm_plant: 1, mat_chalk: 4 },
      equippedGear: [],
      dormItems: [{ instanceId: 'd4', itemId: 'dorm_plant', x: 2, y: 2 }],
      completedQuestIds: [],
      guardianPin: '3357',
    },
    stu_ethan: {
      id: 'stu_ethan',
      username: 'ethan_g9',
      displayName: 'Ethan Reyes',
      email: 'ethan.r@hhca.edu',
      gradeLevel: 'Grade 9',
      house: 'Crimson',
      role: 'student',
      approved: true,
      inviteCode: 'HHCA-0904',
      coins: 290,
      xp: 520,
      streakDays: 5,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['Algebra II', 'Biology', 'Robotics'],
      avatar: {
        skinTone: '#E0AC69',
        hairStyle: 'curly',
        hairColor: '#27272A',
        uniformColor: '#1E293B',
        hat: null,
        accessory: null,
        pet: 'pet_robo',
      },
      inventory: { pet_robo: 1, dorm_pc: 1, mat_chip: 3, mat_chalk: 2 },
      equippedGear: ['pet_robo'],
      dormItems: [{ instanceId: 'd5', itemId: 'dorm_pc', x: 5, y: 1 }],
      completedQuestIds: [],
      guardianPin: '7742',
    },
    adm_principal: {
      id: 'adm_principal',
      username: 'admin_hhca',
      displayName: 'Principal Admin',
      email: ADMIN_EMAIL,
      gradeLevel: 'Staff',
      house: 'Sapphire',
      role: 'admin',
      approved: true,
      inviteCode: undefined,
      coins: 1200,
      xp: 1500,
      streakDays: 30,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['School Leadership'],
      avatar: {
        skinTone: '#E0AC69',
        hairStyle: 'short',
        hairColor: '#1E293B',
        uniformColor: '#0F2547',
        hat: 'hat_crown',
        accessory: 'acc_cape',
        pet: 'pet_owl',
      },
      inventory: { hat_crown: 1, acc_cape: 1, pet_owl: 1, dorm_desk: 1, dorm_bookshelf: 1 },
      equippedGear: ['hat_crown', 'acc_cape', 'pet_owl'],
      dormItems: [
        { instanceId: 'd6', itemId: 'dorm_desk', x: 2, y: 1 },
        { instanceId: 'd7', itemId: 'dorm_bookshelf', x: 0, y: 0 },
      ],
      completedQuestIds: ['q_checkin', 'q_library'],
      guardianPin: '0000',
    },
  };

  return {
    adminClaimHash: null,
    building: DEFAULT_BUILDING_CONFIG,
    users: demoUsers,
    clubs: [
      {
        id: 'club_robotics',
        name: 'HHCA Robotics & Maker Guild',
        description: 'Build autonomous bots and craft upgraded campus gear on the 3rd Floor.',
        rules: '1. Respect shared lab tools. 2. Open to Grades 4–12. 3. Weekly demo Fridays.',
        crestColor: '#0284C7',
        ownerId: 'stu_ethan',
        ownerName: 'Ethan Reyes',
        members: ['stu_ethan', 'stu_maya'],
        announcements: [
          { id: 'ca1', author: 'Ethan Reyes', text: 'Circuit chip workshop at 3F ICT Studio at 3:00 PM!', createdAt: Date.now() - 3600_000 },
        ],
      },
      {
        id: 'club_hoops',
        name: 'Roofdeck Varsity Hoops',
        description: 'Friendly K–12 free-throw tournaments and House Cup training.',
        rules: '1. Good sportsmanship at all times. 2. Sneakers required on the court.',
        crestColor: '#D97706',
        ownerId: 'stu_leo',
        ownerName: 'Leo Villanueva',
        members: ['stu_leo', 'stu_maya', 'stu_ethan'],
        announcements: [
          { id: 'ca2', author: 'Leo Villanueva', text: 'House Cup shootout starts after 2:00 PM!', createdAt: Date.now() - 1800_000 },
        ],
      },
    ],
    marketplace: [
      {
        id: 'mkt_1',
        sellerId: 'stu_maya',
        sellerName: 'Maya Santos',
        title: 'Pre-Calculus & Analytical Geometry (Hardcover)',
        gradeLevel: 'Grade 11',
        subject: 'Mathematics',
        condition: 'Like New',
        priceCoins: 85,
        status: 'open',
        createdAt: Date.now() - 86400_000,
      },
      {
        id: 'mkt_2',
        sellerId: 'stu_ethan',
        sellerName: 'Ethan Reyes',
        title: 'Integrated Science 8 Workbook (Clean)',
        gradeLevel: 'Grade 8',
        subject: 'Science',
        condition: 'Good',
        priceCoins: 55,
        status: 'open',
        createdAt: Date.now() - 43200_000,
      },
    ],
    lostFound: [
      {
        id: 'lf_1',
        title: 'Navy Hydro Flask (Stickered)',
        description: 'Left near the bleachers on the Roofdeck Basketball Court.',
        floor: 'RD',
        locationNote: 'Sky Deck Bleachers',
        type: 'found',
        status: 'open',
        reporterName: 'Coach Villanueva',
        createdAt: Date.now() - 7200_000,
      },
      {
        id: 'lf_2',
        title: 'Grade 6 Math Notebook',
        description: 'Blue spiral notebook with Leo name tag.',
        floor: '2F',
        locationNote: '2F Library Study Table',
        type: 'lost',
        status: 'open',
        reporterName: 'Leo Villanueva',
        createdAt: Date.now() - 3600_000,
      },
    ],
    townHall: [
      {
        id: 'th_1',
        authorId: 'stu_maya',
        authorName: 'Maya Santos',
        gradeLevel: 'Grade 12',
        title: 'Extend 2F Library Review Hours Before Finals',
        body: 'Requesting quiet review tables stay open until 5:00 PM with peer tutors from Grades 10–12.',
        category: 'Proposal',
        upvotes: ['stu_maya', 'stu_ethan', 'stu_leo'],
        createdAt: Date.now() - 14400_000,
      },
      {
        id: 'th_2',
        authorId: 'stu_leo',
        authorName: 'Leo Villanueva',
        gradeLevel: 'Grade 6',
        title: 'Friday House Cup Basketball Bracket',
        body: 'Shoutout to all houses—meet at the Roofdeck Court right after afternoon dismissal!',
        category: 'Shoutout',
        upvotes: ['stu_leo', 'stu_mia'],
        createdAt: Date.now() - 5400_000,
      },
    ],
    voiceBroadcasts: [],
    bookings: [
      {
        id: 'bk_1',
        studentId: 'stu_ethan',
        studentName: 'Ethan Reyes',
        gradeLevel: 'Grade 9',
        slotLabel: 'Thu 10:30 AM · Mezzanine Suite',
        topic: 'Science Fair Time Management',
        status: 'scheduled',
        createdAt: Date.now() - 10800_000,
      },
    ],
    moods: [],
    reviewSessions: [
      {
        id: 'rev_1',
        hostId: 'stu_maya',
        hostName: 'Maya Santos',
        title: 'Algebra & Functions Peer Cram',
        subject: 'Mathematics',
        gradeRange: 'Grade 8 – Grade 12',
        floor: '2F',
        roomId: '2f_library',
        timeLabel: 'Today · 15:30',
        participants: ['stu_maya', 'stu_ethan'],
        flashcards: [
          { q: 'What is the slope-intercept form of a linear equation?', a: 'y = mx + b' },
          { q: 'What is the quadratic formula?', a: 'x = (-b ± √(b² - 4ac)) / 2a' },
          { q: 'What is sin(30°)?', a: '0.5 (1/2)' },
        ],
      },
      {
        id: 'rev_2',
        hostId: 'stu_leo',
        hostName: 'Leo Villanueva',
        title: 'Elementary Science & Solar System Quiz',
        subject: 'Science',
        gradeRange: 'Grade 3 – Grade 6',
        floor: '2F',
        roomId: '2f_g46',
        timeLabel: 'Today · 14:15',
        participants: ['stu_leo'],
        flashcards: [
          { q: 'Which planet is closest to the Sun?', a: 'Mercury' },
          { q: 'What process do plants use to make food from sunlight?', a: 'Photosynthesis' },
        ],
      },
    ],
    attendance: [],
    chatHistory: [
      {
        id: 'c_welcome',
        channel: 'global',
        floor: 'G',
        senderId: 'adm_principal',
        senderName: 'Principal Admin',
        senderGrade: 'Staff',
        text: 'Welcome to HHCA Virtual Campus! Explore the campus, chat with classmates, and share a note on the Freedom Wall.',
        createdAt: Date.now() - 600_000,
      },
    ],
    privateMessages: [],
    freedomWall: [
      {
        id: 'fw_welcome_1',
        authorId: 'stu_maya',
        displayAuthor: 'Maya Santos',
        gradeLevel: 'Grade 12',
        anonymous: false,
        noteColor: 'amber',
        category: 'Shoutout',
        text: 'Good luck to everyone heading into quizzes this week! Meet up at the 2F Library if you want company.',
        reactions: { heart: ['stu_leo'], clap: ['stu_ethan'], spark: [], laugh: [] },
        replies: [],
        createdAt: Date.now() - 1_800_000,
      },
      {
        id: 'fw_welcome_2',
        authorId: 'stu_leo',
        displayAuthor: 'Anonymous Student',
        gradeLevel: 'Grade 6',
        anonymous: true,
        noteColor: 'sky',
        category: 'Thought',
        text: 'Appreciating how cozy the Roofdeck Court feels in the late afternoon.',
        reactions: { heart: ['stu_maya'], clap: [], spark: ['stu_mia'], laugh: [] },
        replies: [],
        createdAt: Date.now() - 900_000,
      },
    ],
    designRequests: [
      {
        id: 'dreq_demo_1',
        studentId: 'stu_ethan',
        studentName: 'Ethan Reyes',
        gradeLevel: 'Grade 9',
        roomIds: ['3f_science'],
        approvedRoomIds: [],
        reason: 'Science Club wants to organize extra lab stations and add a second eye-wash unit.',
        status: 'pending',
        createdAt: Date.now() - 2_400_000,
        updatedAt: Date.now() - 2_400_000,
      },
    ],
    designSuggestions: [
      {
        id: 'dsug_demo_1',
        authorId: 'stu_maya',
        authorName: 'Maya Santos',
        gradeLevel: 'Grade 12',
        floorId: '3F',
        roomId: '3f_science',
        category: 'Fire Safety',
        title: 'Add fire blanket & second extinguisher near fume hoods',
        description: 'Would improve safety visibility on the east side of the 3rd Floor Science Lab.',
        pinX: 28.5,
        pinY: 4.5,
        upvotes: ['stu_maya', 'stu_ethan'],
        status: 'open',
        createdAt: Date.now() - 3_600_000,
      },
    ],
    pushSubscriptions: [],
  };
}

function loadState(): PersistedCampusState {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
      const base = createInitialState();
      const loadedBuilding: BuildingConfig = {
        ...base.building,
        ...(raw.building || {}),
        floors:
          Array.isArray(raw.building?.floors) && raw.building.floors.length > 0
            ? raw.building.floors
            : base.building.floors || DEFAULT_FLOORS,
        walls: Array.isArray(raw.building?.walls) ? raw.building.walls : base.building.walls || [],
        props: Array.isArray(raw.building?.props) ? raw.building.props : base.building.props || [],
      };
      return {
        ...base,
        ...raw,
        building: loadedBuilding,
        users: { ...base.users, ...(raw.users || {}) },
        privateMessages: Array.isArray(raw.privateMessages) ? raw.privateMessages : [],
        freedomWall: Array.isArray(raw.freedomWall) ? raw.freedomWall : base.freedomWall,
        designRequests: Array.isArray(raw.designRequests) ? raw.designRequests : base.designRequests,
        designSuggestions: Array.isArray(raw.designSuggestions) ? raw.designSuggestions : base.designSuggestions,
      };
    }
  } catch (err) {
    console.warn('Could not load saved state, initializing fresh store:', err);
  }
  return createInitialState();
}

const state = loadState();

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
    } catch (err) {
      console.warn('Persist warning:', err);
    }
  }, 500);
}

// Ephemeral real-time state (lives in memory + broadcast over WebSocket, zero Firestore quota cost)
const livePlayers = new Map<string, LivePlayer>();
const socketToUser = new Map<WebSocket, string>();
const userToSockets = new Map<string, Set<WebSocket>>();
const webauthnChallenges = new Map<string, string>();
const activeTrades = new Map<string, TradeSession>();

let chaosState: ChaosState = {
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
};

let emergencyState: EmergencyState = {
  active: false,
  type: 'normal',
  message: 'All campus zones normal.',
  assemblyPoint: 'Ground Floor Courtyard & Street Gate',
  triggeredAt: null,
};

function computeTimeAndWeather(): { phase: DayPhase; weather: WeatherType; clockLabel: string } {
  const now = new Date();
  const mins = now.getMinutes();
  // Cycle smoothly or mirror real hour with override support
  const hour = now.getHours();
  let autoPhase: DayPhase = 'morning';
  if (hour >= 12 && hour < 17) autoPhase = 'afternoon';
  else if (hour >= 17 && hour < 19) autoPhase = 'evening';
  else if (hour >= 19 || hour < 6) autoPhase = 'night';

  const weatherPool: WeatherType[] = ['sunny', 'sunny', 'golden', 'rainy'];
  const autoWeather = weatherPool[Math.floor(mins / 15) % weatherPool.length];

  return {
    phase: chaosState.phaseOverride || autoPhase,
    weather: chaosState.weatherOverride || autoWeather,
    clockLabel: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

function findRoomForPosition(floor: FloorId, x: number, y: number): string | null {
  for (const r of state.building.rooms) {
    if (r.floor !== floor) continue;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return r.id;
    }
  }
  return null;
}

function computeOccupancy(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of state.building.rooms) counts[r.id] = 0;
  for (const p of livePlayers.values()) {
    if (p.roomId && counts[p.roomId] !== undefined) {
      counts[p.roomId] += 1;
    }
  }
  return counts;
}

function signToken(userId: string): string {
  const payload = Buffer.from(JSON.stringify({ uid: userId, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string | undefined): UserAccount | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    return state.users[parsed.uid] || null;
  } catch {
    return null;
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  return derived.length === keyBuf.length && crypto.timingSafeEqual(derived, keyBuf);
}

interface AuthedRequest extends Request {
  user?: UserAccount;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required' });
    return;
  }
  next();
}

function sanitizeUser(u: UserAccount, includeSensitive = false): Partial<UserAccount> {
  const base: Partial<UserAccount> = {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    gradeLevel: u.gradeLevel,
    house: u.house,
    role: u.role,
    approved: u.approved,
    coins: u.coins,
    xp: u.xp,
    streakDays: u.streakDays,
    lastAttendanceDate: u.lastAttendanceDate,
    webauthnCredId: u.webauthnCredId,
    courses: u.courses,
    avatar: u.avatar,
    inventory: u.inventory,
    equippedGear: u.equippedGear,
    dormItems: u.dormItems,
    completedQuestIds: u.completedQuestIds,
  };
  if (includeSensitive) {
    base.email = u.email;
    base.inviteCode = u.inviteCode;
    base.guardianPin = u.guardianPin;
  }
  return base;
}

function broadcastWs(event: string, data: unknown, filterFn?: (userId: string) => boolean) {
  const msg = JSON.stringify({ event, data });
  for (const [ws, uid] of socketToUser.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (filterFn && !filterFn(uid)) continue;
    ws.send(msg);
  }
}

async function sendPushToAll(title: string, body: string) {
  const payload = JSON.stringify({ title, body, url: '/' });
  for (const sub of state.pushSubscriptions) {
    try {
      await webpush.sendNotification(sub.subscription, payload);
    } catch {
      // ignore expired subscriptions
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Public bootstrap info (no secrets)
  app.get('/api/bootstrap', (_req, res) => {
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const adminClaimed = envPasscodeSet || Boolean(state.adminClaimHash);
    const demoStudents = Object.values(state.users)
      .filter((u) => u.role === 'student' && u.approved && u.inviteCode)
      .slice(0, 4)
      .map((u) => ({
        username: u.username,
        displayName: u.displayName,
        gradeLevel: u.gradeLevel,
        house: u.house,
        code: u.inviteCode,
      }));

    res.json({
      building: state.building,
      adminClaimed,
      vapidPublicKey: vapidKeys.publicKey,
      timeWeather: computeTimeAndWeather(),
      emergency: emergencyState,
      chaos: chaosState,
      demoStudents,
      shopCatalog: SHOP_CATALOG,
      dailyQuests: DAILY_QUESTS,
    });
  });

  // Public cached building & offline schedules route
  app.get('/api/building', (_req, res) => {
    res.json({
      building: state.building,
      occupancy: computeOccupancy(),
      timeWeather: computeTimeAndWeather(),
      emergency: emergencyState,
    });
  });

  app.get('/api/schedules/:grade', (req, res) => {
    const grade = cleanText(req.params.grade, 20) as GradeLevel;
    res.json({ grade, slots: getScheduleForGrade(grade) });
  });

  // One-Tap Student Code Login
  app.post('/api/auth/one-tap', (req, res) => {
    const code = cleanText(req.body?.code, 32).toUpperCase();
    const username = cleanText(req.body?.username, 32).toLowerCase();

    const matched = Object.values(state.users).find((u) => {
      if (!u.approved || !u.inviteCode) return false;
      const codeMatches = u.inviteCode.toUpperCase() === code;
      if (!codeMatches) return false;
      if (username && u.username.toLowerCase() !== username) return false;
      return true;
    });

    if (!matched) {
      res.status(401).json({ error: 'Invalid or unapproved one-tap invite code or username.' });
      return;
    }

    const token = signToken(matched.id);
    res.json({ token, user: sanitizeUser(matched, true) });
  });

  // Student Registration Request (pending Admin approval)
  app.post('/api/auth/request-access', (req, res) => {
    const displayName = cleanText(req.body?.displayName, 64);
    const username = cleanText(req.body?.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const email = cleanText(req.body?.email, 140);
    const gradeLevel = cleanText(req.body?.gradeLevel, 20) as GradeLevel;

    if (!displayName || !username || !email.includes('@') || !gradeLevel || gradeLevel === 'Staff') {
      res.status(400).json({ error: 'Valid name, username, registered email, and K–12 grade are required.' });
      return;
    }
    if (Object.values(state.users).some((u) => u.username.toLowerCase() === username)) {
      res.status(409).json({ error: 'Username already exists in the K–12 roster.' });
      return;
    }

    const id = `stu_${crypto.randomBytes(5).toString('hex')}`;
    const houses: HouseName[] = ['Sapphire', 'Gold', 'Crimson', 'Emerald'];
    const newUser: UserAccount = {
      id,
      username,
      displayName,
      email,
      gradeLevel,
      house: houses[Math.floor(Math.random() * houses.length)],
      role: 'student',
      approved: false,
      inviteCode: makeCode(),
      coins: 120,
      xp: 0,
      streakDays: 0,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['Homeroom', 'Mathematics', 'Science'],
      avatar: {
        skinTone: '#F1C27D',
        hairStyle: 'short',
        hairColor: '#1E293B',
        uniformColor: '#0F2547',
        hat: null,
        accessory: null,
        pet: null,
      },
      inventory: { mat_chalk: 2 },
      equippedGear: [],
      dormItems: [],
      completedQuestIds: [],
      guardianPin: String(crypto.randomInt(1000, 9999)),
    };
    state.users[id] = newUser;
    scheduleSave();
    res.status(201).json({ ok: true, message: 'Registration queued for Admin approval & email code dispatch.' });
  });

  // Admin Login via Firebase Google ID Token (verifies against Google Identity Toolkit)
  app.post('/api/auth/admin-google', async (req, res) => {
    const idToken = String(req.body?.idToken || '');
    if (!idToken || !firebaseApiKey) {
      res.status(400).json({ error: 'Firebase ID token unavailable.' });
      return;
    }
    try {
      const resp = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      if (!resp.ok) {
        res.status(401).json({ error: 'Could not verify Google account.' });
        return;
      }
      const data = (await resp.json()) as { users?: Array<{ email?: string; emailVerified?: boolean; displayName?: string; localId?: string }> };
      const fbUser = data.users?.[0];
      if (!fbUser || !fbUser.emailVerified || !fbUser.email) {
        res.status(401).json({ error: 'Verified email required.' });
        return;
      }

      if (fbUser.email.toLowerCase() === ADMIN_EMAIL) {
        const admin = state.users['adm_principal'];
        const token = signToken(admin.id);
        res.json({ token, user: sanitizeUser(admin, true) });
        return;
      }

      // Check if Google email matches an approved K-12 student
      const student = Object.values(state.users).find(
        (u) => u.email.toLowerCase() === fbUser.email!.toLowerCase() && u.approved,
      );
      if (!student) {
        res.status(403).json({ error: 'This Google account is not on the approved HHCA roster yet.' });
        return;
      }
      const token = signToken(student.id);
      res.json({ token, user: sanitizeUser(student, true) });
    } catch {
      res.status(500).json({ error: 'Token verification error.' });
    }
  });

  // First-Run Admin Claim / Passcode Login (per securecoder-persona)
  app.post('/api/auth/admin-passcode', (req, res) => {
    const passcode = String(req.body?.passcode || '').trim();
    if (passcode.length < 4) {
      res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      if (passcode !== envPasscode) {
        res.status(401).json({ error: 'Invalid Admin passcode.' });
        return;
      }
    } else if (!state.adminClaimHash) {
      state.adminClaimHash = hashPassword(passcode);
      scheduleSave();
    } else {
      if (!verifyPassword(passcode, state.adminClaimHash)) {
        res.status(401).json({ error: 'Invalid Admin passcode.' });
        return;
      }
    }

    const admin = state.users['adm_principal'];
    const token = signToken(admin.id);
    res.json({ token, user: sanitizeUser(admin, true) });
  });

  // Current user session refresh
  app.get('/api/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  // WebAuthn Biometric Passkey Challenge + Registration + Verification
  app.post('/api/auth/webauthn/challenge', (req, res) => {
    const challenge = crypto.randomBytes(32).toString('base64url');
    const key = cleanText(req.body?.username || 'global', 64) || 'global';
    webauthnChallenges.set(key, challenge);
    res.json({ challenge });
  });

  app.post('/api/auth/webauthn/register', requireAuth, (req: AuthedRequest, res) => {
    const credId = cleanText(req.body?.credentialId, 256);
    if (!credId) {
      res.status(400).json({ error: 'Missing WebAuthn credentialId' });
      return;
    }
    req.user!.webauthnCredId = credId;
    scheduleSave();
    res.json({ ok: true, webauthnCredId: credId });
  });

  app.post('/api/auth/webauthn/login', (req, res) => {
    const credId = cleanText(req.body?.credentialId, 256);
    const clientDataJSON = String(req.body?.clientDataJSON || '');
    const username = cleanText(req.body?.username, 64);

    if (!credId || !clientDataJSON) {
      res.status(400).json({ error: 'Invalid WebAuthn assertion payload' });
      return;
    }

    try {
      const parsed = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf-8')) as {
        type?: string;
        challenge?: string;
      };
      const expectedChallenge = webauthnChallenges.get(username || 'global');
      if (parsed.type !== 'webauthn.get' || (expectedChallenge && parsed.challenge !== expectedChallenge)) {
        res.status(401).json({ error: 'WebAuthn challenge mismatch' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Malformed clientDataJSON' });
      return;
    }

    const matched = Object.values(state.users).find((u) => u.webauthnCredId === credId && u.approved);
    if (!matched) {
      res.status(404).json({ error: 'No student account bound to this passkey yet.' });
      return;
    }
    const token = signToken(matched.id);
    res.json({ token, user: sanitizeUser(matched, true) });
  });

  // Biometric / Daily / Kiosk Attendance Tracking
  app.get('/api/attendance', requireAuth, (req: AuthedRequest, res) => {
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'counselor';
    const logs = isStaff
      ? state.attendance.slice(-100).reverse()
      : state.attendance.filter((a) => a.userId === req.user!.id).slice(-30).reverse();
    res.json({ logs });
  });

  app.post('/api/attendance/checkin', requireAuth, (req: AuthedRequest, res) => {
    const method = req.body?.method === 'webauthn' ? 'webauthn' : req.body?.method === 'kiosk_pin' ? 'kiosk_pin' : 'one_tap';
    const floor = (cleanText(req.body?.floor, 4) || 'G') as FloorId;
    const today = new Date().toISOString().slice(0, 10);

    let bonusCoins = 0;
    let bonusXp = 0;
    if (req.user!.lastAttendanceDate !== today) {
      req.user!.lastAttendanceDate = today;
      req.user!.streakDays += 1;
      bonusCoins = 30 + Math.min(req.user!.streakDays * 5, 50);
      bonusXp = 40;
      req.user!.coins += bonusCoins;
      req.user!.xp += bonusXp;
    }

    const rec: AttendanceRecord = {
      id: `att_${crypto.randomBytes(4).toString('hex')}`,
      userId: req.user!.id,
      displayName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      method,
      floor,
      timestamp: Date.now(),
    };
    state.attendance.push(rec);
    if (state.attendance.length > 500) state.attendance = state.attendance.slice(-500);
    scheduleSave();

    res.json({ record: rec, bonusCoins, bonusXp, user: sanitizeUser(req.user!, true) });
  });

  // Avatar, Shop, Crafting, Quests, Mini-Games, Dorms
  app.post('/api/avatar', requireAuth, (req: AuthedRequest, res) => {
    const av = req.body?.avatar || {};
    const validHair = ['short', 'bob', 'spiky', 'ponytail', 'curly', 'wavy', 'twin_buns'];
    const validEyes = ['classic', 'cheerful', 'cool', 'starry'];
    const validOutfits = ['uniform', 'varsity', 'labcoat', 'hoodie'];

    const nextHair = validHair.includes(av.hairStyle) ? av.hairStyle : req.user!.avatar.hairStyle;
    const nextEyes = validEyes.includes(av.eyeStyle) ? av.eyeStyle : req.user!.avatar.eyeStyle || 'classic';
    const nextOutfit = validOutfits.includes(av.outfitStyle)
      ? av.outfitStyle
      : req.user!.avatar.outfitStyle || 'uniform';

    req.user!.avatar = {
      skinTone: cleanText(av.skinTone || req.user!.avatar.skinTone, 16),
      hairStyle: nextHair,
      hairColor: cleanText(av.hairColor || req.user!.avatar.hairColor, 16),
      uniformColor: cleanText(av.uniformColor || req.user!.avatar.uniformColor, 16),
      eyeStyle: nextEyes,
      outfitStyle: nextOutfit,
      hat: av.hat === null ? null : cleanText(av.hat ?? req.user!.avatar.hat ?? '', 40) || null,
      accessory:
        av.accessory === null ? null : cleanText(av.accessory ?? req.user!.avatar.accessory ?? '', 40) || null,
      pet: av.pet === null ? null : cleanText(av.pet ?? req.user!.avatar.pet ?? '', 40) || null,
    };
    const lp = livePlayers.get(req.user!.id);
    if (lp) {
      lp.avatar = req.user!.avatar;
      broadcastWs('player:updated', lp);
    }
    scheduleSave();
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/shop/buy', requireAuth, (req: AuthedRequest, res) => {
    const itemId = cleanText(req.body?.itemId, 40);
    const item = SHOP_CATALOG.find((i) => i.id === itemId);
    if (!item || item.priceCoins <= 0) {
      res.status(400).json({ error: 'Item not purchasable.' });
      return;
    }
    if (req.user!.coins < item.priceCoins) {
      res.status(400).json({ error: 'Not enough Campus Coins.' });
      return;
    }
    req.user!.coins -= item.priceCoins;
    req.user!.inventory[itemId] = (req.user!.inventory[itemId] || 0) + 1;

    if (item.category === 'hat') req.user!.avatar.hat = item.id;
    if (item.category === 'accessory') req.user!.avatar.accessory = item.id;
    if (item.category === 'pet') req.user!.avatar.pet = item.id;

    const lp = livePlayers.get(req.user!.id);
    if (lp) {
      lp.avatar = req.user!.avatar;
      broadcastWs('player:updated', lp);
    }
    scheduleSave();
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/craft', requireAuth, (req: AuthedRequest, res) => {
    const itemId = cleanText(req.body?.itemId, 40);
    const item = SHOP_CATALOG.find((i) => i.id === itemId && i.craftRecipe);
    if (!item || !item.craftRecipe) {
      res.status(400).json({ error: 'Invalid crafting blueprint.' });
      return;
    }
    for (const [mat, qty] of Object.entries(item.craftRecipe)) {
      if ((req.user!.inventory[mat] || 0) < qty) {
        res.status(400).json({ error: `Missing crafting material: ${mat}` });
        return;
      }
    }
    for (const [mat, qty] of Object.entries(item.craftRecipe)) {
      req.user!.inventory[mat] -= qty;
    }
    req.user!.inventory[itemId] = (req.user!.inventory[itemId] || 0) + 1;
    if (!req.user!.equippedGear.includes(itemId)) {
      req.user!.equippedGear.push(itemId);
    }
    req.user!.xp += 45;
    scheduleSave();
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/dorm/save', requireAuth, (req: AuthedRequest, res) => {
    const items = Array.isArray(req.body?.dormItems) ? req.body.dormItems.slice(0, 32) : [];
    req.user!.dormItems = items.map((d: Record<string, unknown>) => ({
      instanceId: cleanText(d.instanceId || crypto.randomBytes(3).toString('hex'), 24),
      itemId: cleanText(d.itemId, 40),
      x: Math.max(0, Math.min(7, Number(d.x) || 0)),
      y: Math.max(0, Math.min(5, Number(d.y) || 0)),
    }));
    scheduleSave();
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/quests/complete', requireAuth, (req: AuthedRequest, res) => {
    const questId = cleanText(req.body?.questId, 40);
    const quest = DAILY_QUESTS.find((q) => q.id === questId);
    if (!quest) {
      res.status(400).json({ error: 'Quest not found.' });
      return;
    }
    if (!req.user!.completedQuestIds.includes(questId)) {
      req.user!.completedQuestIds.push(questId);
      req.user!.coins += quest.rewardCoins;
      req.user!.xp += quest.rewardXp;
      // Grant a random crafting material
      const mats = ['mat_chalk', 'mat_wood', 'mat_chip', 'mat_thread'];
      const mat = mats[crypto.randomInt(0, mats.length)];
      req.user!.inventory[mat] = (req.user!.inventory[mat] || 0) + 1;
      scheduleSave();
    }
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/minigame/reward', requireAuth, (req: AuthedRequest, res) => {
    const score = Math.max(0, Math.min(100, Math.round(Number(req.body?.score) || 0)));
    const hasCharm = req.user!.equippedGear.includes('gear_charm');
    const coinsEarned = Math.round((15 + score * 2) * (hasCharm ? 1.3 : 1));
    const xpEarned = 20 + score * 2;
    req.user!.coins += coinsEarned;
    req.user!.xp += xpEarned;

    const mats = ['mat_chalk', 'mat_wood', 'mat_chip', 'mat_thread'];
    const bonusMat = mats[crypto.randomInt(0, mats.length)];
    req.user!.inventory[bonusMat] = (req.user!.inventory[bonusMat] || 0) + 1;
    scheduleSave();
    res.json({ coinsEarned, xpEarned, bonusMat, user: sanitizeUser(req.user!, true) });
  });

  // Directory & Leaderboard
  app.get('/api/directory', requireAuth, (_req, res) => {
    const students = Object.values(state.users)
      .filter((u) => u.approved)
      .map((u) => {
        const live = livePlayers.get(u.id);
        return {
          ...sanitizeUser(u, false),
          online: Boolean(live),
          floor: live?.floor || null,
          roomId: live?.roomId || null,
        };
      });
    res.json({ users: students });
  });

  app.get('/api/leaderboard', requireAuth, (_req, res) => {
    const all = Object.values(state.users).filter((u) => u.approved);
    const topStudents = [...all]
      .filter((u) => u.role === 'student')
      .sort((a, b) => b.xp - a.xp)
      .slice(0, 12)
      .map((u) => sanitizeUser(u, false));
    const topAdmins = [...all]
      .filter((u) => u.role === 'admin' || u.role === 'counselor')
      .sort((a, b) => b.xp - a.xp)
      .map((u) => sanitizeUser(u, false));

    const houses: Record<HouseName, number> = { Sapphire: 0, Gold: 0, Crimson: 0, Emerald: 0 };
    for (const u of all) {
      houses[u.house] = (houses[u.house] || 0) + u.xp;
    }
    res.json({ topStudents, topAdmins, houses });
  });

  // Clubs
  app.get('/api/clubs', requireAuth, (_req, res) => res.json({ clubs: state.clubs }));

  app.post('/api/clubs', requireAuth, (req: AuthedRequest, res) => {
    const name = cleanText(req.body?.name, 60);
    const description = cleanText(req.body?.description, 200);
    const rules = cleanText(req.body?.rules, 400);
    const crestColor = cleanText(req.body?.crestColor || '#0F2547', 16);
    if (!name || !rules) {
      res.status(400).json({ error: 'Club name and rules are required.' });
      return;
    }
    const club: ClubItem = {
      id: `club_${crypto.randomBytes(4).toString('hex')}`,
      name,
      description,
      rules,
      crestColor,
      ownerId: req.user!.id,
      ownerName: req.user!.displayName,
      members: [req.user!.id],
      announcements: [],
    };
    state.clubs.unshift(club);
    scheduleSave();
    res.status(201).json({ club });
  });

  app.post('/api/clubs/:id/join', requireAuth, (req: AuthedRequest, res) => {
    const club = state.clubs.find((c) => c.id === req.params.id);
    if (!club) {
      res.status(404).json({ error: 'Club not found.' });
      return;
    }
    const idx = club.members.indexOf(req.user!.id);
    if (idx === -1) club.members.push(req.user!.id);
    else club.members.splice(idx, 1);
    scheduleSave();
    res.json({ club });
  });

  app.post('/api/clubs/:id/announce', requireAuth, (req: AuthedRequest, res) => {
    const club = state.clubs.find((c) => c.id === req.params.id);
    if (!club) {
      res.status(404).json({ error: 'Club not found.' });
      return;
    }
    const text = cleanText(req.body?.text, 240);
    if (!text) return;
    club.announcements.unshift({
      id: `ca_${crypto.randomBytes(3).toString('hex')}`,
      author: req.user!.displayName,
      text,
      createdAt: Date.now(),
    });
    scheduleSave();
    res.json({ club });
  });

  // Textbook Marketplace
  app.get('/api/marketplace', requireAuth, (_req, res) => res.json({ listings: state.marketplace }));

  app.post('/api/marketplace', requireAuth, (req: AuthedRequest, res) => {
    const title = cleanText(req.body?.title, 100);
    const subject = cleanText(req.body?.subject, 40);
    const gradeLevel = (cleanText(req.body?.gradeLevel, 20) || req.user!.gradeLevel) as GradeLevel;
    const condition = (['Like New', 'Good', 'Used'].includes(req.body?.condition) ? req.body.condition : 'Good') as TextbookListing['condition'];
    const priceCoins = Math.max(5, Math.min(5000, Math.round(Number(req.body?.priceCoins) || 50)));
    if (!title || !subject) {
      res.status(400).json({ error: 'Book title and subject required.' });
      return;
    }
    const listing: TextbookListing = {
      id: `mkt_${crypto.randomBytes(4).toString('hex')}`,
      sellerId: req.user!.id,
      sellerName: req.user!.displayName,
      title,
      gradeLevel,
      subject,
      condition,
      priceCoins,
      status: 'open',
      createdAt: Date.now(),
    };
    state.marketplace.unshift(listing);
    scheduleSave();
    res.status(201).json({ listing });
  });

  app.post('/api/marketplace/:id/buy', requireAuth, (req: AuthedRequest, res) => {
    const listing = state.marketplace.find((l) => l.id === req.params.id);
    if (!listing || listing.status !== 'open') {
      res.status(400).json({ error: 'Listing unavailable.' });
      return;
    }
    if (listing.sellerId === req.user!.id) {
      res.status(400).json({ error: 'Cannot buy your own listing.' });
      return;
    }
    if (req.user!.coins < listing.priceCoins) {
      res.status(400).json({ error: 'Insufficient Campus Coins.' });
      return;
    }
    req.user!.coins -= listing.priceCoins;
    const seller = state.users[listing.sellerId];
    if (seller) seller.coins += listing.priceCoins;
    listing.status = 'sold';
    listing.buyerName = req.user!.displayName;
    scheduleSave();
    res.json({ listing, user: sanitizeUser(req.user!, true) });
  });

  // Lost & Found
  app.get('/api/lost-found', requireAuth, (_req, res) => res.json({ items: state.lostFound }));

  app.post('/api/lost-found', requireAuth, (req: AuthedRequest, res) => {
    const title = cleanText(req.body?.title, 80);
    const description = cleanText(req.body?.description, 240);
    const floor = (cleanText(req.body?.floor, 4) || 'G') as FloorId;
    const locationNote = cleanText(req.body?.locationNote, 80);
    const type = req.body?.type === 'lost' ? 'lost' : 'found';
    if (!title) {
      res.status(400).json({ error: 'Item name required.' });
      return;
    }
    const item: LostFoundItem = {
      id: `lf_${crypto.randomBytes(4).toString('hex')}`,
      title,
      description,
      floor,
      locationNote,
      type,
      status: 'open',
      reporterName: req.user!.displayName,
      createdAt: Date.now(),
    };
    state.lostFound.unshift(item);
    scheduleSave();
    res.status(201).json({ item });
  });

  app.post('/api/lost-found/:id/claim', requireAuth, (req: AuthedRequest, res) => {
    const item = state.lostFound.find((i) => i.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    item.status = 'claimed';
    item.claimedBy = req.user!.displayName;
    scheduleSave();
    res.json({ item });
  });

  // Town Hall (Student Voice) & Voice PA Broadcasts
  app.get('/api/town-hall', requireAuth, (_req, res) => {
    res.json({ posts: state.townHall, broadcasts: state.voiceBroadcasts });
  });

  app.post('/api/town-hall', requireAuth, (req: AuthedRequest, res) => {
    const title = cleanText(req.body?.title, 100);
    const body = cleanText(req.body?.body, 400);
    const category = (['Proposal', 'Announcement', 'Shoutout'].includes(req.body?.category)
      ? req.body.category
      : 'Announcement') as TownHallPost['category'];
    if (!title || !body) {
      res.status(400).json({ error: 'Title and message required.' });
      return;
    }
    const post: TownHallPost = {
      id: `th_${crypto.randomBytes(4).toString('hex')}`,
      authorId: req.user!.id,
      authorName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      title,
      body,
      category,
      upvotes: [req.user!.id],
      createdAt: Date.now(),
    };
    state.townHall.unshift(post);
    scheduleSave();
    broadcastWs('townhall:new', post);
    res.status(201).json({ post });
  });

  app.post('/api/town-hall/:id/upvote', requireAuth, (req: AuthedRequest, res) => {
    const post = state.townHall.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const idx = post.upvotes.indexOf(req.user!.id);
    if (idx === -1) post.upvotes.push(req.user!.id);
    else post.upvotes.splice(idx, 1);
    scheduleSave();
    res.json({ post });
  });

  app.post('/api/voice-broadcast', requireAuth, (req: AuthedRequest, res) => {
    const caption = cleanText(req.body?.caption, 120) || 'Student PA Message';
    const floor = (cleanText(req.body?.floor, 4) || 'ALL') as FloorId | 'ALL';
    const audioDataUrl = String(req.body?.audioDataUrl || '');
    const durationSec = Math.max(1, Math.min(20, Math.round(Number(req.body?.durationSec) || 5)));

    if (!audioDataUrl.startsWith('data:audio/')) {
      res.status(400).json({ error: 'Valid recorded audio data required.' });
      return;
    }
    if (audioDataUrl.length > 600_000) {
      res.status(413).json({ error: 'Voice clip exceeds 15-second limit.' });
      return;
    }

    const bc: VoiceBroadcast = {
      id: `vb_${crypto.randomBytes(4).toString('hex')}`,
      authorId: req.user!.id,
      authorName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      floor,
      caption,
      audioDataUrl,
      durationSec,
      createdAt: Date.now(),
    };
    state.voiceBroadcasts.unshift(bc);
    if (state.voiceBroadcasts.length > 25) state.voiceBroadcasts = state.voiceBroadcasts.slice(0, 25);
    scheduleSave();
    broadcastWs('voice:broadcast', bc);
    res.status(201).json({ broadcast: bc });
  });

  // Wellness & Counselor Booking (strictly scoped to student + counselor/admin)
  app.get('/api/wellness', requireAuth, (req: AuthedRequest, res) => {
    const isStaff = req.user!.role === 'admin' || req.user!.role === 'counselor';
    const bookings = isStaff
      ? state.bookings
      : state.bookings.filter((b) => b.studentId === req.user!.id);
    const moods = state.moods.filter((m) => m.studentId === req.user!.id).slice(-14).reverse();
    res.json({ bookings, moods });
  });

  app.post('/api/wellness/mood', requireAuth, (req: AuthedRequest, res) => {
    const mood = (['great', 'good', 'okay', 'stressed', 'overwhelmed'].includes(req.body?.mood)
      ? req.body.mood
      : 'good') as MoodCheckIn['mood'];
    const note = cleanText(req.body?.note, 240);
    const entry: MoodCheckIn = {
      id: `md_${crypto.randomBytes(4).toString('hex')}`,
      studentId: req.user!.id,
      mood,
      note,
      createdAt: Date.now(),
    };
    state.moods.push(entry);
    scheduleSave();
    res.status(201).json({ entry });
  });

  app.post('/api/wellness/book', requireAuth, (req: AuthedRequest, res) => {
    const slotLabel = cleanText(req.body?.slotLabel, 60);
    const topic = cleanText(req.body?.topic, 160);
    if (!slotLabel || !topic) {
      res.status(400).json({ error: 'Time slot and topic required.' });
      return;
    }
    const booking: CounselorBooking = {
      id: `bk_${crypto.randomBytes(4).toString('hex')}`,
      studentId: req.user!.id,
      studentName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      slotLabel,
      topic,
      status: 'scheduled',
      createdAt: Date.now(),
    };
    state.bookings.unshift(booking);
    scheduleSave();
    res.status(201).json({ booking });
  });

  // Review Sessions & Study Group Matching
  app.get('/api/academics', requireAuth, (req: AuthedRequest, res) => {
    const myCourses = new Set(req.user!.courses.map((c) => c.toLowerCase()));
    const matches = Object.values(state.users)
      .filter((u) => u.id !== req.user!.id && u.approved && u.role === 'student')
      .map((u) => {
        const shared = u.courses.filter((c) => myCourses.has(c.toLowerCase()));
        return {
          ...sanitizeUser(u, false),
          sharedCourses: shared,
          matchScore: shared.length,
        };
      })
      .filter((m) => m.matchScore > 0 || m.gradeLevel === req.user!.gradeLevel)
      .sort((a, b) => b.matchScore - a.matchScore);

    res.json({
      reviewSessions: state.reviewSessions,
      studyMatches: matches,
      myCourses: req.user!.courses,
      schedule: getScheduleForGrade(req.user!.gradeLevel),
    });
  });

  app.post('/api/academics/courses', requireAuth, (req: AuthedRequest, res) => {
    const raw = Array.isArray(req.body?.courses) ? req.body.courses : [];
    req.user!.courses = raw.slice(0, 10).map((c: unknown) => cleanText(c, 40)).filter(Boolean);
    scheduleSave();
    res.json({ user: sanitizeUser(req.user!, true) });
  });

  app.post('/api/academics/reviews', requireAuth, (req: AuthedRequest, res) => {
    const title = cleanText(req.body?.title, 80);
    const subject = cleanText(req.body?.subject, 40);
    const gradeRange = cleanText(req.body?.gradeRange || req.user!.gradeLevel, 30);
    const floor = (cleanText(req.body?.floor, 4) || '2F') as FloorId;
    const roomId = cleanText(req.body?.roomId || '2f_library', 32);
    const timeLabel = cleanText(req.body?.timeLabel || 'Today · 15:00', 40);
    if (!title || !subject) {
      res.status(400).json({ error: 'Title and subject required.' });
      return;
    }
    const session: ReviewSession = {
      id: `rev_${crypto.randomBytes(4).toString('hex')}`,
      hostId: req.user!.id,
      hostName: req.user!.displayName,
      title,
      subject,
      gradeRange,
      floor,
      roomId,
      timeLabel,
      participants: [req.user!.id],
      flashcards: Array.isArray(req.body?.flashcards) && req.body.flashcards.length > 0
        ? req.body.flashcards.slice(0, 8).map((f: Record<string, unknown>) => ({
            q: cleanText(f.q, 140),
            a: cleanText(f.a, 140),
          }))
        : [{ q: `${subject} Core Concept Check`, a: 'Review textbook summary & key formulas.' }],
    };
    state.reviewSessions.unshift(session);
    scheduleSave();
    res.status(201).json({ session });
  });

  app.post('/api/academics/reviews/:id/join', requireAuth, (req: AuthedRequest, res) => {
    const session = state.reviewSessions.find((r) => r.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (!session.participants.includes(req.user!.id)) {
      session.participants.push(req.user!.id);
      req.user!.xp += 25;
      req.user!.coins += 20;
      scheduleSave();
    }
    res.json({ session, user: sanitizeUser(req.user!, true) });
  });

  // Web Push Subscription & Admin Push Broadcast
  app.post('/api/push/subscribe', requireAuth, (req: AuthedRequest, res) => {
    const sub = req.body?.subscription as webpush.PushSubscription | undefined;
    if (!sub || !sub.endpoint) {
      res.status(400).json({ error: 'Invalid push subscription.' });
      return;
    }
    const exists = state.pushSubscriptions.some((s) => s.subscription.endpoint === sub.endpoint);
    if (!exists) {
      state.pushSubscriptions.push({ userId: req.user!.id, subscription: sub });
      scheduleSave();
    }
    res.json({ ok: true });
  });

  // ADMIN ROUTES
  app.get('/api/admin/roster', requireAuth, requireAdmin, (_req, res) => {
    const roster = Object.values(state.users).map((u) => sanitizeUser(u, true));
    res.json({ roster });
  });

  app.post('/api/admin/roster/add', requireAuth, requireAdmin, (req, res) => {
    const displayName = cleanText(req.body?.displayName, 64);
    const username = cleanText(req.body?.username, 32).toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const email = cleanText(req.body?.email, 140);
    const gradeLevel = cleanText(req.body?.gradeLevel, 20) as GradeLevel;
    const house = (['Sapphire', 'Gold', 'Crimson', 'Emerald'].includes(req.body?.house)
      ? req.body.house
      : 'Sapphire') as HouseName;
    if (!displayName || !username || !email.includes('@') || !gradeLevel) {
      res.status(400).json({ error: 'Name, username, email, and K–12 grade required.' });
      return;
    }
    const id = `stu_${crypto.randomBytes(5).toString('hex')}`;
    const inviteCode = makeCode();
    const user: UserAccount = {
      id,
      username,
      displayName,
      email,
      gradeLevel,
      house,
      role: 'student',
      approved: true,
      inviteCode,
      coins: 150,
      xp: 0,
      streakDays: 0,
      lastAttendanceDate: null,
      webauthnCredId: null,
      courses: ['Homeroom', 'Mathematics', 'Science'],
      avatar: {
        skinTone: '#F1C27D',
        hairStyle: 'short',
        hairColor: '#1E293B',
        uniformColor: '#0F2547',
        hat: null,
        accessory: null,
        pet: null,
      },
      inventory: { mat_chalk: 2 },
      equippedGear: [],
      dormItems: [],
      completedQuestIds: [],
      guardianPin: String(crypto.randomInt(1000, 9999)),
    };
    state.users[id] = user;
    scheduleSave();
    res.status(201).json({ student: sanitizeUser(user, true) });
  });

  app.post('/api/admin/roster/:id/approve', requireAuth, requireAdmin, (req, res) => {
    const user = state.users[req.params.id];
    if (!user) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    user.approved = true;
    user.inviteCode = makeCode();
    scheduleSave();
    res.json({ student: sanitizeUser(user, true) });
  });

  app.post('/api/admin/building', requireAuth, requireAdmin, (req, res) => {
    const next = req.body?.building as BuildingConfig | undefined;
    if (!next || !Array.isArray(next.rooms) || next.rooms.length === 0) {
      res.status(400).json({ error: 'Valid building configuration with at least 1 room is required.' });
      return;
    }

    const rawFloors = Array.isArray(next.floors) && next.floors.length > 0 ? next.floors : getBuildingFloors(state.building);
    const floors: FloorConfig[] = rawFloors.slice(0, 16).map((f, idx) => ({
      id: cleanText(f.id, 12).toUpperCase().replace(/[^A-Z0-9_-]/g, '') || `F${idx + 1}`,
      label: cleanText(f.label, 48) || `Floor ${idx + 1}`,
      order: typeof f.order === 'number' ? f.order : idx,
      outdoor: Boolean(f.outdoor),
      floorColor: /^#[0-9a-fA-F]{6}$/.test(String(f.floorColor || '')) ? f.floorColor : undefined,
    }));

    const walls: CampusWall[] = Array.isArray(next.walls)
      ? next.walls.slice(0, 250).map((w, idx) => ({
          id: cleanText(w.id, 48) || `w_${idx}_${Date.now().toString(36)}`,
          floor: cleanText(w.floor, 12) || floors[0].id,
          roomId: w.roomId ? cleanText(w.roomId, 48) : undefined,
          x1: Math.max(0, Math.min(32, Number(w.x1) || 0)),
          y1: Math.max(0, Math.min(20, Number(w.y1) || 0)),
          x2: Math.max(0, Math.min(32, Number(w.x2) || 0)),
          y2: Math.max(0, Math.min(20, Number(w.y2) || 0)),
          thickness: Math.max(0.2, Math.min(1.5, Number(w.thickness) || 0.45)),
          style: (['concrete', 'glass', 'partition', 'safety_barrier'].includes(String(w.style))
            ? w.style
            : 'concrete') as CampusWall['style'],
          hasDoor: Boolean(w.hasDoor),
        }))
      : state.building.walls || [];

    const props: CampusProp[] = Array.isArray(next.props)
      ? next.props.slice(0, 400).map((p, idx) => ({
          id: cleanText(p.id, 48) || `p_${idx}_${Date.now().toString(36)}`,
          floor: cleanText(p.floor, 12) || floors[0].id,
          roomId: p.roomId ? cleanText(p.roomId, 48) : undefined,
          category: (['fire_safety', 'laboratory', 'classroom', 'furniture'].includes(String(p.category))
            ? p.category
            : 'furniture') as CampusProp['category'],
          type: cleanText(p.type, 40) as CampusProp['type'],
          label: cleanText(p.label, 64) || 'Fixture',
          x: Math.max(0, Math.min(31.5, Number(p.x) || 0)),
          y: Math.max(0, Math.min(19.5, Number(p.y) || 0)),
          w: Math.max(0.5, Math.min(10, Number(p.w) || 1)),
          h: Math.max(0.5, Math.min(10, Number(p.h) || 1)),
          rotation: ([0, 90, 180, 270].includes(Number(p.rotation)) ? Number(p.rotation) : 0) as 0 | 90 | 180 | 270,
          solid: p.solid !== false,
          colorHex: p.colorHex && /^#[0-9a-fA-F]{6}$/.test(p.colorHex) ? p.colorHex : undefined,
        }))
      : state.building.props || [];

    state.building = {
      schoolName: cleanText(next.schoolName, 100) || state.building.schoolName,
      shortName: cleanText(next.shortName, 16) || state.building.shortName,
      motto: cleanText(next.motto, 140) || state.building.motto,
      primaryColor: /^#[0-9a-fA-F]{6}$/.test(next.primaryColor) ? next.primaryColor : state.building.primaryColor,
      accentColor: /^#[0-9a-fA-F]{6}$/.test(next.accentColor) ? next.accentColor : state.building.accentColor,
      gridWidth: 32,
      gridHeight: 20,
      floors,
      rooms: next.rooms.slice(0, 120),
      walls,
      props,
    };
    scheduleSave();
    broadcastWs('building:updated', state.building);
    res.json({ building: state.building });
  });

  // STUDENT & ADMIN DESIGN COLLABORATION (Access Requests, Co-Editing, Improvement Suggestions)
  app.get('/api/designs/state', requireAuth, (req: AuthedRequest, res) => {
    const isAdmin = req.user!.role === 'admin';
    const requests = isAdmin
      ? state.designRequests
      : state.designRequests.filter((r) => r.studentId === req.user!.id);
    res.json({
      requests,
      suggestions: state.designSuggestions,
    });
  });

  app.post('/api/designs/requests', requireAuth, (req: AuthedRequest, res) => {
    const rawIds = Array.isArray(req.body?.roomIds) ? req.body.roomIds : [];
    const validRoomIds = rawIds
      .map((id: unknown) => cleanText(id, 48))
      .filter((id: string) => state.building.rooms.some((rm) => rm.id === id));
    const reason = cleanText(req.body?.reason, 320);

    if (validRoomIds.length === 0 || !reason) {
      res.status(400).json({ error: 'Select at least one room and include a brief design purpose.' });
      return;
    }

    const requestItem: DesignAccessRequest = {
      id: `dreq_${crypto.randomBytes(4).toString('hex')}`,
      studentId: req.user!.id,
      studentName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      roomIds: validRoomIds.slice(0, 12),
      approvedRoomIds: [],
      reason,
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.designRequests.unshift(requestItem);
    if (state.designRequests.length > 200) state.designRequests = state.designRequests.slice(0, 200);
    scheduleSave();

    broadcastWs('design:requests_updated', {
      forAdmin: true,
      request: requestItem,
    }, (uid) => uid === req.user!.id || state.users[uid]?.role === 'admin');
    res.status(201).json({ request: requestItem });
  });

  app.post('/api/designs/requests/:id/review', requireAuth, requireAdmin, (req, res) => {
    const requestItem = state.designRequests.find((r) => r.id === req.params.id);
    if (!requestItem) {
      res.status(404).json({ error: 'Design access request not found.' });
      return;
    }
    const status = req.body?.status === 'approved' ? 'approved' : 'declined';
    const rawApproved = Array.isArray(req.body?.approvedRoomIds) ? req.body.approvedRoomIds : requestItem.roomIds;
    const validApproved =
      status === 'approved'
        ? rawApproved
            .map((id: unknown) => cleanText(id, 48))
            .filter((id: string) => state.building.rooms.some((rm) => rm.id === id))
        : [];
    const adminNote = cleanText(req.body?.adminNote, 240);

    requestItem.status = status;
    requestItem.approvedRoomIds = validApproved;
    if (adminNote) requestItem.adminNote = adminNote;
    requestItem.updatedAt = Date.now();
    scheduleSave();

    broadcastWs('design:requests_updated', {
      request: requestItem,
    }, (uid) => uid === requestItem.studentId || state.users[uid]?.role === 'admin');
    res.json({ request: requestItem });
  });

  app.post('/api/designs/coedit/:roomId', requireAuth, (req: AuthedRequest, res) => {
    const roomId = cleanText(req.params.roomId, 48);
    const room = state.building.rooms.find((r) => r.id === roomId);
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }

    const isAdmin = req.user!.role === 'admin';
    const hasCoEditAccess =
      isAdmin ||
      state.designRequests.some(
        (r) => r.studentId === req.user!.id && r.status === 'approved' && r.approvedRoomIds.includes(roomId),
      );
    if (!hasCoEditAccess) {
      res.status(403).json({ error: 'You do not have approved co-edit access for this room.' });
      return;
    }

    const clampX = (v: number) => Math.max(room.x + 0.25, Math.min(room.x + room.w - 0.25, v));
    const clampY = (v: number) => Math.max(room.y + 0.25, Math.min(room.y + room.h - 0.25, v));

    const incomingWalls: CampusWall[] = Array.isArray(req.body?.walls)
      ? req.body.walls.slice(0, 40).map((w: Record<string, unknown>, idx: number) => ({
          id: cleanText(w.id, 48) || `cw_${roomId}_${idx}_${Date.now().toString(36)}`,
          floor: room.floor,
          roomId: room.id,
          x1: clampX(Number(w.x1) || room.x + 1),
          y1: clampY(Number(w.y1) || room.y + 1),
          x2: clampX(Number(w.x2) || room.x + 2),
          y2: clampY(Number(w.y2) || room.y + 1),
          thickness: Math.max(0.25, Math.min(1, Number(w.thickness) || 0.45)),
          style: (['concrete', 'glass', 'partition', 'safety_barrier'].includes(String(w.style))
            ? w.style
            : 'partition') as CampusWall['style'],
          hasDoor: Boolean(w.hasDoor),
        }))
      : [];

    const incomingProps: CampusProp[] = Array.isArray(req.body?.props)
      ? req.body.props.slice(0, 60).map((p: Record<string, unknown>, idx: number) => {
          const pw = Math.max(0.5, Math.min(room.w - 0.5, Number(p.w) || 1));
          const ph = Math.max(0.5, Math.min(room.h - 0.5, Number(p.h) || 1));
          const px = Math.max(room.x + 0.2, Math.min(room.x + room.w - pw - 0.2, Number(p.x) || room.x + 0.5));
          const py = Math.max(room.y + 0.2, Math.min(room.y + room.h - ph - 0.2, Number(p.y) || room.y + 0.5));
          return {
            id: cleanText(p.id, 48) || `cp_${roomId}_${idx}_${Date.now().toString(36)}`,
            floor: room.floor,
            roomId: room.id,
            category: (['fire_safety', 'laboratory', 'classroom', 'furniture'].includes(String(p.category))
              ? p.category
              : 'furniture') as CampusProp['category'],
            type: cleanText(p.type, 40) as CampusProp['type'],
            label: cleanText(p.label, 64) || 'Fixture',
            x: px,
            y: py,
            w: pw,
            h: ph,
            rotation: ([0, 90, 180, 270].includes(Number(p.rotation)) ? Number(p.rotation) : 0) as 0 | 90 | 180 | 270,
            solid: p.solid !== false,
            colorHex: p.colorHex && /^#[0-9a-fA-F]{6}$/.test(String(p.colorHex)) ? String(p.colorHex) : undefined,
          };
        })
      : [];

    const isInsideRoomFootprint = (x: number, y: number) =>
      x >= room.x && x <= room.x + room.w && y >= room.y && y <= room.y + room.h;

    const existingWalls = (state.building.walls || []).filter(
      (w) => w.roomId !== roomId && !(w.floor === room.floor && isInsideRoomFootprint(w.x1, w.y1) && isInsideRoomFootprint(w.x2, w.y2)),
    );
    const existingProps = (state.building.props || []).filter(
      (p) => p.roomId !== roomId && !(p.floor === room.floor && isInsideRoomFootprint(p.x + p.w / 2, p.y + p.h / 2)),
    );

    state.building = {
      ...state.building,
      walls: [...existingWalls, ...incomingWalls],
      props: [...existingProps, ...incomingProps],
    };
    scheduleSave();
    broadcastWs('building:updated', state.building);
    res.json({ building: state.building });
  });

  app.post('/api/designs/suggestions', requireAuth, (req: AuthedRequest, res) => {
    const floorId = cleanText(req.body?.floorId, 12) || 'G';
    const roomId = req.body?.roomId ? cleanText(req.body.roomId, 48) : undefined;
    const category = (['Fire Safety', 'Laboratory', 'Accessibility', 'Classroom Layout', 'General'].includes(
      String(req.body?.category),
    )
      ? req.body.category
      : 'General') as DesignSuggestionCategory;
    const title = cleanText(req.body?.title, 100);
    const description = cleanText(req.body?.description, 400);
    const pinX = req.body?.pinX !== undefined ? Math.max(0, Math.min(32, Number(req.body.pinX))) : undefined;
    const pinY = req.body?.pinY !== undefined ? Math.max(0, Math.min(20, Number(req.body.pinY))) : undefined;

    if (!title || !description) {
      res.status(400).json({ error: 'Suggestion title and description are required.' });
      return;
    }

    const suggestion: DesignSuggestion = {
      id: `dsug_${crypto.randomBytes(4).toString('hex')}`,
      authorId: req.user!.id,
      authorName: req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      floorId,
      roomId,
      category,
      title,
      description,
      pinX,
      pinY,
      upvotes: [req.user!.id],
      status: 'open',
      createdAt: Date.now(),
    };
    state.designSuggestions.unshift(suggestion);
    if (state.designSuggestions.length > 250) state.designSuggestions = state.designSuggestions.slice(0, 250);
    scheduleSave();
    broadcastWs('design:suggestions_updated', state.designSuggestions);
    res.status(201).json({ suggestion, suggestions: state.designSuggestions });
  });

  app.post('/api/designs/suggestions/:id/upvote', requireAuth, (req: AuthedRequest, res) => {
    const item = state.designSuggestions.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Suggestion not found.' });
      return;
    }
    const idx = item.upvotes.indexOf(req.user!.id);
    if (idx === -1) item.upvotes.push(req.user!.id);
    else item.upvotes.splice(idx, 1);
    scheduleSave();
    broadcastWs('design:suggestions_updated', state.designSuggestions);
    res.json({ suggestion: item, suggestions: state.designSuggestions });
  });

  app.post('/api/designs/suggestions/:id/status', requireAuth, requireAdmin, (req, res) => {
    const item = state.designSuggestions.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Suggestion not found.' });
      return;
    }
    const status = (['open', 'planned', 'implemented', 'declined'].includes(String(req.body?.status))
      ? req.body.status
      : item.status) as DesignSuggestionStatus;
    const adminReply = cleanText(req.body?.adminReply, 240);
    item.status = status;
    if (adminReply) item.adminReply = adminReply;
    scheduleSave();
    broadcastWs('design:suggestions_updated', state.designSuggestions);
    res.json({ suggestion: item, suggestions: state.designSuggestions });
  });

  app.post('/api/admin/emergency', requireAuth, requireAdmin, async (req, res) => {
    const active = Boolean(req.body?.active);
    const type = (['normal', 'fire_drill', 'earthquake_drill', 'evacuation'].includes(req.body?.type)
      ? req.body.type
      : active
        ? 'fire_drill'
        : 'normal') as EmergencyState['type'];
    const message = cleanText(req.body?.message, 180) || (active ? 'Proceed calmly via the nearest stairwell to the Ground Floor Courtyard!' : 'All clear — resume normal classes.');
    const assemblyPoint = cleanText(req.body?.assemblyPoint, 100) || 'Ground Floor Courtyard & Main Gate';

    emergencyState = {
      active,
      type,
      message,
      assemblyPoint,
      triggeredAt: active ? Date.now() : null,
    };
    broadcastWs('emergency:updated', emergencyState);
    if (active) {
      void sendPushToAll(`HHCA Alert: ${type.replace('_', ' ').toUpperCase()}`, message);
    }
    res.json({ emergency: emergencyState });
  });

  app.post('/api/admin/announce-push', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const title = cleanText(req.body?.title, 80) || 'HHCA Campus Bulletin';
    const body = cleanText(req.body?.body, 220);
    if (!body) {
      res.status(400).json({ error: 'Announcement text required.' });
      return;
    }
    const msg: ChatMessage = {
      id: `c_${crypto.randomBytes(4).toString('hex')}`,
      channel: 'global',
      floor: 'G',
      senderId: req.user!.id,
      senderName: req.user!.displayName,
      senderGrade: 'Staff',
      text: `[ANNOUNCEMENT] ${title}: ${body}`,
      createdAt: Date.now(),
    };
    state.chatHistory.push(msg);
    scheduleSave();
    broadcastWs('chat:message', msg);
    void sendPushToAll(title, body);
    res.json({ ok: true });
  });

  // Private Direct Messaging (strictly participant-scoped)
  app.get('/api/dm/threads', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!.id;
    const peers = Object.values(state.users)
      .filter((u) => u.approved && u.id !== me)
      .map((u) => {
        const live = livePlayers.get(u.id);
        const thread = state.privateMessages.filter(
          (m) => (m.senderId === me && m.recipientId === u.id) || (m.senderId === u.id && m.recipientId === me),
        );
        const lastMessage = thread[thread.length - 1] || null;
        const unreadCount = thread.filter(
          (m) => m.senderId === u.id && m.recipientId === me && !(m.readBy || []).includes(me),
        ).length;
        return {
          ...sanitizeUser(u, false),
          online: Boolean(live),
          floor: live?.floor || null,
          lastMessage,
          unreadCount,
        };
      })
      .sort((a, b) => {
        const ta = a.lastMessage?.createdAt || 0;
        const tb = b.lastMessage?.createdAt || 0;
        if (tb !== ta) return tb - ta;
        return Number(b.online) - Number(a.online);
      });
    res.json({ peers });
  });

  app.get('/api/dm/:peerId', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!.id;
    const peerId = cleanText(req.params.peerId, 64);
    if (!state.users[peerId]) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    let dirty = false;
    const messages = state.privateMessages.filter(
      (m) => (m.senderId === me && m.recipientId === peerId) || (m.senderId === peerId && m.recipientId === me),
    );
    for (const m of messages) {
      if (m.recipientId === me) {
        if (!m.readBy) m.readBy = [];
        if (!m.readBy.includes(me)) {
          m.readBy.push(me);
          dirty = true;
        }
      }
    }
    if (dirty) scheduleSave();
    res.json({ messages });
  });

  app.post('/api/dm/:peerId', requireAuth, (req: AuthedRequest, res) => {
    const me = req.user!;
    const peerId = cleanText(req.params.peerId, 64);
    if (!state.users[peerId] || peerId === me.id) {
      res.status(400).json({ error: 'Invalid chat recipient.' });
      return;
    }
    const text = cleanText(req.body?.text, 400);
    if (!text) {
      res.status(400).json({ error: 'Message text required.' });
      return;
    }
    const chatMsg: ChatMessage = {
      id: `dm_${crypto.randomBytes(5).toString('hex')}`,
      channel: 'dm',
      recipientId: peerId,
      senderId: me.id,
      senderName: me.displayName,
      senderGrade: me.gradeLevel,
      text,
      readBy: [me.id],
      createdAt: Date.now(),
    };
    state.privateMessages.push(chatMsg);
    if (state.privateMessages.length > 1500) state.privateMessages = state.privateMessages.slice(-1500);
    scheduleSave();
    broadcastWs('chat:message', chatMsg, (uid) => uid === me.id || uid === peerId);
    res.status(201).json({ message: chatMsg });
  });

  // Freedom Wall (Named or Anonymous Student Expression Board)
  app.get('/api/freedom-wall', requireAuth, (_req, res) => {
    res.json({ posts: state.freedomWall });
  });

  app.post('/api/freedom-wall', requireAuth, (req: AuthedRequest, res) => {
    const text = cleanText(req.body?.text, 450);
    if (!text) {
      res.status(400).json({ error: 'Please write a message before posting.' });
      return;
    }
    const anonymous = Boolean(req.body?.anonymous);
    const noteColor = (['amber', 'sky', 'rose', 'emerald', 'slate'].includes(req.body?.noteColor)
      ? req.body.noteColor
      : 'amber') as FreedomNoteColor;
    const category = (['Shoutout', 'Thought', 'Confession', 'Campus Note'].includes(req.body?.category)
      ? req.body.category
      : 'Thought') as FreedomPost['category'];

    const post: FreedomPost = {
      id: `fw_${crypto.randomBytes(4).toString('hex')}`,
      authorId: req.user!.id,
      displayAuthor: anonymous ? 'Anonymous Student' : req.user!.displayName,
      gradeLevel: req.user!.gradeLevel,
      anonymous,
      noteColor,
      category,
      text,
      reactions: { heart: [], clap: [], spark: [], laugh: [] },
      replies: [],
      createdAt: Date.now(),
    };
    state.freedomWall.unshift(post);
    if (state.freedomWall.length > 200) state.freedomWall = state.freedomWall.slice(0, 200);
    scheduleSave();
    broadcastWs('freedom:created', post);
    res.status(201).json({ post });
  });

  app.post('/api/freedom-wall/:id/react', requireAuth, (req: AuthedRequest, res) => {
    const post = state.freedomWall.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const key = (['heart', 'clap', 'spark', 'laugh'].includes(req.body?.reaction)
      ? req.body.reaction
      : 'heart') as FreedomReactionKey;
    if (!post.reactions[key]) post.reactions[key] = [];
    const idx = post.reactions[key].indexOf(req.user!.id);
    if (idx === -1) post.reactions[key].push(req.user!.id);
    else post.reactions[key].splice(idx, 1);
    scheduleSave();
    broadcastWs('freedom:updated', post);
    res.json({ post });
  });

  app.post('/api/freedom-wall/:id/reply', requireAuth, (req: AuthedRequest, res) => {
    const post = state.freedomWall.find((p) => p.id === req.params.id);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const text = cleanText(req.body?.text, 240);
    if (!text) {
      res.status(400).json({ error: 'Reply cannot be empty.' });
      return;
    }
    const anonymous = Boolean(req.body?.anonymous);
    post.replies.push({
      id: `fwr_${crypto.randomBytes(3).toString('hex')}`,
      authorId: req.user!.id,
      displayAuthor: anonymous ? 'Anonymous Student' : req.user!.displayName,
      anonymous,
      text,
      createdAt: Date.now(),
    });
    if (post.replies.length > 50) post.replies = post.replies.slice(-50);
    scheduleSave();
    broadcastWs('freedom:updated', post);
    res.json({ post });
  });

  app.delete('/api/freedom-wall/:id', requireAuth, (req: AuthedRequest, res) => {
    const idx = state.freedomWall.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const post = state.freedomWall[idx];
    if (req.user!.role !== 'admin' && post.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Only the author or Admin can delete this post.' });
      return;
    }
    state.freedomWall.splice(idx, 1);
    scheduleSave();
    broadcastWs('freedom:deleted', { id: post.id });
    res.json({ ok: true });
  });

  // HTTP + WebSocket Server
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    const token = url.searchParams.get('token') || undefined;
    const user = verifyToken(token);
    if (!user) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    socketToUser.set(ws, user.id);
    if (!userToSockets.has(user.id)) userToSockets.set(user.id, new Set());
    userToSockets.get(user.id)!.add(ws);

    const existingLive = livePlayers.get(user.id);
    const player: LivePlayer = existingLive || {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      gradeLevel: user.gradeLevel,
      house: user.house,
      role: user.role,
      floor: 'G',
      x: 6,
      y: 14,
      dir: 'down',
      avatar: user.avatar,
      scaleMultiplier: chaosState.giantMode ? 1.7 : chaosState.tinyMode ? 0.65 : 1,
      frozen: false,
      voiceEnabled: false,
      roomId: 'g_lobby',
    };
    livePlayers.set(user.id, player);

    // Send full initial state on connect (DMs strictly scoped to this user)
    const userDms = state.privateMessages
      .filter((m) => m.senderId === user.id || m.recipientId === user.id)
      .slice(-120);
    ws.send(
      JSON.stringify({
        event: 'init',
        data: {
          players: Array.from(livePlayers.values()),
          occupancy: computeOccupancy(),
          chaos: chaosState,
          emergency: emergencyState,
          building: state.building,
          chatHistory: [...state.chatHistory.slice(-60), ...userDms],
          freedomWall: state.freedomWall.slice(0, 80),
          designRequests:
            user.role === 'admin'
              ? state.designRequests
              : state.designRequests.filter((r) => r.studentId === user.id),
          designSuggestions: state.designSuggestions,
          timeWeather: computeTimeAndWeather(),
        },
      }),
    );

    broadcastWs('player:joined', player);
    broadcastWs('occupancy:updated', computeOccupancy());

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event: string; data?: Record<string, unknown> };
        const p = livePlayers.get(user.id);
        if (!p) return;

        switch (msg.event) {
          case 'player:move': {
            if (p.frozen) return;
            const d = msg.data || {};
            const validFloorIds = getBuildingFloors(state.building).map((f) => f.id);
            const floor = (validFloorIds.includes(String(d.floor)) ? String(d.floor) : p.floor) as FloorId;
            const x = Math.max(0.5, Math.min(31.5, Number(d.x) || p.x));
            const y = Math.max(0.5, Math.min(19.5, Number(d.y) || p.y));
            const dir = (['up', 'down', 'left', 'right'].includes(String(d.dir)) ? d.dir : p.dir) as LivePlayer['dir'];

            const prevRoom = p.roomId;
            p.floor = floor;
            p.x = x;
            p.y = y;
            p.dir = dir;
            p.roomId = findRoomForPosition(floor, x, y);
            broadcastWs('player:moved', { id: p.id, floor: p.floor, x: p.x, y: p.y, dir: p.dir, roomId: p.roomId });
            if (prevRoom !== p.roomId) {
              broadcastWs('occupancy:updated', computeOccupancy());
            }
            break;
          }

          case 'voice:toggle': {
            p.voiceEnabled = Boolean(msg.data?.enabled);
            broadcastWs('player:updated', p);
            break;
          }

          case 'webrtc:signal': {
            const targetId = cleanText(msg.data?.targetId, 64);
            const targetSockets = userToSockets.get(targetId);
            if (targetSockets) {
              const out = JSON.stringify({
                event: 'webrtc:signal',
                data: { fromId: user.id, signal: msg.data?.signal },
              });
              for (const s of targetSockets) {
                if (s.readyState === WebSocket.OPEN) s.send(out);
              }
            }
            break;
          }

          case 'chat:send': {
            const channel = (['global', 'proximity', 'dm', 'club'].includes(String(msg.data?.channel))
              ? msg.data?.channel
              : 'global') as ChatMessage['channel'];
            const text = cleanText(msg.data?.text, 240);
            if (!text) return;

            const chatMsg: ChatMessage = {
              id: `c_${crypto.randomBytes(4).toString('hex')}`,
              channel,
              floor: p.floor,
              recipientId: msg.data?.recipientId ? cleanText(msg.data.recipientId, 64) : undefined,
              clubId: msg.data?.clubId ? cleanText(msg.data.clubId, 64) : undefined,
              senderId: user.id,
              senderName: user.displayName,
              senderGrade: user.gradeLevel,
              text,
              readBy: [user.id],
              createdAt: Date.now(),
            };

            if (channel === 'dm' && chatMsg.recipientId) {
              state.privateMessages.push(chatMsg);
              if (state.privateMessages.length > 1500) state.privateMessages = state.privateMessages.slice(-1500);
              scheduleSave();
              broadcastWs('chat:message', chatMsg, (uid) => uid === user.id || uid === chatMsg.recipientId);
            } else if (channel === 'proximity') {
              broadcastWs('chat:message', chatMsg, (uid) => {
                const other = livePlayers.get(uid);
                if (!other || other.floor !== p.floor) return false;
                return Math.hypot(other.x - p.x, other.y - p.y) <= 7;
              });
            } else {
              state.chatHistory.push(chatMsg);
              if (state.chatHistory.length > 120) state.chatHistory = state.chatHistory.slice(-120);
              scheduleSave();
              broadcastWs('chat:message', chatMsg);
            }
            break;
          }

          case 'chaos:collect_coin': {
            const dropId = cleanText(msg.data?.dropId, 40);
            const idx = chaosState.coinDrops.findIndex((c) => c.id === dropId);
            if (idx !== -1) {
              const drop = chaosState.coinDrops[idx];
              chaosState.coinDrops.splice(idx, 1);
              user.coins += drop.value;
              user.xp += 10;
              scheduleSave();
              broadcastWs('chaos:updated', chaosState);
              ws.send(JSON.stringify({ event: 'self:updated', data: sanitizeUser(user, true) }));
            }
            break;
          }

          case 'admin:abuse': {
            if (user.role !== 'admin') return;
            const action = cleanText(msg.data?.action, 40);
            if (action === 'toggle_gravity') chaosState.lowGravity = !chaosState.lowGravity;
            if (action === 'toggle_disco') chaosState.discoLights = !chaosState.discoLights;
            if (action === 'toggle_speed') chaosState.speedBoost = !chaosState.speedBoost;
            if (action === 'giant') {
              chaosState.giantMode = !chaosState.giantMode;
              chaosState.tinyMode = false;
              for (const lp of livePlayers.values()) lp.scaleMultiplier = chaosState.giantMode ? 1.7 : 1;
              broadcastWs('players:sync', Array.from(livePlayers.values()));
            }
            if (action === 'tiny') {
              chaosState.tinyMode = !chaosState.tinyMode;
              chaosState.giantMode = false;
              for (const lp of livePlayers.values()) lp.scaleMultiplier = chaosState.tinyMode ? 0.65 : 1;
              broadcastWs('players:sync', Array.from(livePlayers.values()));
            }
            if (action === 'freeze_all') {
              for (const lp of livePlayers.values()) {
                if (lp.role !== 'admin') lp.frozen = !lp.frozen;
              }
              broadcastWs('players:sync', Array.from(livePlayers.values()));
            }
            if (action === 'coin_rain') {
              const floors = getBuildingFloors(state.building).map((f) => f.id);
              for (let i = 0; i < 18; i++) {
                chaosState.coinDrops.push({
                  id: `drop_${crypto.randomBytes(3).toString('hex')}`,
                  floor: floors[i % floors.length],
                  x: 3 + Math.random() * 25,
                  y: 3 + Math.random() * 14,
                  value: 25,
                });
              }
            }
            if (action === 'banner') {
              chaosState.bannerText = cleanText(msg.data?.text, 140) || 'Admin Event Activated!';
              chaosState.bannerExpiresAt = Date.now() + 12_000;
            }
            if (action === 'weather') {
              chaosState.weatherOverride = (msg.data?.weather || null) as WeatherType | null;
              broadcastWs('time:updated', computeTimeAndWeather());
            }
            if (action === 'phase') {
              chaosState.phaseOverride = (msg.data?.phase || null) as DayPhase | null;
              broadcastWs('time:updated', computeTimeAndWeather());
            }
            if (action === 'reset_all') {
              chaosState = {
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
              };
              for (const lp of livePlayers.values()) {
                lp.scaleMultiplier = 1;
                lp.frozen = false;
              }
              broadcastWs('players:sync', Array.from(livePlayers.values()));
              broadcastWs('time:updated', computeTimeAndWeather());
            }
            broadcastWs('chaos:updated', chaosState);
            break;
          }

          case 'trade:start': {
            const targetId = cleanText(msg.data?.targetId, 64);
            const targetUser = state.users[targetId];
            if (!targetUser || targetId === user.id) return;
            const tradeId = `tr_${crypto.randomBytes(4).toString('hex')}`;
            const session: TradeSession = {
              id: tradeId,
              initiatorId: user.id,
              initiatorName: user.displayName,
              targetId: targetUser.id,
              targetName: targetUser.displayName,
              status: 'active',
              offers: {
                [user.id]: { coins: 0, items: {}, locked: false },
                [targetUser.id]: { coins: 0, items: {}, locked: false },
              },
            };
            activeTrades.set(tradeId, session);
            broadcastWs('trade:state', session, (uid) => uid === user.id || uid === targetUser.id);
            break;
          }

          case 'trade:offer': {
            const tradeId = cleanText(msg.data?.tradeId, 40);
            const session = activeTrades.get(tradeId);
            if (!session || session.status !== 'active' || !session.offers[user.id]) return;
            const coins = Math.max(0, Math.min(user.coins, Math.round(Number(msg.data?.coins) || 0)));
            const itemsRaw = (msg.data?.items || {}) as Record<string, number>;
            const validItems: Record<string, number> = {};
            for (const [k, v] of Object.entries(itemsRaw)) {
              const qty = Math.max(0, Math.min(user.inventory[k] || 0, Math.round(Number(v) || 0)));
              if (qty > 0) validItems[k] = qty;
            }
            session.offers[user.id] = { coins, items: validItems, locked: Boolean(msg.data?.locked) };

            const [idA, idB] = [session.initiatorId, session.targetId];
            const offA = session.offers[idA];
            const offB = session.offers[idB];

            if (offA?.locked && offB?.locked) {
              const userA = state.users[idA];
              const userB = state.users[idB];
              if (userA && userB && userA.coins >= offA.coins && userB.coins >= offB.coins) {
                userA.coins = userA.coins - offA.coins + offB.coins;
                userB.coins = userB.coins - offB.coins + offA.coins;
                for (const [k, q] of Object.entries(offA.items)) {
                  userA.inventory[k] = (userA.inventory[k] || 0) - q;
                  userB.inventory[k] = (userB.inventory[k] || 0) + q;
                }
                for (const [k, q] of Object.entries(offB.items)) {
                  userB.inventory[k] = (userB.inventory[k] || 0) - q;
                  userA.inventory[k] = (userA.inventory[k] || 0) + q;
                }
                session.status = 'completed';
                scheduleSave();
                for (const uid of [idA, idB]) {
                  const socks = userToSockets.get(uid);
                  const u = state.users[uid];
                  if (socks && u) {
                    const payload = JSON.stringify({ event: 'self:updated', data: sanitizeUser(u, true) });
                    for (const s of socks) if (s.readyState === WebSocket.OPEN) s.send(payload);
                  }
                }
              }
            }

            broadcastWs('trade:state', session, (uid) => uid === idA || uid === idB);
            break;
          }

          case 'trade:cancel': {
            const tradeId = cleanText(msg.data?.tradeId, 40);
            const session = activeTrades.get(tradeId);
            if (!session) return;
            session.status = 'cancelled';
            broadcastWs('trade:state', session, (uid) => uid === session.initiatorId || uid === session.targetId);
            activeTrades.delete(tradeId);
            break;
          }
        }
      } catch {
        // ignore malformed packets
      }
    });

    ws.on('close', () => {
      socketToUser.delete(ws);
      const set = userToSockets.get(user.id);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userToSockets.delete(user.id);
          livePlayers.delete(user.id);
          broadcastWs('player:left', { id: user.id });
          broadcastWs('occupancy:updated', computeOccupancy());
        }
      }
    });
  });

  // Periodic time/weather sync (every 30s)
  setInterval(() => {
    broadcastWs('time:updated', computeTimeAndWeather());
  }, 30_000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // Serve a zero-WebSocket HMR shim for /@vite/client when HMR is disabled so Vite 8 never fails trying to reach port 24678
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) { return url; }
export class ErrorOverlay {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`HHCA Virtual Campus running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
