// Printable GST tax invoice / purchase bill for a single voucher (A4, "Save as PDF").
import type { BillState, Company, Party, Voucher } from '@/store/StoreContext';
import { printDocument } from './exporter';
import { formatAmount, fmtDay } from './format';
import { amountInWords, stateName } from './gst';
import { lineAmounts, rateWise } from './voucher';

const esc = (s: string | number) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const stateLabel = (code: string) => (code ? `${stateName(code)} (${code})` : '');

export function invoiceHtml(v: Voucher, company: Company, party: Party | undefined, bill: BillState | undefined): string {
  const isSale = v.kind === 'Sale';
  const title = isSale ? (company.gstin ? 'TAX INVOICE' : 'INVOICE') : 'PURCHASE BILL';
  const numberLabel = isSale ? 'Invoice No.' : 'Supplier Bill No.';
  const partyLabel = isSale ? 'Bill To' : 'Supplier';

  // Every line is escaped here, so it can be inserted as HTML below.
  const companyLines = [
    esc(company.address),
    esc([company.city, company.pincode].filter(Boolean).join(' - ')),
    company.state ? esc(`State: ${stateLabel(company.state)}`) : '',
    esc([company.phone && `Phone: ${company.phone}`, company.email && `Email: ${company.email}`].filter(Boolean).join(' · ')),
    company.gstin ? `<b>GSTIN: ${esc(company.gstin)}</b>` : '',
  ].filter(Boolean);

  const partyLines = [
    esc(party?.address ?? ''),
    esc(party?.city ?? ''),
    party?.state ? esc(`State: ${stateLabel(party.state)}`) : '',
    party?.phone ? esc(`Phone: ${party.phone}`) : '',
    party?.gstin ? `<b>GSTIN: ${esc(party.gstin)}</b>` : '',
  ].filter(Boolean);

  const meta: [string, string][] = [
    [numberLabel, v.number],
    ['Date', fmtDay(v.date)],
    ...(v.dueDate ? [['Due Date', fmtDay(v.dueDate)] as [string, string]] : []),
    ...(v.placeOfSupply ? [['Place of Supply', stateLabel(v.placeOfSupply)] as [string, string]] : []),
    ...(v.vehicleNumber ? [['Vehicle No.', v.vehicleNumber] as [string, string]] : []),
    ...(v.boxes ? [['No. of Boxes', String(v.boxes)] as [string, string]] : []),
  ];

  const rows = v.lines.map((l, i) => {
    const a = lineAmounts(l);
    return `<tr>
      <td>${i + 1}</td><td>${esc(l.name)}</td><td>${esc(l.hsn)}</td>
      <td class="r">${esc(l.qty)} ${esc(l.unit)}</td><td class="r">${formatAmount(l.price)}</td>
      <td class="r">${l.discount ? esc(l.discount) + '%' : '-'}</td><td class="r">${formatAmount(a.taxable)}</td>
      <td class="r">${esc(l.gstRate)}%</td><td class="r">${formatAmount(a.tax)}</td><td class="r">${formatAmount(a.amount)}</td>
    </tr>`;
  }).join('');

  const taxRows = rateWise([v]).filter((r) => r.tax > 0);
  const taxTable = taxRows.length
    ? `<table class="tax"><thead><tr><th>GST Rate</th><th class="r">Taxable</th>${v.interState
      ? '<th class="r">IGST</th>' : '<th class="r">CGST</th><th class="r">SGST</th>'}<th class="r">Total Tax</th></tr></thead><tbody>${taxRows
      .map((r) => `<tr><td>${r.rate}%</td><td class="r">${formatAmount(r.taxable)}</td>${v.interState
        ? `<td class="r">${formatAmount(r.igst)}</td>`
        : `<td class="r">${formatAmount(r.cgst)}</td><td class="r">${formatAmount(r.sgst)}</td>`}<td class="r">${formatAmount(r.tax)}</td></tr>`)
      .join('')}</tbody></table>`
    : '';

  const cgst = v.interState ? 0 : Math.round((v.gst / 2) * 100) / 100;
  const totals: [string, string][] = [
    ['Taxable Amount', formatAmount(v.taxable)],
    ...(v.discount ? [['Discount Given', formatAmount(v.discount)] as [string, string]] : []),
    ...(v.interState
      ? [['IGST', formatAmount(v.gst)] as [string, string]]
      : [['CGST', formatAmount(cgst)] as [string, string], ['SGST', formatAmount(v.gst - cgst)] as [string, string]]),
    ...(v.roundOff ? [['Round Off', (v.roundOff > 0 ? '+' : '') + formatAmount(v.roundOff)] as [string, string]] : []),
  ];

  const bank = isSale && (company.bankName || company.accountNumber || company.upiId)
    ? `<div class="box"><div class="h">Bank Details</div>${[
      company.bankName && `Bank: ${esc(company.bankName)}`,
      company.accountNumber && `A/c No.: ${esc(company.accountNumber)}`,
      company.ifsc && `IFSC: ${esc(company.ifsc)}`,
      company.upiId && `UPI: ${esc(company.upiId)}`,
    ].filter(Boolean).join('<br>')}</div>` : '';

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(v.number)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Inter, 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; font-variant-numeric: tabular-nums; }
  .title { text-align: center; font-weight: 700; letter-spacing: .12em; font-size: 13px; border: 1px solid #334155; border-bottom: 0; padding: 6px; background: #f1f5f9; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #334155; }
  .grid > div { padding: 8px 10px; }
  .grid > div + div { border-left: 1px solid #334155; }
  .co { font-size: 16px; font-weight: 700; margin-bottom: 3px; }
  .h { font-size: 9px; text-transform: uppercase; letter-spacing: .06em; color: #475569; font-weight: 700; margin-bottom: 3px; }
  .pname { font-size: 13px; font-weight: 700; margin-bottom: 2px; }
  .meta td { padding: 1px 0; border: 0; }
  .meta td:first-child { color: #475569; padding-right: 10px; }
  table { width: 100%; border-collapse: collapse; }
  .items { border: 1px solid #334155; border-top: 0; }
  .items th { background: #e2e8f0; font-size: 9px; text-transform: uppercase; letter-spacing: .04em; padding: 5px 6px; border-bottom: 1px solid #334155; text-align: left; }
  .items td { padding: 5px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  .items tfoot td { font-weight: 700; border-top: 1px solid #334155; border-bottom: 0; background: #f8fafc; }
  .r { text-align: right; white-space: nowrap; }
  tr { break-inside: avoid; }
  .bottom { display: grid; grid-template-columns: 1.3fr 1fr; border: 1px solid #334155; border-top: 0; }
  .bottom > div { padding: 8px 10px; }
  .bottom > div + div { border-left: 1px solid #334155; }
  .totals td { padding: 2px 0; }
  .totals .grand td { font-size: 14px; font-weight: 700; border-top: 1px solid #334155; padding-top: 5px; }
  .tax { margin-top: 8px; }
  .tax th, .tax td { border: 1px solid #cbd5e1; padding: 3px 5px; font-size: 10px; }
  .tax th { background: #f1f5f9; text-align: left; }
  .words { font-weight: 600; margin-top: 2px; }
  .box { margin-top: 8px; }
  .sign { text-align: right; margin-top: 36px; font-weight: 600; }
  .muted { color: #475569; }
</style></head><body>
<div class="title">${title}</div>
<div class="grid">
  <div><div class="co">${esc(company.name || 'Your Company')}</div>${companyLines.map((l) => `<div>${l}</div>`).join('')}</div>
  <div><table class="meta">${meta.map(([k, val]) => `<tr><td>${esc(k)}</td><td><b>${esc(val)}</b></td></tr>`).join('')}</table></div>
</div>
<div class="grid" style="border-top:0">
  <div><div class="h">${partyLabel}</div><div class="pname">${esc(v.partyName)}</div>${partyLines.map((l) => `<div>${l}</div>`).join('')}</div>
  <div>${v.notes ? `<div class="h">Notes</div><div>${esc(v.notes)}</div>` : ''}</div>
</div>
<table class="items">
  <thead><tr><th>#</th><th>Item</th><th>HSN</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">Tax</th><th class="r">Amount</th></tr></thead>
  <tbody>${rows}</tbody>
  <tfoot><tr><td colspan="6">Total</td><td class="r">${formatAmount(v.taxable)}</td><td></td><td class="r">${formatAmount(v.gst)}</td><td class="r">${formatAmount(v.taxable + v.gst)}</td></tr></tfoot>
</table>
<div class="bottom">
  <div>
    <div class="h">Amount in words</div>
    <div class="words">${esc(amountInWords(v.total))}</div>
    ${taxTable}
    ${bank}
    ${isSale && company.terms ? `<div class="box"><div class="h">Terms &amp; Conditions</div><div class="muted">${esc(company.terms)}</div></div>` : ''}
  </div>
  <div>
    <table class="totals">
      ${totals.map(([k, val]) => `<tr><td>${esc(k)}</td><td class="r">${val}</td></tr>`).join('')}
      <tr class="grand"><td>Total</td><td class="r">₹ ${formatAmount(v.total)}</td></tr>
      ${bill ? `<tr><td>${isSale ? 'Received' : 'Paid'}</td><td class="r">${formatAmount(bill.paid)}</td></tr>
      <tr><td><b>Balance Due</b></td><td class="r"><b>${formatAmount(Math.max(bill.balance, 0))}</b></td></tr>` : ''}
    </table>
    ${isSale ? `<div class="sign">For ${esc(company.name || 'Your Company')}<br><br><br><span class="muted">Authorised Signatory</span></div>` : ''}
  </div>
</div>
<p class="muted" style="text-align:center;margin-top:8px;font-size:9px">This is a computer-generated document.</p>
</body></html>`;
}

export function printVoucher(v: Voucher, company: Company, party: Party | undefined, bill: BillState | undefined): void {
  printDocument(invoiceHtml(v, company, party, bill), `${v.kind === 'Sale' ? 'invoice' : 'purchase'}-${v.number}`);
}
