/**
 * Скрытый проверочный аккаунт «Проверка СТП» (изменение OpenSpec stp-check-account).
 * Один аккаунт на проде: Павел и автотест после выкатки переключаются в нём между всеми ролями.
 * Право переключать роль даёт только поле checkAccount === true в записи пользователя.
 * Скрытие из аналитики и списков работает и по полю, и по постоянным идентификаторам.
 */
export const CHECK_USER_ID = 'u_stp_check';
export const CHECK_ORG_ID = 'org_stp_check';
export const CHECK_ACCOUNT_NAME = 'Проверка СТП';
/** Все роли кабинета в порядке переключателя. */
export const CHECK_ROLES = ['owner', 'sales', 'measurer', 'crew', 'stp_manager', 'admin'];

/** Проверочный аккаунт: решает только флаг в записи пользователя на сервере. */
export function isCheckAccount(user) {
  return Boolean(user) && user.checkAccount === true;
}

export function isCheckRole(role) {
  return CHECK_ROLES.includes(String(role || ''));
}

/** Пользователь, которого не видно ни в аналитике, ни в списках. */
export function isHiddenCheckUser(user) {
  return Boolean(user) && (user.checkAccount === true || user.id === CHECK_USER_ID);
}

/** Скрытая организация проверочного аккаунта. */
export function isHiddenCheckOrg(org) {
  return Boolean(org) && (org.checkAccount === true || org.id === CHECK_ORG_ID);
}

/** Идентификаторы для фильтров аналитики: пользователи и организации проверочного аккаунта. */
export function checkAccountScope(platform) {
  const userIds = new Set();
  const orgIds = new Set();
  for (const user of platform?.users || []) {
    if (!isHiddenCheckUser(user)) continue;
    if (user.id) userIds.add(user.id);
    if (user.orgId) orgIds.add(user.orgId);
  }
  for (const org of platform?.orgs || []) {
    if (isHiddenCheckOrg(org) && org.id) orgIds.add(org.id);
  }
  return { userIds, orgIds };
}

/** Событие или запись журнала проверочного аккаунта. */
export function isCheckAccountEvent(event, scope) {
  if (!event) return false;
  if (event.userId && scope.userIds.has(event.userId)) return true;
  if (event.orgId && scope.orgIds.has(event.orgId)) return true;
  return false;
}
