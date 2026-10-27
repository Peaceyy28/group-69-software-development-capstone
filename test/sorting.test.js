import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSort } from '../src/domain/sorting.js';

test('mergeSort returns a new sorted array without modifying its input', () => {
  const items = [4, 1, 3, 2];
  const original = items.slice();

  const result = mergeSort(items, (left, right) => left - right);

  assert.deepEqual(result, [1, 2, 3, 4]);
  assert.notStrictEqual(result, items);
  assert.deepEqual(items, original);
});

test('mergeSort is stable when the comparator considers entries equal', () => {
  const items = [
    { key: 2, order: 'first' },
    { key: 1, order: 'middle' },
    { key: 2, order: 'second' },
    { key: 2, order: 'third' },
  ];

  const result = mergeSort(items, (left, right) => left.key - right.key);

  assert.deepEqual(result.map((item) => item.order), ['middle', 'first', 'second', 'third']);
});

test('mergeSort handles an empty list and returns a distinct list', () => {
  const items = [];
  const result = mergeSort(items, () => 0);

  assert.deepEqual(result, []);
  assert.notStrictEqual(result, items);
});
