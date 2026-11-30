/**
 * Ссылка для клиента на коммерческое предложение проекта.
 *
 * Рядом со ссылкой на результаты Проблемомера (roomShare.js): тот же токен на 192 бита,
 * тот же отзыв, тот же срок SHARE_LINK_TTL_DAYS. Запись одна на проект, id = ofr_<id проекта>,
 * лежит в platform.offerShares и в список проектов не попадает.
 *
 * Публичная страница отдаёт только снимок предложения: комнаты, суммы, эффект, статус объекта
 * и решение клиента. Телефона клиента, заметок, логинов, идентификаторов сотрудников и компании нет.
 * Ответ собирается белым списком полей.
 */
import { projectManagerContact, projectStageOf } from '../../packages/shared/clientPhone.js';
import {
  CLIENT_OFFER_STAGES,
  clientOfferStage,
  offerDateLabel,
  offerNumber,
  suggestNextStatus,
} from '../../packages/shared/offerLink.js';
import { projectVisible } from './projects.js';
import { newShareToken, sanitizeRoomAnswers } from './roomShare.js';
import { rateHit } from './security.js';
import { parseBody, schemas } from './validation.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const NAME_MAX = 80;
const TEXT_MAX = 250;
const CREATE_ROLES = ['owner', 'sales', 'measurer'];
const DISABLE_ROLES = ['owner', 'sales'];
const OPEN_GAP_MS = 15 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const GET_LIMIT = 40;
const POST_LIMIT = 8;

const OFFER_PATH = /\/projects\/([^/]+)\/offer$/;
const PUBLIC_PATH = /\/public\/offers\/([^/]+)$/;

function shareRows(platform) {
  if (!Array.isArray(platform.offerShares)) platform.offerShares = [];
  return platform.offerShares;
}

function shareId(projectId) {
  return `ofr_${projectId}`;
}

function shareExpired(row, now = Date.now()) {
  const days = Number(process.env.SHARE_LINK_TTL_DAYS);
  if (!Number.isFinite(days) || days <= 0) return false;
  const since = Date.parse(row.updatedAt || row.createdAt || '');
  if (Number.isNaN(since)) return false;
  return now - since > days * 24 * 60 * 60 * 1000;
}

function roundMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function projectRooms(platform, project) {
  return (platform.objects || []).filter((room) => room && room.projectId === project.id && room.orgId === project.orgId);
}

/** Комнаты с расчётом калькулятора, в том же порядке, что коммерческое предложение. */
function pricedRooms(rooms) {
  return [...rooms]
    .filter((room) => roundMoney(room.estimate?.panels) > 0)
    .sort((a, b) => {
      const byTime = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      if (byTime) return byTime;
      return String(a.id).localeCompare(String(b.id));
    });
}

function lineFromRoom(room, index) {
  const estimate = room.estimate || {};
  const panelsCost = roundMoney(estimate.panelsCost);
  const dowelsCost = roundMoney(estimate.dowelsCost);
  const installCost = estimate.installCost == null || estimate.installCost === '' ? null : roundMoney(estimate.installCost);
  const storedTotal = estimate.totalCost == null || estimate.totalCost === '' ? null : roundMoney(estimate.totalCost);
  const areaRaw = Number(room.room?.areaM2);
  const areaM2 = Number.isFinite(areaRaw) && areaRaw > 0 ? Math.round(areaRaw * 10) / 10 : 0;
  const answers = sanitizeRoomAnswers(room.room?.answers);
  if (answers.ceilingAreaM2 == null && areaM2 > 0) answers.ceilingAreaM2 = areaM2;
  return {
    id: `r${index + 1}`,
    title: String(room.roomName || '').trim().slice(0, NAME_MAX) || 'Комната',
    areaM2,
    panels: roundMoney(estimate.panels),
    dowels: roundMoney(estimate.dowels),
    installCost,
    subtotal: storedTotal != null ? storedTotal : panelsCost + dowelsCost + (installCost ?? 0),
    answers,
    panelsCost,
    dowelsCost,
  };
}

