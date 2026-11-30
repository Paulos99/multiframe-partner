export const CLIENT_OFFER_STAGES: ReadonlyArray<{ id: ClientOfferStageId; label: string }>;
export const OFFER_COMMENT_MAX: number;

export type ClientOfferStageId = 'measure' | 'proposal' | 'contract' | 'install' | 'done';
export type SuggestNextStatus = 'measure' | 'proposal' | 'install';

export function clientOfferStage(
  projectStatus: string | null | undefined,
  decision: string | null | undefined,
): ClientOfferStageId;

export function suggestNextStatus(
  projectStatus: string | null | undefined,
  decision: string | null | undefined,
): SuggestNextStatus | null;

export function offerNumber(projectId: string | null | undefined, date: Date): string;
export function offerDateLabel(date: Date): string;

export type OfferRoomSnapshot = {
  id: string;
  title: string;
  areaM2: number;
  panels: number;
  dowels: number;
  installCost: number | null;
  subtotal: number;
  answers: Record<string, unknown>;
};

export type OfferModelSnapshot = {
  number: string;
  dateLabel: string;
  clientName: string;
  address: string;
  companyName: string;
  manager: { name: string; phone?: string } | null;
  rooms: OfferRoomSnapshot[];
  prices: { panel: number; dowel: number | null; installPerM2: number | null };
  totals: {
    panels: number;
    dowels: number;
    panelsCost: number;
    dowelsCost: number;
    installCost: number;
    total: number;
  };
};
