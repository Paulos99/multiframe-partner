import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CABINET_SWITCH_ROLES, CabinetSwitcher } from './CabinetSwitcher';
import { cabinetSwitchBuildEnabled, cabinetSwitchVisible } from './cabinetSwitchGate';

function markup() {
  return renderToStaticMarkup(createElement(CabinetSwitcher));
}

describe('переключатель кабинетов', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('по умолчанию выключен', () => {
    expect(cabinetSwitchBuildEnabled()).toBe(false);
    expect(cabinetSwitchVisible()).toBe(false);
    expect(markup()).toBe('');
  });

  it.each(['', '1', 'TRUE', 'yes'])('флаг %j не включает сборку', (value) => {
    vi.stubEnv('VITE_CABINET_SWITCH', value);
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    expect(cabinetSwitchBuildEnabled()).toBe(false);
    expect(cabinetSwitchVisible()).toBe(false);
    expect(markup()).toBe('');
  });

  it('VITE_DISABLE_DEMO гасит кнопку даже при флаге стенда', () => {
    vi.stubEnv('VITE_CABINET_SWITCH', 'true');
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    vi.stubEnv('VITE_DISABLE_DEMO', '1');
    expect(cabinetSwitchBuildEnabled()).toBe(true);
    expect(cabinetSwitchVisible()).toBe(false);
    expect(markup()).toBe('');
  });

  it('флаг стенда и демо открывают панель', () => {
    vi.stubEnv('VITE_CABINET_SWITCH', 'true');
    vi.stubEnv('VITE_DEMO_MODE', 'true');
    expect(cabinetSwitchVisible()).toBe(true);
    expect(() => markup()).toThrow(/usePartner outside Provider/);
  });

  it('в меню все роли кабинета и ни одной лишней', () => {
    expect(CABINET_SWITCH_ROLES.map((item) => item.role)).toEqual([
      'owner',
      'sales',
      'measurer',
      'crew',
      'stp_manager',
      'admin',
    ]);
  });
});
