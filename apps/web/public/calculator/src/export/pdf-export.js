import { escapeHtml } from '../core/html-escape.js';
import { OPENING_TYPES } from '../core/constants.js';
import { buildWallSurfaceStats } from '../calculators/materials-bom.js';
import { getBounds } from '../core/polygon-geometry.js';

const BRAND = '#01644f';
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
/** Полезная высота тела страницы (A4 − шапка − футер − паддинги) */
const BODY_USABLE_MM = 210;

function formatRub(value) {
  return `${Number(value).toLocaleString('ru-RU')} ₽`;
}

function formatDate() {
  const date = new Date();
  return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getFullYear()).slice(-2)}`;
}

function pageShell({ title, subtitle, bodyHtml, pageLabel }) {
  return `
    <div class="pdf-page" style="
      width:${PAGE_WIDTH_MM}mm;
      height:${PAGE_HEIGHT_MM}mm;
      box-sizing:border-box;
      background:#fff;
      font-family:Segoe UI,Arial,sans-serif;
      color:#333;
      display:flex;
      flex-direction:column;
      overflow:hidden;
    ">
      <div style="background:${BRAND};color:#fff;padding:10px 14px;flex-shrink:0">
        <div style="font-size:18px;font-weight:bold;line-height:1.2">StP MultiFRAME</div>
        <div style="font-size:11px;margin-top:3px;opacity:0.9">${title}</div>
        ${subtitle ? `<div style="font-size:10px;margin-top:1px;opacity:0.75">${subtitle}</div>` : ''}
      </div>
      <div style="padding:10px 14px 8px;flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden;box-sizing:border-box">
        ${bodyHtml}
      </div>
      <div style="padding:4px 14px 8px;font-size:9px;color:#8899a4;text-align:right;flex-shrink:0;border-top:1px solid #eef1f3">${pageLabel}</div>
    </div>`;
}

function statsBlock(rows, { compact = false, columns = 1 } = {}) {
  const filtered = rows.filter(Boolean);
  const pad = compact ? '2px 0' : '4px 0';
  const font = compact ? '10px' : '11px';
  const items = filtered
    .map(
      (row) => `
      <div style="display:flex;justify-content:space-between;gap:8px;padding:${pad};border-bottom:1px solid #eef1f3;font-size:${font};line-height:1.25;break-inside:avoid">
        <span style="color:#5f6b73;min-width:0">${escapeHtml(row.label)}</span>
        <strong style="text-align:right;white-space:nowrap;flex-shrink:0">${row.value}</strong>
      </div>`
    )
    .join('');

  if (columns === 2 && filtered.length > 8) {
    const mid = Math.ceil(filtered.length / 2);
    const left = filtered.slice(0, mid);
    const right = filtered.slice(mid);
    const col = (list) =>
      list
        .map(
          (row) => `
        <div style="display:flex;justify-content:space-between;gap:6px;padding:${pad};border-bottom:1px solid #eef1f3;font-size:${font};line-height:1.25">
          <span style="color:#5f6b73;min-width:0">${escapeHtml(row.label)}</span>
          <strong style="text-align:right;white-space:nowrap;flex-shrink:0">${row.value}</strong>
        </div>`
        )
        .join('');
    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 14px;margin-bottom:8px;flex-shrink:0">${col(left)}${col(right)}</div>`;
  }

  return `<div style="margin-bottom:8px;flex-shrink:0">${items}</div>`;
}

function schemeBlock(image, alt, maxHeightMm) {
  return `
    <div style="
      flex:1 1 auto;
      min-height:0;
      max-height:${maxHeightMm}mm;
      overflow:hidden;
      margin-top:6px;
      display:flex;
      flex-direction:column;
    ">
      <div style="font-size:11px;font-weight:600;color:${BRAND};margin:0 0 4px;flex-shrink:0">Схема укладки</div>
      <div style="
        flex:1;
        min-height:0;
        overflow:hidden;
        display:flex;
        align-items:center;
        justify-content:center;
        border:1px solid #e1e5e8;
        border-radius:6px;
        background:#fff;
        padding:3px;
        box-sizing:border-box;
      ">
        <img src="${image}" alt="${alt}" style="max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;display:block"/>
      </div>
    </div>`;
}

