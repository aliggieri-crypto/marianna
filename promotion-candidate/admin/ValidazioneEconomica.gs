function validaGiornoEconomico_(s) {
  if (!validDateSaldoTest_(s))
    throw new Error('Data non valida.');
}

function testoEconomico_(v, max, required) {
  const s = String(v || '').trim();
  if (s.length > max || /^[=+@]/.test(s))
    throw new Error('Testo non valido o troppo lungo.');
  return s;
}

function parseImportoEconomico_(v, allowZero, allowNegative) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (s === '' && allowZero) return 0;
  if (!/^-?\d{1,8}(?:[.,]\d{1,2})?$/.test(s))
    throw new Error('Importo non valido (massimo 2 decimali).');

  const cents = Math.round(Number(s.replace(',', '.')) * 100);

  if (!Number.isSafeInteger(cents) ||
      Math.abs(cents) > 100000000 ||
      (!allowNegative && cents < 0) ||
      (!allowZero && cents === 0))
    throw new Error('Importo fuori limite.');

  return cents;
}
