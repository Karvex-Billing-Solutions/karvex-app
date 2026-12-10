// Demo records for showing the app. Dates are relative to today so every report has data.
import type { Company, Data, Expense, Item, Party, Payment, SaleLine, Voucher } from '@/store/StoreContext';
import { computeTotals } from './voucher';
import { toISODate } from './format';

const sampleCompany: Company = {
  name: 'Demo Seafoods', gstin: '27ABCDE1234F1Z5', address: 'Shop 12, Sassoon Dock', city: 'Mumbai', state: '27',
  pincode: '400005', phone: '+91 98300 12345', email: 'accounts@example.com',
  bankName: 'HDFC Bank', accountNumber: '50100123456789', ifsc: 'HDFC0000123', upiId: 'demo@hdfcbank',
  terms: 'Goods once sold will not be taken back.', salePrefix: 'INV-', purchasePrefix: 'PUR-',
};

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return toISODate(d); };

export function buildSampleData(current?: Company): Data {
  const company = current?.name ? current : sampleCompany;

  const items: Item[] = [
    ['Mackerel', 'SF-001', 240, 310, 5, 15], ['Crab', 'SF-002', 820, 1050, 5, 10], ['Cod', 'SF-003', 145, 185, 5, 12],
    ['Salmon', 'SF-004', 130, 165, 5, 20], ['Tuna', 'SF-005', 44, 54, 5, 15], ['King fish', 'SF-006', 220, 280, 5, 10],
    ['Squid', 'SF-007', 180, 235, 5, 8], ['Prawns', 'SF-008', 320, 420, 5, 10],
  ].map(([name, sku, pp, sp, gst, reorder], i) => ({
    id: `it${i + 1}`, name: name as string, sku: sku as string, hsn: '0302', unit: 'Box',
    purchasePrice: pp as number, salePrice: sp as number, gstRate: gst as number, stock: 0, reorderLevel: reorder as number,
  }));

  const parties: Party[] = [
    ['c1', 'Sharma Traders', 'Customer', 'Mumbai', '27', '27AAACS1234A1Z1'],
    ['c2', 'Mehta Foods', 'Customer', 'Pune', '27', ''],
    ['c3', 'Iyer & Sons', 'Customer', 'Chennai', '33', '33AAAFI0987K1Z1'],
    ['c4', 'Verma Exports', 'Customer', 'Surat', '24', '24AAAFV4567D1Z9'],
    ['s1', 'Coastal Fisheries', 'Supplier', 'Ratnagiri', '27', '27AAACC1111F1Z7'],
    ['s2', 'Malabar Catch', 'Supplier', 'Kochi', '32', '32AAACM3333H1Z8'],
  ].map(([id, name, type, city, state, gstin]) => ({
    id, name, type: type as Party['type'], city, state, gstin, phone: '', email: '', address: '', openingBalance: 0,
  }));

  const vouchers: Voucher[] = [];
  const payments: Payment[] = [];
  let saleNo = 1, purNo = 1;

  const add = (kind: Voucher['kind'], partyId: string, ago: number, lines: [string, number][], paidRatio: number) => {
    const party = parties.find((p) => p.id === partyId)!;
    const vLines: SaleLine[] = lines.map(([itemId, qty]) => {
      const it = items.find((i) => i.id === itemId)!;
      const price = kind === 'Sale' ? it.salePrice : it.purchasePrice;
      it.stock += kind === 'Sale' ? -qty : qty;
      return { itemId, name: it.name, hsn: it.hsn, unit: it.unit, qty, price, gstRate: it.gstRate, discount: 0, cost: it.purchasePrice };
    });
    const interState = party.state !== company.state;
    const t = computeTotals(vLines, interState);
    const id = `v${vouchers.length + 1}`;
    const number = kind === 'Sale' ? `INV-${String(saleNo++).padStart(4, '0')}` : `PUR-${String(purNo++).padStart(4, '0')}`;
    vouchers.unshift({
      id, number, kind, partyId, partyName: party.name, date: daysAgo(ago), dueDate: daysAgo(ago - 15),
      placeOfSupply: party.state, interState, vehicleNumber: 'MH 08 AB 1234', boxes: lines.reduce((s, [, q]) => s + q, 0), notes: '',
      lines: vLines, subtotal: t.subtotal, discount: t.discount, taxable: t.taxable, gst: t.gst, roundOff: t.roundOff, total: t.total,
      createdAt: new Date().toISOString(),
    });
    if (paidRatio > 0) {
      payments.unshift({
        id: `p${payments.length + 1}`, kind: kind === 'Sale' ? 'In' : 'Out', partyId, partyName: party.name, date: daysAgo(Math.max(ago - 3, 0)),
        amount: Math.round(t.total * paidRatio), mode: 'UPI', reference: '', note: '', voucherId: id, auto: false,
      });
    }
  };

  add('Purchase', 's1', 80, [['it1', 400], ['it2', 150], ['it3', 200], ['it4', 400]], 1);
  add('Purchase', 's2', 70, [['it5', 500], ['it6', 200], ['it7', 150], ['it8', 200]], 1);
  add('Sale', 'c1', 65, [['it1', 120], ['it4', 150]], 1);
  add('Sale', 'c3', 55, [['it2', 50], ['it6', 60]], 1);
  add('Sale', 'c4', 45, [['it7', 60], ['it8', 70]], 1);
  add('Purchase', 's1', 35, [['it1', 150], ['it8', 80]], 0.5);
  add('Sale', 'c2', 30, [['it3', 90], ['it5', 200]], 0.4);
  add('Sale', 'c1', 20, [['it1', 140], ['it2', 40]], 1);
  add('Sale', 'c4', 12, [['it7', 50], ['it8', 90]], 0);
  add('Sale', 'c3', 6, [['it6', 70], ['it2', 30]], 0.5);
  add('Sale', 'c1', 2, [['it1', 110], ['it4', 160]], 0);
  add('Sale', 'c2', 1, [['it3', 60], ['it5', 150]], 1);

  const expenses: Expense[] = [
    [62, 'Rent', 'Shop rent', 15000, 'Bank'], [32, 'Rent', 'Shop rent', 15000, 'Bank'], [2, 'Rent', 'Shop rent', 15000, 'Bank'],
    [40, 'Transport', 'Ice and transport', 6400, 'Cash'], [9, 'Transport', 'Ice and transport', 5200, 'Cash'],
    [20, 'Utilities', 'Electricity bill', 4800, 'UPI'], [28, 'Salaries', 'Helper wages', 18000, 'Bank'], [1, 'Salaries', 'Helper wages', 18000, 'Bank'],
  ].map(([ago, category, description, amount, mode], i) => ({
    id: `e${i + 1}`, date: daysAgo(ago as number), category: category as string, description: description as string,
    amount: amount as number, mode: mode as Expense['mode'],
  }));

  return { items, parties, vouchers, payments, expenses, company };
}
