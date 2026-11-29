import type { PageBreakMode } from '../types';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const MM_TO_PX = 96 / 25.4; // ~3.7795 px per mm at 96 DPI
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;

export interface LayoutParams {
  t: number;
  qGap: number;         // px
  subGap: number;       // px
  marginMm: number;     // mm
  marginPx: number;     // px
  mcqCols: 1 | 2;
  imgMaxH: number;      // px (null/0 means no extra cap at t <= 0.50)
  fontScale: number;    // multiplier relative to base body font (1.0 down to min 10pt floor)
  fontPt: number;       // effective pt for telemetry
  lineHeight: number;   // unitless
  stageName: string;
  activeStage: number;  // -1 expansion, 0 default, 1..4 stages
}

/**
 * 4-Stage Parametric Layout Controller
 * Maps scalar t in [-0.25, 1.0] monotonically to layout parameters:
 *  - t < 0          : Gentle expansion (gaps & margins)
 *  - 0 < t <= 0.30  : Stage 1 — Tighten vertical gaps
 *  - 0.30 < t <= 0.50 : Stage 2 — Reflow eligible MCQs into 2x2 grid
 *  - 0.50 < t <= 0.75 : Stage 3 — Narrow margins & cap diagram/image height
 *  - 0.75 < t <= 1.00 : Stage 4 — Scale typography down to 10pt floor & 1.25 line-height
 */
export function computeLayoutParams(rawT: number, baseBodyPx = 14): LayoutParams {
  const t = Math.max(-0.25, Math.min(1.0, Number.isFinite(rawT) ? rawT : 0));
  const basePt = baseBodyPx * 0.75; // 1px = 0.75pt at 96 DPI
  const minPt = Math.min(10, basePt);

  let qGap = 14;
  let subGap = 8;
  let marginMm = 18;
  let mcqCols: 1 | 2 = 1;
  let imgMaxH = 260;
  let fontPt = basePt;
  let lineHeight = 1.45;
  let stageName = 'Default (t = 0)';
  let activeStage = 0;

  if (t < 0) {
    const u = (0 - t) / 0.25;
    qGap = 14 + u * 12;          // 14px -> 26px
    subGap = 8 + u * 4;          // 8px -> 12px
    marginMm = 18 + u * 4;       // 18mm -> 22mm
    stageName = 'Gentle Expansion';
    activeStage = -1;
  } else if (t <= 0.30) {
    const u = t / 0.30;
    qGap = 14 - u * 7;           // 14px -> 7px
    subGap = 8 - u * 4;          // 8px -> 4px
    stageName = t === 0 ? 'Default (t = 0)' : 'Stage 1: Gap Tighten';
    activeStage = t === 0 ? 0 : 1;
  } else if (t <= 0.50) {
    const u = (t - 0.30) / 0.20;
    qGap = 7;
    subGap = 4 - u * 1;          // 4px -> 3px
    mcqCols = 2;
    stageName = 'Stage 2: 2×2 MCQ Grid';
    activeStage = 2;
  } else if (t <= 0.75) {
    const u = (t - 0.50) / 0.25;
    qGap = 7;
    subGap = 3;
    mcqCols = 2;
    marginMm = 18 - u * 7;       // 18mm -> 11mm
    imgMaxH = 170 - u * 55;      // 170px -> 115px
    stageName = 'Stage 3: Margin & Diagrams';
    activeStage = 3;
  } else {
    const u = (t - 0.75) / 0.25;
    qGap = 7;
    subGap = 3;
    mcqCols = 2;
    marginMm = 11;
    imgMaxH = 115;
    fontPt = basePt - u * Math.max(0, basePt - minPt);
    lineHeight = 1.45 - u * 0.20; // 1.45 -> 1.25
    stageName = 'Stage 4: Typography Scale';
    activeStage = 4;
  }

  const marginPx = marginMm * MM_TO_PX;
  const fontScale = basePt > 0 ? fontPt / basePt : 1;

  return {
    t,
    qGap,
    subGap,
    marginMm,
    marginPx,
    mcqCols,
    imgMaxH,
    fontScale,
    fontPt,
    lineHeight,
    stageName,
    activeStage,
  };
}

