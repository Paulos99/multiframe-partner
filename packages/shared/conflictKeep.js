/**
 * Конфликт правок комнаты без связи: свежая версия остаётся текущей,
 * вторая не выбрасывается — её поля лежат в истории целиком, без обрыва JSON.
 */

function clip(value, max) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

/**
 * Короткий снимок версии для поля history.detail.
 * @param {Record<string, unknown> | null | undefined} body
 */
export function keptVersionDetail(body) {
  const room = body?.room && typeof body.room === 'object' ? body.room : {};
  const estimate = body?.estimate && typeof body.estimate === 'object' ? body.estimate : null;
  const panels = estimate ? num(estimate.panels) : null;
  return JSON.stringify({
    updatedAt: typeof body?.updatedAt === 'string' ? body.updatedAt : null,
    status: clip(body?.status, 40),
    clientName: clip(body?.clientName, 80),
    roomName: clip(body?.roomName, 80),
    areaM2: num(room.areaM2),
    roomType: clip(room.roomType, 40),
    panels: panels == null ? null : Math.round(panels),
    summary: clip(body?.clientSummary, 180),
  });
}

/** Площадь из снимка истории или null, если снимок не разобрать. */
export function keptAreaFromDetail(detail) {
  if (typeof detail !== 'string' || !detail.startsWith('{')) return null;
  try {
    const data = JSON.parse(detail);
    return typeof data?.areaM2 === 'number' ? data.areaM2 : null;
  } catch {
    return null;
  }
}

/**
 * Правка меняет площадь, название комнаты или имя клиента.
 * Смена только этапа сюда не входит: для неё отдельная запись истории.
 * @param {{ clientName?: string, roomName?: string, room?: { areaM2?: number } } | null | undefined} existing
 * @param {{ clientName?: unknown, roomName?: unknown, room?: { areaM2?: unknown } } | null | undefined} body
 */
export function versionsDiffer(existing, body) {
  const prevArea = num(existing?.room?.areaM2);
  const nextArea = body?.room && Object.prototype.hasOwnProperty.call(body.room, 'areaM2') ? num(body.room.areaM2) : null;
  if (prevArea != null && nextArea != null && Math.abs(prevArea - nextArea) > 0.049) return true;
  if (typeof body?.roomName === 'string' && body.roomName !== (existing?.roomName || '')) return true;
  if (typeof body?.clientName === 'string' && body.clientName !== (existing?.clientName || '')) return true;
  return false;
}
