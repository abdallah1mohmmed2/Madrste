import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIDEBAR_STORAGE_KEY,
  getSidebarToggleMeta,
  readSidebarCollapsed,
  writeSidebarCollapsed,
  type StorageLike,
} from './layoutPrefs';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test('defaults to expanded sidebar when unset or storage unavailable', () => {
  assert.equal(readSidebarCollapsed(null), false);
  assert.equal(readSidebarCollapsed(createMemoryStorage()), false);
});

test('persists collapsed and expanded sidebar states accurately', () => {
  const storage = createMemoryStorage();
  assert.equal(writeSidebarCollapsed(true, storage), true);
  assert.equal(storage.getItem(SIDEBAR_STORAGE_KEY), '1');
  assert.equal(readSidebarCollapsed(storage), true);

  assert.equal(writeSidebarCollapsed(false, storage), false);
  assert.equal(storage.getItem(SIDEBAR_STORAGE_KEY), '0');
  assert.equal(readSidebarCollapsed(storage), false);
});

test('returns accurate Arabic accessibility labels and aria-expanded values', () => {
  const expandedMeta = getSidebarToggleMeta(false);
  assert.equal(expandedMeta.expanded, 'true');
  assert.equal(expandedMeta.label, 'إخفاء القائمة الجانبية');

  const collapsedMeta = getSidebarToggleMeta(true);
  assert.equal(collapsedMeta.expanded, 'false');
  assert.equal(collapsedMeta.label, 'إظهار القائمة الجانبية');
});

test('handles throwing storage gracefully', () => {
  const brokenStorage: StorageLike = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(readSidebarCollapsed(brokenStorage), false);
  assert.equal(writeSidebarCollapsed(true, brokenStorage), true);
});
