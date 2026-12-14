import { describe, expect, it } from 'vitest';
import { CHECK_ROLE_LABELS, checkRoleOptions, checkSwitchVisible } from './checkRoleSwitch';
// Те же строки ищет scripts/cabinet-switch-bundle.mjs в боевой сборке.
const CABINET_SWITCH_MARKERS = ['mf-cabinet-switch-marker', 'Партнёр (владелец компании)', 'Менеджер партнёра', 'Монтажник/бригада', 'Демо-кабинеты'];

const roles = ['owner', 'sales', 'measurer', 'crew', 'stp_manager', 'admin'];

describe('переключатель роли «Проверка СТП»', () => {
  it('виден только при checkAccount: true от сервера', () => {
    expect(checkSwitchVisible({ checkAccount: true, checkRoles: roles })).toBe(true);
    expect(checkSwitchVisible({ checkRoles: roles })).toBe(false);
    expect(checkSwitchVisible({ checkAccount: false, checkRoles: roles })).toBe(false);
    expect(checkSwitchVisible({ checkAccount: true })).toBe(false);
    expect(checkSwitchVisible(null)).toBe(false);
  });

  it('все шесть ролей с подписями', () => {
    expect(checkRoleOptions({ checkRoles: roles }).map((o) => o.label)).toEqual([
      'Партнёр',
      'Менеджер компании',
      'Замерщик',
      'Бригада',
      'Менеджер StP',
      'Админ StP',
    ]);
  });

  it('не содержит строк-маркеров демо-переключателя стенда', () => {
    const text = Object.values(CHECK_ROLE_LABELS).join('\n');
    for (const marker of CABINET_SWITCH_MARKERS) expect(text.includes(marker)).toBe(false);
  });
});
