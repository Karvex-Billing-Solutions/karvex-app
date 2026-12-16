import { describe, expect, it } from 'vitest';
import { invoiceHtml } from '@/lib/invoicePrint';
import { isLogo } from '@/lib/logo';
import type { BillDetail, Company } from '@/lib/types';

const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const company = (logo: string): Company => ({
  name: 'City Medical', gstin: '', address: 'Main Road', city: 'Pune', state: '27', pincode: '411001', phone: '', email: '',
  bankName: '', accountNumber: '', ifsc: '', upiId: '', terms: '', salePrefix: 'INV-', purchasePrefix: 'PUR-', logo, updatedAt: '',
});
const bill = {
  id: 'b1', kind: 'Sale', number: 'INV-0001', partyId: 'p1', partyName: 'Walk-in Customer', date: '2026-12-16', dueDate: '',
  placeOfSupply: '27', vehicleNumber: '', boxes: 0, notes: '', interState: false, taxable: 100, gst: 0, cgst: 0, sgst: 0, igst: 0,
  discount: 0, roundOff: 0, total: 100, paid: 100, balance: 0, status: 'Paid', recordStatus: 'Active', cancelReason: '',
  lines: [{ itemId: 'i1', name: 'Paracetamol', hsn: '', unit: 'Nos', qty: 1, price: 100, gstRate: 0, discount: 0, cost: 0, taxable: 100, tax: 0, amount: 100 }],
  autoPayment: null, otherPaid: 0,
} as unknown as BillDetail;

describe('printed bill', () => {
  it('shows the shop logo at the top', () => {
    expect(invoiceHtml(bill, company(LOGO), undefined)).toContain(`<img class="logo" src="${LOGO}"`);
  });
  it('prints no image when there is no logo', () => {
    expect(invoiceHtml(bill, company(''), undefined)).not.toContain('<img');
  });
  it('never puts anything that is not a safe image into the bill', () => {
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,AA" onerror="alert(1)']) {
      expect(isLogo(bad)).toBe(false);
      const html = invoiceHtml(bill, company(bad), undefined);
      expect(html).not.toContain('<img');
      expect(html).not.toContain('onerror');
    }
  });
  it('says the bill was made with KARVEX', () => {
    expect(invoiceHtml(bill, company(''), undefined)).toContain('Powered by KARVEX');
  });
});
