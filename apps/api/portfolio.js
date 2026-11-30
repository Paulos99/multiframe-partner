/**
 * Портфолио компании: галерея «до / после» по завершённым комнатам.
 *
 * GET /portfolio — владелец и менеджер своей компании. Остальным 403.
 *   ?view=client — тот же список для показа клиенту: скрытые комнаты не входят,
 *   в ответе нет имён, телефонов, адресов, цен и подписей.
 * PATCH /portfolio/:roomId — скрыть комнату или выбрать обложку (кадр «до» или «после»).
 *
 * Ответ собирается белым списком. Запись комнаты дополняется полем portfolio,
 * остальные поля остаются как были.
 */
import { clientPhotoView } from './roomPhotos.js';
import { parseBody, schemas } from './validation.js';
import {
  canManagePortfolio,
  isPortfolioRoom,
  portfolioArea,
  portfolioCity,
  portfolioCoverPhoto,
  portfolioHidden,
  portfolioPublicRoomName,
  portfolioPublicTitle,
  portfolioRoomType,
  portfolioRoomTypeLabel,
  portfolioSortKey,
  portfolioStagePhotos,
} from '../../packages/shared/portfolio.js';

const LIST_PATH = /^\/portfolio$/;
const ONE_PATH = /^\/portfolio\/([^/]+)$/;

function decode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
}

function projectOf(platform, room) {
  if (!room?.projectId) return null;
  return (platform.projects || []).find((item) => item && item.id === room.projectId) || null;
}

async function stageViews(ctx, room, stage) {
  const views = [];
  for (const photo of portfolioStagePhotos(room, stage)) views.push(await clientPhotoView(ctx, photo));
  return views;
}

async function cardPhotos(ctx, room) {
  const before = await stageViews(ctx, room, 'before');
  const after = await stageViews(ctx, room, 'after');
  const cover = portfolioCoverPhoto(room);
  const coverUrl = [...before, ...after].find((photo) => photo.id === cover?.id)?.thumbUrl || null;
  return { before, after, coverPhotoId: cover?.id || null, coverUrl };
}

function roomsOf(platform, orgId) {
  return (platform.objects || [])
    .filter((room) => room && room.orgId === orgId && isPortfolioRoom(room, projectOf(platform, room)))
    .sort((a, b) => portfolioSortKey(b).localeCompare(portfolioSortKey(a)) || String(a.id).localeCompare(String(b.id)));
}

export async function handlePortfolio(ctx) {
  const { path, method } = ctx;
  const list = path.match(LIST_PATH);
  const one = path.match(ONE_PATH);
  if (!list && !one) return null;
  if (list && method !== 'GET') return null;
  if (one && method !== 'PATCH') return null;

  const { platform, user } = await ctx.requireAuth();
  if (!canManagePortfolio(user.role) || !user.orgId) return ctx.json(403, { message: 'Недостаточно прав' });

  if (list) {
    const clientView = ctx.getQuery().view === 'client';
    const items = [];
    for (const room of roomsOf(platform, user.orgId)) {
      if (clientView && portfolioHidden(room)) continue;
      const project = projectOf(platform, room);
      const photos = await cardPhotos(ctx, room);
      const areaM2 = portfolioArea(room);
      const roomTypeLabel = portfolioRoomTypeLabel(room);
      if (clientView) {
        items.push({
          id: room.id,
          title: portfolioPublicTitle(project, room),
          roomName: portfolioPublicRoomName(project, room),
          city: portfolioCity(project, room),
          areaM2,
          roomTypeLabel,
          coverPhotoId: photos.coverPhotoId,
          before: photos.before,
          after: photos.after,
        });
        continue;
      }
      const type = portfolioRoomType(room);
      items.push({
        id: room.id,
        projectId: room.projectId || null,
        projectName: String(project?.name || '').trim(),
        roomName: String(room.roomName || '').trim() || 'Комната',
        city: portfolioCity(project, room),
        areaM2,
        roomType: type.type,
        roomTypeLabel,
        hidden: portfolioHidden(room),
        coverPhotoId: photos.coverPhotoId,
        coverUrl: photos.coverUrl,
        before: photos.before,
        after: photos.after,
      });
    }
    return ctx.json(200, { items });
  }

  const roomId = decode(one[1]);
  const idx = (platform.objects || []).findIndex((item) => item && item.id === roomId);
  const room = idx >= 0 ? platform.objects[idx] : null;
  if (!room || room.orgId !== user.orgId) return ctx.json(404, { message: 'Комната не найдена' });
  const project = projectOf(platform, room);
  if (!isPortfolioRoom(room, project)) return ctx.json(404, { message: 'В портфолио этой комнаты нет' });

  const body = parseBody(schemas.portfolioPatch, ctx.getBody());
  const next = { ...(room.portfolio && typeof room.portfolio === 'object' ? room.portfolio : {}) };
  if (body.hidden !== undefined) next.hidden = body.hidden;
  if (body.coverPhotoId !== undefined) {
    if (body.coverPhotoId === null) {
      delete next.coverPhotoId;
    } else {
      const pool = [...portfolioStagePhotos(room, 'before'), ...portfolioStagePhotos(room, 'after')];
      if (!pool.some((photo) => photo.id === body.coverPhotoId)) {
        return ctx.json(400, { message: 'Обложка должна быть фото «до» или «после» этой комнаты' });
      }
      next.coverPhotoId = body.coverPhotoId;
    }
  }
  const stored = { ...room, portfolio: next };
  platform.objects[idx] = stored;
  await ctx.savePlatform(platform);

  const photos = await cardPhotos(ctx, stored);
  const type = portfolioRoomType(stored);
  return ctx.json(200, {
    item: {
      id: stored.id,
      projectId: stored.projectId || null,
      projectName: String(project?.name || '').trim(),
      roomName: String(stored.roomName || '').trim() || 'Комната',
      city: portfolioCity(project, stored),
      areaM2: portfolioArea(stored),
      roomType: type.type,
      roomTypeLabel: portfolioRoomTypeLabel(stored),
      hidden: portfolioHidden(stored),
      coverPhotoId: photos.coverPhotoId,
      coverUrl: photos.coverUrl,
      before: photos.before,
      after: photos.after,
    },
  });
}
