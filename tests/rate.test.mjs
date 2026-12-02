import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as R from '../js/rate.js';

test('rating words map to the % of calories counted as healthy', () => {
  assert.deepEqual(R.RATINGS.map((r) => `${r.label}=${r.score}`), ['Very bad=0', 'Bad=25', 'OK=50', 'Good=75', 'Amazing=100']);
  assert.equal(R.ratingLabel(null), 'Unrated');
  assert.equal(R.ratingLabel(93), 'Amazing'); // off-grid scores from older versions show the nearest word
  assert.equal(R.ratingLabel(60), 'OK');
  assert.equal(R.splitText(75), 'counts 75% healthy · 25% unhealthy');
});
