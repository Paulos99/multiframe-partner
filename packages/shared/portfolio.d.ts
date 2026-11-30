export const PORTFOLIO_ROLES: readonly ['owner', 'sales'];

export function canManagePortfolio(role: string | null | undefined): boolean;
export function portfolioRoomType(room: unknown): { type: string; custom: string };
export function portfolioRoomTypeLabel(room: unknown): string;
export function portfolioArea(room: unknown): number | null;
export function portfolioTextUnsafe(value: unknown, sources?: ReadonlyArray<unknown> | null): boolean;
export function portfolioCity(project: unknown, room: unknown): string;
export function portfolioPublicTitle(project: unknown, room: unknown): string;
export function portfolioPublicRoomName(project: unknown, room: unknown): string;
export function portfolioHidden(room: unknown): boolean;
export function portfolioCoverId(room: unknown): string | null;
export function portfolioStagePhotos(room: unknown, stage: string): Array<{ id?: string; stage?: string; createdAt?: string }>;
export function isPortfolioRoom(room: unknown, project?: unknown): boolean;
export function portfolioCoverPhoto(room: unknown): { id?: string; stage?: string; createdAt?: string } | null;
export function portfolioSortKey(room: unknown): string;
