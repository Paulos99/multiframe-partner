export const PARTNER_RATING_SORTS: readonly ['name', 'city', 'areaM2', 'sumRub', 'conversionPct', 'trainedPct', 'lastActivityAt'];

export type PartnerRatingSortKey = (typeof PARTNER_RATING_SORTS)[number];

export type PartnerRatingRow = {
  orgId: string;
  name: string;
  city: string;
  areaM2: number;
  sumRub: number;
  measured: number;
  contracts: number;
  conversionPct: number | null;
  passed: number | null;
  staffTotal: number | null;
  trainedPct: number | null;
  lastActivityAt: string | null;
};

export type PartnerRatingCall = {
  orgId: string;
  name: string;
  city: string;
  reasons: string[];
};

export type PartnerRating = {
  rows: PartnerRatingRow[];
  calls: PartnerRatingCall[];
};

export function sortPartnerRows(
  rows: readonly PartnerRatingRow[],
  key: PartnerRatingSortKey,
  dir: 'asc' | 'desc',
): PartnerRatingRow[];

export function buildPartnerRating(input?: {
  orgs?: Array<{ id: string; name?: string; city?: string; createdAt?: string | null }>;
  rooms?: object[];
  events?: object[];
  training?: Record<string, { staffTotal: number; passed: number; lastActivityAt?: string | null } | null>;
  logins?: Record<string, string | null>;
  from?: string | null;
  to?: string | null;
  now?: number | string;
}): PartnerRating;
