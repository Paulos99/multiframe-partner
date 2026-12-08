import { OFFER_COMMENT_MAX } from './offerLink.js';

/**
 * Схемы проверки критичных запросов API (вход, пользователи, проекты, комнаты, материалы).
 *
 * Модуль не импортирует zod сам: библиотеку передаёт вызывающий код (`createSchemas(z)`).
 * Так один и тот же файл работает и в API (zod лежит в apps/api/node_modules, в архиве облачной
 * функции и в образе Docker), и в интерфейсе, где у сборки свой каталог зависимостей.
 *
 * Схемы повторяют прежние правила сервера: те же тексты ошибок, те же статусы и пределы.
 * Нарушение правила — замечание (issue) со статусом в params.status (по умолчанию 400).
 * Разбор выполняет `parseWith` / `firstIssue`: берётся первое замечание.
 */

/** Предельная длина логина при создании пользователя. */
export const LOGIN_MAX = 64;
/** Пределы полей формы самостоятельной регистрации владельца. */
export const REGISTER_LIMITS = Object.freeze({ name: 60, company: 120, city: 120, login: 64 });
/** Имя скрытого поля-ловушки в форме регистрации: человек его не видит и не заполняет. */
export const REGISTER_TRAP_FIELD = 'website';
/** Сколько символов логина учитывается при входе. */
export const LOGIN_LOOKUP_MAX = 200;
/** Роли сотрудников компании, которых создаёт владелец. */
export const STAFF_ASSIGNABLE_ROLES = ['sales', 'measurer', 'crew'];
/** Допустимый идентификатор комнаты, присланный клиентом при создании. */
export const OBJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** Предел размера расчёта или комнаты в объекте (символов JSON). */
export const OBJECT_PAYLOAD_MAX = 400_000;
/** Предельные длины полей проекта. */
export const PROJECT_LIMITS = Object.freeze({ name: 250 });
/** Предел одного объекта в хранилище материалов (5 ТБ) и число частей multipart. */
export const MATERIAL_DIRECT_MAX_BYTES = 5 * 1024 * 1024 * 1024 * 1024;
export const MATERIAL_MAX_PARTS = 10000;
/** Ключ загруженного материала. */
export const MATERIAL_KEY_PATTERN = /^materials\/mat_[a-z0-9_]+$/i;

/** Роли, которым админ StP открывает материал или обучающее видео. Админ StP видит всё всегда. */
export const MATERIAL_ROLES = ['owner', 'sales', 'measurer', 'crew', 'stp_manager'];

/**
 * Роли видимости из запроса: undefined — поле не передано, null — все роли,
 * массив — только эти роли (в порядке MATERIAL_ROLES). Ошибка — строка с текстом.
 * @returns {{ ok: true, roles: string[] | null | undefined } | { ok: false, message: string }}
 */
export function parseMaterialRoles(value) {
  if (value === undefined) return { ok: true, roles: undefined };
  if (value === null || value === 'all') return { ok: true, roles: null };
  if (!Array.isArray(value)) return { ok: false, message: 'Некорректный список ролей' };
  const asked = new Set(value.map((role) => String(role)));
  if ([...asked].some((role) => !MATERIAL_ROLES.includes(role))) {
    return { ok: false, message: 'Неизвестная роль' };
  }
  if (!asked.size) return { ok: false, message: 'Выберите хотя бы одну роль' };
  const roles = MATERIAL_ROLES.filter((role) => asked.has(role));
  return { ok: true, roles: roles.length === MATERIAL_ROLES.length ? null : roles };
}

const NOT_OBJECT = 'Некорректный запрос';