/** Высота схемы под оставшееся место на странице */
function schemeMaxHeightMm(rowCount, extraMm = 0) {
  const titleMm = 12;
  const rowMm = 5.6;
  const statsMm = Math.min(rowCount, 18) * rowMm + 6;
  const remaining = BODY_USABLE_MM - titleMm - statsMm - extraMm;
  return Math.round(Math.max(68, Math.min(132, remaining)));
}

function reportCoverageArea(bom) {
  return (bom.ceiling?.area ?? 0) + (bom.walls?.area ?? 0);
}

function buildSchemeSummaryBody({ bom, room, dateStr, planImage, hidePrices = false }) {
  const bounds = getBounds(room.vertices ?? []);
  const sizeLabel = `${(bounds.maxX - bounds.minX).toFixed(1)}×${(bounds.maxY - bounds.minY).toFixed(1)} м (${room.vertices?.length ?? 0} сторон)`;

  let surfacesList = '';
  if (bom.ceiling) surfacesList += `<li>Потолок — ${bom.ceiling.stats.withReserve} пан.</li>`;
  if (bom.walls?.wallResults) {
    bom.walls.wallResults.forEach((wr) => {
      const ws = buildWallSurfaceStats(wr, bom.wallMounting, room.wallHeight);
      surfacesList += `<li>${escapeHtml(wr.wall.label)} — ${Number(ws.withReserve) || 0} пан.</li>`;
    });
  }

  const planBlock = planImage
    ? `<div style="flex:0 0 72mm;text-align:center">
        <div style="font-size:11px;font-weight:600;color:${BRAND};margin-bottom:4px">План помещения</div>
        <img src="${planImage}" alt="План помещения" style="max-width:100%;max-height:58mm;object-fit:contain;border:1px solid #e1e5e8;border-radius:6px;background:#fff;padding:3px;box-sizing:border-box"/>
      </div>`
    : '';

  const paramsBlock = statsBlock(
    [
      { label: 'Форма помещения', value: `${roomShapeLabel(room)}, ${sizeLabel}` },
      { label: 'Площадь потолка', value: `${room.getTotalArea().toFixed(2)} м²` },
      { label: 'Размер панели', value: '0,75×0,55 м' },
    ],
    { compact: true }
  );

  const totalsRows = totalsRowsList(bom, hidePrices);

  return `
    <div style="flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden">
      <h1 style="text-align:center;font-size:15px;margin:0 0 4px;color:${BRAND};flex-shrink:0">${hidePrices ? 'СПЕЦИФИКАЦИЯ ДЛЯ МОНТАЖА' : 'СВОДНЫЙ РАСЧЁТ'}</h1>
      <p style="font-size:10px;color:#5f6b73;margin:0 0 8px;text-align:center;flex-shrink:0">Дата: ${dateStr}</p>
      <div style="display:flex;gap:12px;align-items:flex-start;margin-bottom:8px;flex-shrink:0">
        <div style="flex:1;min-width:0">${paramsBlock}</div>
        ${planBlock}
      </div>
      <h2 style="font-size:12px;color:${BRAND};margin:0 0 4px;flex-shrink:0">${hidePrices ? 'Количество к закупке' : 'Итого по проекту'}</h2>
      ${statsBlock(totalsRows, { compact: true, columns: 2 })}
      <h2 style="font-size:12px;color:${BRAND};margin:4px 0 2px;flex-shrink:0">Состав отчёта</h2>
      <ul style="font-size:10px;line-height:1.45;margin:0;padding-left:16px;color:#333;flex-shrink:0">${surfacesList}</ul>
    </div>`;
}

