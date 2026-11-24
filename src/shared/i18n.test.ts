import assert from 'node:assert/strict';
import test from 'node:test';
import { getSiteTranslations, normalizeLanguageCode } from './i18n';

test('normalizeLanguageCode defaults unknown values safely to Indonesian (id) and accepts en', () => {
  assert.equal(normalizeLanguageCode(undefined), 'id');
  assert.equal(normalizeLanguageCode(null), 'id');
  assert.equal(normalizeLanguageCode('fr'), 'id');
  assert.equal(normalizeLanguageCode('en'), 'en');
  assert.equal(normalizeLanguageCode('id'), 'id');
});

test('getSiteTranslations returns complete bilingual copy for EN and ID', () => {
  const en = getSiteTranslations('en');
  const id = getSiteTranslations('id');

  assert.equal(en.langCode, 'en');
  assert.equal(id.langCode, 'id');
  assert.equal(en.nav.home, 'Home');
  assert.equal(id.nav.home, 'Beranda');
  assert.equal(en.hero.headline, 'Natural Goodness for Better Living.');
  assert.equal(id.hero.headline, 'Kebaikan Alami untuk Hidup Lebih Baik.');
  assert.equal(en.home.philosophy.length, 5);
  assert.equal(id.home.philosophy.length, 5);
  assert.equal(en.home.standards.length, 6);
  assert.equal(id.home.standards.length, 6);
  assert.equal(en.ecosystemDiagram.steps.length, 5);
  assert.equal(id.ecosystemDiagram.steps.length, 5);
});
