import { icon } from './icons';
import { escapeHtml, normalizeArabic } from './logic';
import { closeModal, openModal, showToast } from './shell';

export interface QuickEntryItem<T = unknown> {
  id: string;
  label: string;
  sublabel?: string;
  searchText?: string;
  data: T;
}

export interface QuickEntrySaveResult {
  ok: boolean;
  message?: string;
  error?: string;
}

export interface QuickEntryControls {
  rerenderCurrent: () => void;
  setNotice: (text: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  goToId: (id: string) => void;
  close: () => void;
}

export interface QuickEntryModalOptions<T> {
  title: string;
  items: QuickEntryItem<T>[];
  initialId?: string;
  maxWidth?: string;
  searchPlaceholder?: string;
  saveLabel?: string;
  saveNextLabel?: string;
  readOnly?: boolean;
  renderBody: (item: QuickEntryItem<T>, controls: QuickEntryControls) => string;
  bindBody?: (bodyEl: HTMLElement, item: QuickEntryItem<T>, controls: QuickEntryControls) => void;
  onSave?: (item: QuickEntryItem<T>, bodyEl: HTMLElement) => QuickEntrySaveResult | boolean;
  getHeaderMeta?: (item: QuickEntryItem<T>) => string;
}

/**
 * Arabic-aware search helper for quick-entry record jumping.
 * Intentionally searches only `label`, `sublabel`, and `searchText`
 * so blind-entry screens can omit names/seats safely.
 */
export function filterQuickEntryItems<T>(
  items: QuickEntryItem<T>[],
  query: string
): QuickEntryItem<T>[] {
  const q = normalizeArabic(query.trim().toLowerCase());
  if (!q) return items;
  return items.filter((item) => {
    const hay = normalizeArabic(
      `${item.label} ${item.sublabel || ''} ${item.searchText || ''}`.toLowerCase()
    );
    return hay.includes(q);
  });
}

/**
 * Computes the next clamped index inside a quick-entry item list.
 */
export function getNextQuickEntryIndex(
  currentIndex: number,
  delta: number,
  length: number
): number {
  if (length <= 0) return -1;
  const next = currentIndex + delta;
  if (next < 0) return 0;
  if (next >= length) return length - 1;
  return next;
}

/**
 * Formats an Arabic-friendly counter string like "3 / 24" (or "0 / 0" when empty).
 */
export function formatQuickEntryProgress(index: number, total: number): string {
  if (total <= 0 || index < 0) return '0 / 0';
  return `${index + 1} / ${total}`;
}

export function openQuickEntryModal<T>(options: QuickEntryModalOptions<T>): void {
  const { items } = options;
  if (!items.length) {
    showToast('لا توجد سجلات متاحة للفتح حالياً');
    return;
  }

  let currentIndex = options.initialId
    ? Math.max(0, items.findIndex((it) => it.id === options.initialId))
    : 0;
  let searchQuery = '';

  const dialog = openModal(
    options.title,
    `
      <div class="qe-shell">
        <div class="qe-nav-bar">
          <div class="qe-search-wrap">
            <input
              id="qe-search"
              type="search"
              class="ctrl"
              placeholder="${escapeHtml(options.searchPlaceholder || 'ابحث للانتقال إلى سجل آخر...')}"
              aria-label="${escapeHtml(options.searchPlaceholder || 'بحث للانتقال إلى سجل آخر')}"
              autocomplete="off"
            />
            <div class="qe-search-results" id="qe-search-results" role="listbox"></div>
          </div>
          <div class="qe-pager">
            <button type="button" class="btn btn-sm" id="qe-prev" aria-label="السجل السابق">
              ${icon('arrowRight', 14)}
              <span>السابق</span>
            </button>
            <span class="qe-counter tabular-nums" id="qe-counter"></span>
            <button type="button" class="btn btn-sm" id="qe-next" aria-label="السجل التالي">
              <span>التالي</span>
              ${icon('arrowLeft', 14)}
            </button>
          </div>
        </div>

        <div class="qe-record-head" id="qe-record-head"></div>
        <div id="qe-notice" class="qe-notice" style="display:none;" role="status"></div>
        <div id="qe-body" class="qe-body"></div>

        <div class="qe-footer">
          <button type="button" class="btn btn-sm" id="qe-close">إغلاق</button>
          ${
            options.readOnly
              ? ''
              : `
                <div class="toolbar-group">
                  <button type="button" class="btn btn-sm" id="qe-save">${escapeHtml(options.saveLabel || 'حفظ')}</button>
                  <button type="button" class="btn btn-sm btn-primary" id="qe-save-next">${escapeHtml(options.saveNextLabel || 'حفظ والتالي')}</button>
                </div>
              `
          }
        </div>
      </div>
    `,
    options.maxWidth || '680px'
  );

  if (!dialog) return;

  const searchInput = dialog.querySelector<HTMLInputElement>('#qe-search');
  const searchResults = dialog.querySelector<HTMLElement>('#qe-search-results');
  const prevBtn = dialog.querySelector<HTMLButtonElement>('#qe-prev');
  const nextBtn = dialog.querySelector<HTMLButtonElement>('#qe-next');
  const counterEl = dialog.querySelector<HTMLElement>('#qe-counter');
  const recordHead = dialog.querySelector<HTMLElement>('#qe-record-head');
  const noticeEl = dialog.querySelector<HTMLElement>('#qe-notice');
  const bodyEl = dialog.querySelector<HTMLElement>('#qe-body');
  const closeBtn = dialog.querySelector<HTMLButtonElement>('#qe-close');
  const saveBtn = dialog.querySelector<HTMLButtonElement>('#qe-save');
  const saveNextBtn = dialog.querySelector<HTMLButtonElement>('#qe-save-next');

  const setNotice = (text: string, tone: 'info' | 'success' | 'warning' | 'danger' = 'info') => {
    if (!noticeEl) return;
    if (!text) {
      noticeEl.style.display = 'none';
      noticeEl.textContent = '';
      return;
    }
    noticeEl.style.display = 'block';
    noticeEl.className = `qe-notice notice-banner notice-${tone}`;
    noticeEl.textContent = text;
  };

  const closeSearchList = () => {
    searchResults?.classList.remove('open');
  };

  const renderSearchList = () => {
    if (!searchResults) return;
    const q = searchQuery.trim();
    if (!q) {
      searchResults.innerHTML = '';
      closeSearchList();
      return;
    }
    const matches = filterQuickEntryItems(items, q).slice(0, 12);
    if (!matches.length) {
      searchResults.innerHTML = `<div class="qe-search-empty">لا توجد نتائج مطابقة</div>`;
    } else {
      searchResults.innerHTML = matches
        .map(
          (m) => `
          <button type="button" class="qe-search-item" data-qe-pick-id="${escapeHtml(m.id)}" role="option">
            <strong>${escapeHtml(m.label)}</strong>
            ${m.sublabel ? `<span class="meta-line">${escapeHtml(m.sublabel)}</span>` : ''}
          </button>
        `
        )
        .join('');
    }
    searchResults.classList.add('open');

    searchResults.querySelectorAll<HTMLButtonElement>('[data-qe-pick-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = items.findIndex((it) => it.id === btn.dataset.qePickId);
        if (idx >= 0) {
          currentIndex = idx;
          searchQuery = '';
          if (searchInput) searchInput.value = '';
          closeSearchList();
          renderCurrent();
        }
      });
    });
  };

  const controls: QuickEntryControls = {
    rerenderCurrent: () => renderCurrent(),
    setNotice,
    goToId: (id: string) => {
      const idx = items.findIndex((it) => it.id === id);
      if (idx >= 0) {
        currentIndex = idx;
        renderCurrent();
      }
    },
    close: () => closeModal(),
  };

  const renderCurrent = () => {
    const item = items[currentIndex];
    if (!item || !bodyEl) return;

    if (counterEl) {
      counterEl.textContent = formatQuickEntryProgress(currentIndex, items.length);
    }
    if (prevBtn) prevBtn.disabled = currentIndex <= 0;
    if (nextBtn) nextBtn.disabled = currentIndex >= items.length - 1;
    if (saveNextBtn) {
      saveNextBtn.textContent =
        currentIndex >= items.length - 1
          ? options.saveLabel || 'حفظ وإنهاء'
          : options.saveNextLabel || 'حفظ والتالي';
    }
    if (recordHead) {
      const extraMeta = options.getHeaderMeta ? options.getHeaderMeta(item) : '';
      recordHead.innerHTML = `
        <div class="qe-record-title">
          <strong>${escapeHtml(item.label)}</strong>
          ${item.sublabel ? `<span class="meta-line">${escapeHtml(item.sublabel)}</span>` : ''}
        </div>
        ${extraMeta ? `<div class="qe-record-extra">${extraMeta}</div>` : ''}
      `;
    }

    setNotice('');
    bodyEl.innerHTML = options.renderBody(item, controls);
    options.bindBody?.(bodyEl, item, controls);
  };

  const runSave = (advance: boolean) => {
    if (!bodyEl || !options.onSave) {
      if (advance && currentIndex < items.length - 1) {
        currentIndex = getNextQuickEntryIndex(currentIndex, 1, items.length);
        renderCurrent();
      }
      return;
    }
    const item = items[currentIndex];
    const rawResult = options.onSave(item, bodyEl);
    const result: QuickEntrySaveResult =
      typeof rawResult === 'boolean' ? { ok: rawResult } : rawResult;

    if (!result.ok) {
      setNotice(result.error || 'تعذر الحفظ — تحقق من القيم المدخلة', 'danger');
      return;
    }

    if (advance && currentIndex < items.length - 1) {
      currentIndex = getNextQuickEntryIndex(currentIndex, 1, items.length);
      renderCurrent();
      if (result.message) setNotice(result.message, 'success');
    } else {
      if (result.message) showToast(result.message);
      if (advance) {
        closeModal();
      } else {
        renderCurrent();
        if (result.message) setNotice(result.message, 'success');
      }
    }
  };

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderSearchList();
  });
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const matches = filterQuickEntryItems(items, searchQuery);
      if (matches.length >= 1) {
        e.preventDefault();
        const idx = items.findIndex((it) => it.id === matches[0].id);
        if (idx >= 0) {
          currentIndex = idx;
          searchQuery = '';
          searchInput.value = '';
          closeSearchList();
          renderCurrent();
        }
      }
    } else if (e.key === 'Escape') {
      closeSearchList();
    }
  });

  prevBtn?.addEventListener('click', () => {
    const nextIdx = getNextQuickEntryIndex(currentIndex, -1, items.length);
    if (nextIdx !== currentIndex) {
      currentIndex = nextIdx;
      renderCurrent();
    }
  });
  nextBtn?.addEventListener('click', () => {
    const nextIdx = getNextQuickEntryIndex(currentIndex, 1, items.length);
    if (nextIdx !== currentIndex) {
      currentIndex = nextIdx;
      renderCurrent();
    }
  });
  closeBtn?.addEventListener('click', closeModal);
  saveBtn?.addEventListener('click', () => runSave(false));
  saveNextBtn?.addEventListener('click', () => runSave(true));

  renderCurrent();
}
