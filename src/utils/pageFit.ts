import type { PageBreakMode } from '../types';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const MM_TO_PX = 96 / 25.4; // ~3.7795 px per mm at 96 DPI
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;
export const SHEET_GAP_PX = 28; // Visual workspace gap between A4 sheets in the editor
export const SHEET_STEP_PX = A4_HEIGHT_PX + SHEET_GAP_PX;

export interface LayoutParams {
  t: number;
  qGap: number;         // px
  subGap: number;       // px
  marginMm: number;     // mm
  marginPx: number;     // px
  mcqCols: 1 | 2;
  imgMaxH: number;      // px
  fontScale: number;    // multiplier relative to base body font (1.0 down to min 10pt floor)
  fontPt: number;       // effective pt for telemetry
  lineHeight: number;   // unitless
  stageName: string;
  activeStage: number;  // -1 expansion, 0 default, 1..4 stages
}

/**
 * 4-Stage Parametric Layout Controller
 * Maps scalar t in [-0.25, 1.0] monotonically to layout parameters:
 *  - t < 0            : Gentle expansion (gaps & margins)
 *  - 0 <= t <= 0.30   : Stage 1 — Tighten vertical gaps
 *  - 0.30 < t <= 0.50 : Stage 2 — Reflow eligible MCQs into 2x2 grid
 *  - 0.50 < t <= 0.75 : Stage 3 — Narrow margins & cap diagram/image height
 *  - 0.75 < t <= 1.00 : Stage 4 — Scale typography down to 10pt floor & 1.25 line-height
 */
