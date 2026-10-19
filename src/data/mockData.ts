export type TxnType = 'credit' | 'debit';

export interface Transaction {
  id: string;
  party: string;
  type: TxnType;
  amount: number;
  date: string;
  mode: 'Cash' | 'UPI' | 'Bank' | 'Cheque';
  status: 'Paid' | 'Pending' | 'Overdue';
  category: 'Sales' | 'Purchase' | 'Expense' | 'Receipt' | 'Payment';
}

export interface Invoice {
  id: string;
  number: string;
  customer: string;
  date: string;
  due: string;
  amount: number;
  status: 'Paid' | 'Pending' | 'Overdue';
}

export interface Party {
  id: string;
  name: string;
  type: 'Customer' | 'Supplier';
  city: string;
  phone: string;
  receivable: number;
  payable: number;
}

export interface LedgerEntry {
  id: string;
  date: string;
  account: string;
  description: string;
  debit: number;
  credit: number;
}

export const summary = {
  totalReceivable: 486500,
  totalPayable: 213750,
  cashInHand: 92480,
  bankBalance: 318260,
  gstCollected: 87570,
  gstPaid: 38420,
  netGst: 49150,
  thisMonthRevenue: 642300,
  lastMonthRevenue: 588100,
};

export const monthlyFlow = [
  { month: 'Apr', credit: 412000, debit: 286000 },
  { month: 'May', credit: 388500, debit: 264000 },
  { month: 'Jun', credit: 521000, debit: 312000 },
  { month: 'Jul', credit: 486000, debit: 298000 },
  { month: 'Aug', credit: 588100, debit: 327000 },
  { month: 'Sep', credit: 642300, debit: 351000 },
];

export const transactions: Transaction[] = [
  { id: 't1', party: 'Sharma Traders', type: 'credit', amount: 84500, date: '2026-10-17', mode: 'UPI', status: 'Paid', category: 'Receipt' },
  { id: 't2', party: 'Gupta Suppliers', type: 'debit', amount: 12600, date: '2026-10-17', mode: 'Bank', status: 'Paid', category: 'Payment' },
  { id: 't3', party: 'Mehta Electronics', type: 'credit', amount: 45200, date: '2026-10-16', mode: 'Cheque', status: 'Pending', category: 'Sales' },
  { id: 't4', party: 'Patel Wholesale', type: 'debit', amount: 23800, date: '2026-10-15', mode: 'Cash', status: 'Paid', category: 'Purchase' },
  { id: 't5', party: 'Reddy Distributors', type: 'debit', amount: 6750, date: '2026-10-15', mode: 'UPI', status: 'Paid', category: 'Expense' },
  { id: 't6', party: 'Iyer & Sons', type: 'credit', amount: 39400, date: '2026-10-14', mode: 'Bank', status: 'Overdue', category: 'Receipt' },
  { id: 't7', party: 'Verma Exports', type: 'credit', amount: 112800, date: '2026-10-13', mode: 'UPI', status: 'Paid', category: 'Sales' },
  { id: 't8', party: 'Nair Logistics', type: 'debit', amount: 4200, date: '2026-10-12', mode: 'Cash', status: 'Pending', category: 'Expense' },
  { id: 't9', party: 'Kapoor Industries', type: 'debit', amount: 56000, date: '2026-10-11', mode: 'Cheque', status: 'Paid', category: 'Purchase' },
  { id: 't10', party: 'Joshi Retail', type: 'credit', amount: 28750, date: '2026-10-10', mode: 'UPI', status: 'Paid', category: 'Sales' },
];

