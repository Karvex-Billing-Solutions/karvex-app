import { describe, expect, it } from 'vitest';
import type { Company, ItemForm, PartyForm } from '@/lib/types';
import {
  amountError, billError, businessNameError, companyError, dateError, expenseError, itemError, partyError, passwordError,
  paymentError, profileError, quantityError, reasonError, stockAdjustmentError,
} from '@/lib/validation';
import { todayISO } from '@/lib/format';

const company: Company = {
  name: 'Sharma Traders', gstin: '27ABCDE1234F1Z5', address: '1 MG Road', city: 'Pune', state: '27', pincode: '411001',
  phone: '+91 98765 43210', email: 'accounts@sharma.in', bankName: 'SBI', accountNumber: '12345678901', ifsc: 'SBIN0001234',
  upiId: 'sharma.traders@okaxis', terms: '', salePrefix: 'INV-', purchasePrefix: 'PUR/', logo: '',
} as Company;

const party: PartyForm = {
  name: 'Customer One', type: 'Customer', phone: '9876543210', email: '', gstin: '', address: '', city: '', state: '27', openingBalance: 0,
};

const item: ItemForm = {
  name: 'Widget', sku: 'W-1', hsn: '8471', unit: 'Nos', purchasePrice: 60, salePrice: 100, gstRate: 18, stock: 10, reorderLevel: 2,
} as ItemForm;

describe('numbers', () => {
  it('accepts valid amounts and refuses bad ones', () => {
    expect(amountError(100.5)).toBe('');
    expect(amountError(0)).toMatch(/greater than zero/);
    expect(amountError(0, 'Price', { allowZero: true })).toBe('');
    expect(amountError(-1)).toMatch(/negative/);
    expect(amountError(-250, 'Opening balance', { allowNegative: true })).toBe('');
    expect(amountError(1.005)).toMatch(/2 decimal/);
    expect(amountError(Number.NaN)).toMatch(/valid/);
    expect(amountError(1e12)).toMatch(/too large/);
  });

  it('checks quantities to 3 decimal places', () => {
    expect(quantityError(1.25)).toBe('');
    expect(quantityError(1.2345)).toMatch(/3 decimal/);
    expect(quantityError(0, 'Quantity', { allowZero: false })).toMatch(/more than 0/);
  });

  it('accepts dates from 2000 up to a year ahead', () => {
    expect(dateError(todayISO())).toBe('');
    expect(dateError('')).toMatch(/Select/);
    expect(dateError('1999-12-31')).toMatch(/not valid/);
    expect(dateError('2026-02-30')).toMatch(/valid/);
    expect(dateError(`${Number(todayISO().slice(0, 4)) + 2}-01-01`)).toMatch(/not valid/);
  });
});

describe('company details', () => {
  it('accepts a complete, valid company', () => expect(companyError(company)).toBe(''));
  it('refuses wrong formats with a clear message', () => {
    expect(companyError({ ...company, name: ' ' })).toMatch(/Company name/);
    expect(companyError({ ...company, gstin: '27ABCDE1234F1Z' })).toMatch(/GSTIN/);
    expect(companyError({ ...company, state: '29' })).toMatch(/State does not match/);
    expect(companyError({ ...company, pincode: '011001' })).toMatch(/PIN/);
    expect(companyError({ ...company, phone: '12345' })).toMatch(/phone/);
    expect(companyError({ ...company, email: 'not-an-email' })).toMatch(/email/);
    expect(companyError({ ...company, accountNumber: '12AB' })).toMatch(/Account number/);
    expect(companyError({ ...company, ifsc: 'SBIN1001234' })).toMatch(/IFSC/);
    expect(companyError({ ...company, ifsc: '' })).toMatch(/Enter the IFSC/);
    expect(companyError({ ...company, upiId: 'sharma' })).toMatch(/UPI/);
    expect(companyError({ ...company, salePrefix: 'INV 2026' })).toMatch(/prefix/);
  });
  it('leaves optional fields optional', () => {
    expect(companyError({ ...company, gstin: '', pincode: '', phone: '', email: '', accountNumber: '', ifsc: '', upiId: '' })).toBe('');
  });
  it('accepts a lowercase IFSC (it is saved in capitals)', () => expect(companyError({ ...company, ifsc: 'sbin0001234' })).toBe(''));
});