function buildAreaSummaryBody({ bom, dateStr, hidePrices = false }) {
  const ceilingArea = bom.ceiling?.area ?? 0;
  const wallsArea = bom.walls?.area ?? 0;
  const wallCount = bom.walls?.wallResults?.length ?? 0;

  let surfacesList = '';
  if (bom.ceiling) {
    surfacesList += `<li>Потолок — ${ceilingArea.toFixed(2)} м² · ${bom.ceiling.stats.withReserve} пан.</li>`;
  }
  if (bom.walls?.wallResults) {
    bom.walls.wallResults.forEach((wr, i) => {
      const label = wr.wall?.label || `Стена ${i + 1}`;
      const area = wr.netArea ?? 0;
      const withReserve = buildWallSurfaceStats(
        wr,
        bom.wallMounting || 'wall_frameless',
        2.7
      ).withReserve;
      surfacesList += `<li>${label} — ${area.toFixed(2)} м² · ${withReserve} пан.</li>`;
    });
  }

  return `
    <h1 style="text-align:center;font-size:15px;margin:0 0 6px;color:${BRAND}">${hidePrices ? 'СПЕЦИФИКАЦИЯ ПО ПЛОЩАДИ' : 'ПРИБЛИЗИТЕЛЬНЫЙ РАСЧЁТ ПО ПЛОЩАДИ'}</h1>
    <p style="font-size:10px;color:#5f6b73;margin:0 0 8px;text-align:center">Дата: ${dateStr}</p>
    ${statsBlock(
      [
        bom.ceiling ? { label: 'Площадь потолка', value: `${ceilingArea.toFixed(2)} м²` } : null,
        wallsArea > 0 ? { label: 'Площадь стен', value: `${wallsArea.toFixed(2)} м²` } : null,
        wallCount > 0 ? { label: 'Стен в расчёте', value: `${wallCount} шт.` } : null,
        { label: 'Размер панели', value: '0,75×0,55 м' },
        { label: 'Тип расчёта', value: 'Оценка по площади (без схемы)' },
      ],
      { compact: true }
    )}
    <h2 style="font-size:12px;color:${BRAND};margin:0 0 4px">${hidePrices ? 'Количество к закупке' : 'Итого по проекту'}</h2>
    ${statsBlock(totalsRowsList(bom, hidePrices), { compact: true, columns: 2 })}
    <h2 style="font-size:12px;color:${BRAND};margin:8px 0 4px">Состав отчёта</h2>
    <ul style="font-size:10px;line-height:1.45;margin:0;padding-left:16px;color:#333">${surfacesList || '<li>Нет поверхностей</li>'}</ul>`;
}

function totalsRowsList(bom, hidePrices = false) {
  return [
    bom.ceiling
      ? {
          label: 'Потолок',
          value: hidePrices
            ? `${bom.ceiling.stats.withReserve} пан.`
            : `${bom.ceiling.stats.withReserve} пан. · ${formatRub(bom.ceiling.stats.totalCost)}`,
        }
      : null,
    bom.walls
      ? {
          label: `Стены (${bom.walls.mountingLabel})`,
          value: hidePrices
            ? `${bom.walls.stats.withReserve} пан.`
            : `${bom.walls.stats.withReserve} пан. · ${formatRub(bom.walls.stats.totalCost)}`,
        }
      : null,
    bom.total
      ? {
          label: 'Всего панелей к закупке',
          value: `${bom.total.panelsWithReserve} шт.`,
        }
      : null,
    bom.total
      ? {
          label: 'Дюбели (с запасом 15%)',
          value: `${bom.total.dowelsWithReserve} шт.`,
        }
      : null,
    ...frameStatsRows(bom.total?.frame),
    !hidePrices && bom.total
      ? {
          label: 'Общая стоимость панелей',
          value: formatRub(bom.total.totalCost),
        }
      : null,
    !hidePrices && bom.total?.installCost != null
      ? { label: 'Монтаж', value: formatRub(bom.total.installCost) }
      : null,
    !hidePrices && bom.total?.dowelsCost != null
      ? { label: 'Крепёж', value: formatRub(bom.total.dowelsCost) }
      : null,
    !hidePrices && (bom.total?.installCost != null || bom.total?.dowelsCost != null)
      ? { label: 'Итого', value: formatRub(bom.total.grandTotal ?? bom.total.totalCost) }
      : null,
  ];
}

/** Прямоугольник, если площадь совпадает с описанным прямоугольником. Иначе — произвольная форма. */
export function roomShapeLabel(room) {
  const vertices = room?.vertices ?? [];
  if (!vertices.length) return 'Произвольная';
  const bounds = getBounds(vertices);
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  const box = width * height;
  const area = typeof room.getTotalArea === 'function' ? Number(room.getTotalArea()) : 0;
  if (vertices.length === 4 && box > 0 && area > 0 && Math.abs(area - box) / box <= 0.04) {
    return 'Прямоугольная';
  }
  return 'Произвольная';
}

