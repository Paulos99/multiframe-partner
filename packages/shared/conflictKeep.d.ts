export declare function keptVersionDetail(body: Record<string, unknown> | null | undefined): string;
export declare function keptAreaFromDetail(detail: string | null | undefined): number | null;
export declare function versionsDiffer(
  existing: { clientName?: string; roomName?: string; room?: { areaM2?: number } } | null | undefined,
  body: { clientName?: unknown; roomName?: unknown; room?: { areaM2?: unknown } } | null | undefined,
): boolean;