describe('parties, items, expenses, payments', () => {
  it('checks parties', () => {
    expect(partyError(party)).toBe('');
    expect(partyError({ ...party, name: '' })).toBe('Enter the customer name');
    expect(partyError({ ...party, type: 'Supplier', name: '' })).toBe('Enter the supplier name');
    expect(partyError({ ...party, gstin: '29ABCDE1234F1Z5' })).toMatch(/State does not match/);
    expect(partyError({ ...party, openingBalance: -500 })).toBe('');
  });

  it('checks items', () => {
    expect(itemError(item, { isNew: true })).toBe('');
    expect(itemError({ ...item, hsn: '847' }, { isNew: true })).toMatch(/HSN/);
    expect(itemError({ ...item, hsn: '' }, { isNew: true })).toBe('');
    expect(itemError({ ...item, salePrice: -1 }, { isNew: true })).toMatch(/Sale price/);
    expect(itemError({ ...item, purchasePrice: 0 }, { isNew: true })).toBe('');
    expect(itemError({ ...item, stock: -2 }, { isNew: true })).toMatch(/Opening stock/);
    expect(itemError({ ...item, stock: -2 }, { isNew: false })).toBe(''); // stock is not edited here
  });

  it('checks expenses', () => {
    const e = { date: todayISO(), category: 'Rent', description: 'Shop rent', amount: 15000 };
    expect(expenseError(e)).toBe('');
    expect(expenseError({ ...e, description: '' })).toMatch(/Description/);
    expect(expenseError({ ...e, amount: 0 })).toMatch(/greater than zero/);
  });

  it('checks payments', () => {
    const p = { partyId: 'p1', date: todayISO(), amount: 500, mode: 'UPI' as const, reference: '', note: '' };
    expect(paymentError(p, 'Customer')).toBe('');
    expect(paymentError({ ...p, partyId: '' }, 'Customer')).toBe('Select a customer');
    expect(paymentError({ ...p, amount: 10.999 }, 'Customer')).toMatch(/2 decimal/);
    expect(paymentError({ ...p, reference: 'x'.repeat(51) }, 'Customer')).toMatch(/Reference is too long/);
  });

  it('checks stock adjustments and reasons', () => {
    expect(stockAdjustmentError(5, 'Damaged')).toBe('');
    expect(stockAdjustmentError(0, 'Damaged')).toMatch(/quantity/);
    expect(stockAdjustmentError(5, ' ')).toMatch(/reason/);
    expect(reasonError('x'.repeat(201))).toMatch(/too long/);
  });
});

describe('account', () => {
  it('checks passwords, profile and business name', () => {
    expect(passwordError('correct horse', 10)).toBe('');
    expect(passwordError('short', 10)).toMatch(/at least 10/);
    expect(passwordError('x'.repeat(73), 10)).toMatch(/72/);
    expect(passwordError(' '.repeat(12), 10)).toMatch(/spaces/);
    expect(profileError({ name: 'Asha', phone: '', city: '' })).toBe('');
    expect(profileError({ name: '', phone: '', city: '' })).toMatch(/Name/);
    expect(businessNameError('')).toMatch(/business name/);
    expect(businessNameError('x'.repeat(201))).toMatch(/too long/);
  });
});

describe('bills', () => {
  const bill = { kind: 'Sale' as const, partyName: 'Customer One', date: todayISO(), dueDate: '', lineCount: 1, vehicleNumber: '', notes: '', boxes: 0, paidNow: 0 };
  it('accepts a normal bill and names what is missing', () => {
    expect(billError(bill)).toBe('');
    expect(billError({ ...bill, partyName: ' ' })).toBe('Enter the customer name');
    expect(billError({ ...bill, kind: 'Purchase', partyName: '' })).toBe('Enter the supplier name');
    expect(billError({ ...bill, date: '' })).toMatch(/bill date/);
    expect(billError({ ...bill, lineCount: 0 })).toBe('Add at least one item');
    expect(billError({ ...bill, dueDate: '2000-01-01' })).toMatch(/Due date cannot be before/);
    expect(billError({ ...bill, notes: 'x'.repeat(501) })).toMatch(/Notes/);
    expect(billError({ ...bill, paidNow: -5 })).toMatch(/negative/);
  });
});