function buildSnapshot(project, rooms, org, users, date) {
  const lines = pricedRooms(rooms).map(lineFromRoom);
  const totals = {
    panels: lines.reduce((sum, line) => sum + line.panels, 0),
    dowels: lines.reduce((sum, line) => sum + line.dowels, 0),
    panelsCost: lines.reduce((sum, line) => sum + line.panelsCost, 0),
    dowelsCost: lines.reduce((sum, line) => sum + line.dowelsCost, 0),
    installCost: lines.reduce((sum, line) => sum + (line.installCost ?? 0), 0),
    total: lines.reduce((sum, line) => sum + line.subtotal, 0),
  };
  const areaM2 = Math.round(lines.reduce((sum, line) => sum + line.areaM2, 0) * 10) / 10;
  const settings = org?.settings || {};
  const panel = roundMoney(settings.panelPriceRub) || (totals.panels ? Math.round(totals.panelsCost / totals.panels) : 0);
  const dowel =
    settings.dowelPriceRub == null || settings.dowelPriceRub === ''
      ? totals.dowels
        ? Math.round(totals.dowelsCost / totals.dowels)
        : null
      : roundMoney(settings.dowelPriceRub);
  const installPerM2 =
    settings.installPricePerM2 == null || settings.installPricePerM2 === ''
      ? areaM2
        ? Math.round(totals.installCost / areaM2)
        : null
      : roundMoney(settings.installPricePerM2);
  const contact = projectManagerContact(project, users);
  const managerName = String(contact?.name || '').trim().slice(0, NAME_MAX);
  const managerPhone = String(contact?.phone || '').trim().slice(0, 40);
  return {
    number: offerNumber(project.id, date),
    dateLabel: offerDateLabel(date),
    clientName: String(project.clientName || project.name || 'Клиент').trim().slice(0, TEXT_MAX) || 'Клиент',
    address: [project.address, project.city].map((part) => String(part || '').trim()).filter(Boolean).join(', ').slice(0, TEXT_MAX),
    companyName: String(settings.companyName || '').trim().slice(0, TEXT_MAX),
    manager: managerName || managerPhone ? { name: managerName, ...(managerPhone ? { phone: managerPhone } : {}) } : null,
    rooms: lines.map(({ panelsCost, dowelsCost, ...line }) => line),
    prices: { panel, dowel, installPerM2 },
    totals,
  };
}

function decisionOf(row) {
  return row?.decision === 'accepted' || row?.decision === 'question' ? row.decision : null;
}

function ownerView(row, project, rooms, user) {
  const stage = projectStageOf(project, rooms);
  const decision = decisionOf(row);
  const base = {
    openedAt: row?.openedAt || null,
    lastOpenedAt: row?.lastOpenedAt || null,
    decision,
    decisionAt: row?.decisionAt || null,
    comment: String(row?.comment || ''),
    suggestStatus: suggestNextStatus(stage, decision),
  };
  const live = Boolean(row && row.enabled === true && row.token);
  if (!live) {
    return { ...base, enabled: false, token: null, disabled: Boolean(row?.disabledAt) };
  }
  return {
    ...base,
    enabled: true,
    token: CREATE_ROLES.includes(user.role) ? row.token : null,
    disabled: false,
    updatedAt: row.updatedAt,
    roomCount: Array.isArray(row.snapshot?.rooms) ? row.snapshot.rooms.length : 0,
    total: roundMoney(row.snapshot?.totals?.total),
  };
}

function publicView(row, project, rooms) {
  const stage = projectStageOf(project, rooms);
  const decision = decisionOf(row);
  return {
    updatedAt: row.updatedAt,
    stage: clientOfferStage(stage, decision),
    stages: CLIENT_OFFER_STAGES,
    decision,
    decisionAt: row.decisionAt || null,
    comment: decision === 'question' ? String(row.comment || '') : '',
    model: row.snapshot,
  };
}

