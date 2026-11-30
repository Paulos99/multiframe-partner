/**
 * Ссылка клиента на коммерческое предложение проекта.
 * Этапы, которые видит клиент, и куда кабинет предлагает сдвинуть проект после согласия.
 * В данных проекта нет отдельного статуса «Договор»: после «Предложение» сразу «Монтаж».
 */

export const CLIENT_OFFER_STAGES = [
  { id: 'measure', label: 'Замер' },
  { id: 'proposal', label: 'КП' },
  { id: 'contract', label: 'Договор' },
  { id: 'install', label: 'Монтаж' },
  { id: 'done', label: 'Готово' },
];

export const OFFER_COMMENT_MAX = 400;

const PROJECT_ORDER = ['new', 'measure', 'proposal', 'install', 'done'];

function cabinetStatus(status) {
  return PROJECT_ORDER.includes(status) ? status : 'new';
}

/**
 * Текущий шаг на странице клиента.
 * Согласие переводит показ на «Договор», пока кабинет сам не ушёл на монтаж или в готово.
 */
export function clientOfferStage(projectStatus, decision) {
  const status = cabinetStatus(projectStatus);
  if (status === 'done') return 'done';
  if (status === 'install') return 'install';
  if (decision === 'accepted') return 'contract';
  if (status === 'proposal') return 'proposal';
  return 'measure';
}

/**
 * Куда предложить перевести проект после согласия.
 * На один шаг вперёд по статусам кабинета. С монтажа и из «Готово» никуда не предлагаем.
 * @returns {'measure' | 'proposal' | 'install' | null}
 */
export function suggestNextStatus(projectStatus, decision) {
  if (decision !== 'accepted') return null;
  const status = cabinetStatus(projectStatus);
  const at = PROJECT_ORDER.indexOf(status);
  if (at < 0 || at >= PROJECT_ORDER.indexOf('install')) return null;
  return PROJECT_ORDER[at + 1];
}

/** Номер КП, как в документе: день и месяц плюс четыре знака идентификатора. */
export function offerNumber(projectId, date) {
  const tail = String(projectId || '').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase() || '0001';
  const day = `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}`;
  return `${day}-${tail}`;
}

const MONTHS = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
];

export function offerDateLabel(date) {
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}
