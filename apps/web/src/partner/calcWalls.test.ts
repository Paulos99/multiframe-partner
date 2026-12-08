// @ts-nocheck
import assert from 'node:assert/strict';
import test from 'node:test';
import { Room } from '../../public/calculator/src/core/room-model.js';
import { WallCalculator } from '../../public/calculator/src/calculators/wall-calculator.js';
import { PolygonPanelCalculator } from '../../public/calculator/src/calculators/polygon-ceiling-calculator.js';
import { buildBOM, renderResultsHtml } from '../../public/calculator/src/calculators/materials-bom.js';
import { ceilingQuoteLine, pdfPlainLines } from '../../public/calculator/src/export/pdf-export.js';
import { estimateFromCalc } from './cabinetCalc.ts';

const STORE_KEY = 'mf_partner_calc_params_v1';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
    setItem: (key, value) => {
      data[key] = String(value);
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

function withPartnerPrices(run) {
  const previous = globalThis.localStorage;
  globalThis.localStorage = memoryStorage({
    [STORE_KEY]: JSON.stringify({
      panelPrice: 2000,
      pricePerM2: 5000,
      installPerM2: 1000,
      dowelPrice: 10,
      company: 'Тест',
    }),
  });
  try {
    return run();
  } finally {
    if (previous) globalThis.localStorage = previous;
    else delete globalThis.localStorage;
  }
}

function room5x4() {
  return Room.createDefault();
}

test('5×4: стены и каркас входят в смету, цена партнёра на потолок и стены', () => {
  withPartnerPrices(() => {
    const room = room5x4();
    const wallResults = new WallCalculator(room).calculateAllWalls();
    const wallPanels = wallResults.reduce((sum, wall) => sum + wall.panels.length, 0);
    assert.ok(wallPanels > 0);

    const ceiling = new PolygonPanelCalculator(room.vertices).calculateBestScheme({ fast: true });
    const wc = new WallCalculator(room);
    const stats = wc.getCombinedStatistics(wallResults);
    const bom = buildBOM({
      room,
      ceilingResult: ceiling,
      wallResult: { wallResults, stats },
      options: {
        calcCeiling: true,
        calcWalls: true,
        ceilingMounting: 'ceiling_framed',
        wallMounting: 'wall_framed',
      },
    });

    assert.equal(bom.ceiling.area, 20);
    assert.ok(bom.walls.area > 0);
    assert.ok(bom.ceiling.frame?.totalProfileLengthM > 0);
    assert.ok(bom.walls.frame?.totalProfileLengthM > 0);
    assert.ok(bom.total.frame?.items?.length > 0);
    assert.equal(
      bom.total.panelsWithReserve,
      ceiling.stats.withReserve + stats.withReserve,
    );
    assert.equal(bom.ceiling.stats.totalCost, ceiling.stats.withReserve * 2000);
    assert.equal(bom.walls.stats.totalCost, stats.withReserve * 2000);
    assert.equal(bom.total.totalCost, bom.ceiling.stats.totalCost + bom.walls.stats.totalCost);

    const covered = Math.round((bom.ceiling.area + bom.walls.area) * 100) / 100;
    assert.equal(bom.total.coveredAreaM2, covered);
    assert.equal(bom.total.installCost, Math.round(covered * 1000));
    assert.equal(bom.total.dowelsCost, Math.round(bom.total.dowelsWithReserve * 10));
    assert.equal(
      bom.total.grandTotal,
      bom.total.totalCost + bom.total.installCost + bom.total.dowelsCost,
    );
    assert.ok(bom.total.grandTotal > bom.ceiling.stats.totalCost + Math.round(bom.ceiling.area * 1000));

    const html = renderResultsHtml(bom);
    assert.match(html, /Потолок/);
    assert.match(html, /Стены/);
    assert.match(html, /Смета/);
    assert.match(html, /Монтаж/);
    assert.match(html, /Итого/);

    const quote = ceilingQuoteLine(bom, false);
    assert.match(quote, /Потолок:/);
    assert.match(quote, /Стены/);
    assert.match(quote, /Монтаж:/);
    assert.match(quote, /Итого:/);
    const plain = pdfPlainLines({ bom, room, hidePrices: false }).join('\n');
    assert.match(plain, /Потолок/);
    assert.match(plain, /Стены/);
    assert.doesNotMatch(plain, /полигон|дБ|гаранти/i);
  });
});

test('без wallResult и без проёмов расчёт потолка открывается', () => {
  const room = Room.fromJSON({ wallHeight: 2.5, vertices: room5x4().vertices });
  assert.equal(room.openings.length, 0);
  const ceiling = new PolygonPanelCalculator(room.vertices).calculateBestScheme({ fast: true });
  const bom = buildBOM({ room, ceilingResult: ceiling });
  assert.equal(bom.walls, null);
  assert.equal(bom.ceiling.frame, null);
  assert.equal(bom.total.panelsWithReserve, ceiling.stats.withReserve);
  assert.doesNotThrow(() => renderResultsHtml(bom));
});

test('старое сообщение кабинета без полей стен не ломает сумму комнаты', () => {
  const estimate = estimateFromCalc(
    { type: 'mf-cabinet-calc', areaM2: 18, panels: 40, dowels: 92, panelsCost: 80000 },
    { installPricePerM2: 1000, dowelPriceRub: 10 },
  );
  assert.equal(estimate.panels, 40);
  assert.equal(estimate.installCost, 18000);
  assert.equal(estimate.dowelsCost, 920);
  assert.equal(estimate.totalCost, 80000 + 18000 + 920);
});