export function computeLayoutParams(rawT: number, baseBodyPx = 14): LayoutParams {
  const t = Math.max(-0.25, Math.min(1.0, Number.isFinite(rawT) ? rawT : 0));
  const basePt = baseBodyPx * 0.75; // 1px = 0.75pt at 96 DPI
  const minPt = Math.min(10, basePt);

  let qGap = 14;
  let subGap = 7;
  let marginMm = 14;
  let mcqCols: 1 | 2 = 1;
  let imgMaxH = 260;
  let fontPt = basePt;
  let lineHeight = 1.45;
  let stageName = 'Default (t = 0)';
  let activeStage = 0;

  if (t < 0) {
    const u = (0 - t) / 0.25;
    qGap = 14 + u * 10;          // 14px -> 24px
    subGap = 7 + u * 4;          // 7px -> 11px
    marginMm = 14 + u * 4;       // 14mm -> 18mm
    stageName = 'Gentle Expansion';
    activeStage = -1;
  } else if (t <= 0.30) {
    const u = t / 0.30;
    qGap = 14 - u * 7;           // 14px -> 7px
    subGap = 7 - u * 3;          // 7px -> 4px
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
    marginMm = 14 - u * 4.5;     // 14mm -> 9.5mm
    imgMaxH = 180 - u * 65;      // 180px -> 115px
    stageName = 'Stage 3: Margin & Diagrams';
    activeStage = 3;
  } else {
    const u = (t - 0.75) / 0.25;
    qGap = 7;
    subGap = 3;
    mcqCols = 2;
    marginMm = 9.5;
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

export interface SheetInfo {
  pageNum: number;       // 1-indexed
  topPx: number;         // Y offset inside #printable-paper
  heightPx: number;      // A4_HEIGHT_PX (1123)
  deadSpacePx: number;   // unused height inside printable area on this sheet
  deadSpaceMm: number;
  fillRatio: number;
}

export interface PageMetrics {
  totalPages: number;
  pageHeightPx: number;
  totalContainerHeightPx: number;
  contentHeightPx: number;
  lastPageDeadSpacePx: number;
  lastPageDeadSpaceMm: number;
  nonFinalDeadSpaceMm: number;
  lastPageFillRatio: number;
  hasOversizedBlock: boolean;
  sheets: SheetInfo[];
}

export function clearPaginationPushes(paperEl: HTMLElement | null): void {
  if (!paperEl) return;
  const pushed = paperEl.querySelectorAll<HTMLElement>('[data-pb-pushed], [data-pb-contd]');
  pushed.forEach((el) => {
    el.style.removeProperty('--pb-push');
    el.removeAttribute('data-pb-pushed');
    el.removeAttribute('data-pb-contd');
  });
}

interface MeasuredBox {
  el: HTMLElement;
  natTop: number;
  natBottom: number;
  height: number;
  contdLabel?: string;
  isAtomicMedia?: boolean;
}

/**
 * Collects fine-grained inner splittable blocks inside a question or subquestion
 * when an item is taller than a page or when running in 'overflow' mode.
 * Ensures every `<img>` and `<table>` (even inside `<p>` or nested `<div>` wrappers)
 * is tracked as an unbreakable media block that never straddles a page break.
 */
function collectInnerFlowBlocks(rootEl: HTMLElement, toLocalY: (viewportY: number) => number, usablePageH: number, qLabel?: string): MeasuredBox[] {
  const result: MeasuredBox[] = [];

  const addBox = (el: HTMLElement, label?: string, isAtomicMedia = false) => {
    const r = el.getBoundingClientRect();
    const natTop = toLocalY(r.top);
    const natBottom = toLocalY(r.bottom);
    const height = natBottom - natTop;
    if (height > 2) {
      result.push({ el, natTop, natBottom, height, contdLabel: label, isAtomicMedia });
    }
  };

  const collectRichContainer = (container: HTMLElement, label?: string) => {
    const children = Array.from(container.children) as HTMLElement[];
    if (children.length === 0) {
      addBox(container, label, false);
      return;
    }

    // Check if children are purely inline formatting tags (no block tags and no standalone media)
    const BLOCK_TAGS = new Set(['P', 'DIV', 'TABLE', 'OL', 'UL', 'BLOCKQUOTE', 'PRE', 'HR', 'SECTION', 'ARTICLE', 'FIGURE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
    const hasBlockOrMediaChild = children.some(
      (c) => BLOCK_TAGS.has(c.tagName) || c.tagName === 'IMG' || Boolean(c.querySelector('img, table')),
    );
    if (!hasBlockOrMediaChild) {
      addBox(container, label, false);
      return;
    }

    for (const child of children) {
      const tag = child.tagName;

      if (tag === 'IMG') {
        addBox(child, label, true);
        continue;
      }

      if (tag === 'OL' || tag === 'UL') {
        const lis = Array.from(child.querySelectorAll<HTMLElement>(':scope > li'));
        if (lis.length > 0) {
          lis.forEach((li) => addBox(li, label, Boolean(li.querySelector('img, table'))));
          continue;
        }
      }

      if (tag === 'TABLE') {
        const r = child.getBoundingClientRect();
        const tH = toLocalY(r.bottom) - toLocalY(r.top);
        if (tH > usablePageH * 0.85) {
          const rows = Array.from(child.querySelectorAll<HTMLElement>('tr'));
          if (rows.length > 0) {
            rows.forEach((tr) => addBox(tr, label, true));
            continue;
          }
        }
        addBox(child, label, true);
        continue;
      }

      // Unwrap nested wrapper divs/sections pasted from Word/Docs
      const hasNestedBlocks = Boolean(
        child.querySelector(':scope > p, :scope > div, :scope > table, :scope > ol, :scope > ul, :scope > blockquote'),
      );
      if (hasNestedBlocks) {
        collectRichContainer(child, label);
        continue;
      }

      // Check for images inside a <p> or leaf <div>
      const imgs = Array.from(child.querySelectorAll<HTMLElement>('img'));
      if (imgs.length > 0) {
        const plainText = (child.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (plainText.length === 0 && imgs.length === 1) {
          // Image-only paragraph (<p><img ...></p>)
          addBox(child, label, true);
          continue;
        }

        // Mixed text + image(s) inside the same <p>:
        // Measure child vs image position so neither text nor image straddles a page gap
        const cRect = child.getBoundingClientRect();
        const cTop = toLocalY(cRect.top);
        const cBottom = toLocalY(cRect.bottom);
        const cHeight = cBottom - cTop;

        const firstImgRect = imgs[0].getBoundingClientRect();
        const firstImgTop = toLocalY(firstImgRect.top);
        const leadTextH = Math.max(0, firstImgTop - cTop);

        if (cHeight <= usablePageH * 0.82 && leadTextH <= 56 && imgs.length === 1) {
          // Short heading/caption + single diagram in one <p>: keep together as atomic media block
          addBox(child, label, true);
        } else {
          // Long text + diagram(s) inside one <p>: track each substantial <img> separately so any overflowing image jumps cleanly
          for (const img of imgs) {
            const ir = img.getBoundingClientRect();
            const ih = toLocalY(ir.bottom) - toLocalY(ir.top);
            if (ih > 28) {
              addBox(img, label, true);
            }
          }
          // Also record the trailing bottom of the mixed <p> if text follows the last image
          const lastImgBottom = toLocalY(imgs[imgs.length - 1].getBoundingClientRect().bottom);
          if (cBottom - lastImgBottom > 12) {
            // Create a virtual check via child only if needed; individual imgs already guard media cuts
            addBox(child, label, false);
          }
        }
        continue;
      }

      if (BLOCK_TAGS.has(tag)) {
        addBox(child, label, false);
      }
    }
  };

  const secDiv = rootEl.querySelector<HTMLElement>(':scope > .section-divider');
  if (secDiv) addBox(secDiv);

  const mainRow = rootEl.querySelector<HTMLElement>(':scope > .clean-question > .q-row');
  if (mainRow) {
    const qText = mainRow.querySelector<HTMLElement>('.q-text');
    if (qText) {
      collectRichContainer(qText, qLabel);
    } else {
      addBox(mainRow, qLabel);
    }

    const mainOpts = mainRow.querySelector<HTMLElement>('.q-options');
    if (mainOpts) {
      const optHasImg = Boolean(mainOpts.querySelector('img, table'));
      const optRect = mainOpts.getBoundingClientRect();
      const optH = toLocalY(optRect.bottom) - toLocalY(optRect.top);
      if (optHasImg && optH > usablePageH * 0.5) {
        const optItems = Array.from(mainOpts.querySelectorAll<HTMLElement>(':scope > .q-option'));
        if (optItems.length > 0) {
          optItems.forEach((oi) => addBox(oi, qLabel, true));
        } else {
          addBox(mainOpts, qLabel, true);
        }
      } else {
        addBox(mainOpts, qLabel, optHasImg);
      }
    }
  }

  const subContainer = rootEl.querySelector<HTMLElement>(':scope > .clean-question > .sub-questions');
  if (subContainer) {
    const subRows = Array.from(subContainer.querySelectorAll<HTMLElement>('.q-row'));
    for (const sRow of subRows) {
      const r = sRow.getBoundingClientRect();
      const sH = toLocalY(r.bottom) - toLocalY(r.top);
      const sHasImg = Boolean(sRow.querySelector('img, table'));
      if (sH <= usablePageH * 0.75 && (!sHasImg || sH <= usablePageH * 0.92)) {
        addBox(sRow, qLabel, sHasImg);
      } else {
        const sqText = sRow.querySelector<HTMLElement>('.q-text');
        if (sqText) {
          collectRichContainer(sqText, qLabel);
        } else {
          addBox(sRow, qLabel, sHasImg);
        }
        const sqOpts = sRow.querySelector<HTMLElement>('.q-options');
        if (sqOpts) addBox(sqOpts, qLabel, Boolean(sqOpts.querySelector('img, table')));
      }
    }
  }

  return result;
}

/**
 * Paginates `#printable-paper` in-place onto discrete A4 sheets (`794px × 1123px` separated by `SHEET_GAP_PX`).
 * Applies `--pb-push` CSS offsets to elements that cross sheet boundaries so the editor displays
 * true WYSIWYG page breaks matching PDF export 1:1.
 */
export function layoutPaperPages(
  paperEl: HTMLElement | null,
  breakMode: PageBreakMode,
  marginPxOverride?: number,
): PageMetrics {
  const defaultSheet: SheetInfo = {
    pageNum: 1,
    topPx: 0,
    heightPx: A4_HEIGHT_PX,
    deadSpacePx: A4_HEIGHT_PX,
    deadSpaceMm: A4_HEIGHT_MM,
    fillRatio: 0,
  };

  if (!paperEl) {
    return {
      totalPages: 1,
      pageHeightPx: A4_HEIGHT_PX,
      totalContainerHeightPx: A4_HEIGHT_PX,
      contentHeightPx: 0,
      lastPageDeadSpacePx: A4_HEIGHT_PX,
      lastPageDeadSpaceMm: A4_HEIGHT_MM,
      nonFinalDeadSpaceMm: 0,
      lastPageFillRatio: 0,
      hasOversizedBlock: false,
      sheets: [defaultSheet],
    };
  }

  // 1. Clear prior pagination pushes before measuring natural block positions
  clearPaginationPushes(paperEl);

  const computedMarginVar = parseFloat(paperEl.style.getPropertyValue('--pf-page-margin'));
  const marginPx = marginPxOverride !== undefined
    ? marginPxOverride
    : Number.isFinite(computedMarginVar) && computedMarginVar > 0
      ? computedMarginVar * MM_TO_PX
      : 14 * MM_TO_PX;

  const usablePageH = Math.max(200, A4_HEIGHT_PX - marginPx * 2);

  const paperRect = paperEl.getBoundingClientRect();
  const unscaledWidth = paperEl.offsetWidth || A4_WIDTH_PX;
  const zoomScale = paperRect.width > 0 ? paperRect.width / unscaledWidth : 1;
  const toLocalY = (viewportY: number) => (viewportY - paperRect.top) / zoomScale;

  const headerEl = paperEl.querySelector<HTMLElement>('.paper-header');
  const headerBottomNat = headerEl ? toLocalY(headerEl.getBoundingClientRect().bottom) : marginPx;

  const questionEls = Array.from(paperEl.querySelectorAll<HTMLElement>('.rendered-question-item'));

  // Empty paper fast path
  if (questionEls.length === 0) {
    const usedOnPage1 = Math.max(0, headerBottomNat - marginPx);
    const deadPx = Math.max(0, usablePageH - usedOnPage1);
    return {
      totalPages: 1,
      pageHeightPx: A4_HEIGHT_PX,
      totalContainerHeightPx: A4_HEIGHT_PX,
      contentHeightPx: headerBottomNat + marginPx,
      lastPageDeadSpacePx: deadPx,
      lastPageDeadSpaceMm: deadPx / MM_TO_PX,
      nonFinalDeadSpaceMm: 0,
      lastPageFillRatio: Math.min(1, usedOnPage1 / usablePageH),
      hasOversizedBlock: false,
      sheets: [{
        pageNum: 1,
        topPx: 0,
        heightPx: A4_HEIGHT_PX,
        deadSpacePx: deadPx,
        deadSpaceMm: deadPx / MM_TO_PX,
        fillRatio: Math.min(1, usedOnPage1 / usablePageH),
      }],
    };
  }

  // Measure all top-level questions in a single natural-flow read pass
  const qItems = questionEls.map((el) => {
    const r = el.getBoundingClientRect();
    const natTop = toLocalY(r.top);
    const natBottom = toLocalY(r.bottom);
    const numSpan = el.querySelector<HTMLElement>(':scope > .clean-question > .q-row .q-number');
    const rawNum = numSpan?.textContent?.trim().replace(/\.$/, '') || '';
    const contdLabel = rawNum ? `Q.${rawNum} (Contd.)` : '(Contd.)';
    return {
      el,
      natTop,
      natBottom,
      height: natBottom - natTop,
      contdLabel,
    };
  });

  interface PendingPush {
    el: HTMLElement;
    pushPx: number;
    targetTopPx: number;
    contdLabel?: string;
  }

  const pushes: PendingPush[] = [];
  let totalShift = 0;
  let pageIdx = 0;
  let hasOversizedBlock = false;
  const pageMaxBottoms: number[] = [headerBottomNat];

  const getPageContentTop = (p: number) => p * SHEET_STEP_PX + marginPx;
  const getPageContentBottom = (p: number) => p * SHEET_STEP_PX + A4_HEIGHT_PX - marginPx;

  const recordBottomOnCurrentPage = (curBottom: number) => {
    while (pageMaxBottoms.length <= pageIdx) {
      pageMaxBottoms.push(getPageContentTop(pageMaxBottoms.length));
    }
    if (curBottom > pageMaxBottoms[pageIdx]) {
      pageMaxBottoms[pageIdx] = curBottom;
    }
  };

  const pushElementToNextPage = (el: HTMLElement, curTop: number, contdLabel?: string) => {
    pageIdx += 1;
    const nextStart = getPageContentTop(pageIdx);
    const pushPx = Math.max(0, nextStart - curTop);
    if (pushPx > 0.5) {
      pushes.push({ el, pushPx, targetTopPx: nextStart, contdLabel });
      totalShift += pushPx;
    }
    while (pageMaxBottoms.length <= pageIdx) {
      pageMaxBottoms.push(nextStart);
    }
  };

  const advancePagesForOversized = (curBottom: number) => {
    hasOversizedBlock = true;
    while (curBottom > getPageContentBottom(pageIdx) + 2 && pageIdx < 40) {
      pageMaxBottoms[pageIdx] = getPageContentBottom(pageIdx);
      pageIdx += 1;
      while (pageMaxBottoms.length <= pageIdx) {
        pageMaxBottoms.push(getPageContentTop(pageIdx));
      }
    }
    recordBottomOnCurrentPage(curBottom);
  };

  for (const q of qItems) {
    let curTop = q.natTop + totalShift;
    let curBottom = q.natBottom + totalShift;
    const pageTop = getPageContentTop(pageIdx);
    const pageBottom = getPageContentBottom(pageIdx);

    // Fast path: entire top-level question fits on current sheet
    if (curBottom <= pageBottom + 1.5) {
      recordBottomOnCurrentPage(curBottom);
      continue;
    }

    // Mode 1: KEEP INTACT — keep whole question together whenever it fits on a single sheet
    if (breakMode === 'intact') {
      if (q.height <= usablePageH + 1.5 && curTop > pageTop + 20) {
        pushElementToNextPage(q.el, curTop);
        curBottom = q.natBottom + totalShift;
        recordBottomOnCurrentPage(curBottom);
        continue;
      }
      // Single question exceeds 1 full A4 page: start on fresh page if little space remains, then split inner blocks
      if (curTop > pageTop + usablePageH * 0.35) {
        pushElementToNextPage(q.el, curTop);
      }
    }

    // Mode 2: SMART SUB-SPLIT — keep section header + stem + first subquestion together; split subsequent subquestions
    if (breakMode === 'subsplit') {
      const subContainer = q.el.querySelector<HTMLElement>(':scope > .clean-question > .sub-questions');
      const subRows = subContainer ? Array.from(subContainer.querySelectorAll<HTMLElement>('.q-row')) : [];

      if (subRows.length === 0) {
        // No subquestions: keep intact if it fits on 1 page
        if (q.height <= usablePageH + 1.5 && curTop > pageTop + 20) {
          pushElementToNextPage(q.el, curTop);
          curBottom = q.natBottom + totalShift;
          recordBottomOnCurrentPage(curBottom);
          continue;
        }
      } else {
        const firstSubBottomNat = toLocalY(subRows[0].getBoundingClientRect().bottom);
        const stemPlusFirstH = firstSubBottomNat - q.natTop;
        const mainRowEl = q.el.querySelector<HTMLElement>(':scope > .clean-question > .q-row');
        const stemOnlyH = mainRowEl ? toLocalY(mainRowEl.getBoundingClientRect().bottom) - q.natTop : stemPlusFirstH;
        const minLookaheadH = stemPlusFirstH <= usablePageH * 0.85 ? stemPlusFirstH : Math.min(stemOnlyH, usablePageH * 0.85);

        if (curTop + minLookaheadH > pageBottom + 1.5 && curTop > pageTop + 20) {
          pushElementToNextPage(q.el, curTop);
          curTop = q.natTop + totalShift;
          curBottom = q.natBottom + totalShift;
          if (curBottom <= getPageContentBottom(pageIdx) + 1.5) {
            recordBottomOnCurrentPage(curBottom);
            continue;
          }
        }

        // Now walk subquestions (and stem if stem itself exceeded page)
        let handledViaSubRows = true;
        if (mainRowEl) {
          const mainBottom = toLocalY(mainRowEl.getBoundingClientRect().bottom) + totalShift;
          if (mainBottom > getPageContentBottom(pageIdx) + 1.5) {
            handledViaSubRows = false; // Stem itself is > 1 page; fall through to inner flow splitter
          } else {
            recordBottomOnCurrentPage(mainBottom);
          }
        }

        if (handledViaSubRows) {
          for (let si = 0; si < subRows.length; si++) {
            const sRow = subRows[si];
            const sr = sRow.getBoundingClientRect();
            const sNatTop = toLocalY(sr.top);
            const sNatBottom = toLocalY(sr.bottom);
            const sHeight = sNatBottom - sNatTop;
            const sCurTop = sNatTop + totalShift;
            const sCurBottom = sNatBottom + totalShift;

            if (sCurBottom <= getPageContentBottom(pageIdx) + 1.5) {
              recordBottomOnCurrentPage(sCurBottom);
            } else if (sHeight <= usablePageH + 1.5 && sCurTop > getPageContentTop(pageIdx) + 12) {
              pushElementToNextPage(sRow, sCurTop, si > 0 ? q.contdLabel : undefined);
              recordBottomOnCurrentPage(sNatBottom + totalShift);
            } else {
              // Huge individual subquestion > 1 page: decompose its inner paragraphs/images so images never straddle a gap
              const sqText = sRow.querySelector<HTMLElement>('.q-text');
              const subInner = sqText
                ? Array.from(sqText.querySelectorAll<HTMLElement>(':scope > p, :scope > div, :scope > table, img'))
                : [];
              if (subInner.length > 1) {
                for (const sBlk of subInner) {
                  const br = sBlk.getBoundingClientRect();
                  const bTop = toLocalY(br.top) + totalShift;
                  const bBottom = toLocalY(br.bottom) + totalShift;
                  const bH = bBottom - bTop;
                  if (bBottom <= getPageContentBottom(pageIdx) + 1.5) {
                    recordBottomOnCurrentPage(bBottom);
                  } else if (bH <= usablePageH + 1.5 && bTop > getPageContentTop(pageIdx) + 12) {
                    pushElementToNextPage(sBlk, bTop, q.contdLabel);
                    recordBottomOnCurrentPage(toLocalY(br.bottom) + totalShift);
                  }
                }
              } else {
                if (sCurTop > getPageContentTop(pageIdx) + 80) {
                  pushElementToNextPage(sRow, sCurTop, q.contdLabel);
                }
                advancePagesForOversized(sNatBottom + totalShift);
              }
            }
          }
          continue;
        }
      }
    }

    // Mode 3: FULL TEXT OVERFLOW (and fallback for >1-page questions in intact/subsplit)
    const innerBlocks = collectInnerFlowBlocks(q.el, toLocalY, usablePageH, q.contdLabel);
    if (innerBlocks.length <= 1) {
      if (q.height <= usablePageH + 1.5 && curTop > getPageContentTop(pageIdx) + 20) {
        pushElementToNextPage(q.el, curTop);
        recordBottomOnCurrentPage(q.natBottom + totalShift);
      } else {
        if (curTop > getPageContentTop(pageIdx) + 80 && q.height <= usablePageH * 1.6) {
          pushElementToNextPage(q.el, curTop);
        }
        advancePagesForOversized(q.natBottom + totalShift);
      }
      continue;
    }

    // Never strand a section header, bare question number, or short 1-line title (e.g. "38. CASE STUDY -03")
    // without its immediately following diagram/table or first content block
    const firstContentIdx = innerBlocks[0].el.classList.contains('section-divider') && innerBlocks.length > 1 ? 1 : 0;
    const firstBlock = innerBlocks[firstContentIdx];
    const secondBlock = innerBlocks[firstContentIdx + 1];
    const shouldKeepHeadingWithMedia =
      Boolean(secondBlock?.isAtomicMedia) &&
      firstBlock.height <= 64 &&
      (secondBlock.natBottom - q.natTop) <= usablePageH * 0.85;

    const minStartIdx = shouldKeepHeadingWithMedia ? firstContentIdx + 1 : firstContentIdx;
    const minStartH = innerBlocks[minStartIdx].natBottom - q.natTop;
    if (curTop + minStartH > getPageContentBottom(pageIdx) + 1.5 && curTop > getPageContentTop(pageIdx) + 12 && minStartH <= usablePageH) {
      pushElementToNextPage(q.el, curTop);
      curTop = q.natTop + totalShift;
      curBottom = q.natBottom + totalShift;
      if (curBottom <= getPageContentBottom(pageIdx) + 1.5) {
        recordBottomOnCurrentPage(curBottom);
        continue;
      }
    }

    for (let bi = 0; bi < innerBlocks.length; bi++) {
      const blk = innerBlocks[bi];
      // Skip ancestor container entry if an inner <img> inside it was already pushed onto a new page
      if (!blk.isAtomicMedia && bi > 0 && blk.el.contains(innerBlocks[bi - 1].el)) {
        const bCurBottomAfterInner = blk.natBottom + totalShift;
        if (bCurBottomAfterInner <= getPageContentBottom(pageIdx) + 1.5) {
          recordBottomOnCurrentPage(bCurBottomAfterInner);
          continue;
        }
      }

      const bCurTop = blk.natTop + totalShift;
      const bCurBottom = blk.natBottom + totalShift;

      if (bCurBottom <= getPageContentBottom(pageIdx) + 1.5) {
        recordBottomOnCurrentPage(bCurBottom);
      } else if (blk.height <= usablePageH + 1.5 && bCurTop > getPageContentTop(pageIdx) + 8) {
        // If bi === 0 (or first block right after section divider), push the whole question container so Q number moves with it
        const targetEl = bi <= firstContentIdx ? q.el : blk.el;
        const targetCurTop = bi <= firstContentIdx ? (q.natTop + totalShift) : bCurTop;
        const label = bi > firstContentIdx ? blk.contdLabel : undefined;
        pushElementToNextPage(targetEl, targetCurTop, label);
        recordBottomOnCurrentPage(blk.natBottom + totalShift);
      } else {
        advancePagesForOversized(bCurBottom);
      }
    }
  }

  // 2. Apply all computed --pb-push styles in a single write batch
  for (const p of pushes) {
    p.el.setAttribute('data-pb-pushed', 'true');
    p.el.style.setProperty('--pb-push', `${p.pushPx.toFixed(2)}px`);
    if (p.contdLabel) {
      p.el.setAttribute('data-pb-contd', p.contdLabel);
    }
  }

  // 3. Micro-verify pushed positions (eliminates any CSS margin-collapse discrepancy in 1 pass)
  if (pushes.length > 0) {
    const updatedPaperRect = paperEl.getBoundingClientRect();
    const toUpdatedY = (vy: number) => (vy - updatedPaperRect.top) / zoomScale;
    const deltas: { el: HTMLElement; nextPush: number }[] = [];
    let cumulativeFix = 0;

    for (const p of pushes) {
      const actualTop = toUpdatedY(p.el.getBoundingClientRect().top) + cumulativeFix;
      const err = p.targetTopPx - actualTop;
      if (Math.abs(err) > 0.75) {
        const nextPush = Math.max(0, p.pushPx + err);
        deltas.push({ el: p.el, nextPush });
        cumulativeFix += (nextPush - p.pushPx);
      }
    }
    for (const d of deltas) {
      d.el.style.setProperty('--pb-push', `${d.nextPush.toFixed(2)}px`);
    }
  }

  // 4. Build per-sheet metrics
  const totalPages = Math.max(1, pageIdx + 1);
  const sheets: SheetInfo[] = [];
  let nonFinalDeadSpaceMm = 0;

  for (let i = 0; i < totalPages; i++) {
    const cTop = getPageContentTop(i);
    const cBottom = getPageContentBottom(i);
    const maxB = Math.min(cBottom, Math.max(cTop, pageMaxBottoms[i] ?? cTop));
    const usedPx = Math.max(0, maxB - cTop);
    const deadPx = Math.max(0, usablePageH - usedPx);
    const deadMm = deadPx / MM_TO_PX;
    if (i < totalPages - 1) {
      nonFinalDeadSpaceMm += deadMm;
    }
    sheets.push({
      pageNum: i + 1,
      topPx: i * SHEET_STEP_PX,
      heightPx: A4_HEIGHT_PX,
      deadSpacePx: deadPx,
      deadSpaceMm: deadMm,
      fillRatio: Math.min(1, usedPx / usablePageH),
    });
  }

  const lastSheet = sheets[sheets.length - 1];
  const totalContainerHeightPx = totalPages * A4_HEIGHT_PX + (totalPages - 1) * SHEET_GAP_PX;

  return {
    totalPages,
    pageHeightPx: A4_HEIGHT_PX,
    totalContainerHeightPx,
    contentHeightPx: (lastSheet.topPx + marginPx + (usablePageH - lastSheet.deadSpacePx)),
    lastPageDeadSpacePx: lastSheet.deadSpacePx,
    lastPageDeadSpaceMm: lastSheet.deadSpaceMm,
    nonFinalDeadSpaceMm,
    lastPageFillRatio: lastSheet.fillRatio,
    hasOversizedBlock,
    sheets,
  };
}

/** Backwards-compatible alias */
export function measurePaperPages(
  paperEl: HTMLElement | null,
  breakMode: PageBreakMode,
): PageMetrics {
  return layoutPaperPages(paperEl, breakMode);
}
