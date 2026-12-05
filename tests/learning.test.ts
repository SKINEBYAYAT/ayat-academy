import test from 'node:test';
import assert from 'node:assert/strict';
import { isLessonAccessible, isVideoCompletionEligible, progressStats } from '../src/lib/learning/service';

test('progress percentage counts required lessons only', () => {
  const lessons = [
    { _id: 'a', required: true },
    { _id: 'b', required: true },
    { _id: 'c', required: false },
  ];

  assert.deepEqual(progressStats(lessons, []), {
    lessonCount: 2,
    completedCount: 0,
    percentage: 0,
  });

  assert.deepEqual(progressStats(lessons, ['a']), {
    lessonCount: 2,
    completedCount: 1,
    percentage: 50,
  });

  assert.deepEqual(progressStats(lessons, ['a', 'b']), {
    lessonCount: 2,
    completedCount: 2,
    percentage: 100,
  });

  assert.deepEqual(progressStats(lessons, ['c']), {
    requiredCount: 2,
    completedRequired: 0,
    percentage: 0,
  });
});

test('progress ignores duplicate completed lesson ids', () => {
  const lessons = [{ _id: 'a', required: true }, { _id: 'b', required: true }];
  assert.equal(progressStats(lessons, ['a', 'a', 'a']).percentage, 50);
});


test('lesson unlock policy blocks skipping required lessons and later bonus lessons', () => {
  const lessons = [
    { _id: 'a', required: true },
    { _id: 'bonus', required: false },
    { _id: 'b', required: true },
    { _id: 'c', required: true },
  ];
  assert.equal(isLessonAccessible(lessons, [], 'a'), true);
  assert.equal(isLessonAccessible(lessons, [], 'bonus'), false);
  assert.equal(isLessonAccessible(lessons, [], 'b'), false);
  assert.equal(isLessonAccessible(lessons, ['a'], 'bonus'), true);
  assert.equal(isLessonAccessible(lessons, ['a'], 'b'), true);
  assert.equal(isLessonAccessible(lessons, ['a', 'b'], 'c'), true);
  assert.equal(isLessonAccessible(lessons, ['a', 'b', 'c'], 'bonus'), true);
  assert.equal(isLessonAccessible(lessons, ['a'], 'missing'), false);
});


test('video lessons require a measured watch threshold before completion', () => {
  assert.equal(isVideoCompletionEligible({ videoAssetId: 'mux:abc', durationSeconds: 100 }, 79), false);
  assert.equal(isVideoCompletionEligible({ videoAssetId: 'mux:abc', durationSeconds: 100 }, 80), true);
  assert.equal(isVideoCompletionEligible({ videoAssetId: 'mux:abc' }, 1000), false);
  assert.equal(isVideoCompletionEligible({ durationSeconds: 100 }, 0), true);
});