export interface PageMetrics {
  totalPages: number;
  pageHeightPx: number;
  contentHeightPx: number;
  lastPageDeadSpacePx: number;
  lastPageDeadSpaceMm: number;
  lastPageFillRatio: number;
}

/**
 * Measures the rendered `#printable-paper` element to compute exact A4 page count
 * and bottom dead-space based on the current page-break mode and paper dimensions.
 */
export function measurePaperPages(
  paperEl: HTMLElement | null,
  breakMode: PageBreakMode,
): PageMetrics {
  if (!paperEl) {
    return {
      totalPages: 1,
      pageHeightPx: A4_HEIGHT_PX,
      contentHeightPx: 0,
      lastPageDeadSpacePx: A4_HEIGHT_PX,
      lastPageDeadSpaceMm: A4_HEIGHT_MM,
      lastPageFillRatio: 0,
    };
  }

  const paperWidth = paperEl.scrollWidth || A4_WIDTH_PX;
  // Proportional A4 page height in CSS pixels matching exportPDF's 289/202 ratio
  const pageHeightPx = Math.max(1, (paperWidth * 289) / 202);
  const contentHeightPx = paperEl.scrollHeight;

  if (contentHeightPx <= pageHeightPx + 4) {
    const deadPx = Math.max(0, pageHeightPx - contentHeightPx);
    return {
      totalPages: 1,
      pageHeightPx,
      contentHeightPx,
      lastPageDeadSpacePx: deadPx,
      lastPageDeadSpaceMm: deadPx / MM_TO_PX,
      lastPageFillRatio: Math.min(1, contentHeightPx / pageHeightPx),
    };
  }

  // Simulate page cuts matching exportPDF + breakMode
  const paperRect = paperEl.getBoundingClientRect();
  const scaleY = paperRect.height > 0 ? contentHeightPx / paperRect.height : 1;

  const qBoxes = Array.from(paperEl.querySelectorAll<HTMLElement>('.rendered-question-item')).map((el) => {
    const r = el.getBoundingClientRect();
    const top = (r.top - paperRect.top) * scaleY;
    const bottom = (r.bottom - paperRect.top) * scaleY;
    return { top, bottom, height: bottom - top };
  });

  const subBoxes = breakMode === 'subsplit'
    ? Array.from(paperEl.querySelectorAll<HTMLElement>('.q-row, .q-options, .section-divider')).map((el) => {
        const r = el.getBoundingClientRect();
        const top = (r.top - paperRect.top) * scaleY;
        const bottom = (r.bottom - paperRect.top) * scaleY;
        return { top, bottom, height: bottom - top };
      })
    : [];

  let currentY = 0;
  let pages = 0;
  let lastSliceHeight = 0;
  let guard = 0;

  while (currentY < contentHeightPx - 4 && guard < 30) {
    guard++;
    pages++;
    const remaining = contentHeightPx - currentY;
    if (remaining <= pageHeightPx + 4) {
      lastSliceHeight = remaining;
      break;
    }

    const nominalCut = currentY + pageHeightPx;
    let bestCut = nominalCut;

    if (breakMode === 'intact') {
      for (const box of qBoxes) {
        if (box.top < nominalCut - 4 && box.bottom > nominalCut + 4) {
          if (box.height < pageHeightPx * 0.95 && box.top > currentY + Math.min(80, pageHeightPx * 0.1)) {
            bestCut = Math.floor(box.top) - 1;
            break;
          }
        }
      }
    } else if (breakMode === 'subsplit') {
      for (const box of subBoxes) {
        if (box.top < nominalCut - 2 && box.bottom > nominalCut + 2) {
          if (box.height < pageHeightPx * 0.9 && box.top > currentY + 40) {
            bestCut = Math.floor(box.top) - 1;
            break;
          }
        }
      }
    }

    if (bestCut <= currentY + 40) {
      bestCut = nominalCut;
    }
    lastSliceHeight = bestCut - currentY;
    currentY = bestCut;
  }

  const deadPx = Math.max(0, pageHeightPx - lastSliceHeight);
  return {
    totalPages: Math.max(1, pages),
    pageHeightPx,
    contentHeightPx,
    lastPageDeadSpacePx: deadPx,
    lastPageDeadSpaceMm: deadPx / MM_TO_PX,
    lastPageFillRatio: Math.min(1, lastSliceHeight / pageHeightPx),
  };
}
