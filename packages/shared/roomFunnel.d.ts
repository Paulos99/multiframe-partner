export const ROOM_FUNNEL_STAGES: Array<{ id: string; label: string }>;

export function inPeriod(iso: string | null | undefined, from?: string | null, to?: string | null): boolean;

export type FunnelStage = {
  id: string;
  label: string;
  count: number;
  fromPrevPct: number | null;
  roomIds: string[];
};

export type RoomFunnel = {
  stages: FunnelStage[];
  total: number;
  bottleneck: { rate: number; lost: number; fromId: string; toId: string; fromLabel: string; toLabel: string } | null;
  sentence: string;
};

export function roomFunnelStage(room: object, events?: object[]): number;
export function roomReachedInstall(room: object): boolean;
export function funnelPercent(part: number, whole: number): number | null;
export function computeRoomFunnel(opts?: {
  rooms?: object[];
  events?: object[];
  from?: string | null;
  to?: string | null;
  userId?: string | null;
  orgId?: string | null;
}): RoomFunnel;

export function formatShift(
  current: number,
  previous: number | null | undefined,
  opts?: { points?: boolean },
): { dir: 'up' | 'down' | 'flat'; text: string } | null;

export function roomVolume(
  rooms: object[],
  opts?: { from?: string | null; to?: string | null; userId?: string | null; orgId?: string | null },
): { rooms: number; areaM2Sum: number; areaM2Avg: number; panelsSum: number };

export function resultsTotal(
  problemomerResults: number,
  calculatorDone: number,
): { total: number; problemomer: number; calculator: number; caption: string };

export function reachedInstallRate(
  rooms: object[],
  opts?: { from?: string | null; to?: string | null; userId?: string | null; orgId?: string | null },
): { rooms: number; reached: number; pct: number | null };

export function companyActivity(opts?: {
  orgs?: Array<{ id: string; name?: string; city?: string }>;
  rooms?: object[];
  events?: object[];
  from?: string | null;
  to?: string | null;
  now?: number | string;
}): { activeOrgIds: string[]; inactive: Array<{ orgId: string; name: string; city: string; lastActiveAt: string | null }> };

export function activeStaffIds(opts?: {
  users?: object[];
  rooms?: object[];
  events?: object[];
  from?: string | null;
  to?: string | null;
  now?: number | string;
}): string[];

export function moneySnapshot(
  rooms: object[],
  opts?: { from?: string | null; to?: string | null; userId?: string | null; orgId?: string | null },
): {
  completedRooms: number;
  completedArea: number;
  completedRub: number;
  pipelineRub: number;
  avgCycleDays: number | null;
  completedIds: string[];
};

export function ownerTodayItems(opts?: {
  rooms?: object[];
  events?: object[];
  users?: object[];
  from?: string | null;
  to?: string | null;
  now?: number | string;
}): {
  staleQuotes: object[];
  stale: object[];
  notStarted: object[];
  problemomerDrop: { current: number; previous: number } | null;
};

export function weeklySpark(rooms: object[], opts?: { orgId?: string | null; end?: string | null }): number[];

export function trainerRouteForRefusal(reasonKey: string): { page: string; objectionId?: string };

export function roleMetric(
  user: { id?: string; role?: string },
  rooms: object[],
  opts?: { from?: string | null; to?: string | null },
): { label: string; value: number; note: string; points?: boolean };

export function fieldWeekSummary(
  rooms: object[],
  opts?: { userId?: string | null; role?: string; now?: number | string },
): { measures?: number; avgDays?: number | null; installs?: number; photos?: number };

export function tileAreaBreakdown(
  events: object[],
  rooms: object[],
  opts?: { from?: string | null; to?: string | null; orgId?: string | null; userId?: string | null },
): { areaM2: number; roomCount: number; rows: Array<{ id: string; roomId: string | null; name: string; areaM2: number; rooms: number }> };

export function scopeForSales(
  user: { id?: string; login?: string; role?: string } | null | undefined,
  input?: { rooms?: object[]; events?: object[]; users?: object[] },
): { rooms: object[]; events: object[]; users: object[] };

export function buildNetworkSignals(opts?: {
  orgs?: Array<{ id: string; name?: string; city?: string }>;
  rooms?: object[];
  events?: object[];
  training?: Record<string, { staffTotal?: number; passed?: number; tried?: number } | null>;
  from?: string | null;
  to?: string | null;
  now?: number | string;
}): Array<{ id: string; orgId: string; name: string; city: string; tone: 'bad' | 'good'; title: string; text: string }>;

export function seriesGrain(fromIso?: string | null, toIso?: string | null): 'day' | 'week' | 'month';
export function bucketEvents(events: object[], grain: 'day' | 'week' | 'month'): Array<{ key: string; count: number }>;
