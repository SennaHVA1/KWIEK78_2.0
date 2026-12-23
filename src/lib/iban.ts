/**
 * Controleert een IBAN op vorm en controlegetal (mod 97). Wordt gebruikt in de
 * browser en in functions/api/clubvan78.ts, zodat een tikfout meteen opvalt en
 * niet pas bij de incasso in november.
 */
export function ibanKlopt(invoer: string): boolean {
  const iban = invoer.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  if (iban.startsWith('NL') && !/^NL\d{2}[A-Z]{4}\d{10}$/.test(iban)) return false;

  let rest = 0;
  for (const teken of iban.slice(4) + iban.slice(0, 4)) {
    const waarde = parseInt(teken, 36);
    rest = (rest * (waarde > 9 ? 100 : 10) + waarde) % 97;
  }
  return rest === 1;
}
