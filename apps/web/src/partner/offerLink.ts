/**
 * Адрес страницы коммерческого предложения для клиента: …/#/k/<токен>.
 * Токен ставит сервер. В адресе нет имени, телефона и сумм.
 */
import type { UserRole } from '../../../../packages/shared/partner';

const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;

/** #k/<токен> или #/k/<токен>. Другие адреса — null. */
export function parseOfferLinkHash(hash: string): string | null {
  const raw = hash.replace(/^#/, '').replace(/^\/+/, '');
  const [head, token, ...rest] = raw.split('/');
  if (head !== 'k' || rest.length > 0) return null;
  return token && TOKEN_RE.test(token) ? token : null;
}

/** Адрес вида …/#/k/…, даже если токен обрезан: страница покажет, что ссылка не открывается. */
export function isOfferLinkHash(hash: string): boolean {
  const raw = hash.replace(/^#/, '').replace(/^\/+/, '');
  return raw.split('/')[0] === 'k';
}

export function offerLinkUrl(token: string, origin = window.location.origin): string {
  const base = new URL(import.meta.env?.BASE_URL || '/', origin);
  return `${base.origin}${base.pathname}#/k/${token}`;
}

/** Выдать и обновить ссылку на предложение: владелец, менеджер, замерщик. */
export function canCreateOfferLink(role: UserRole | undefined): boolean {
  return role === 'owner' || role === 'sales' || role === 'measurer';
}

/** Отозвать ссылку и выдать новую: владелец и менеджер. */
export function canDisableOfferLink(role: UserRole | undefined): boolean {
  return role === 'owner' || role === 'sales';
}

/** Сдвинуть проект после согласия: владелец и менеджер. */
export function canMoveOfferProject(role: UserRole | undefined): boolean {
  return role === 'owner' || role === 'sales';
}

export function formatOfferWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}
