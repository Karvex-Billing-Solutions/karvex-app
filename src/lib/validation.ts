// Form checks run in the browser before anything is sent. They mirror the database's own rules
// (supabase/migrations), which still have the final say, so people get a clear message straight away
// instead of after a round trip. Every function returns '' when the input is fine, or the message
// for the first problem found.

import type { Company, ItemForm, PartyForm, PayMode } from '@/lib/types';
import { gstinError, stateFromGstin } from '@/lib/gst';
import { toScaled } from '@/lib/money';
import { EMAIL_RE, PHONE_RE, todayISO } from '@/lib/format';

/** IFSC as issued by RBI: 4-letter bank code, a zero, then a 6-character branch code. */
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Indian PIN code: 6 digits, never starting with 0. */
export const PINCODE_RE = /^[1-9][0-9]{5}$/;
/** UPI ID (VPA): a name, "@", then the bank or app handle, e.g. shop.name@okaxis. */
export const UPI_RE = /^[A-Za-z0-9._-]{2,}@[A-Za-z][A-Za-z0-9.-]+$/;
/** Bank account numbers in India are digits only, 9 to 18 long. */
export const ACCOUNT_RE = /^[0-9]{9,18}$/;
/** HSN / SAC codes are 4, 6 or 8 digits. */
export const HSN_RE = /^(\d{4}|\d{6}|\d{8})$/;
/** Invoice number prefixes, as the database allows. */
export const PREFIX_RE = /^[A-Za-z0-9/-]{0,10}$/;

const tooLong = (value: string, max: number, label: string) =>
  value.trim().length > max ? `${label} is too long (${max} characters at most)` : '';

/** An amount in rupees: a real number, at most 2 decimal places, below the database's limit. */
export function amountError(value: number, label = 'Amount', { allowZero = false, allowNegative = false } = {}): string {
  if (!Number.isFinite(value)) return `Enter a valid ${label.toLowerCase()}`;
  if (!allowNegative && value < 0) return `${label} cannot be negative`;
  if (!allowZero && !allowNegative && value === 0) return `${label} must be greater than zero`;
  if (toScaled(value, 2) === null) return `${label} can have at most 2 decimal places`;
  if (Math.abs(value) >= 1e12) return `${label} is too large`;
  return '';
}

/** A quantity: a real number, at most 3 decimal places. */
export function quantityError(value: number, label = 'Quantity', { allowZero = true } = {}): string {
  if (!Number.isFinite(value)) return `Enter a valid ${label.toLowerCase()}`;
  if (value < 0) return `${label} cannot be negative`;
  if (!allowZero && value === 0) return `${label} must be more than 0`;
  if (toScaled(value, 3) === null) return `${label} can have at most 3 decimal places`;
  if (value >= 1e9) return `${label} is too large`;
  return '';
}

/** A record date (yyyy-mm-dd): from 2000 up to one year ahead, as the database accepts. */
export function dateError(date: string, label = 'date'): string {
  if (!date) return `Select the ${label}`;
  const d = new Date(`${date}T00:00:00Z`);
  // A date like 2026-02-30 is rolled over to March by Date, so it must come back unchanged.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    return `Enter a valid ${label}`;
  }
  const latest = new Date(`${todayISO()}T00:00:00Z`);
  latest.setUTCDate(latest.getUTCDate() + 366);
  if (date < '2000-01-01' || d > latest) return `The ${label} is not valid`;
  return '';
}

export const phoneError = (phone: string) => {
  const p = phone.trim();
  if (!p) return '';
  const digits = p.replace(/\D/g, '').length;
  if (!PHONE_RE.test(p) || digits < 10 || digits > 15) return 'Enter a valid phone number (at least 10 digits)';
  return tooLong(p, 20, 'Phone number');
};

const emailError = (email: string) => {
  const e = email.trim();
  if (!e) return '';
  return EMAIL_RE.test(e) ? tooLong(e, 254, 'Email') : 'Enter a valid email address';
};

export function companyError(c: Company): string {
  const gstin = c.gstin.trim().toUpperCase();
  return (!c.name.trim() ? 'Company name is required' : '')
    || tooLong(c.name, 200, 'Company name')
    || gstinError(gstin)
    || (gstin && c.state && stateFromGstin(gstin) !== c.state ? 'State does not match the first two digits of your GSTIN' : '')
    || tooLong(c.address, 500, 'Address')
    || tooLong(c.city, 100, 'City')
    || (c.pincode.trim() && !PINCODE_RE.test(c.pincode.trim()) ? 'PIN code must be 6 digits and cannot start with 0' : '')
    || phoneError(c.phone)
    || emailError(c.email)
    || tooLong(c.bankName, 100, 'Bank name')
    || (c.accountNumber.trim() && !ACCOUNT_RE.test(c.accountNumber.trim()) ? 'Account number must be 9 to 18 digits' : '')
    || (c.ifsc.trim() && !IFSC_RE.test(c.ifsc.trim().toUpperCase()) ? 'IFSC must be 11 characters, like SBIN0001234' : '')
    || (c.accountNumber.trim() && !c.ifsc.trim() ? 'Enter the IFSC for this bank account' : '')
    || (c.upiId.trim() && !UPI_RE.test(c.upiId.trim()) ? 'Enter a valid UPI ID, like name@bank' : '')
    || tooLong(c.upiId, 100, 'UPI ID')
    || (!PREFIX_RE.test(c.salePrefix) ? 'Sales invoice prefix can have up to 10 letters, digits, "-" or "/"' : '')
    || (!PREFIX_RE.test(c.purchasePrefix) ? 'Purchase bill prefix can have up to 10 letters, digits, "-" or "/"' : '')
    || tooLong(c.terms, 2000, 'Terms');
}

