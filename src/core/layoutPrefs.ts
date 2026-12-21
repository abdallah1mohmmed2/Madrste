export const SIDEBAR_STORAGE_KEY = 'ys_sidebar_collapsed_v1';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage may be unavailable in restricted contexts
  }
  return null;
}

export function readSidebarCollapsed(storage: StorageLike | null = getDefaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(
  collapsed: boolean,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (storage) {
    try {
      storage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // Ignore quota/security errors and still return requested state
    }
  }
  return collapsed;
}

export function getSidebarToggleMeta(collapsed: boolean): {
  label: string;
  expanded: 'true' | 'false';
} {
  return collapsed
    ? { label: 'إظهار القائمة الجانبية', expanded: 'false' }
    : { label: 'إخفاء القائمة الجانبية', expanded: 'true' };
}
