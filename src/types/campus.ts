export type FloorId = string;

export const FLOOR_ORDER: FloorId[] = ['G', 'M', '2F', '3F', 'RD'];

export const FLOOR_LABELS: Record<string, string> = {
  G: 'Ground Floor',
  M: 'Mezzanine',
  '2F': '2nd Floor',
  '3F': '3rd Floor',
  RD: 'Roofdeck Court',
};

export interface FloorConfig {
  id: FloorId;
  label: string;
  order: number;
  outdoor?: boolean;
  floorColor?: string;
}

export type WallStyle = 'concrete' | 'glass' | 'partition' | 'safety_barrier';

export interface CampusWall {
  id: string;
  floor: FloorId;
  roomId?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness?: number;
  style: WallStyle;
  hasDoor?: boolean;
}

export type PropCategory = 'fire_safety' | 'laboratory' | 'classroom' | 'furniture';

export type CampusPropType =
  | 'fire_extinguisher'
  | 'fire_alarm'
  | 'fire_hose'
  | 'emergency_exit'
  | 'sprinkler_panel'
  | 'first_aid'
  | 'lab_bench'
  | 'fume_hood'
  | 'microscope_desk'
  | 'safety_shower'
  | 'robotics_table'
  | 'chem_cabinet'
  | 'pc_station'
  | 'student_desk'
  | 'teacher_desk'
  | 'whiteboard'
  | 'bookshelf'
  | 'reading_table'
  | 'locker_bank'
  | 'lounge_sofa'
  | 'medical_bed'
  | 'pillar'
  | 'indoor_plant';

export interface CampusProp {
  id: string;
  floor: FloorId;
  roomId?: string;
  category: PropCategory;
  type: CampusPropType;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: 0 | 90 | 180 | 270;
  solid: boolean;
  colorHex?: string;
}

export interface PropCatalogItem {
  type: CampusPropType;
  category: PropCategory;
  label: string;
  shortLabel: string;
  defaultW: number;
  defaultH: number;
  colorHex: string;
  solid: boolean;
  description: string;
}

export type GradeLevel =
  | 'Kinder'
  | 'Grade 1'
  | 'Grade 2'
  | 'Grade 3'
  | 'Grade 4'
  | 'Grade 5'
  | 'Grade 6'
  | 'Grade 7'
  | 'Grade 8'
  | 'Grade 9'
  | 'Grade 10'
  | 'Grade 11'
  | 'Grade 12'
  | 'Staff';

export const K12_GRADES: GradeLevel[] = [
  'Kinder',
  'Grade 1',
  'Grade 2',
  'Grade 3',
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
];

export type HouseName = 'Sapphire' | 'Gold' | 'Crimson' | 'Emerald';

export type RoomCategory =
  | 'lobby'
  | 'classroom'
  | 'office'
  | 'canteen'
  | 'library'
  | 'lab'
  | 'clinic'
  | 'counselor'
  | 'lounge'
  | 'court'
  | 'stairs'
  | 'elevator'
  | 'exit';

export interface CampusRoom {
  id: string;
  floor: FloorId;
  name: string;
  category: RoomCategory;
  x: number; // Grid units (0..31)
  y: number; // Grid units (0..19)
  w: number;
  h: number;
  capacity: number;
  gradeRange?: string;
  minigameId?: 'basketball' | 'trivia' | 'canteen';
  colorHex: string;
  doorX: number;
  doorY: number;
}

export interface BuildingConfig {
  schoolName: string;
  shortName: string;
  motto: string;
  primaryColor: string;
  accentColor: string;
  gridWidth: number;
  gridHeight: number;
  floors?: FloorConfig[];
  rooms: CampusRoom[];
  walls?: CampusWall[];
  props?: CampusProp[];
}

export const DEFAULT_FLOORS: FloorConfig[] = [
  { id: 'G', label: 'Ground Floor', order: 0, outdoor: false, floorColor: '#D4F1DC' },
  { id: 'M', label: 'Mezzanine', order: 1, outdoor: false, floorColor: '#F5EAE0' },
  { id: '2F', label: '2nd Floor', order: 2, outdoor: false, floorColor: '#F5EAE0' },
  { id: '3F', label: '3rd Floor', order: 3, outdoor: false, floorColor: '#F5EAE0' },
  { id: 'RD', label: 'Roofdeck Court', order: 4, outdoor: true, floorColor: '#CBD5E1' },
];