/** Текст сметы для слоя PDF. Стены попадают в строки, только если они есть в расчёте. Слова «полигон» нет. */
export function pdfPlainLines({ bom, room, hidePrices = false, areaEstimate = false }) {
  const lines = [];
  if (!areaEstimate && room) lines.push(`Форма помещения: ${roomShapeLabel(room)}`);
  if (bom?.ceiling) {
    lines.push('Потолок');
    const area = Number(bom.ceiling.area ?? 0);
    if (area > 0) lines.push(`Площадь: ${area.toFixed(2)} м²`);
    if (bom.ceiling.schemeName) lines.push(`Схема укладки: ${bom.ceiling.schemeName}`);
  }
  for (const row of totalsRowsList(bom, hidePrices).filter(Boolean)) {
    lines.push(`${row.label}: ${row.value}`);
  }
  return lines;
}

let fontCache = null;

async function liberationBase64() {
  if (fontCache) return fontCache;
  const url = new URL('../../fonts/LiberationSans-Regular.ttf', import.meta.url);
  let bytes;
  if (url.protocol === 'file:') {
    const { readFile } = await import('node:fs/promises');
    bytes = await readFile(url);
  } else {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Шрифт сметы не открылся');
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  fontCache = btoa(binary);
  return fontCache;
}

/** Кладёт строки в PDF как настоящий текст, чтобы их можно было найти в файле. */
export async function stampQuoteText(doc, lines) {
  const usable = (lines || []).map((line) => String(line || '').trim()).filter(Boolean);
  if (!usable.length) return;
  if (!doc.__mfFont) {
    const b64 = await liberationBase64();
    doc.addFileToVFS('LiberationSans-Regular.ttf', b64);
    doc.addFont('LiberationSans-Regular.ttf', 'Liberation', 'normal');
    doc.__mfFont = true;
  }
  doc.setFont('Liberation', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(21, 32, 24);
  usable.forEach((line, index) => {
    const y = 18 + index * 5;
    // Знак рубля в этом шрифте jsPDF не вкладывает в файл, слово «руб.» остаётся в тексте.
    if (y < 280) doc.text(line.replaceAll('₽', 'руб.'), 14, y);
  });
}

/** Строки сметы для проверки: без цен у монтажника нет знака рубля. */
export function ceilingQuoteLine(bom, hidePrices = false) {
  return totalsRowsList(bom, hidePrices)
    .filter(Boolean)
    .map((row) => `${row.label}: ${row.value}`)
    .join('\n');
}

function frameStatsRows(frame) {
  if (!frame?.items?.length) return [];
  return frame.items.map((item) => ({
    label: item.label,
    value: `${item.qty} ${item.unit}`,
  }));
}

function buildCeilingBody({ bom, ceilingImage, hidePrices = false }) {
  const s = bom.ceiling.stats;
  const frame = bom.ceiling.frame;
  const rows = [
    { label: 'Схема укладки', value: bom.ceiling.schemeName },
    { label: 'Площадь', value: `${bom.ceiling.area.toFixed(2)} м²` },
    { label: 'Панелей', value: `${s.total} шт. (${s.fullPanels} целых + ${s.cutPanels} подрез.)` },
    { label: 'К закупке', value: `${s.withReserve} шт.` },
    { label: 'Дюбели (с запасом 15%)', value: `${s.dowels.withReserve} шт.` },
    ...frameStatsRows(frame),
    hidePrices ? null : { label: 'Стоимость панелей', value: formatRub(s.totalCost) },
  ];
  const maxH = schemeMaxHeightMm(rows.filter(Boolean).length);

  return `
    <div style="flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden">
      <h1 style="font-size:14px;margin:0 0 6px;color:${BRAND};flex-shrink:0">Потолок</h1>
      ${statsBlock(rows, { compact: true, columns: 2 })}
      ${
        ceilingImage
          ? schemeBlock(ceilingImage, 'Схема потолка', maxH)
          : `<div style="margin-top:8px;padding:10px;border:1px dashed #c5d0d6;border-radius:6px;background:#f7faf9;color:#5f6b73;font-size:11px;line-height:1.4;flex-shrink:0">
              Схема укладки не строится — расчёт выполнен по площади.
            </div>`
      }
    </div>`;
}

function formatOpeningLine(o) {
  const type = o.type === OPENING_TYPES.DOOR ? 'Дверь' : 'Окно';
  let detail = `${type} ${o.width}×${o.height} м, отступ ${o.offset.toFixed(2)} м`;
  if (o.type === OPENING_TYPES.WINDOW) {
    detail += `, подоконник ${o.sillHeight.toFixed(2)} м`;
  }
  return detail;
}

function buildWallBody({ wr, stats, image, mountingLabel, areaEstimate = false, hidePrices = false }) {
  const wallHeight =
    wr.grossArea && wr.wall?.length ? wr.grossArea / wr.wall.length : null;
  const openingsLines =
    wr.openings?.length > 0
      ? wr.openings.map((o) => formatOpeningLine(o)).join(' · ')
      : 'нет';

  const sizeRow = areaEstimate
    ? { label: 'Площадь (оценка)', value: `${(wr.netArea ?? stats.netArea).toFixed(2)} м²` }
    : { label: 'Размер стены', value: `${wr.wall.length.toFixed(2)} × ${wallHeight.toFixed(2)} м` };

  const rows = [
    { label: 'Монтаж', value: mountingLabel },
    sizeRow,
    !areaEstimate ? { label: 'Площадь брутто', value: `${wr.grossArea.toFixed(2)} м²` } : null,
    { label: 'Площадь чистая', value: `${stats.netArea.toFixed(2)} м²` },
    !areaEstimate ? { label: 'Проёмов', value: `${stats.openingsCount} шт.` } : null,
    {
      label: 'Панелей',
      value: `${stats.total} шт. (${stats.fullPanels} целых + ${stats.cutPanels} подрез.)`,
    },
    { label: 'К закупке', value: `${stats.withReserve} шт.` },
    { label: 'Дюбели (с запасом 15%)', value: `${stats.dowels.withReserve} шт.` },
    ...frameStatsRows(stats.frame),
    hidePrices ? null : { label: 'Стоимость панелей', value: formatRub(stats.totalCost) },
  ];

  const openingsBlock = areaEstimate
    ? ''
    : `<div style="font-size:10px;line-height:1.35;margin:0 0 2px;color:#333;flex-shrink:0">
        <span style="color:${BRAND};font-weight:600">Проёмы:</span> ${openingsLines}
      </div>`;

  const extrasMm = areaEstimate ? 0 : 10;
  const maxH = schemeMaxHeightMm(rows.filter(Boolean).length, extrasMm);

  return `
    <div style="flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden">
      <h1 style="font-size:14px;margin:0 0 6px;color:${BRAND};flex-shrink:0">${escapeHtml(wr.wall.label)}</h1>
      ${statsBlock(rows, { compact: true, columns: 2 })}
      ${openingsBlock}
      ${
        image
          ? schemeBlock(image, wr.wall.label, maxH)
          : areaEstimate
            ? `<div style="margin-top:8px;padding:10px;border:1px dashed #c5d0d6;border-radius:6px;background:#f7faf9;color:#5f6b73;font-size:11px;line-height:1.4;flex-shrink:0">
                Схема укладки не строится — стена задана площадью.
              </div>`
            : ''
      }
    </div>`;
}

async function renderPageToPdf(doc, html, { isFirstPage, pageW, pageH, lines = [] }) {
  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;';
  container.innerHTML = html;
  document.body.appendChild(container);

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const [{ default: html2canvas }] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/+esm'),
  ]);

  const pageEl = container.querySelector('.pdf-page') ?? container;
  // Жёстко фиксируем размер страницы перед снимком — без «раздувания» контентом
  const cssW = Math.round((PAGE_WIDTH_MM / 25.4) * 96);
  const cssH = Math.round((PAGE_HEIGHT_MM / 25.4) * 96);
  pageEl.style.width = `${cssW}px`;
  pageEl.style.height = `${cssH}px`;
  pageEl.style.overflow = 'hidden';

  await new Promise((r) => requestAnimationFrame(r));

  const canvas = await html2canvas(pageEl, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
    width: cssW,
    height: cssH,
    windowWidth: cssW,
    windowHeight: cssH,
  });

  document.body.removeChild(container);

  if (!isFirstPage) doc.addPage();

  // Сначала текст, затем картинка страницы закрывает его. Слова остаются в файле.
  try {
    await stampQuoteText(doc, lines);
  } catch {
    /* снимок страницы всё равно сохранится */
  }

  const imgData = canvas.toDataURL('image/jpeg', 0.92);
  doc.addImage(imgData, 'JPEG', 0, 0, pageW, pageH);
}