/** Пустое значение (undefined, null, 0, false, '') даёт '', остальное — строку. */
function textOf(value) {
  return value ? String(value) : '';
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/**
 * @param {any} z библиотека zod (v4)
 */
export function createSchemas(z) {
  const issue = (ctx, message, status = 400) =>
    ctx.addIssue({ code: 'custom', message, params: { status } });

  /** Тело запроса: объект с любыми полями. Не-объект (null, число, массив) — 400. */
  const body = () =>
    z.custom((value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value), {
      message: NOT_OBJECT,
      params: { status: 400 },
    });

  /**
   * Общая часть создания пользователя: логин и пароль обрезаются по краям; пароль необязателен.
   * @param {{ checkLength: boolean }} options
   */
  const credentials = ({ checkLength }) =>
    body().transform((raw, ctx) => {
      const login = textOf(raw.login).trim();
      const password = textOf(raw.password).trim();
      // Пароль можно не задавать: пользователь получает ссылку активации и придумывает его сам.
      if (!login) {
        issue(ctx, 'Укажите логин');
        return z.NEVER;
      }
      if (checkLength && login.length > LOGIN_MAX) {
        issue(ctx, 'Логин слишком длинный');
        return z.NEVER;
      }
      return { ...raw, login, password };
    });

  /** POST /auth/login. Пустой пароль не принимается: входа без пароля нет. */
  const loginRequest = body().transform((raw, ctx) => {
    const login = textOf(raw.login).trim().slice(0, LOGIN_LOOKUP_MAX);
    const password = textOf(raw.password);
    if (!String(password).trim()) {
      issue(ctx, 'Укажите пароль');
      return z.NEVER;
    }
    return { ...raw, login, password };
  });

  /** POST /admin/partners: владелец новой компании. */
  const partnerCreate = credentials({ checkLength: true }).transform((value) => ({
    ...value,
    companyName: textOf(value.companyName).trim() || value.login,
  }));

  /**
   * POST /auth/register: владелец сам регистрирует компанию.
   * Все поля обязательны. Пароль не обрезается: правила пароля проверяет passwordProblem.
   */
  const ownerRegister = body().transform((raw, ctx) => {
    const firstName = textOf(raw.firstName).trim().replace(/\s+/g, ' ');
    const lastName = textOf(raw.lastName).trim().replace(/\s+/g, ' ');
    const companyName = textOf(raw.companyName).trim().replace(/\s+/g, ' ');
    const city = textOf(raw.city).trim();
    const login = textOf(raw.login).trim();
    const password = textOf(raw.password);
    const passwordRepeat = textOf(raw.passwordRepeat);
    if (!firstName) return issue(ctx, 'Укажите имя'), z.NEVER;
    if (firstName.length > REGISTER_LIMITS.name) return issue(ctx, 'Имя слишком длинное'), z.NEVER;
    if (!lastName) return issue(ctx, 'Укажите фамилию'), z.NEVER;
    if (lastName.length > REGISTER_LIMITS.name) return issue(ctx, 'Фамилия слишком длинная'), z.NEVER;
    if (!companyName) return issue(ctx, 'Укажите название компании'), z.NEVER;
    if (companyName.length > REGISTER_LIMITS.company) return issue(ctx, 'Название компании слишком длинное'), z.NEVER;
    if (!city) return issue(ctx, 'Укажите город'), z.NEVER;
    if (city.length > REGISTER_LIMITS.city) return issue(ctx, 'Название города слишком длинное'), z.NEVER;
    if (!login) return issue(ctx, 'Укажите логин'), z.NEVER;
    if (login.length > REGISTER_LIMITS.login) return issue(ctx, 'Логин слишком длинный'), z.NEVER;
    if (/\s/.test(login)) return issue(ctx, 'Логин без пробелов'), z.NEVER;
    if (!password) return issue(ctx, 'Придумайте пароль'), z.NEVER;
    if (password !== passwordRepeat) return issue(ctx, 'Пароли не совпадают'), z.NEVER;
    return { firstName, lastName, companyName, city, login, password, trap: textOf(raw[REGISTER_TRAP_FIELD]) };
  });

  /** POST /admin/partners/{id}/reject: причина необязательна. */
  const registrationReject = body().transform((raw) => ({
    reason: textOf(raw.reason).trim().replace(/\s+/g, ' ').slice(0, 300),
  }));

  /**
   * POST /auth/register-staff: сотрудник просит подключить его к компании.
   * Компания выбирается по идентификатору из поиска, роль — только сотрудники.
   */
  const staffRegister = body().transform((raw, ctx) => {
    const firstName = textOf(raw.firstName).trim().replace(/\s+/g, ' ');
    const lastName = textOf(raw.lastName).trim().replace(/\s+/g, ' ');
    const orgId = textOf(raw.orgId).trim();
    const role = textOf(raw.role).trim();
    const login = textOf(raw.login).trim();
    const password = textOf(raw.password);
    const passwordRepeat = textOf(raw.passwordRepeat);
    const phone = textOf(raw.phone).trim().replace(/\s+/g, ' ');
    if (!firstName) return issue(ctx, 'Укажите имя'), z.NEVER;
    if (firstName.length > REGISTER_LIMITS.name) return issue(ctx, 'Имя слишком длинное'), z.NEVER;
    if (!lastName) return issue(ctx, 'Укажите фамилию'), z.NEVER;
    if (lastName.length > REGISTER_LIMITS.name) return issue(ctx, 'Фамилия слишком длинная'), z.NEVER;
    if (!orgId) return issue(ctx, 'Выберите компанию из списка'), z.NEVER;
    if (orgId.length > 80) return issue(ctx, 'Некорректная компания'), z.NEVER;
    if (!STAFF_ASSIGNABLE_ROLES.includes(role)) return issue(ctx, 'Выберите роль: менеджер, замерщик или монтажник'), z.NEVER;
    if (!login) return issue(ctx, 'Укажите логин'), z.NEVER;
    if (login.length > REGISTER_LIMITS.login) return issue(ctx, 'Логин слишком длинный'), z.NEVER;
    if (/\s/.test(login)) return issue(ctx, 'Логин без пробелов'), z.NEVER;
    if (!password) return issue(ctx, 'Придумайте пароль'), z.NEVER;
    if (password !== passwordRepeat) return issue(ctx, 'Пароли не совпадают'), z.NEVER;
    if (phone.length > 40) return issue(ctx, 'Телефон слишком длинный'), z.NEVER;
    return { firstName, lastName, orgId, role, login, password, phone, trap: textOf(raw[REGISTER_TRAP_FIELD]) };
  });

  /** POST /me/staff-join: новая заявка от уже созданной учётки (после отклонения). */
  const staffJoinAgain = body().transform((raw, ctx) => {
    const orgId = textOf(raw.orgId).trim();
    const role = textOf(raw.role).trim();
    if (!orgId) return issue(ctx, 'Выберите компанию из списка'), z.NEVER;
    if (orgId.length > 80) return issue(ctx, 'Некорректная компания'), z.NEVER;
    if (!STAFF_ASSIGNABLE_ROLES.includes(role)) return issue(ctx, 'Выберите роль: менеджер, замерщик или монтажник'), z.NEVER;
    return { orgId, role };
  });

  /** POST /org/staff-join-requests/{id}/approve: роль можно поменять перед одобрением. */
  const staffJoinApprove = body().transform((raw, ctx) => {
    const role = textOf(raw.role).trim();
    if (role && !STAFF_ASSIGNABLE_ROLES.includes(role)) {
      return issue(ctx, 'Роль: менеджер, замерщик или монтажник'), z.NEVER;
    }
    return { role: role || '' };
  });

  /** POST /admin/stp-managers. */
  const stpManagerCreate = credentials({ checkLength: false }).transform((value) => ({
    ...value,
    displayName: textOf(value.displayName || value.login).trim() || value.login,
  }));

  /** POST /admin/stp-admins: ещё один администратор StP. */
  const stpAdminCreate = credentials({ checkLength: false }).transform((value) => ({
    ...value,
    displayName: textOf(value.displayName || value.login).trim() || value.login,
  }));

  /** POST /org/staff: роль раньше логина. Логин необязателен — сотрудник задаст его по ссылке. */
  const staffCreate = body().transform((raw, ctx) => {
    const requested = String(raw.role ?? '').trim();
    const role = !requested || requested === 'executor' ? 'measurer' : requested;
    if (!STAFF_ASSIGNABLE_ROLES.includes(role)) {
      issue(ctx, 'Роль: sales, measurer или crew');
      return z.NEVER;
    }
    const login = textOf(raw.login).trim();
    const password = textOf(raw.password).trim();
    if (login && login.length > LOGIN_MAX) {
      issue(ctx, 'Логин слишком длинный');
      return z.NEVER;
    }
    const displayName = textOf(raw.displayName || login).trim();
    if (!displayName) {
      issue(ctx, 'Укажите имя');
      return z.NEVER;
    }
    return { login, password, role, displayName };
  });

  /** PATCH /org/staff/:id: имя обязательно. */
  const staffUpdate = body().transform((raw, ctx) => {
    if (!has(raw, 'displayName')) {
      issue(ctx, 'Укажите имя');
      return z.NEVER;
    }
    return raw;
  });

  /** PATCH /admin/partners/:id: город обязателен (значение проверяет справочник городов). */
  const partnerCityUpdate = body().transform((raw, ctx) => {
    if (!has(raw, 'city')) {
      issue(ctx, 'Укажите город');
      return z.NEVER;
    }
    return raw;
  });

  /**
   * POST и PATCH комнаты (/objects). Новый идентификатор проверяется только при создании.
   * @param {{ isNew: boolean }} options
   */
  const objectInput = ({ isNew }) =>
    body().transform((raw, ctx) => {
      if (isNew && raw.id != null && !OBJECT_ID_PATTERN.test(String(raw.id))) {
        issue(ctx, 'Некорректный идентификатор комнаты');
        return z.NEVER;
      }
      for (const field of ['room', 'estimate']) {
        if (raw[field] != null && JSON.stringify(raw[field]).length > OBJECT_PAYLOAD_MAX) {
          issue(ctx, 'Слишком большие данные расчёта', 413);
          return z.NEVER;
        }
      }
      return raw;
    });

  /**
   * POST и PATCH проекта (/projects): итоговое название (своё или сохранённое) не пустое.
   * @param {string | undefined} existingName название уже сохранённого проекта
   */
  const projectInput = (existingName) =>
    body().transform((raw, ctx) => {
      const name = String(raw.name !== undefined ? raw.name ?? '' : existingName ?? '')
        .trim()
        .slice(0, PROJECT_LIMITS.name);
      if (!name) {
        issue(ctx, 'Укажите название проекта');
        return z.NEVER;
      }
      return { ...raw, name };
    });

  /** POST /materials/files/multipart (начало): размер файла. */
  const materialMultipartStart = body().transform((raw, ctx) => {
    const size = Number(raw.size);
    if (!Number.isFinite(size) || size < 1) {
      issue(ctx, 'Файл пустой');
      return z.NEVER;
    }
    if (size > MATERIAL_DIRECT_MAX_BYTES) {
      issue(ctx, 'Файл больше 5 ТБ', 413);
      return z.NEVER;
    }
    return { ...raw, size };
  });

  /** POST /materials/files/multipart/{parts,complete,abort}: ключ и uploadId. */
  const materialMultipartRef = body().transform((raw, ctx) => {
    const storageKey = String(raw.storageKey || '');
    const uploadId = String(raw.uploadId || '');
    if (!MATERIAL_KEY_PATTERN.test(storageKey)) {
      issue(ctx, 'Некорректный ключ материала');
      return z.NEVER;
    }
    if (!uploadId || uploadId.length > 1024) {
      issue(ctx, 'Нет uploadId');
      return z.NEVER;
    }
    return { ...raw, storageKey, uploadId };
  });

  /** POST /materials/files/multipart/parts: номера частей (1…10000, не больше 100 за раз). */
  const materialMultipartParts = body().transform((raw, ctx) => {
    const numbers = [...new Set((Array.isArray(raw.partNumbers) ? raw.partNumbers : []).map(Number))];
    if (!numbers.length || numbers.length > 100) {
      issue(ctx, 'Нужно от 1 до 100 номеров частей');
      return z.NEVER;
    }
    if (numbers.some((n) => !Number.isInteger(n) || n < 1 || n > MATERIAL_MAX_PARTS)) {
      issue(ctx, 'Некорректный номер части');
      return z.NEVER;
    }
    return { ...raw, partNumbers: numbers };
  });

  /** PATCH /portfolio/:id — скрыть комнату и/или выбрать обложку. Хотя бы одно поле. */
  const portfolioPatch = body().transform((raw, ctx) => {
    const next = {};
    if (has(raw, 'hidden')) {
      if (typeof raw.hidden !== 'boolean') {
        issue(ctx, 'Укажите, скрыть комнату или показать');
        return z.NEVER;
      }
      next.hidden = raw.hidden;
    }
    if (has(raw, 'coverPhotoId')) {
      if (raw.coverPhotoId === null) {
        next.coverPhotoId = null;
      } else if (typeof raw.coverPhotoId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(raw.coverPhotoId)) {
        next.coverPhotoId = raw.coverPhotoId;
      } else {
        issue(ctx, 'Некорректная обложка');
        return z.NEVER;
      }
    }
    if (!has(next, 'hidden') && !has(next, 'coverPhotoId')) {
      issue(ctx, 'Нечего сохранять');
      return z.NEVER;
    }
    return next;
  });

  /** Роли видимости материала (POST папки и файла, PATCH материала, регистрация загрузки). */
  const materialAccess = body().transform((raw, ctx) => {
    const parsed = parseMaterialRoles(raw.roles);
    if (!parsed.ok) {
      issue(ctx, parsed.message);
      return z.NEVER;
    }
    const section = raw.section === 'video' ? 'video' : null;
    return { ...raw, roles: parsed.roles, section };
  });

  /** POST /public/offers/<токен>: согласие или короткий вопрос клиента. */
  const offerDecision = body().transform((raw, ctx) => {
    const decision = raw.decision === 'accepted' || raw.decision === 'question' ? raw.decision : '';
    if (!decision) {
      issue(ctx, 'Выберите «Согласен» или «Есть вопрос»');
      return z.NEVER;
    }
    const comment = String(raw.comment ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .trim();
    if (comment.length > OFFER_COMMENT_MAX) {
      issue(ctx, 'Комментарий слишком длинный');
      return z.NEVER;
    }
    if (decision === 'question' && comment.length < 2) {
      issue(ctx, 'Напишите вопрос');
      return z.NEVER;
    }
    return { decision, comment: decision === 'accepted' ? '' : comment };
  });

  return {
    loginRequest,
    partnerCreate,
    ownerRegister,
    registrationReject,
    staffRegister,
    staffJoinAgain,
    staffJoinApprove,
    stpManagerCreate,
    stpAdminCreate,
    staffCreate,
    staffUpdate,
    partnerCityUpdate,
    objectInput,
    projectInput,
    portfolioPatch,
    materialMultipartStart,
    materialMultipartRef,
    materialMultipartParts,
    materialAccess,
    offerDecision,
  };
}

/**
 * Разбор данных схемой: либо `{ ok: true, data }`, либо `{ ok: false, message, status }`
 * с первым замечанием.
 * @param {{ safeParse(value: unknown): any }} schema
 */
export function parseWith(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true, data: result.data };
  const first = result.error.issues[0];
  return {
    ok: false,
    message: first?.message || NOT_OBJECT,
    status: Number(first?.params?.status) || 400,
  };
}
