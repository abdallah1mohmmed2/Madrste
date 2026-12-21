import { escapeHtml } from './logic';
import type {
  ExamMatchingPair,
  ExamModelCode,
  ExamPaper,
  ExamQuestion,
  ExamQuestionType,
  ExamTemplateId,
} from './types';

export interface ExamTemplateMeta {
  id: ExamTemplateId;
  label: string;
  shortDesc: string;
}

export const EXAM_TEMPLATE_LIST: ExamTemplateMeta[] = [
  {
    id: 'yemeni_geometric',
    label: 'الرسمي المزخرف',
    shortDesc: 'إطار هندسي متشابك وترويسة مربّعة رسمية (مطابق للنموذج الأول)',
  },
  {
    id: 'yemeni_ribbon',
    label: 'الكلاسيكي بالأشرطة',
    shortDesc: 'إطار مزدوج بزوايا زخرفية وأشرطة معنونة وجدول وصل (مطابق للنموذج الثاني)',
  },
  {
    id: 'yemeni_classic_clean',
    label: 'الأكاديمي المبسط',
    shortDesc: 'إطار مزدوج نظيف موفر للحبر للاختبارات الشهرية واليومية',
  },
];

export const EXAM_MODEL_LABELS: Record<ExamModelCode, string> = {
  A: 'نموذج (أ)',
  B: 'نموذج (ب)',
  C: 'نموذج (ج)',
};

const ARABIC_ORDINALS = [
  'السؤال الأول',
  'السؤال الثاني',
  'السؤال الثالث',
  'السؤال الرابع',
  'السؤال الخامس',
  'السؤال السادس',
  'السؤال السابع',
  'السؤال الثامن',
];

const ARABIC_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و', 'ز', 'ح'];

const SECTION_ORDER: ExamQuestionType[] = [
  'true_false',
  'mcq',
  'matching',
  'fill_blank',
  'short_answer',
  'essay',
];

const SECTION_INSTRUCTIONS: Record<ExamQuestionType, string> = {
  true_false: 'ضع علامة (✓) أمام العبارة الصحيحة وعلامة (✗) أمام العبارة الخطأ:',
  mcq: 'اختر الإجابة الصحيحة من بين الأقواس:',
  matching: 'صل من العمود (أ) ما يناسبه من العمود (ب) بوضع الرقم المناسب بين القوسين:',
  fill_blank: 'أكمل الفراغات التالية بالكلمات المناسبة:',
  short_answer: 'أجب عن الأسئلة الآتية باختصار:',
  essay: 'أجب عن الأسئلة المقالية الآتية بالتفصيل:',
};