export function getBuildingFloors(building?: BuildingConfig | null): FloorConfig[] {
  const base =
    building?.floors && building.floors.length > 0
      ? [...building.floors].sort((a, b) => a.order - b.order)
      : [...DEFAULT_FLOORS];
  const seen = new Set(base.map((f) => f.id));
  if (building?.rooms) {
    for (const r of building.rooms) {
      if (!seen.has(r.floor)) {
        seen.add(r.floor);
        base.push({
          id: r.floor,
          label: FLOOR_LABELS[r.floor] || `Floor ${r.floor}`,
          order: base.length,
        });
      }
    }
  }
  return base;
}

export type DesignRequestStatus = 'pending' | 'approved' | 'declined';

export interface DesignAccessRequest {
  id: string;
  studentId: string;
  studentName: string;
  gradeLevel: GradeLevel;
  roomIds: string[];
  approvedRoomIds: string[];
  reason: string;
  status: DesignRequestStatus;
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

export type DesignSuggestionCategory =
  | 'Fire Safety'
  | 'Laboratory'
  | 'Accessibility'
  | 'Classroom Layout'
  | 'General';

export type DesignSuggestionStatus = 'open' | 'planned' | 'implemented' | 'declined';

export interface DesignSuggestion {
  id: string;
  authorId: string;
  authorName: string;
  gradeLevel: GradeLevel;
  floorId: FloorId;
  roomId?: string;
  category: DesignSuggestionCategory;
  title: string;
  description: string;
  pinX?: number;
  pinY?: number;
  upvotes: string[];
  status: DesignSuggestionStatus;
  adminReply?: string;
  createdAt: number;
}

export type AvatarHairStyle = 'short' | 'bob' | 'spiky' | 'ponytail' | 'curly' | 'wavy' | 'twin_buns';
export type AvatarEyeStyle = 'classic' | 'cheerful' | 'cool' | 'starry';
export type AvatarOutfitStyle = 'uniform' | 'varsity' | 'labcoat' | 'hoodie';

export interface AvatarConfig {
  skinTone: string;
  hairStyle: AvatarHairStyle;
  hairColor: string;
  uniformColor: string;
  eyeStyle?: AvatarEyeStyle;
  outfitStyle?: AvatarOutfitStyle;
  hat: string | null;
  accessory: string | null;
  pet: string | null;
}

export interface DormPlacedItem {
  instanceId: string;
  itemId: string;
  x: number; // 0..7
  y: number; // 0..5
}

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  email: string;
  gradeLevel: GradeLevel;
  house: HouseName;
  role: 'student' | 'counselor' | 'admin';
  approved: boolean;
  inviteCode?: string;
  coins: number;
  xp: number;
  streakDays: number;
  lastAttendanceDate: string | null;
  webauthnCredId: string | null;
  courses: string[];
  avatar: AvatarConfig;
  inventory: Record<string, number>;
  equippedGear: string[];
  dormItems: DormPlacedItem[];
  completedQuestIds: string[];
  guardianPin: string;
}

export interface LivePlayer {
  id: string;
  username: string;
  displayName: string;
  gradeLevel: GradeLevel;
  house: HouseName;
  role: 'student' | 'counselor' | 'admin';
  floor: FloorId;
  x: number; // Pixel world tile coords (float)
  y: number;
  dir: 'up' | 'down' | 'left' | 'right';
  avatar: AvatarConfig;
  scaleMultiplier: number;
  frozen: boolean;
  voiceEnabled: boolean;
  roomId: string | null;
}

export type WeatherType = 'sunny' | 'rainy' | 'stormy' | 'golden';
export type DayPhase = 'morning' | 'afternoon' | 'evening' | 'night';

export interface ChaosState {
  lowGravity: boolean;
  discoLights: boolean;
  giantMode: boolean;
  tinyMode: boolean;
  speedBoost: boolean;
  bannerText: string | null;
  bannerExpiresAt: number;
  coinDrops: Array<{ id: string; floor: FloorId; x: number; y: number; value: number }>;
  weatherOverride: WeatherType | null;
  phaseOverride: DayPhase | null;
}

export interface EmergencyState {
  active: boolean;
  type: 'normal' | 'fire_drill' | 'earthquake_drill' | 'evacuation';
  message: string;
  assemblyPoint: string;
  triggeredAt: number | null;
}

