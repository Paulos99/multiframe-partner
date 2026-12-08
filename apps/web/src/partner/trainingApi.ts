/**
 * Обучение в аналитике: запросы к серверу. Без сервера (локальный режим кабинета) те же ответы собираются
 * из браузерной базы теми же функциями, что и на сервере (`packages/shared/trainingService.js`).
 */
import {
  STAFF_ROLES,
  applyTrainingSync,
  companyTrainingSummary,
  emptyTrainingDoc,
  normalizeTrainingDoc,
  viewStpTeam,
  viewTrainingOrg,
  viewTrainingUser,
} from '../../../../packages/shared/trainingService.js';
import { MAX_BATCH } from '../../../../packages/shared/trainingStats.js';
import { normalizeRole } from '../../../../packages/shared/partner';
import {
  apiTrainingCompanies,
  apiTrainingOrg,
  apiTrainingSync,
  apiTrainingUser,
  hasRemoteApi,
  type TrainingSyncAck,
} from './apiClient';
import { isDemoOnDevice } from './demoDevice';
import { loadDb, loadSession } from './localStore';

import type { EmployeeRow, TrainingCompanyRow, TrainingDoc, TrainingOrgView, TrainingUserView } from '../../../../packages/shared/trainingService.js';

/** Сервер, если он есть и мы вошли с токеном. Демо без токена считает обучение на устройстве. */
const viaServer = () => hasRemoteApi() && !isDemoOnDevice();

export type { EmployeeRow, TrainingCompanyRow, TrainingOrgView, TrainingUserView };

export type TrainingCompaniesPayload = { companies: TrainingCompanyRow[]; stpTeam: EmployeeRow[] };

const LOCAL_KEY = 'mf_training_local_v1';

export function readLocalTrainingDocs(): Record<string, TrainingDoc> {
  return readLocal();
}

function readLocal(): Record<string, TrainingDoc> {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, normalizeTrainingDoc(v)]));
  } catch {
    return {};
  }
}

const roleOf = (role?: string) => normalizeRole(role);

function localStaff(orgId: string) {
  return loadDb().users.filter((u) => u.orgId === orgId && ([...STAFF_ROLES, 'stp_manager'] as string[]).includes(roleOf(u.role)));
}

export async function sendTrainingSync(body: { attempts: unknown[]; materials: unknown[] }): Promise<TrainingSyncAck> {
  if (viaServer()) return apiTrainingSync(body);
  const session = loadSession();
  if (!session?.orgId) throw new Error('Нет компании');
  const docs = readLocal();
  const doc = docs[session.orgId] ?? emptyTrainingDoc();
  const out = applyTrainingSync(doc, session.id, body, Date.now(), MAX_BATCH);
  if ('tooMany' in out && out.tooMany) throw new Error('Слишком много записей за раз');
  if ('next' in out && out.next) {
    docs[session.orgId] = out.next;
    localStorage.setItem(LOCAL_KEY, JSON.stringify(docs));
  }
  return (out as { result: TrainingSyncAck }).result;
}

export async function fetchTrainingOrg(orgId: string | null): Promise<TrainingOrgView> {
  if (viaServer()) return apiTrainingOrg(orgId);
  const id = orgId || loadSession()?.orgId;
  const org = loadDb().orgs.find((o) => o.id === id);
  if (!id || !org) throw new Error('Компания не найдена');
  return viewTrainingOrg({ org, staff: localStaff(id), doc: readLocal()[id] ?? emptyTrainingDoc(), nowMs: Date.now(), roleOf });
}

export async function fetchTrainingCompanies(): Promise<TrainingCompaniesPayload> {
  if (viaServer()) {
    const data = await apiTrainingCompanies();
    return { companies: data.companies || [], stpTeam: data.stpTeam || [] };
  }
  const db = loadDb();
  const docs = readLocal();
  const nowMs = Date.now();
  const docsByOrg: Record<string, TrainingDoc> = {};
  const companies = db.orgs
    .map((org) => {
      const doc = docs[org.id] ?? emptyTrainingDoc();
      docsByOrg[org.id] = doc;
      return companyTrainingSummary({ org, staff: localStaff(org.id), doc, nowMs });
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return { companies, stpTeam: viewStpTeam({ users: db.users, docsByOrg, nowMs, roleOf }) };
}

export async function fetchTrainingUser(userId: string): Promise<TrainingUserView> {
  if (viaServer()) return apiTrainingUser(userId);
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  const role = user ? roleOf(user.role) : '';
  const team = role === 'admin' || role === 'stp_manager';
  if (!user || (!user.orgId && !team)) throw new Error('Сотрудник не найден');
  return viewTrainingUser({
    user,
    role,
    org: user.orgId ? (db.orgs.find((o) => o.id === user.orgId) ?? null) : null,
    doc: user.orgId ? (readLocal()[user.orgId] ?? emptyTrainingDoc()) : emptyTrainingDoc(),
    nowMs: Date.now(),
  });
}
