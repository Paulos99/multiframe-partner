import { lazy, Suspense } from 'react';

const enabled = import.meta.env.VITE_CABINET_SWITCH === 'true';

const Live = enabled
  ? lazy(() => import('./CabinetSwitcher').then((mod) => ({ default: mod.CabinetSwitcher })))
  : null;

/** Точка подключения. Без флага сборки компонент и его строки в бандл не попадают. */
export function CabinetSwitchHost() {
  if (!Live) return null;
  return (
    <Suspense fallback={null}>
      <Live />
    </Suspense>
  );
}