export const invoices: Invoice[] = [
  { id: 'i1', number: 'INV-2026-104', customer: 'Sharma Traders', date: '2026-10-17', due: '2026-11-01', amount: 84500, status: 'Paid' },
  { id: 'i2', number: 'INV-2026-103', customer: 'Mehta Electronics', date: '2026-10-16', due: '2026-10-31', amount: 45200, status: 'Pending' },
  { id: 'i3', number: 'INV-2026-102', customer: 'Iyer & Sons', date: '2026-09-28', due: '2026-10-13', amount: 39400, status: 'Overdue' },
  { id: 'i4', number: 'INV-2026-101', customer: 'Verma Exports', date: '2026-10-13', due: '2026-10-28', amount: 112800, status: 'Paid' },
  { id: 'i5', number: 'INV-2026-100', customer: 'Joshi Retail', date: '2026-10-10', due: '2026-10-25', amount: 28750, status: 'Paid' },
  { id: 'i6', number: 'INV-2026-099', customer: 'Reddy Distributors', date: '2026-10-08', due: '2026-10-23', amount: 16750, status: 'Pending' },
];

export const customers: Party[] = [
  { id: 'c1', name: 'Sharma Traders', type: 'Customer', city: 'Mumbai', phone: '+91 98200 11234', receivable: 0, payable: 0 },
  { id: 'c2', name: 'Mehta Electronics', type: 'Customer', city: 'Pune', phone: '+91 98700 55678', receivable: 45200, payable: 0 },
  { id: 'c3', name: 'Iyer & Sons', type: 'Customer', city: 'Chennai', phone: '+91 98400 99100', receivable: 39400, payable: 0 },
  { id: 'c4', name: 'Verma Exports', type: 'Customer', city: 'Surat', phone: '+91 97100 44556', receivable: 0, payable: 0 },
  { id: 'c5', name: 'Joshi Retail', type: 'Customer', city: 'Nashik', phone: '+91 96500 77882', receivable: 0, payable: 0 },
];

export const suppliers: Party[] = [
  { id: 's1', name: 'Gupta Suppliers', type: 'Supplier', city: 'Delhi', phone: '+91 99100 31234', receivable: 0, payable: 12600 },
  { id: 's2', name: 'Patel Wholesale', type: 'Supplier', city: 'Ahmedabad', phone: '+91 98250 66789', receivable: 0, payable: 23800 },
  { id: 's3', name: 'Nair Logistics', type: 'Supplier', city: 'Kochi', phone: '+91 98470 55443', receivable: 0, payable: 4200 },
  { id: 's4', name: 'Kapoor Industries', type: 'Supplier', city: 'Ludhiana', phone: '+91 98150 33221', receivable: 0, payable: 56000 },
];

export const ledgerEntries: LedgerEntry[] = [
  { id: 'l1', date: '2026-10-17', account: 'Sharma Traders', description: 'Receipt against INV-104', debit: 0, credit: 84500 },
  { id: 'l2', date: '2026-10-17', account: 'Gupta Suppliers', description: 'Payment for PO-78', debit: 12600, credit: 0 },
  { id: 'l3', date: '2026-10-16', account: 'Sales', description: 'INV-103 Mehta Electronics', debit: 0, credit: 45200 },
  { id: 'l4', date: '2026-10-15', account: 'Purchases', description: 'PO-79 Patel Wholesale', debit: 23800, credit: 0 },
  { id: 'l5', date: '2026-10-15', account: 'Office Expenses', description: 'Courier - Reddy', debit: 6750, credit: 0 },
  { id: 'l6', date: '2026-10-14', account: 'Iyer & Sons', description: 'Receipt pending', debit: 0, credit: 39400 },
  { id: 'l7', date: '2026-10-13', account: 'Sales', description: 'INV-101 Verma Exports', debit: 0, credit: 112800 },
  { id: 'l8', date: '2026-10-12', account: 'Office Expenses', description: 'Petty cash - Nair', debit: 4200, credit: 0 },
  { id: 'l9', date: '2026-10-11', account: 'Purchases', description: 'PO-80 Kapoor Industries', debit: 56000, credit: 0 },
  { id: 'l10', date: '2026-10-10', account: 'Sales', description: 'INV-100 Joshi Retail', debit: 0, credit: 28750 },
];

export const formatINR = (n: number): string =>
  '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
