// GST reference data: state codes, GSTIN format, tax slabs and amount in words.

export const STATES: { code: string; name: string }[] = [
  ['01', 'Jammu and Kashmir'], ['02', 'Himachal Pradesh'], ['03', 'Punjab'], ['04', 'Chandigarh'],
  ['05', 'Uttarakhand'], ['06', 'Haryana'], ['07', 'Delhi'], ['08', 'Rajasthan'], ['09', 'Uttar Pradesh'],
  ['10', 'Bihar'], ['11', 'Sikkim'], ['12', 'Arunachal Pradesh'], ['13', 'Nagaland'], ['14', 'Manipur'],
  ['15', 'Mizoram'], ['16', 'Tripura'], ['17', 'Meghalaya'], ['18', 'Assam'], ['19', 'West Bengal'],
  ['20', 'Jharkhand'], ['21', 'Odisha'], ['22', 'Chhattisgarh'], ['23', 'Madhya Pradesh'], ['24', 'Gujarat'],
  ['26', 'Dadra and Nagar Haveli and Daman and Diu'], ['27', 'Maharashtra'], ['29', 'Karnataka'], ['30', 'Goa'],
  ['31', 'Lakshadweep'], ['32', 'Kerala'], ['33', 'Tamil Nadu'], ['34', 'Puducherry'],
  ['35', 'Andaman and Nicobar Islands'], ['36', 'Telangana'], ['37', 'Andhra Pradesh'], ['38', 'Ladakh'],
  ['97', 'Other Territory'],
].map(([code, name]) => ({ code, name }));

export const stateName = (code: string): string => STATES.find((s) => s.code === code)?.name ?? '';

/** Standard GST slabs, including the 40% slab introduced in 2025. */
export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** State code from the first two digits of a GSTIN, or '' if unknown. */
export const stateFromGstin = (gstin: string): string => {
  const code = gstin.trim().slice(0, 2);
  return STATES.some((s) => s.code === code) ? code : '';
};

/** Returns an error message, or '' when the GSTIN is empty or valid. */
export function gstinError(gstin: string): string {
  const g = gstin.trim().toUpperCase();
  if (!g) return '';
  if (!GSTIN_RE.test(g)) return 'GSTIN must be 15 characters, like 27ABCDE1234F1Z5';
  if (!stateFromGstin(g)) return 'GSTIN starts with an unknown state code';
  return '';
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const twoDigits = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : ''));

function words(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  const lakh = Math.floor((n % 1e7) / 1e5);
  const thousand = Math.floor((n % 1e5) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  if (crore) parts.push(words(crore) + ' Crore');
  if (lakh) parts.push(twoDigits(lakh) + ' Lakh');
  if (thousand) parts.push(twoDigits(thousand) + ' Thousand');
  if (hundred) parts.push(ONES[hundred] + ' Hundred');
  if (rest) parts.push(twoDigits(rest));
  return parts.join(' ');
}

/** 1234.5 → "One Thousand Two Hundred Thirty Four Rupees and Fifty Paise Only" */
export function amountInWords(amount: number): string {
  const abs = Math.abs(Math.round(amount * 100)) / 100;
  const rupees = Math.floor(abs);
  const paise = Math.round((abs - rupees) * 100);
  let s = (words(rupees) || 'Zero') + ' Rupees';
  if (paise) s += ' and ' + twoDigits(paise) + ' Paise';
  return s + ' Only';
}
