/**
 * Менеджер StP — внутренний сотрудник MultiFrame. Ему доступны обучение (материалы и тренажёр)
 * и ссылки на клиентские инструменты. Проектов, комнат, команды и цен партнёров у него нет.
 *
 * Сеть партнёров (рейтинг и карточка в аналитике) открыта, только если в записи пользователя
 * стоит `networkAccess: true`. Список ниже пускает эти запросы до проверки флага.
 * Всё, чего в списке нет, сервер отклоняет с 403. Новый маршрут по умолчанию закрыт.
 */

export const STP_MANAGER_ROLE = 'stp_manager';
export const STP_MANAGER_LABEL = 'Менеджер StP';

/** Внутренняя «компания» StP: в ней живут менеджеры StP, чтобы их обучение считалось, как у партнёров. */
export const STP_ORG_ID = 'org_stp';
export const STP_ORG_NAME = 'StP';

export function isStpManager(role) {
  return role === STP_MANAGER_ROLE;
}

/** Админ StP видит сеть всегда. Менеджер StP — только с явным доступом в записи пользователя. */
export function seesPartnerNetwork(user) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return user.role === STP_MANAGER_ROLE && user.networkAccess === true;
}

function tail(path) {
  return String(path || '').split('?')[0].replace(/\/+$/, '') || '/';
}

/**
 * Может ли менеджер StP вызвать этот маршрут.
 * Вход, профиль, чтение материалов, обучение и чтение сети.
 * Чтение сети само по себе прав не даёт: обработчик пускает его только при networkAccess.
 */
export function stpManagerMayCall(method, path) {
  const verb = String(method || '').toUpperCase();
  const p = tail(path);
  if (/(^|\/)auth\/(me|logout)$/.test(p)) return true;
  if (/(^|\/)me(\/(password|avatar))?$/.test(p)) return true;
  if (verb === 'GET' && /(^|\/)materials(\/[^/]+(\/(content|preview|thumbnail))?)?$/.test(p)) return true;
  if (/(^|\/)training(\/|$)/.test(p)) return true;
  // Дальше решает seesPartnerNetwork: без флага обработчик отвечает 403.
  if (verb === 'GET' && /(^|\/)analytics\/(partner-rating|dashboard|summary|drill)$/.test(p)) return true;
  if (verb === 'GET' && /(^|\/)admin\/partners$/.test(p)) return true;
  return false;
}
