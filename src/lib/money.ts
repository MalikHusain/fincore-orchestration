/**
 * Financial formatting & integer minor-unit (paise) helpers.
 * All FINCORE currency calculations use integer paise (1 INR = 100 paise)
 * to eliminate IEEE-754 floating-point rounding drift.
 */

export function formatInrFromPaise(paise: number, options?: { showSign?: boolean }): string {
  const isNegative = paise < 0;
  const absPaise = Math.abs(Math.trunc(paise));
  const rupees = absPaise / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);

  if (isNegative) return `-${formatted}`;
  if (options?.showSign && paise > 0) return `+${formatted}`;
  return formatted;
}

export function formatCompactInr(paise: number): string {
  const rupees = Math.trunc(paise) / 100;
  if (Math.abs(rupees) >= 10_000_000) {
    return `₹${(rupees / 10_000_000).toFixed(2)} Cr`;
  }
  if (Math.abs(rupees) >= 100_000) {
    return `₹${(rupees / 100_000).toFixed(2)} L`;
  }
  return formatInrFromPaise(paise);
}

export function rupeesInputToPaise(rupeesInput: string | number): number {
  const str = String(rupeesInput).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(str)) {
    throw new Error('Amount must be a positive INR value with at most 2 decimal places');
  }
  const [whole, frac = ''] = str.split('.');
  const paddedFrac = (frac + '00').slice(0, 2);
  const paise = Number(whole) * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new Error('Amount must be greater than zero');
  }
  return paise;
}
