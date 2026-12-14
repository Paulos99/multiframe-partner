/**
 * Сборка рейтинга партнёров из документа платформы.
 * Админ StP и его компания в рейтинг не входят. Обучение читается тем же журналом, что и вкладка «Обучение».
 */
import { buildPartnerRating } from '../../packages/shared/partnerRating.js';
import { checkAccountScope } from '../../packages/shared/checkAccount.js';
import { STAFF_ROLES, trainingProgress } from '../../packages/shared/trainingService.js';
import { readTrainingDocument } from './training.js';

function canonicalRole(role) {
  if (role === 'partner') return 'owner';
  if (role === 'executor' || role === 'exec') return 'measurer';
  if (role === 'manager') return 'sales';
  if (role === 'installer' || role === 'install') return 'crew';
  return role || '';
}

export async function buildPartnerRatingForPlatform(platform, allEvents, loginIndex, { from = null, to = null, now = Date.now() } = {}) {
  const nowMs = typeof now === 'number' ? now : Date.now();
  const admins = (platform?.users || []).filter((user) => user && canonicalRole(user.role) === 'admin');
  // Проверочный аккаунт «Проверка СТП» и его организация в рейтинг не попадают.
  const check = checkAccountScope(platform);
  const adminOrgIds = new Set([...admins.map((user) => user.orgId).filter(Boolean), ...check.orgIds]);
  const adminUserIds = new Set([...admins.map((user) => user.id).filter(Boolean), ...check.userIds]);
  const ownerOrgIds = new Set(
    (platform?.users || []).filter((user) => canonicalRole(user.role) === 'owner' && user.orgId).map((user) => user.orgId),
  );
  const orgs = (platform?.orgs || [])
    .filter((org) => org && org.id && ownerOrgIds.has(org.id) && !adminOrgIds.has(org.id) && !org.internal)
    .map((org) => ({
      id: org.id,
      name: String(org.settings?.companyName || '').trim() || org.id,
      city: String(org.settings?.city || '').trim(),
      createdAt: org.createdAt || null,
    }));
  const rooms = (platform?.objects || []).filter((room) => room && room.orgId && !adminOrgIds.has(room.orgId));
  const events = (allEvents || []).filter(
    (event) => event && canonicalRole(event.role) !== 'admin' && !adminUserIds.has(event.userId) && !adminOrgIds.has(event.orgId),
  );
  const training = {};
  await Promise.all(
    orgs.map(async (org) => {
      try {
        const doc = await readTrainingDocument(org.id);
        const staff = (platform.users || []).filter(
          (user) => user && user.orgId === org.id && STAFF_ROLES.includes(canonicalRole(user.role)),
        );
        training[org.id] = trainingProgress(staff, doc, nowMs);
      } catch {
        training[org.id] = null;
      }
    }),
  );
  const logins = {};
  for (const org of orgs) logins[org.id] = loginIndex?.byOrg?.get(org.id) || null;
  const rating = buildPartnerRating({ orgs, rooms, events, training, logins, from, to, now: nowMs });
  return { from: from || null, to: to || null, rows: rating.rows, calls: rating.calls };
}
