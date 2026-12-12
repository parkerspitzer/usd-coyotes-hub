import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyThemeToDocument,
  isValidTheme,
  resolveInitialTheme,
} from '../../src/hooks/useTheme.js';

test('isValidTheme accepts only light and dark', () => {
  assert.equal(isValidTheme('light'), true);
  assert.equal(isValidTheme('dark'), true);
  assert.equal(isValidTheme('blue'), false);
  assert.equal(isValidTheme(''), false);
  assert.equal(isValidTheme(null), false);
  assert.equal(isValidTheme(undefined), false);
});

test('resolveInitialTheme prefers a stored choice, then the system preference', () => {
  assert.equal(resolveInitialTheme({ stored: 'dark', prefersDark: false }), 'dark');
  assert.equal(resolveInitialTheme({ stored: 'light', prefersDark: true }), 'light');
  assert.equal(resolveInitialTheme({ stored: 'nope', prefersDark: true }), 'dark');
  assert.equal(resolveInitialTheme({ stored: null, prefersDark: false }), 'light');
  assert.equal(resolveInitialTheme({}), 'light');
});

test('applyThemeToDocument sets the root theme and color scheme', () => {
  const doc = { documentElement: { dataset: {}, style: {} } };
  applyThemeToDocument('dark', doc);
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.documentElement.style.colorScheme, 'dark');

  applyThemeToDocument('light', doc);
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.documentElement.style.colorScheme, 'light');

  applyThemeToDocument('system', doc);
  assert.equal(doc.documentElement.dataset.theme, 'light');
});
