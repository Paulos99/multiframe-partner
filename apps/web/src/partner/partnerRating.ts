/**
 * Рейтинг партнёров: с сервера, если есть вход, иначе тем же расчётом по данным браузера.
 */
import { buildPartnerRating, type PartnerRating } from '../../../../packages/shared/partnerRating.js';
import { STAFF_ROLES, normalizeRole } from '../../../../packages/shared/partner';
import { emptyTrainingDoc, trainingProgress } from '../../../../packages/shared/trainingService.js';
import { apiBase, hasRemoteApi } from './apiClient';
import { loadCachedAnalyticsEvents } from './offlineDb';
import { loadDb, loadToken } from './localStore';
import { readLocalTrainingDocs } from './trainingApi';

export type { PartnerRating };

export async function loadPartnerRating(from: string | null, to: string | null): Promise<PartnerRating> {
  if (hasRemoteApi() && loadToken()) return fetchPartnerRating(from, to);
  return localPartnerRating(from, to);
}

async function fetchPartnerRating(from: string | null, to: string | null): Promise<PartnerRating> {
  const query = new URLSearchParams();
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  const response = await fetch(`${apiBase()}/analytics/partner-rating?${query.toString()}`, {
    headers: { Authorization: `Bearer ${loadToken()}` },
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Рейтинг партнёров недоступен');
  }
  if (!response.ok) throw new Error('Не удалось загрузить рейтинг. Проверьте соединение.');
  const body = (await response.json()) as Partial<PartnerRating>;
  if (!Array.isArray(body.rows) || !Array.isArray(body.calls)) {
    throw new Error('Не удалось загрузить рейтинг. Проверьте соединение.');
  }
  return { rows: body.rows, calls: body.calls };
}

async function localPartnerRating(from: string | null, to: string | null): Promise<PartnerRating> {
  const db = loadDb();
  const ownerOrgs = new Set(
    db.users.filter((user) => normalizeRole(user.role) === 'owner' && user.orgId).map((user) => user.orgId as string),
  );
  const orgs = db.orgs
    .filter((org) => org.id && ownerOrgs.has(org.id) && org.id !== 'org_stp' && !(org as { internal?: boolean }).internal)
    .map((org) => ({
      id: org.id,
      name: org.settings.companyName || org.id,
      city: org.settings.city || '',
      createdAt: org.createdAt || null,
    }));
  const docs = readLocalTrainingDocs();
  const training: Record<string, ReturnType<typeof trainingProgress>> = {};
  for (const org of orgs) {
    const staff = db.users.filter((user) => user.orgId === org.id && (STAFF_ROLES as string[]).includes(normalizeRole(user.role)));
    training[org.id] = trainingProgress(staff, docs[org.id] ?? emptyTrainingDoc(), Date.now());
  }
  const logins: Record<string, string | null> = {};
  for (const org of orgs) {
    let best: string | null = null;
    for (const event of db.activity) {
      if (event.orgId !== org.id || event.action !== 'login') continue;
      if (!best || event.at > best) best = event.at;
    }
    logins[org.id] = best;
  }
  let events: object[] = [];
  try {
    events = await loadCachedAnalyticsEvents();
  } catch {
    events = [];
  }
  return buildPartnerRating({
    orgs,
    rooms: db.objects,
    events,
    training,
    logins,
    from,
    to,
  });
}