function notFound(ctx) {
  return ctx.json(404, { message: 'Ссылка недоступна' });
}

function limited(ctx, bucket, limit) {
  const hit = rateHit(`offer-${bucket}:${ctx.clientIp || 'unknown'}`, { limit, windowMs: WINDOW_MS });
  if (hit.allowed) return null;
  return ctx.json(429, { message: 'Слишком часто. Подождите немного и обновите страницу.' }, {
    'Retry-After': String(hit.retryAfter),
  });
}

function readToken(raw) {
  try {
    const token = decodeURIComponent(raw);
    return TOKEN_RE.test(token) ? token : '';
  } catch {
    return '';
  }
}

function findLive(platform, token) {
  const row = shareRows(platform).find((item) => item.enabled === true && item.token === token);
  if (!row || shareExpired(row)) return null;
  const project = (platform.projects || []).find((item) => item.id === row.projectId && item.orgId === row.orgId);
  if (!project || !row.snapshot) return null;
  return { row, project, rooms: projectRooms(platform, project) };
}

async function handlePublic(ctx) {
  const match = ctx.path.match(PUBLIC_PATH);
  if (!match) return null;
  if (ctx.method !== 'GET' && ctx.method !== 'POST') return null;
  const blocked = limited(ctx, ctx.method === 'POST' ? 'post' : 'get', ctx.method === 'POST' ? POST_LIMIT : GET_LIMIT);
  if (blocked) return blocked;
  const token = readToken(match[1]);
  if (!token) return notFound(ctx);
  const platform = await ctx.loadPlatform();
  const live = findLive(platform, token);
  if (!live) return notFound(ctx);
  const { row, project, rooms } = live;

  if (ctx.method === 'GET') {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const first = !row.openedAt;
    const stale = !row.lastOpenedAt || nowMs - Date.parse(row.lastOpenedAt) >= OPEN_GAP_MS;
    if (first || stale) {
      row.openedAt = row.openedAt || now;
      row.lastOpenedAt = now;
      await ctx.savePlatform(platform);
    }
    return ctx.json(200, { offer: publicView(row, project, rooms) }, { 'X-Robots-Tag': 'noindex, nofollow' });
  }

  const body = parseBody(schemas.offerDecision, ctx.getBody() || {});
  if (row.decision === 'accepted' && body.decision === 'question') {
    return ctx.json(409, { message: 'Решение уже принято' });
  }
  if (row.decision === 'accepted' && body.decision === 'accepted') {
    return ctx.json(200, { offer: publicView(row, project, rooms) }, { 'X-Robots-Tag': 'noindex, nofollow' });
  }
  const now = new Date().toISOString();
  row.decision = body.decision;
  row.decisionAt = now;
  if (body.decision === 'question') row.comment = body.comment;
  if (ctx.pushActivity) {
    ctx.pushActivity(platform, {
      orgId: project.orgId,
      userId: null,
      login: 'client',
      action: body.decision === 'accepted' ? 'offer_accepted' : 'offer_question',
      detail: project.name || project.id,
    });
  }
  await ctx.savePlatform(platform);
  return ctx.json(200, { offer: publicView(row, project, rooms) }, { 'X-Robots-Tag': 'noindex, nofollow' });
}

