import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSLATIONS, type Lang } from './i18n';

const LANGS: Lang[] = ['en', 'mr', 'hi'];

function sortedKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value).sort();
}

test('all three languages expose exactly the same keys', () => {
  const enKeys = sortedKeys(TRANSLATIONS.en as unknown as Record<string, unknown>);
  for (const lang of LANGS) {
    assert.deepEqual(
      sortedKeys(TRANSLATIONS[lang] as unknown as Record<string, unknown>),
      enKeys,
      `${lang} key set diverges from en`
    );
  }
});

test('no translation is empty or a placeholder', () => {
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries(TRANSLATIONS[lang])) {
      if (typeof value !== 'string') continue;
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      assert.ok(!/^todo/i.test(value), `${lang}.${key} still says TODO`);
    }
  }
});

test('problem labels are complete in every language', () => {
  const expected = [
    'NO_AUTOS',
    'LIFT_BROKEN',
    'BUS_LATE',
    'OVERCHARGING',
    'DARK_EXIT',
    'WATER_LOGGING',
    'CROWDED',
    'SIGN_UNCLEAR',
    'OTHER',
  ];
  for (const lang of LANGS) {
    assert.deepEqual(sortedKeys(TRANSLATIONS[lang].problemLabels), expected.slice().sort());
  }
});

test('Devanagari languages actually use Devanagari script', () => {
  const devanagari = /[\u0900-\u097F]/;
  for (const lang of ['mr', 'hi'] as const) {
    const values = Object.entries(TRANSLATIONS[lang])
      .filter(([, value]) => typeof value === 'string')
      .map(([, value]) => value as string);
    const withScript = values.filter((value) => devanagari.test(value)).length;
    assert.ok(
      withScript / values.length > 0.5,
      `${lang} has only ${withScript}/${values.length} Devanagari strings`
    );
  }
});

test('transit keys added by the upgrade are present in all languages', () => {
  const required = [
    'metroNextTrains',
    'metroLastTrain',
    'metroServiceEnded',
    'pmpmlHeading',
    'autoFareHeading',
    'autoFareFinalLabel',
    'mapTitle',
    'fusedHeading',
    'voiceQueryHeading',
  ] as const;
  for (const lang of LANGS) {
    for (const key of required) {
      assert.ok(
        typeof TRANSLATIONS[lang][key] === 'string' && TRANSLATIONS[lang][key].length > 0,
        `${lang}.${key} missing`
      );
    }
  }
});
