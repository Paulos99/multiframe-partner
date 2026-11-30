import { describe, expect, it } from 'vitest';
import {
  calculatorCacheKey,
  calculatorDocumentPath,
  isCabinetPageNavigate,
  isCalculatorAsset,
  isCalculatorPath,
} from './offlineShell';

describe('кэш калькулятора для работы без сети', () => {
  it('страница калькулятора отделена от страниц кабинета', () => {
    expect(isCalculatorPath('/calculator/index.html')).toBe(true);
    expect(isCalculatorPath('/cabinet/calculator/index.html')).toBe(true);
    expect(isCabinetPageNavigate('/cabinet/calculator/index.html')).toBe(false);
    expect(isCabinetPageNavigate('/cabinet/')).toBe(true);
    expect(isCabinetPageNavigate('/cabinet/media/onboarding.mp4')).toBe(false);
  });

  it('скрипты и стили калькулятора кэшируются, видео — нет', () => {
    expect(isCalculatorAsset('/cabinet/calculator/src/ui/app.js')).toBe(true);
    expect(isCalculatorAsset('/cabinet/calculator/styles.css')).toBe(true);
    expect(isCalculatorAsset('/cabinet/videos/role.mp4')).toBe(false);
  });

  it('ключ кэша не зависит от параметров адреса', () => {
    expect(calculatorDocumentPath('/cabinet/')).toBe('/cabinet/calculator/index.html');
    expect(calculatorDocumentPath('/')).toBe('/calculator/index.html');
    const withQuery = new URL('https://stand.example/cabinet/calculator/index.html?objectId=room&area=18');
    expect(calculatorCacheKey(withQuery)).toBe('https://stand.example/cabinet/calculator/index.html');
  });
});
