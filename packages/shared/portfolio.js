/**
 * Портфолио компании: какие комнаты попадают в галерею и что можно показать клиенту.
 *
 * Комната попадает сама, когда монтаж завершён (статус «Завершён», не отказ)
 * и в фотоотчёте есть хотя бы один кадр «До» и один «После».
 * Настройки портфолио — необязательное поле комнаты `portfolio`. Старые комнаты без поля
 * остаются в галерее, обложка берётся сама. Поле только добавляется, остальные данные комнаты не трогаются.
 *
 * Показ клиенту собирается белым списком: без имени, телефона, точного адреса, цен и подписей.
 * Если название проекта или комнаты совпадает с этими данными, в показ оно не идёт.
 */
import { isRefused } from './refusal.js';

export const PORTFOLIO_ROLES = ['owner', 'sales'];

const ROOM_TYPE_LABELS = {
  living: 'Гостиная',
  bedroom: 'Спальня',
  kids: 'Детская',
  kitchen: 'Кухня',
  office: 'Кабинет',
  other: 'Другое',
};

export function canManagePortfolio(role) {
  return role === 'owner' || role === 'sales';
}

function roomBox(room) {
  return room?.room && typeof room.room === 'object' ? room.room : {};
}

function answersOf(room) {
  const answers = roomBox(room).answers;
  return answers && typeof answers === 'object' ? answers : {};
}

export function portfolioRoomType(room) {
  const box = roomBox(room);
  const answers = answersOf(room);
  const type = String(box.roomType || answers.roomType || '').trim();
  const custom = String(box.roomTypeCustom || answers.roomTypeCustom || '').trim();
  return { type, custom };
}

export function portfolioRoomTypeLabel(room) {
  const { type, custom } = portfolioRoomType(room);
  if (!type) return '';
  if (type === 'other') return custom || ROOM_TYPE_LABELS.other;
  return ROOM_TYPE_LABELS[type] || '';
}

/** Площадь для карточки. Нет числа или ноль — null, карточку это не исключает. */
export function portfolioArea(room) {
  const area = Number(roomBox(room).areaM2);
  if (!Number.isFinite(area) || area <= 0 || area > 100000) return null;
  return Math.round(area * 10) / 10;
}

function norm(value) {
  return String(value ?? '')
    .trim()
    .toLocaleLowerCase('ru')
    .replace(/\s+/g, ' ');
}

function digits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function personalSources(project, room) {
  return [project?.clientName, project?.address, project?.clientPhone, room?.clientName, room?.address, room?.clientPhone];
}

/** Строку нельзя показать клиенту: пустая, совпадает с личными данными или похожа на телефон. */
export function portfolioTextUnsafe(value, sources) {
  const text = norm(value);
  if (!text) return true;
  const ownDigits = digits(value);
  if (ownDigits.length >= 10) return true;
  for (const source of sources || []) {
    const banned = norm(source);
    if (banned.length >= 2 && (text === banned || (banned.length >= 4 && text.includes(banned)))) return true;
    const bannedDigits = digits(source);
    if (bannedDigits.length >= 10 && ownDigits.includes(bannedDigits)) return true;
  }
  return false;
}

/** Город для карточки. Подпись справочника «Москва — Москва» показывается коротко: «Москва». */
export function portfolioCity(project, room) {
  const city = String(project?.city || room?.city || '').trim();
  if (!city || portfolioTextUnsafe(city, personalSources(project, room))) return '';
  const short = city.split(/\s*[—–]\s*/)[0].trim();
  return short || city;
}

/** Название проекта для показа клиенту. Чужое имя и точный адрес подменяются городом. */
export function portfolioPublicTitle(project, room) {
  const name = String(project?.name || '').trim();
  if (name && !portfolioTextUnsafe(name, personalSources(project, room))) return name;
  const city = portfolioCity(project, room);
  return city ? `Объект · ${city}` : 'Объект';
}

/** Название комнаты для показа. Если в нём имя клиента, остаётся тип помещения. */
export function portfolioPublicRoomName(project, room) {
  const named = String(room?.roomName || '').trim();
  if (named && !portfolioTextUnsafe(named, personalSources(project, room))) return named;
  return portfolioRoomTypeLabel(room) || 'Комната';
}

export function portfolioHidden(room) {
  return room?.portfolio?.hidden === true;
}

export function portfolioCoverId(room) {
  const id = room?.portfolio?.coverPhotoId;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export function portfolioStagePhotos(room, stage) {
  return (Array.isArray(room?.photos) ? room.photos : [])
    .filter((photo) => photo && photo.stage === stage)
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

/** Завершённая комната без отказа, в проекте без отказа, с кадрами «до» и «после». */
export function isPortfolioRoom(room, project) {
  if (!room || room.status !== 'closed') return false;
  if (isRefused(room) || isRefused(project)) return false;
  const photos = Array.isArray(room.photos) ? room.photos : [];
  let before = false;
  let after = false;
  for (const photo of photos) {
    if (!photo) continue;
    if (photo.stage === 'before') before = true;
    if (photo.stage === 'after') after = true;
  }
  return before && after;
}

/** Обложка: выбранный кадр «до» или «после», иначе самый новый «после». */
export function portfolioCoverPhoto(room) {
  const before = portfolioStagePhotos(room, 'before');
  const after = portfolioStagePhotos(room, 'after');
  const pool = [...before, ...after];
  const wanted = portfolioCoverId(room);
  if (wanted) {
    const found = pool.find((photo) => photo.id === wanted);
    if (found) return found;
  }
  return after[after.length - 1] || before[before.length - 1] || null;
}

export function portfolioSortKey(room) {
  const cover = portfolioCoverPhoto(room);
  return String(cover?.createdAt || room?.updatedAt || room?.createdAt || '');
}