export interface ClubItem {
  id: string;
  name: string;
  description: string;
  rules: string;
  crestColor: string;
  ownerId: string;
  ownerName: string;
  members: string[];
  announcements: Array<{ id: string; author: string; text: string; createdAt: number }>;
}

export interface TextbookListing {
  id: string;
  sellerId: string;
  sellerName: string;
  title: string;
  gradeLevel: GradeLevel;
  subject: string;
  condition: 'Like New' | 'Good' | 'Used';
  priceCoins: number;
  status: 'open' | 'sold';
  buyerName?: string;
  createdAt: number;
}

export interface LostFoundItem {
  id: string;
  title: string;
  description: string;
  floor: FloorId;
  locationNote: string;
  type: 'lost' | 'found';
  status: 'open' | 'claimed';
  reporterName: string;
  claimedBy?: string;
  createdAt: number;
}

export interface TownHallPost {
  id: string;
  authorId: string;
  authorName: string;
  gradeLevel: GradeLevel;
  title: string;
  body: string;
  category: 'Proposal' | 'Announcement' | 'Shoutout';
  upvotes: string[];
  createdAt: number;
}

export interface VoiceBroadcast {
  id: string;
  authorId: string;
  authorName: string;
  gradeLevel: GradeLevel;
  floor: FloorId | 'ALL';
  caption: string;
  audioDataUrl: string;
  durationSec: number;
  createdAt: number;
}

export interface CounselorBooking {
  id: string;
  studentId: string;
  studentName: string;
  gradeLevel: GradeLevel;
  slotLabel: string;
  topic: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  createdAt: number;
}

export interface MoodCheckIn {
  id: string;
  studentId: string;
  mood: 'great' | 'good' | 'okay' | 'stressed' | 'overwhelmed';
  note: string;
  createdAt: number;
}

export interface ReviewSession {
  id: string;
  hostId: string;
  hostName: string;
  title: string;
  subject: string;
  gradeRange: string;
  floor: FloorId;
  roomId: string;
  timeLabel: string;
  participants: string[];
  flashcards: Array<{ q: string; a: string }>;
}

export interface AttendanceRecord {
  id: string;
  userId: string;
  displayName: string;
  gradeLevel: GradeLevel;
  method: 'webauthn' | 'kiosk_pin' | 'one_tap';
  floor: FloorId;
  timestamp: number;
}

export interface ScheduleSlot {
  id: string;
  time: string;
  subject: string;
  roomId: string;
  roomName: string;
  floor: FloorId;
  teacher: string;
}

export interface ChatMessage {
  id: string;
  channel: 'global' | 'proximity' | 'dm' | 'club';
  floor?: FloorId;
  recipientId?: string;
  clubId?: string;
  senderId: string;
  senderName: string;
  senderGrade: GradeLevel;
  text: string;
  readBy?: string[];
  createdAt: number;
}

export type FreedomNoteColor = 'amber' | 'sky' | 'rose' | 'emerald' | 'slate';
export type FreedomReactionKey = 'heart' | 'clap' | 'spark' | 'laugh';

export interface FreedomReply {
  id: string;
  authorId: string;
  displayAuthor: string;
  anonymous: boolean;
  text: string;
  createdAt: number;
}

export interface FreedomPost {
  id: string;
  authorId: string;
  displayAuthor: string;
  gradeLevel: GradeLevel;
  anonymous: boolean;
  noteColor: FreedomNoteColor;
  category: 'Shoutout' | 'Thought' | 'Confession' | 'Campus Note';
  text: string;
  reactions: Record<FreedomReactionKey, string[]>;
  replies: FreedomReply[];
  createdAt: number;
}

export interface TradeSession {
  id: string;
  initiatorId: string;
  initiatorName: string;
  targetId: string;
  targetName: string;
  status: 'pending' | 'active' | 'completed' | 'cancelled';
  offers: Record<string, { coins: number; items: Record<string, number>; locked: boolean }>;
}

export interface ShopCatalogItem {
  id: string;
  name: string;
  category: 'hat' | 'accessory' | 'pet' | 'dorm' | 'material' | 'gear';
  priceCoins: number;
  description: string;
  statBonus?: string;
  color: string;
  craftRecipe?: Record<string, number>;
}
