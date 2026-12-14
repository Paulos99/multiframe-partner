import type { SessionUser, UserRole } from '../../../../../packages/shared/partner';

/**
 * Переключатель роли скрытого аккаунта «Проверка СТП».
 * Отдельно от демо-переключателя стенда (папка cabinetSwitch): без флагов сборки и демо-входа.
 * Виден только когда сервер в /auth/me прислал checkAccount: true. Смену роли проверяет сервер.
 */
export const CHECK_ROLE_LABELS: Record<string, string> = {
  owner: 'Партнёр',
  sales: 'Менеджер компании',
  measurer: 'Замерщик',
  crew: 'Бригада',
  stp_manager: 'Менеджер StP',
  admin: 'Админ StP',
};

/** Короткие подписи для плавающей кнопки. */
export const CHECK_ROLE_SHORT_LABELS: Record<string, string> = {
  owner: 'Партнёр',
  sales: 'Менеджер',
  measurer: 'Замерщик',
  crew: 'Бригада',
  stp_manager: 'StP менеджер',
  admin: 'Админ',
};

export function checkSwitchVisible(user: Pick<SessionUser, 'checkAccount' | 'checkRoles'> | null | undefined): boolean {
  return Boolean(user && user.checkAccount === true && Array.isArray(user.checkRoles) && user.checkRoles.length > 1);
}

export function checkRoleOptions(user: Pick<SessionUser, 'checkRoles'>): { role: UserRole; label: string }[] {
  return (user.checkRoles || []).map((role) => ({ role: role as UserRole, label: CHECK_ROLE_LABELS[role] || role }));
}
