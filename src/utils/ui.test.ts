import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessPassword,
  cn,
  computeProgressPercent,
  formatCharCount,
  validateEmail,
  validateRequired,
} from './ui';

test('cn filters falsy values and joins classes cleanly', () => {
  assert.equal(cn('a', false, null, undefined, 'b', 'c'), 'a b c');
  assert.equal(cn('', false), '');
});

test('validateRequired returns plain-language instruction when empty', () => {
  assert.equal(validateRequired('   ', 'Observation title'), 'Enter observation title.');
  assert.equal(validateRequired('Algal bloom near outlet', 'Observation title'), undefined);
});

test('validateEmail validates presence and format', () => {
  assert.equal(validateEmail(''), 'Enter an email address.');
  assert.equal(
    validateEmail('invalid-email'),
    'Enter an email address in a valid format, such as name@example.org.',
  );
  assert.equal(validateEmail('observer@example.org'), undefined);
});

test('assessPassword enforces 10+ character rule without composition puzzles (§10.2)', () => {
  const shortPw = assessPassword('abc123');
  assert.equal(shortPw.isValid, false);
  assert.equal(shortPw.strength, 'Too short');
  assert.equal(shortPw.error, 'Use at least 10 characters.');

  const fairPw = assessPassword('alllowercase');
  assert.equal(fairPw.isValid, true);
  assert.equal(fairPw.strength, 'Fair');
  assert.equal(fairPw.error, undefined);

  const strongPw = assessPassword('clear river monitoring station');
  assert.equal(strongPw.isValid, true);
  assert.equal(strongPw.strength, 'Strong');
});

test('formatCharCount reports count and limit status', () => {
  assert.deepEqual(formatCharCount(120, 2000), {
    text: '120 / 2000 characters',
    isOverLimit: false,
  });
  assert.deepEqual(formatCharCount(2050, 2000), {
    text: '2050 / 2000 characters',
    isOverLimit: true,
  });
});

test('computeProgressPercent clamps values between 0 and 100', () => {
  assert.equal(computeProgressPercent(3, 5), 60);
  assert.equal(computeProgressPercent(-2, 5), 0);
  assert.equal(computeProgressPercent(12, 10), 100);
  assert.equal(computeProgressPercent(5, 0), 0);
});