export function partyError(p: PartyForm): string {
  const kind = p.type === 'Supplier' ? 'supplier' : 'customer';
  const gstin = p.gstin.trim().toUpperCase();
  return (!p.name.trim() ? `Enter the ${kind} name` : '')
    || tooLong(p.name, 200, 'Name')
    || gstinError(gstin)
    || (gstin && p.state && stateFromGstin(gstin) !== p.state ? 'State does not match the first two digits of the GSTIN' : '')
    || phoneError(p.phone)
    || emailError(p.email)
    || tooLong(p.address, 500, 'Address')
    || tooLong(p.city, 100, 'City')
    || amountError(p.openingBalance, 'Opening balance', { allowNegative: true });
}

export function itemError(i: ItemForm, { isNew }: { isNew: boolean }): string {
  return (!i.name.trim() ? 'Enter the item name' : '')
    || tooLong(i.name, 200, 'Item name')
    || tooLong(i.sku, 50, 'SKU')
    || (i.hsn.trim() && !HSN_RE.test(i.hsn.trim()) ? 'HSN/SAC code must be 4, 6 or 8 digits' : '')
    || tooLong(i.unit, 20, 'Unit')
    || amountError(i.purchasePrice, 'Purchase price', { allowZero: true })
    || amountError(i.salePrice, 'Sale price', { allowZero: true })
    || (!(i.gstRate >= 0 && i.gstRate <= 100) || toScaled(i.gstRate, 2) === null ? 'GST rate is not valid' : '')
    || (isNew ? quantityError(i.stock, 'Opening stock') : '')
    || quantityError(i.reorderLevel, 'Reorder level');
}

export function expenseError(e: { date: string; category: string; description: string; amount: number }): string {
  return dateError(e.date)
    || (!e.category.trim() ? 'Select a category' : '')
    || tooLong(e.category, 40, 'Category')
    || (!e.description.trim() ? 'Description is required' : '')
    || tooLong(e.description, 200, 'Description')
    || amountError(e.amount);
}

export function paymentError(
  p: { partyId: string; date: string; amount: number; mode: PayMode; reference: string; note: string },
  partyLabel: string,
): string {
  return (!p.partyId ? `Select a ${partyLabel.toLowerCase()}` : '')
    || dateError(p.date, 'payment date')
    || amountError(p.amount)
    || (['Cash', 'UPI', 'Bank', 'Cheque'].includes(p.mode) ? '' : 'Select the payment mode')
    || tooLong(p.reference, 50, 'Reference')
    || tooLong(p.note, 200, 'Note');
}

export function stockAdjustmentError(change: number, reason: string): string {
  return (!(change > 0) ? 'Enter the quantity to add or remove' : '')
    || quantityError(change)
    || (!reason.trim() ? 'Enter a reason for the adjustment' : '')
    || tooLong(reason, 200, 'Reason');
}

/** Passwords: long enough to resist guessing; Supabase hashes at most 72 characters. */
export function passwordError(password: string, minLength: number): string {
  if (password.length < minLength) return `Password must be at least ${minLength} characters`;
  if (password.length > 72) return 'Password can have at most 72 characters';
  if (!password.trim()) return 'Password cannot be only spaces';
  return '';
}

export function profileError(p: { name: string; phone: string; city: string }): string {
  return (!p.name.trim() ? 'Name cannot be empty' : '')
    || tooLong(p.name, 100, 'Name')
    || phoneError(p.phone)
    || tooLong(p.city, 100, 'City');
}

export function businessNameError(name: string): string {
  return (!name.trim() ? 'Enter your business name' : '') || tooLong(name, 200, 'Business name');
}

export function reasonError(reason: string, what = 'reason'): string {
  return (!reason.trim() ? `Enter the ${what}` : '') || tooLong(reason, 200, 'Reason');
}

/** The parts of a sale or purchase bill outside its item lines (each line is checked by lineError). */
export function billError(b: {
  kind: 'Sale' | 'Purchase'; partyName: string; date: string; dueDate: string; lineCount: number;
  vehicleNumber: string; notes: string; boxes: number; paidNow: number;
}): string {
  const party = b.kind === 'Sale' ? 'customer' : 'supplier';
  return (!b.partyName.trim() ? `Enter the ${party} name` : '')
    || tooLong(b.partyName, 200, `The ${party} name`)
    || dateError(b.date, 'bill date')
    || (b.dueDate ? dateError(b.dueDate, 'due date') : '')
    || (b.dueDate && b.dueDate < b.date ? 'Due date cannot be before the bill date' : '')
    || (b.lineCount === 0 ? 'Add at least one item' : '')
    || (b.lineCount > 200 ? 'A bill can have at most 200 items' : '')
    || tooLong(b.vehicleNumber, 20, 'Vehicle number')
    || tooLong(b.notes, 500, 'Notes')
    || (Number.isFinite(b.boxes) && b.boxes >= 0 && toScaled(b.boxes, 2) !== null ? '' : 'Number of boxes is not valid')
    || amountError(b.paidNow, 'Amount paid', { allowZero: true });
}
