// @ts-nocheck
import assert from 'node:assert/strict';
import test from 'node:test';
import { Room } from '../../public/calculator/src/core/room-model.js';
import { PolygonPanelCalculator } from '../../public/calculator/src/calculators/polygon-ceiling-calculator.js';
import { buildBOM, renderResultsHtml } from '../../public/calculator/src/calculators/materials-bom.js';
import { ceilingQuoteLine, pdfPlainLines, pdfReportHtml, stampQuoteText } from '../../public/calculator/src/export/pdf-export.js';

test('5×4 без стен: в смете только потолок, старый расчёт не падает', () => {
  const room = Room.fromJSON({
    vertices: Room.createDefault().vertices,
    edgeDimensions: { 0: 5, 1: 4, 2: 5, 3: 4 },
  });
  assert.equal(room.openings.length, 0);
  assert.equal(room.getTotalArea(), 20);

  const ceiling = new PolygonPanelCalculator(room.vertices).calculateBestScheme({ fast: true });
  const bom = buildBOM({
    room,
    ceilingResult: ceiling,
    options: { calcCeiling: true, calcWalls: false, ceilingMounting: 'ceiling_frameless' },
  });

  assert.equal(bom.walls, null);
  assert.equal(bom.ceiling.area, 20);
  assert.equal(bom.ceiling.frame, null);
  assert.equal(bom.total.frame, null);
  assert.equal(bom.total.panelsWithReserve, ceiling.stats.withReserve);
  assert.doesNotThrow(() => renderResultsHtml(bom));
  assert.doesNotThrow(() => renderResultsHtml({ ceiling: bom.ceiling, walls: null, total: { totalCost: bom.total.totalCost } }));

  const html = renderResultsHtml(bom);
  assert.match(html, /Потолок/);
  assert.doesNotMatch(html, /Стены|Каркас/);

  const plain = ceilingQuoteLine(bom, true);
  const priced = ceilingQuoteLine(bom, false);
  assert.match(plain, /пан/);
  assert.doesNotMatch(plain, /₽|руб/i);
  assert.match(priced, /₽/);

  const lines = pdfPlainLines({ bom, room, hidePrices: true });
  const joined = lines.join('\n');
  assert.match(joined, /Прямоугольная/);
  assert.match(joined, /Потолок/);
  assert.doesNotMatch(joined, /Бескаркасный|Полигон|Каждая поверхность|каркас|Стены|₽/i);

  const pages = pdfReportHtml({ bom, room, hidePrices: true });
  assert.match(pages, /Прямоугольная/);
  assert.match(pages, /Потолок/);
  assert.doesNotMatch(pages, /Бескаркасный|Полигон|Каждая поверхность|каркас|Стены|₽/i);
  const pricedHtml = pdfReportHtml({ bom, room, hidePrices: false });
  assert.match(pricedHtml, /₽/);
  assert.doesNotMatch(pricedHtml, /Бескаркасный|Полигон|Каждая поверхность/);
});

test('текстовый слой PDF хранит форму комнаты и не хранит каркас', async () => {
  const room = Room.createDefault();
  const ceiling = new PolygonPanelCalculator(room.vertices).calculateBestScheme({ fast: true });
  const bom = buildBOM({
    room,
    ceilingResult: ceiling,
    options: { calcCeiling: true, calcWalls: false, ceilingMounting: 'ceiling_frameless' },
  });
  const lines = pdfPlainLines({ bom, room, hidePrices: false });
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  await stampQuoteText(doc, lines);
  const data = new Uint8Array(doc.output('arraybuffer'));
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const pdf = await getDocument({ data, isEvalSupported: false }).promise;
  const page = await pdf.getPage(1);
  const extracted = (await page.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join('');
  assert.match(extracted, /Прямоугольная/);
  assert.match(extracted, /руб\./);
  assert.doesNotMatch(extracted, /Бескаркасный|Полигон|Каждая поверхность|каркас/i);
  const plain = pdfPlainLines({ bom, room, hidePrices: true }).join('\n');
  assert.doesNotMatch(plain, /₽/);
});
