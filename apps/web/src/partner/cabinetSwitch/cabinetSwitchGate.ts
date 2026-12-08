import { isDemoModeEnabled } from '../demoMode';

/**
 * Переключатель кабинетов попадает в сборку только при явном VITE_CABINET_SWITCH=true
 * (стенд GitHub Pages). Любое другое значение, в том числе пустое, — выключено.
 * Боевая сборка эту переменную не задаёт, а VITE_DISABLE_DEMO дополнительно гасит показ.
 */
export function cabinetSwitchBuildEnabled(): boolean {
  return import.meta.env.VITE_CABINET_SWITCH === 'true';
}

/** Кнопка и локальный вход: флаг сборки и включённый демо-режим. */
export function cabinetSwitchVisible(): boolean {
  return cabinetSwitchBuildEnabled() && isDemoModeEnabled();
}