async function handleOwner(ctx) {
  const match = ctx.path.match(OFFER_PATH);
  if (!match) return null;
  if (!['GET', 'POST', 'DELETE'].includes(ctx.method)) return null;
  const { platform, user } = await ctx.requireAuth();
  let projectId = match[1];
  try {
    projectId = decodeURIComponent(projectId);
  } catch {
    return ctx.json(404, { message: 'Проект не найден' });
  }
  const project = (platform.projects || []).find((item) => item.id === projectId);
  if (!project || !projectVisible(user, project, platform, ctx.objectVisibleTo)) {
    return ctx.json(404, { message: 'Проект не найден' });
  }
  const rooms = projectRooms(platform, project);
  const rows = shareRows(platform);
  const idx = rows.findIndex((item) => item.id === shareId(project.id));
  const row = idx >= 0 ? rows[idx] : null;

  if (ctx.method === 'GET') {
    return ctx.json(200, { link: ownerView(row, project, rooms, user) });
  }

  if (ctx.method === 'POST') {
    if (!CREATE_ROLES.includes(user.role) || !user.orgId) {
      return ctx.json(403, { message: 'Недостаточно прав' });
    }
    const body = ctx.getBody() || {};
    const disabled = Boolean(row && row.enabled !== true);
    if (disabled && body.renew !== true) {
      return ctx.json(200, { link: ownerView(row, project, rooms, user) });
    }
    if (disabled && !DISABLE_ROLES.includes(user.role)) {
      return ctx.json(403, { message: 'Новую ссылку выдаёт владелец или менеджер' });
    }
    const lines = pricedRooms(rooms);
    if (!lines.length) {
      return ctx.json(400, { message: 'Сначала посчитайте комнаты в калькуляторе' });
    }
    const now = new Date().toISOString();
    const org = (platform.orgs || []).find((item) => item.id === project.orgId) || null;
    const snapshot = buildSnapshot(project, rooms, org, platform.users, new Date());
    const reuse = row && row.enabled === true && row.token ? row : null;
    const kept = row && row.enabled !== true ? row : reuse;
    const next = {
      id: shareId(project.id),
      projectId: project.id,
      orgId: project.orgId,
      enabled: true,
      token: reuse ? reuse.token : newShareToken(),
      createdAt: kept?.createdAt || now,
      createdBy: kept?.createdBy || user.id,
      updatedAt: now,
      updatedBy: user.id,
      snapshot,
      openedAt: kept?.openedAt || null,
      lastOpenedAt: kept?.lastOpenedAt || null,
      decision: decisionOf(kept),
      decisionAt: kept?.decisionAt || null,
      comment: String(kept?.comment || ''),
    };
    if (idx >= 0) rows[idx] = next;
    else rows.push(next);
    if (!reuse && ctx.pushActivity) {
      ctx.pushActivity(platform, {
        orgId: user.orgId,
        userId: user.id,
        login: user.login,
        action: 'offer_link_create',
        detail: project.name || project.id,
      });
    }
    await ctx.savePlatform(platform);
    return ctx.json(200, { link: ownerView(next, project, rooms, user) });
  }

  if (!DISABLE_ROLES.includes(user.role)) {
    return ctx.json(403, { message: 'Недостаточно прав' });
  }
  if (row && row.enabled === true) {
    const now = new Date().toISOString();
    rows[idx] = {
      id: row.id,
      projectId: row.projectId,
      orgId: row.orgId,
      enabled: false,
      createdAt: row.createdAt,
      createdBy: row.createdBy,
      disabledAt: now,
      disabledBy: user.id,
      updatedAt: now,
      openedAt: row.openedAt || null,
      lastOpenedAt: row.lastOpenedAt || null,
      decision: decisionOf(row),
      decisionAt: row.decisionAt || null,
      comment: String(row.comment || ''),
    };
    if (ctx.pushActivity) {
      ctx.pushActivity(platform, {
        orgId: user.orgId,
        userId: user.id,
        login: user.login,
        action: 'offer_link_disable',
        detail: project.name || project.id,
      });
    }
    await ctx.savePlatform(platform);
  }
  return ctx.json(200, { link: ownerView(rows[idx] || row, project, rooms, user) });
}

export async function handleOfferShare(ctx) {
  const publicResponse = await handlePublic(ctx);
  if (publicResponse) return publicResponse;
  return handleOwner(ctx);
}
