import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterQuickEntryItems,
  formatQuickEntryProgress,
  getNextQuickEntryIndex,
  type QuickEntryItem,
} from './quickEntryModal';

const sampleItems: QuickEntryItem<{ secret: string }>[] = [
  { id: 's1', label: 'أحمد محمد علي', sublabel: '10/أ', searchText: '1001', data: { secret: '4821' } },
  { id: 's2', label: 'إبراهيم خالد', sublabel: '10/ب', searchText: '1002', data: { secret: '4905' } },
  { id: 's3', label: 'عمر طارق حسن', sublabel: '11/أ', searchText: '1003', data: { secret: '5102' } },
];

test('filterQuickEntryItems matches Arabic normalized names and searchText', () => {
  assert.equal(filterQuickEntryItems(sampleItems, '').length, 3);
  assert.deepEqual(
    filterQuickEntryItems(sampleItems, 'احمد').map((x) => x.id),
    ['s1']
  );
  assert.deepEqual(
    filterQuickEntryItems(sampleItems, 'ابراهيم').map((x) => x.id),
    ['s2']
  );
  assert.deepEqual(
    filterQuickEntryItems(sampleItems, '1003').map((x) => x.id),
    ['s3']
  );
  assert.equal(filterQuickEntryItems(sampleItems, 'غير موجود').length, 0);
});

test('filterQuickEntryItems respects blind mode when names are omitted', () => {
  const blindItems: QuickEntryItem<{ studentId: string }>[] = [
    { id: 'r1', label: '#4821', searchText: '4821', data: { studentId: 's1' } },
    { id: 'r2', label: '#4905', searchText: '4905', data: { studentId: 's2' } },
  ];
  assert.equal(filterQuickEntryItems(blindItems, 'أحمد').length, 0);
  assert.deepEqual(
    filterQuickEntryItems(blindItems, '4905').map((x) => x.id),
    ['r2']
  );
});

test('getNextQuickEntryIndex clamps safely at list boundaries', () => {
  assert.equal(getNextQuickEntryIndex(0, -1, 3), 0);
  assert.equal(getNextQuickEntryIndex(0, 1, 3), 1);
  assert.equal(getNextQuickEntryIndex(2, 1, 3), 2);
  assert.equal(getNextQuickEntryIndex(2, -1, 3), 1);
  assert.equal(getNextQuickEntryIndex(0, 1, 0), -1);
});

test('formatQuickEntryProgress formats 1-based counter and empty states', () => {
  assert.equal(formatQuickEntryProgress(0, 24), '1 / 24');
  assert.equal(formatQuickEntryProgress(2, 5), '3 / 5');
  assert.equal(formatQuickEntryProgress(0, 0), '0 / 0');
  assert.equal(formatQuickEntryProgress(-1, 5), '0 / 0');
});