// Deterministic seeded PRNG (Mulberry32) so Exam Models A/B/C are reproducible across preview/print/key
function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seedStr: string): () => number {
  let a = hashSeed(seedStr) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface ShuffledMatchingView {
  leftRows: Array<{ index: number; left: string; correctRightNumber: number }>;
  rightRows: Array<{ number: number; right: string }>;
}

export function buildShuffledMatchingView(
  pairs: ExamMatchingPair[],
  seedStr: string
): ShuffledMatchingView {
  const cleanPairs = pairs.filter((p) => p.left.trim() || p.right.trim());
  const rng = createRng(`${seedStr}:match`);
  const indexedRight = cleanPairs.map((p, idx) => ({ origIdx: idx, right: p.right }));
  let shuffledRight = cleanPairs.length >= 2 ? seededShuffle(indexedRight, rng) : indexedRight;
  // Ensure Column B is not trivially aligned 1-1 on the first pair when >= 2 items exist
  if (shuffledRight.length >= 2 && shuffledRight.every((r, i) => r.origIdx === i)) {
    shuffledRight = [...shuffledRight.slice(1), shuffledRight[0]];
  }
  const origToDisplayed = new Map<number, number>();
  shuffledRight.forEach((item, pos) => {
    origToDisplayed.set(item.origIdx, pos + 1);
  });
  return {
    leftRows: cleanPairs.map((p, idx) => ({
      index: idx + 1,
      left: p.left,
      correctRightNumber: origToDisplayed.get(idx) ?? idx + 1,
    })),
    rightRows: shuffledRight.map((item, pos) => ({
      number: pos + 1,
      right: item.right,
    })),
  };
}

export function groupQuestionsForPaper(
  paper: ExamPaper,
  model: ExamModelCode
): Array<{ type: ExamQuestionType; questions: ExamQuestion[] }> {
  const rng = createRng(`${paper.id}:${model}:group`);
  const sections: Array<{ type: ExamQuestionType; questions: ExamQuestion[] }> = [];

  for (const qType of SECTION_ORDER) {
    let items = paper.questions
      .filter((q) => q.type === qType)
      .map((q) => {
        if (q.type === 'mcq' && q.options && q.options.length >= 2 && model !== 'A') {
          const nonEmpty = q.options.filter((o) => o.trim().length > 0);
          const shuffledOpts = seededShuffle(nonEmpty, createRng(`${paper.id}:${model}:${q.id}`));
          return { ...q, options: shuffledOpts };
        }
        return { ...q };
      });
    if (items.length > 1 && model !== 'A') {
      items = seededShuffle(items, rng);
    }
    if (items.length > 0) {
      sections.push({ type: qType, questions: items });
    }
  }
  return sections;
}

function renderEagleEmblemSvg(): string {
  // Clean geometric vector emblem inspired by the Yemeni Republican eagle crest
  return `
    <svg viewBox="0 0 120 90" width="84" height="62" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;margin:0 auto;">
      <!-- Wings -->
      <path d="M52 38 C38 22, 18 16, 6 12 C12 24, 16 32, 14 40 C22 38, 28 38, 34 42 C24 44, 18 46, 12 52 C22 52, 32 50, 42 50 Z" fill="#c8923c" stroke="#1e293b" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M68 38 C82 22, 102 16, 114 12 C108 24, 104 32, 106 40 C98 38, 92 38, 86 42 C96 44, 102 46, 108 52 C98 52, 88 50, 78 50 Z" fill="#c8923c" stroke="#1e293b" stroke-width="1.3" stroke-linejoin="round"/>
      <!-- Wing feather lines -->
      <path d="M18 22 L44 40 M20 31 L42 44 M20 44 L40 48" stroke="#1e293b" stroke-width="0.8" fill="none"/>
      <path d="M102 22 L76 40 M100 31 L78 44 M100 44 L80 48" stroke="#1e293b" stroke-width="0.8" fill="none"/>
      <!-- Tail feathers -->
      <path d="M48 64 L44 76 L60 72 L76 76 L72 64 Z" fill="#c8923c" stroke="#1e293b" stroke-width="1.2"/>
      <!-- Crossed flags & scroll base -->
      <path d="M22 66 L36 74 L60 78 L84 74 L98 66 L94 74 L60 83 L26 74 Z" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.2"/>
      <!-- Head & neck -->
      <path d="M55 24 C55 15, 62 10, 67 13 C70 15, 72 17, 68 19 C65 20, 64 23, 64 28 Z" fill="#d4a04a" stroke="#1e293b" stroke-width="1.2"/>
      <path d="M68 15 L73 16 L68 18 Z" fill="#1e293b"/>
      <!-- Center Shield (Red / White / Black horizontal bands) -->
      <path d="M43 32 L77 32 L77 51 C77 62, 69 68, 60 71 C51 68, 43 62, 43 51 Z" fill="#ffffff" stroke="#1e293b" stroke-width="1.5"/>
      <path d="M44 33 L76 33 L76 44 L44 44 Z" fill="#b91c1c"/>
      <path d="M44 55 L76 55 C74 62, 67 67, 60 70 C53 67, 46 62, 44 55 Z" fill="#1e293b"/>
      <!-- Golden arch accent inside shield -->
      <path d="M52 50 C52 46, 68 46, 68 50" stroke="#c8923c" stroke-width="1.5" fill="none"/>
      <path d="M50 51 L70 51" stroke="#334155" stroke-width="0.9"/>
    </svg>
  `;
}

function renderCornerOrnamentSvg(style: 'geometric' | 'ribbon', pos: 'tr' | 'tl' | 'br' | 'bl'): string {
  const rot = pos === 'tr' ? 0 : pos === 'tl' ? 270 : pos === 'br' ? 90 : 180;
  if (style === 'geometric') {
    return `
      <svg class="ex-corner ex-corner-${pos}" viewBox="0 0 36 36" width="28" height="28" aria-hidden="true">
        <g transform="rotate(${rot} 18 18)">
          <rect x="2" y="2" width="32" height="32" fill="#fff" stroke="#0f172a" stroke-width="1.8"/>
          <rect x="6" y="6" width="24" height="24" fill="none" stroke="#0f172a" stroke-width="1.1"/>
          <polygon points="18,9 27,18 18,27 9,18" fill="none" stroke="#0f172a" stroke-width="1.2"/>
          <circle cx="18" cy="18" r="2.5" fill="#0f172a"/>
        </g>
      </svg>
    `;
  }
  return `
    <svg class="ex-corner ex-corner-${pos}" viewBox="0 0 42 42" width="34" height="34" aria-hidden="true">
      <g transform="rotate(${rot} 21 21)">
        <path d="M3 39 L3 9 C3 5, 5 3, 9 3 L39 3" fill="none" stroke="#0f172a" stroke-width="2.2"/>
        <path d="M8 34 L8 13 C8 10, 10 8, 13 8 L34 8" fill="none" stroke="#0f172a" stroke-width="1.2"/>
        <path d="M12 12 C18 12, 22 16, 22 22 C16 22, 12 18, 12 12 Z" fill="#0f172a"/>
        <circle cx="29" cy="12" r="2.2" fill="none" stroke="#0f172a" stroke-width="1.2"/>
        <circle cx="12" cy="29" r="2.2" fill="none" stroke="#0f172a" stroke-width="1.2"/>
      </g>
    </svg>
  `;
}

function renderDiamondDivider(label: string, variant: 'banner' | 'ribbon' | 'inst'): string {
  if (variant === 'banner') {
    return `
      <div class="ex-ribbon-banner">
        <span class="ex-ribbon-end" aria-hidden="true">◈</span>
        <span class="ex-ribbon-text">${label}</span>
        <span class="ex-ribbon-end" aria-hidden="true">◈</span>
      </div>
    `;
  }
  return `
    <div class="ex-inst-wrap">
      <span class="ex-inst-line"></span>
      <span class="ex-inst-diamond">◇</span>
      <span class="ex-inst-box">${label}</span>
      <span class="ex-inst-diamond">◇</span>
      <span class="ex-inst-line"></span>
    </div>
  `;
}

function formatBlankPromptHtml(prompt: string, blanksAnswers: string[] | undefined, answerKey: boolean): string {
  const escaped = escapeHtml(prompt);
  let idx = 0;
  // Replace runs of 2+ underscores or (...) blank markers with clean printable dotted blanks
  const replaced = escaped.replace(/(_{2,}|\.{4,})/g, () => {
    const ans = blanksAnswers?.[idx]?.trim() || '';
    idx++;
    if (answerKey && ans) {
      return `<span class="ex-key-inline">${escapeHtml(ans)}</span>`;
    }
    return `<span class="ex-blank-slot">&nbsp;</span>`;
  });
  if (idx === 0) {
    // No inline placeholder found — append a clean blank line below
    const fallbackAns = blanksAnswers?.filter((x) => x.trim()).join(' ، ') || '';
    return `${replaced} ${answerKey && fallbackAns ? `<span class="ex-key-inline">${escapeHtml(fallbackAns)}</span>` : `<span class="ex-blank-tail"></span>`}`;
  }
  return replaced;
}

export function isSafeExamImageSrc(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function renderQuestionExtras(q: ExamQuestion): string {
  const parts: string[] = [];
  if (q.formulaText?.trim()) {
    parts.push(`<div class="ex-formula-box" dir="ltr">${escapeHtml(q.formulaText.trim())}</div>`);
  }
  const safeImg = isSafeExamImageSrc(q.imageDataUrl);
  if (safeImg) {
    parts.push(`<div class="ex-q-img-wrap"><img class="ex-q-img" src="${safeImg}" alt="شكل توضيحي للسؤال" /></div>`);
  }
  return parts.join('');
}

function renderSectionBody(
  sectionType: ExamQuestionType,
  questions: ExamQuestion[],
  paper: ExamPaper,
  model: ExamModelCode,
  answerKey: boolean
): string {
  if (sectionType === 'true_false') {
    return `
      <div class="ex-tf-list">
        ${questions
          .map((q, i) => {
            const ans = q.correctAnswer === 'صح' ? '✓' : q.correctAnswer === 'خطأ' ? '✗' : '';
            const paren =
              answerKey && ans
                ? `<span class="ex-paren ex-key-ans">(&nbsp;${ans}&nbsp;)</span>`
                : `<span class="ex-paren">(&nbsp;&nbsp;&nbsp;&nbsp;)</span>`;
            return `
              <div class="ex-tf-row">
                <span class="ex-q-num tabular-nums">${i + 1}.</span>
                <span class="ex-tf-text">${escapeHtml(q.prompt)}</span>
                <span class="ex-dot-fill"></span>
                ${paren}
              </div>
              ${renderQuestionExtras(q)}
            `;
          })
          .join('')}
      </div>
    `;
  }

  if (sectionType === 'mcq') {
    return `
      <div class="ex-mcq-list">
        ${questions
          .map((q, i) => {
            const opts = (q.options || []).filter((o) => o.trim().length > 0);
            const totalOptLen = opts.reduce((s, o) => s + o.length, 0);
            const inlineMode = opts.length > 0 && opts.length <= 4 && totalOptLen <= 34;

            if (inlineMode) {
              const joined = opts
                .map((opt) => {
                  const isCorrect =
                    answerKey &&
                    q.correctAnswer &&
                    opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                  return isCorrect
                    ? `<strong class="ex-key-inline">${escapeHtml(opt)}</strong>`
                    : escapeHtml(opt);
                })
                .join(' <span class="ex-slash">/</span> ');
              return `
                <div class="ex-mcq-inline-row">
                  <span class="ex-q-num tabular-nums">${i + 1}.</span>
                  <span class="ex-mcq-prompt">${escapeHtml(q.prompt)}</span>
                  <span class="ex-dot-fill"></span>
                  <span class="ex-mcq-parens">(&nbsp;${joined}&nbsp;)</span>
                </div>
                ${renderQuestionExtras(q)}
              `;
            }

            return `
              <div class="ex-mcq-block">
                <div class="ex-mcq-block-head">
                  <span class="ex-q-num tabular-nums">${i + 1}.</span>
                  <span>${escapeHtml(q.prompt)}</span>
                </div>
                ${renderQuestionExtras(q)}
                <div class="ex-mcq-grid">
                  ${opts
                    .map((opt, oi) => {
                      const isCorrect =
                        answerKey &&
                        q.correctAnswer &&
                        opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                      return `<div class="ex-mcq-opt ${isCorrect ? 'ex-key-opt' : ''}">(${ARABIC_LETTERS[oi] || oi + 1}) ${escapeHtml(opt)}</div>`;
                    })
                    .join('')}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  if (sectionType === 'matching') {
    return questions
      .map((q) => {
        const pairs = q.matchingPairs || [];
        const view = buildShuffledMatchingView(pairs, `${paper.id}:${model}:${q.id}`);
        const rowsHtml = view.leftRows
          .map((lr, idx) => {
            const rr = view.rightRows[idx];
            const ansTxt = answerKey ? `<span class="ex-key-ans">${lr.correctRightNumber}</span>` : '&nbsp;&nbsp;&nbsp;';
            return `
              <tr>
                <td class="ex-match-a"><span class="ex-q-num tabular-nums">${lr.index}.</span> ${escapeHtml(lr.left)}</td>
                <td class="ex-match-mid">(&nbsp;${ansTxt}&nbsp;)</td>
                <td class="ex-match-b"><span class="ex-q-num tabular-nums">${rr ? `${rr.number}.` : ''}</span> ${rr ? escapeHtml(rr.right) : ''}</td>
              </tr>
            `;
          })
          .join('');
        return `
          ${q.prompt.trim() ? `<div class="ex-match-subprompt">${escapeHtml(q.prompt)}</div>` : ''}
          <table class="ex-match-table">
            <thead>
              <tr>
                <th style="width:44%;">العمود (أ)</th>
                <th style="width:12%;">الرقم</th>
                <th style="width:44%;">العمود (ب)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        `;
      })
      .join('');
  }

  if (sectionType === 'fill_blank') {
    return `
      <div class="ex-blank-list">
        ${questions
          .map(
            (q, i) => `
          <div class="ex-blank-row">
            <span class="ex-q-num tabular-nums">${i + 1}.</span>
            <span class="ex-blank-text">${formatBlankPromptHtml(q.prompt, q.blanksAnswers, answerKey)}</span>
          </div>
          ${renderQuestionExtras(q)}
        `
          )
          .join('')}
      </div>
    `;
  }

  if (sectionType === 'short_answer') {
    return `
      <div class="ex-short-list">
        ${questions
          .map((q, i) => {
            const linesCount = Math.max(1, Math.min(6, q.answerLines || 2));
            const label = ARABIC_LETTERS[i] ? `${ARABIC_LETTERS[i]})` : `${i + 1}.`;
            const lines = Array.from({ length: linesCount })
              .map((_, li) =>
                answerKey && li === 0 && q.correctAnswer?.trim()
                  ? `<div class="ex-answer-line ex-key-line">${escapeHtml(q.correctAnswer.trim())}</div>`
                  : `<div class="ex-answer-line"></div>`
              )
              .join('');
            return `
              <div class="ex-short-item">
                <div class="ex-short-head"><span class="ex-q-num">${label}</span> ${escapeHtml(q.prompt)} <span class="ex-item-marks tabular-nums">(${q.marks})</span></div>
                ${renderQuestionExtras(q)}
                ${lines}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  // essay
  return `
    <div class="ex-short-list">
      ${questions
        .map((q, i) => {
          const linesCount = Math.max(2, Math.min(12, q.answerLines || 4));
          const label = ARABIC_LETTERS[i] ? `${ARABIC_LETTERS[i]})` : `${i + 1}.`;
          const lines = Array.from({ length: linesCount })
            .map((_, li) =>
              answerKey && li === 0 && q.correctAnswer?.trim()
                ? `<div class="ex-answer-line ex-key-line">${escapeHtml(q.correctAnswer.trim())}</div>`
                : `<div class="ex-answer-line"></div>`
            )
            .join('');
          return `
            <div class="ex-short-item">
              <div class="ex-short-head"><span class="ex-q-num">${label}</span> ${escapeHtml(q.prompt)} <span class="ex-item-marks tabular-nums">(${q.marks})</span></div>
              ${renderQuestionExtras(q)}
              ${lines}
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function getScopedTemplateCss(templateId: ExamTemplateId): string {
  const isGeo = templateId === 'yemeni_geometric';
  const isRibbon = templateId === 'yemeni_ribbon';

  return `
    <style>
      .ex-sheet {
        position: relative;
        background: #ffffff;
        color: #0f172a;
        direction: rtl;
        font-family: "Traditional Arabic", "Amiri", "Cairo", "Tajawal", Tahoma, sans-serif;
        font-size: 13.5px;
        line-height: 1.55;
        padding: ${isGeo ? '26px 28px 28px' : isRibbon ? '24px 28px 26px' : '16px 20px'};
        border: ${isGeo ? '3px double #0f172a' : isRibbon ? '2.5px double #0f172a' : '2px solid #0f172a'};
        box-sizing: border-box;
        min-height: 256mm;
        display: flex;
        flex-direction: column;
      }
      ${
        isGeo
          ? `.ex-sheet::before {
              content: "";
              position: absolute;
              inset: 5px;
              border: 1.2px solid #0f172a;
              pointer-events: none;
            }`
          : isRibbon
            ? `.ex-sheet::before {
              content: "";
              position: absolute;
              inset: 5px;
              border: 1px solid #334155;
              pointer-events: none;
            }`
            : ''
      }
      .ex-corner {
        position: absolute;
        z-index: 2;
        pointer-events: none;
      }
      .ex-corner-tr { top: -2px; right: -2px; }
      .ex-corner-tl { top: -2px; left: -2px; }
      .ex-corner-br { bottom: -2px; right: -2px; }
      .ex-corner-bl { bottom: -2px; left: -2px; }
      .ex-side-diamond {
        position: absolute;
        top: 50%;
        width: 14px;
        height: 14px;
        background: #fff;
        border: 1.5px solid #0f172a;
        transform: translateY(-50%) rotate(45deg);
        z-index: 2;
      }
      .ex-side-diamond.r { right: -7px; }
      .ex-side-diamond.l { left: -7px; }
      .ex-header-grid {
        display: grid;
        grid-template-columns: 1.15fr 0.9fr 1.15fr;
        gap: 10px;
        align-items: stretch;
        position: relative;
        z-index: 1;
      }
      .ex-hdr-box {
        border: ${isGeo ? '2px double #0f172a' : isRibbon ? '1.6px solid #0f172a' : '1.4px solid #0f172a'};
        border-radius: ${isRibbon ? '10px' : '2px'};
        padding: 7px 10px;
        font-size: 11.8px;
        line-height: 1.6;
        display: flex;
        flex-direction: column;
        justify-content: center;
        background: #ffffff;
      }
      .ex-hdr-right { text-align: center; }
      .ex-hdr-republic { font-weight: 800; font-size: 15px; line-height: 1.3; }
      .ex-hdr-ministry { font-weight: 700; font-size: 12.5px; margin-bottom: 2px; }
      .ex-hdr-line { display: flex; justify-content: flex-start; gap: 4px; text-align: right; font-size: 11.2px; }
      .ex-hdr-line strong { font-weight: 700; color: #0f172a; }
      .ex-hdr-center { text-align: center; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 3px; }
      .ex-basmala { font-size: 14.5px; font-weight: 800; letter-spacing: 0.2px; }
      .ex-key-badge {
        display: inline-block;
        background: #dcfce7;
        color: #166534;
        border: 1px solid #16a34a;
        border-radius: 4px;
        padding: 1px 8px;
        font-size: 11px;
        font-weight: 800;
        margin-top: 2px;
      }
      .ex-model-chip {
        display: inline-block;
        border: 1px solid #0f172a;
        padding: 0 7px;
        font-size: 11px;
        font-weight: 700;
        border-radius: 3px;
        background: #f8fafc;
      }
      .ex-ribbon-banner {
        margin: 10px auto 7px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 10px;
        border: ${isRibbon ? '1.8px solid #0f172a' : '2px double #0f172a'};
        border-radius: ${isRibbon ? '4px' : '14px'};
        padding: 4px 18px;
        font-weight: 800;
        font-size: 13.5px;
        background: #f8fafc;
        text-align: center;
        max-width: 96%;
      }
      .ex-ribbon-wrap { text-align: center; position: relative; z-index: 1; }
      .ex-ribbon-end { font-size: 12px; color: #334155; }
      .ex-student-bar {
        display: grid;
        grid-template-columns: 1.8fr 1fr 0.75fr;
        gap: 10px;
        border: ${isGeo ? '2px double #0f172a' : '1.5px solid #0f172a'};
        border-radius: ${isRibbon ? '10px' : '2px'};
        padding: 6px 12px;
        margin-bottom: 7px;
        font-size: 12.5px;
        font-weight: 700;
        align-items: center;
        background: #ffffff;
        position: relative;
        z-index: 1;
      }
      .ex-student-field { display: flex; align-items: baseline; gap: 5px; white-space: nowrap; }
      .ex-student-dots { flex: 1; border-bottom: 1.2px dotted #334155; min-width: 30px; height: 12px; }
      .ex-inst-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 5px 0 9px;
        position: relative;
        z-index: 1;
      }
      .ex-inst-line { flex: 1; border-top: 1.5px double #0f172a; }
      .ex-inst-diamond { font-size: 11px; color: #0f172a; }
      .ex-inst-box {
        font-weight: 800;
        font-size: 12.5px;
        padding: 1px 12px;
        border: 1.2px solid #0f172a;
        border-radius: 12px;
        background: #ffffff;
        white-space: nowrap;
      }
      .ex-body { flex: 1; position: relative; z-index: 1; }
      .ex-section { margin-bottom: 11px; break-inside: avoid; }
      .ex-section-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 8px;
        font-weight: 800;
        font-size: 13.5px;
        margin-bottom: 5px;
      }
      .ex-section-marks { font-size: 11.5px; font-weight: 700; white-space: nowrap; color: #1e293b; }
      .ex-q-num { font-weight: 800; margin-left: 3px; white-space: nowrap; }
      .ex-tf-list, .ex-mcq-list, .ex-blank-list { display: flex; flex-direction: column; gap: 5px; }
      .ex-tf-row, .ex-mcq-inline-row {
        display: flex;
        align-items: baseline;
        gap: 6px;
        font-size: 12.8px;
      }
      .ex-tf-text, .ex-mcq-prompt { flex: 0 1 auto; }
      .ex-dot-fill { flex: 1 1 20px; border-bottom: 1px dotted #64748b; min-width: 14px; }
      .ex-paren { white-space: nowrap; font-weight: 700; letter-spacing: 0.5px; }
      .ex-mcq-parens { white-space: nowrap; font-size: 12.2px; }
      .ex-slash { color: #64748b; font-weight: 400; }
      .ex-mcq-block { margin-bottom: 6px; }
      .ex-mcq-block-head { display: flex; gap: 5px; font-weight: 600; font-size: 12.8px; }
      .ex-mcq-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 3px 16px;
        padding-right: 18px;
        margin-top: 2px;
        font-size: 12.3px;
      }
      .ex-mcq-opt { padding: 1px 4px; border-radius: 3px; }
      .ex-match-subprompt { font-size: 12px; color: #334155; margin-bottom: 4px; }
      .ex-match-table {
        width: 100%;
        border-collapse: collapse;
        margin: 4px 0 8px;
        font-size: 12.5px;
      }
      .ex-match-table th, .ex-match-table td {
        border: 1.2px solid #0f172a;
        padding: 4px 8px;
        vertical-align: middle;
      }
      .ex-match-table thead th {
        background: #f1f5f9;
        font-weight: 800;
        text-align: center;
      }
      .ex-match-mid { text-align: center; white-space: nowrap; font-weight: 700; }
      .ex-blank-row { display: flex; align-items: baseline; gap: 5px; font-size: 12.8px; }
      .ex-blank-text { flex: 1; }
      .ex-blank-slot {
        display: inline-block;
        min-width: 72px;
        border-bottom: 1.2px dotted #334155;
        margin: 0 3px;
      }
      .ex-blank-tail {
        display: inline-block;
        min-width: 110px;
        border-bottom: 1.2px dotted #334155;
        margin-right: 4px;
      }
      .ex-short-list { display: flex; flex-direction: column; gap: 7px; }
      .ex-short-item { break-inside: avoid; }
      .ex-short-head { font-weight: 600; font-size: 12.8px; }
      .ex-item-marks { font-size: 11px; color: #475569; margin-right: 4px; }
      .ex-answer-line {
        height: 20px;
        border-bottom: 1.1px dotted #475569;
        margin-top: 2px;
      }
      .ex-key-ans { color: #047857; font-weight: 800; }
      .ex-key-inline { color: #047857; font-weight: 800; text-decoration: underline; padding: 0 3px; }
      .ex-key-opt { background: #dcfce7; color: #166534; font-weight: 800; }
      .ex-key-line { color: #047857; font-weight: 700; font-size: 11.8px; padding-top: 2px; }
      .ex-formula-box {
        display: inline-block;
        align-self: flex-start;
        margin: 4px 18px 4px 0;
        padding: 3px 10px;
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        font-family: "Cambria Math", "STIX Two Math", "Times New Roman", serif;
        font-size: 1.05em;
        letter-spacing: 0.3px;
      }
      .ex-q-img-wrap {
        margin: 5px 18px 6px 0;
      }
      .ex-q-img {
        max-height: 120px;
        max-width: 280px;
        object-fit: contain;
        border: 1px solid #cbd5e1;
        border-radius: 4px;
        padding: 2px;
        background: #fff;
      }
      .ex-school-logo {
        max-height: 58px;
        max-width: 90px;
        object-fit: contain;
        display: block;
        margin: 0 auto;
      }
      .ex-bundle-break {
        page-break-after: always;
        break-after: page;
        margin-bottom: 18px;
      }
      .ex-bundle-break:last-child {
        page-break-after: auto;
        break-after: auto;
        margin-bottom: 0;
      }
      .ex-footer {
        margin-top: auto;
        padding-top: 10px;
        position: relative;
        z-index: 1;
      }
      .ex-closing {
        text-align: center;
        font-weight: 800;
        font-size: 12.8px;
        border-top: 1.5px solid #0f172a;
        padding-top: 6px;
        margin: ${isGeo || isRibbon ? '0 28px 10px' : '0 0 10px'};
      }
      .ex-sigs {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 20px;
        font-size: 12.5px;
        font-weight: 700;
        padding: ${isGeo || isRibbon ? '0 36px 4px' : '0 6px'};
      }
      .ex-sig-item { display: flex; align-items: baseline; gap: 5px; min-width: 190px; }
      .ex-sig-dots { flex: 1; border-bottom: 1.2px dotted #334155; }
      @media print {
        .ex-sheet {
          min-height: 266mm;
          box-shadow: none;
        }
        .ex-bundle-break {
          margin-bottom: 0;
        }
      }
    </style>
  `;
}

export function renderExamPaperTemplateHtml(params: {
  paper: ExamPaper;
  schoolName: string;
  gradeName: string;
  subjectName: string;
  academicYear: string;
  templateId?: ExamTemplateId;
  model?: ExamModelCode;
  answerKey?: boolean;
  governorateFallback?: string;
  directorateFallback?: string;
  schoolLogoDataUrl?: string;
  fontSizePt?: number;
  lineSpacing?: number;
  skipStyleTag?: boolean;
}): string {
  const { paper, schoolName, gradeName, subjectName, academicYear } = params;
  const templateId: ExamTemplateId = params.templateId || paper.templateId || 'yemeni_geometric';
  const model: ExamModelCode = params.model || 'A';
  const answerKey = Boolean(params.answerKey);

  const fontSizePt = Math.max(10, Math.min(18, Number(params.fontSizePt ?? paper.fontSizePt) || 13.5));
  const lineSpacing = Math.max(1.2, Math.min(2.1, Number(params.lineSpacing ?? paper.lineSpacing) || 1.55));
  const safeLogo = paper.showSchoolLogo === false ? null : isSafeExamImageSrc(params.schoolLogoDataUrl);

  const gov = paper.governorate?.trim() || params.governorateFallback || '................';
  const dir = paper.directorate?.trim() || params.directorateFallback || '................';
  const examRound = paper.examRound?.trim() || 'الأول';
  const examDate = paper.examDate?.trim() || '.... / .... / 202.. م';
  const sectionLabel = paper.sectionLabel?.trim() || '........';
  const instructionLine =
    paper.instructionLine?.trim() ||
    (templateId === 'yemeni_ribbon'
      ? '« أجب عن الأسئلة الآتية مستعيناً بالله »'
      : '« استعن بالله وأجب عن جميع الأسئلة الآتية »');
  const closingLine =
    paper.closingLine?.trim() ||
    (templateId === 'yemeni_ribbon'
      ? 'انتهت الأسئلة .. مع تمنياتنا لجميع الطلاب بالتوفيق والنجاح'
      : 'انتهت الأسئلة .. مع تمنياتنا لكم بالتوفيق والنجاح');

  const totalMarks = paper.questions.reduce((acc, q) => acc + Math.max(0, Number(q.marks) || 0), 0);
  const displayTotal = paper.questions.length ? totalMarks : paper.maxScore;

  const grouped = groupQuestionsForPaper(paper, model);
  const sectionsHtml = grouped.length
    ? grouped
        .map((sec, sIdx) => {
          const secMarks = sec.questions.reduce((sum, q) => sum + Math.max(0, Number(q.marks) || 0), 0);
          const ord = ARABIC_ORDINALS[sIdx] || `السؤال ${sIdx + 1}`;
          return `
            <section class="ex-section">
              <div class="ex-section-head">
                <div>${ord}: ${escapeHtml(SECTION_INSTRUCTIONS[sec.type])}</div>
                <div class="ex-section-marks tabular-nums">(${secMarks} درجة)</div>
              </div>
              ${renderSectionBody(sec.type, sec.questions, paper, model, answerKey)}
            </section>
          `;
        })
        .join('')
    : `<div style="padding:24px;border:1.5px dashed #64748b;text-align:center;margin:18px 0;">
         ملف الأسئلة المرفق: <strong>${escapeHtml(paper.attachmentName || paper.attachmentUrl || 'لم تُضف أسئلة بعد')}</strong>
       </div>`;

  const bannerText = `${escapeHtml(paper.title || `اختبار ${paper.termLabel || 'الفصل الدراسي'}`)} — للعام الدراسي ${escapeHtml(academicYear)}`;

  const cornersHtml =
    templateId === 'yemeni_geometric'
      ? (['tr', 'tl', 'br', 'bl'] as const).map((p) => renderCornerOrnamentSvg('geometric', p)).join('')
      : templateId === 'yemeni_ribbon'
        ? (['tr', 'tl', 'br', 'bl'] as const).map((p) => renderCornerOrnamentSvg('ribbon', p)).join('') +
          `<span class="ex-side-diamond r" aria-hidden="true"></span><span class="ex-side-diamond l" aria-hidden="true"></span>`
        : '';

  const crestHtml = safeLogo
    ? `<img src="${safeLogo}" alt="شعار المدرسة" class="ex-school-logo" />`
    : renderEagleEmblemSvg();

  return `
    ${params.skipStyleTag ? '' : getScopedTemplateCss(templateId)}
    <div class="ex-sheet" dir="rtl" data-exam-template="${escapeHtml(templateId)}" data-exam-model="${escapeHtml(model)}" style="font-size:${fontSizePt}px;line-height:${lineSpacing};">
      ${cornersHtml}

      <header class="ex-header-grid">
        <div class="ex-hdr-box ex-hdr-right">
          <div class="ex-hdr-republic">الجمهورية اليمنية</div>
          <div class="ex-hdr-ministry">وزارة التربية والتعليم</div>
          <div class="ex-hdr-line"><span>مكتب التربية بمحافظة:</span> <strong>${escapeHtml(gov)}</strong></div>
          <div class="ex-hdr-line"><span>إدارة التربية بمديرية:</span> <strong>${escapeHtml(dir)}</strong></div>
          <div class="ex-hdr-line"><span>مدرسة:</span> <strong>${escapeHtml(schoolName)}</strong></div>
        </div>

        <div class="ex-hdr-center">
          ${crestHtml}
          <div class="ex-basmala">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;">
            <span class="ex-model-chip">${escapeHtml(EXAM_MODEL_LABELS[model])}</span>
            ${answerKey ? `<span class="ex-key-badge">نموذج الإجابة</span>` : ''}
          </div>
        </div>

        <div class="ex-hdr-box">
          <div class="ex-hdr-line"><span>المادة:</span> <strong>${escapeHtml(subjectName)}</strong></div>
          <div class="ex-hdr-line"><span>الصف / الشعبة:</span> <strong>${escapeHtml(gradeName)} (${escapeHtml(sectionLabel)})</strong></div>
          <div class="ex-hdr-line"><span>الفصل الدراسي:</span> <strong>${escapeHtml(paper.termLabel || '—')}</strong></div>
          <div class="ex-hdr-line"><span>الزمن:</span> <strong>${paper.durationMinutes} دقيقة</strong> &nbsp;|&nbsp; <span>الدرجة:</span> <strong>${displayTotal}</strong></div>
          <div class="ex-hdr-line"><span>التاريخ:</span> <strong>${escapeHtml(examDate)}</strong></div>
        </div>
      </header>

      <div class="ex-ribbon-wrap">
        <div class="ex-ribbon-banner">
          <span class="ex-ribbon-end" aria-hidden="true">◈</span>
          <span>${bannerText}${examRound ? ` · الدور: ${escapeHtml(examRound)}` : ''}</span>
          <span class="ex-ribbon-end" aria-hidden="true">◈</span>
        </div>
      </div>

      <div class="ex-student-bar">
        <div class="ex-student-field"><span>اسم الطالب / الطالبة:</span><span class="ex-student-dots"></span></div>
        <div class="ex-student-field"><span>رقم الجلوس:</span><span class="ex-student-dots"></span></div>
        <div class="ex-student-field"><span>الشعبة:</span><span class="ex-student-dots"></span></div>
      </div>

      ${renderDiamondDivider(escapeHtml(instructionLine), 'inst')}

      <main class="ex-body">
        ${sectionsHtml}
      </main>

      <footer class="ex-footer">
        <div class="ex-closing">${escapeHtml(closingLine)}</div>
        <div class="ex-sigs">
          <div class="ex-sig-item">
            <span>معلم/ة المادة:</span>
            ${paper.teacherName ? `<strong>${escapeHtml(paper.teacherName)}</strong>` : `<span class="ex-sig-dots"></span>`}
          </div>
          <div class="ex-sig-item">
            <span>مدير المدرسة:</span>
            ${paper.principalName?.trim() ? `<strong>${escapeHtml(paper.principalName.trim())}</strong>` : `<span class="ex-sig-dots"></span>`}
          </div>
        </div>
      </footer>
    </div>
  `;
}

export function renderExamPaperBundleHtml(params: {
  paper: ExamPaper;
  schoolName: string;
  gradeName: string;
  subjectName: string;
  academicYear: string;
  templateId?: ExamTemplateId;
  models: ExamModelCode[];
  includeAnswerKeys: boolean;
  governorateFallback?: string;
  directorateFallback?: string;
  schoolLogoDataUrl?: string;
  fontSizePt?: number;
  lineSpacing?: number;
}): string {
  const templateId: ExamTemplateId = params.templateId || params.paper.templateId || 'yemeni_geometric';
  const models = params.models.length ? params.models : (['A'] as ExamModelCode[]);
  const pages: string[] = [];
  for (const m of models) {
    pages.push(
      `<div class="ex-bundle-break">${renderExamPaperTemplateHtml({
        ...params,
        templateId,
        model: m,
        answerKey: false,
        skipStyleTag: true,
      })}</div>`
    );
    if (params.includeAnswerKeys) {
      pages.push(
        `<div class="ex-bundle-break">${renderExamPaperTemplateHtml({
          ...params,
          templateId,
          model: m,
          answerKey: true,
          skipStyleTag: true,
        })}</div>`
      );
    }
  }
  return `${getScopedTemplateCss(templateId)}${pages.join('')}`;
}
