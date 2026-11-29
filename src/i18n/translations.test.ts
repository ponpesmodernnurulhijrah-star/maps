import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCALE_OPTIONS,
  TRANSLATIONS,
  getLocaleOption,
  tFormat,
  type TranslationStrings,
} from './translations';

test('all 8 locales define every translation key cleanly', () => {
  const baseKeys = Object.keys(TRANSLATIONS.en) as Array<keyof TranslationStrings>;
  assert.equal(LOCALE_OPTIONS.length, 8);
  for (const loc of LOCALE_OPTIONS) {
    const dict = TRANSLATIONS[loc.code];
    assert.ok(dict, `Missing dictionary for ${loc.code}`);
    for (const key of baseKeys) {
      assert.equal(
        typeof dict[key],
        'string',
        `Expected string for ${loc.code}.${key}`
      );
      assert.ok(
        dict[key].trim().length > 0,
        `Empty translation for ${loc.code}.${key}`
      );
    }
  }
});

test('tFormat interpolates named placeholders and getLocaleOption returns RTL for Arabic', () => {
  assert.equal(
    tFormat(TRANSLATIONS.id.walkFromStop, { n: 3 }),
    'Jalan dari Perhentian 3'
  );
  assert.equal(
    tFormat(TRANSLATIONS.en.returnWalkTo, { name: 'Coit Tower' }),
    'Return walk to Coit Tower'
  );
  assert.equal(getLocaleOption('ar').dir, 'rtl');
  assert.equal(getLocaleOption('id').googleLang, 'id');
});
