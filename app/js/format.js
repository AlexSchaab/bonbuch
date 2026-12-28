const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
export const formatEuro = (cents) => euro.format(cents / 100);
export const formatInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
export const formatDate = (iso) => iso.split('-').reverse().join('.');
export const formatBytes = (n) => (n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1).replace('.', ',')} MB`);
export const vatTotal = (r) => (r.vat[19] ?? 0) + (r.vat[7] ?? 0);
