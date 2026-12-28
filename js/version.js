// Beim Veröffentlichen trägt scripts/deploy.mjs hier und in version.txt die Version ein.
export const VERSION = '1.14-2026-12-28-9c556cb';

/** „1.12-2026-12-28-abc1234“ wird zu Nummer und Datum. */
export function describe(version = VERSION) {
  const m = /^(\d+\.\d+)-(\d{4})-(\d\d)-(\d\d)-/.exec(version);
  return m ? { number: m[1], date: `${m[4]}.${m[3]}.${m[2]}` } : { number: version, date: null };
}