function pdfFileName({ hidePrices, fileLabel, fileDate }) {
  const who = String(fileLabel || 'Расчёт')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Расчёт';
  const kind = hidePrices ? 'схема монтажа' : 'смета и схема монтажа';
  const day = /^\d{4}-\d{2}-\d{2}/.test(String(fileDate || ''))
    ? String(fileDate).slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  return `${who} — ${kind} — ${day}.pdf`;
}

/** HTML страниц сметы: для проверки, что в картинке нет каркаса и «полигона». */
export function pdfReportHtml({ bom, room, hidePrices = false, areaEstimate = false }) {
  const dateStr = '01.01.26';
  return [
    areaEstimate
      ? buildAreaSummaryBody({ bom, dateStr, hidePrices })
      : buildSchemeSummaryBody({ bom, room, dateStr, planImage: null, hidePrices }),
    bom?.ceiling ? buildCeilingBody({ bom, ceilingImage: null, hidePrices }) : '',
  ].join('\n');
}

export async function exportCalculationPDF({
  bom,
  room,
  ceilingImage,
  wallSurfaces = [],
  planImage = null,
  areaEstimate = false,
  hidePrices = false,
  download = true,
  fileLabel = '',
  fileDate = '',
}) {
  const [{ jsPDF }] = await Promise.all([
    import('https://cdn.jsdelivr.net/npm/jspdf@2.5.1/+esm'),
  ]);

  const dateStr = formatDate();
  const pages = [];

  const includeCeilingPage = Boolean(bom.ceiling);
  const totalPages = 1 + (includeCeilingPage ? 1 : 0) + wallSurfaces.length;

  let pageNum = 1;

  pages.push(
    pageShell({
      title: `${hidePrices ? 'Схема монтажа' : 'Смета и схема монтажа'} | ${dateStr}`,
      subtitle: hidePrices
        ? 'Без цен · для закупки и монтажа'
        : areaEstimate
          ? 'Оценка по площади'
          : 'Сводная страница',
      bodyHtml: areaEstimate
        ? buildAreaSummaryBody({ bom, dateStr, hidePrices })
        : buildSchemeSummaryBody({ bom, room, dateStr, planImage, hidePrices }),
      pageLabel: `Страница ${pageNum} из ${totalPages}`,
    })
  );
  pageNum += 1;

  if (includeCeilingPage) {
    pages.push(
      pageShell({
        title: `${hidePrices ? 'Схема монтажа' : 'Смета и схема монтажа'} | ${dateStr}`,
        subtitle: 'Потолок',
        bodyHtml: buildCeilingBody({
          bom,
          ceilingImage: areaEstimate ? null : ceilingImage,
          hidePrices,
        }),
        pageLabel: `Страница ${pageNum} из ${totalPages}`,
      })
    );
    pageNum += 1;
  }

  for (const { wallResult, image } of wallSurfaces) {
    const stats = buildWallSurfaceStats(wallResult, bom.wallMounting, room.wallHeight);
    pages.push(
      pageShell({
        title: `${hidePrices ? 'Схема монтажа' : 'Смета и схема монтажа'} | ${dateStr}`,
        subtitle: 'Развёртка стены',
        bodyHtml: buildWallBody({
          wr: wallResult,
          stats,
          image: areaEstimate ? null : image,
          mountingLabel: bom.walls?.mountingLabel ?? stats.mountingLabel,
          areaEstimate,
          hidePrices,
        }),
        pageLabel: `Страница ${pageNum} из ${totalPages}`,
      })
    );
    pageNum += 1;
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const lines = pdfPlainLines({ bom, room, hidePrices, areaEstimate });

  for (let i = 0; i < pages.length; i += 1) {
    await renderPageToPdf(doc, pages[i], { isFirstPage: i === 0, pageW, pageH, lines });
  }

  const filename = pdfFileName({ hidePrices, fileLabel, fileDate });
  const blob = doc.output('blob');
  if (download) doc.save(filename);
  return { blob, filename };
}
