// Shapes of the records the app works with (camelCase; the database uses snake_case).

export type PayMode = 'Cash' | 'UPI' | 'Bank' | 'Cheque';
export type VoucherKind = 'Sale' | 'Purchase';
export type PartyType = 'Customer' | 'Supplier';
/** counter: billing-only login of a KARVEX Shop business (it signs in on the Shop website). */
export type Role = 'owner' | 'staff' | 'accountant' | 'counter';
/** Roles an owner can give to someone they invite. */
export type InviteRole = 'staff' | 'accountant';
export type BillStatus = 'Paid' | 'Partial' | 'Unpaid' | 'Overdue' | 'Cancelled';

export const PAY_MODES: PayMode[] = ['Cash', 'UPI', 'Bank', 'Cheque'];

export interface Company {
  name: string;
  gstin: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  email: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  upiId: string;
  terms: string;
  salePrefix: string;
  purchasePrefix: string;
  /** Inviting people is switched on for this company (only a KARVEX administrator can change it). */
  teamEnabled: boolean;
  /** Small image data URL printed on bills; '' when none. */
  logo: string;
  updatedAt: string;
}

export interface Item {
  id: string;
  name: string;
  sku: string;
  hsn: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  gstRate: number;
  stock: number;
  reorderLevel: number;
  updatedAt: string;
}

export type ItemForm = Omit<Item, 'id' | 'updatedAt'>;

export interface Party {
  id: string;
  name: string;
  type: PartyType;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  city: string;
  state: string; // state code, e.g. "27"
  /** Amount owed at the start: by the customer to us, or by us to the supplier. */
  openingBalance: number;
  updatedAt: string;
}

export type PartyForm = Omit<Party, 'id' | 'updatedAt'>;

export interface PartyWithBalance extends Party {
  billed: number;
  /** Active credit notes issued to this customer. */
  credited?: number;
  paid: number;
  /** Positive: customer owes us / we owe the supplier. Negative: advance. */
  balance: number;
}

export interface SaleLine {
  itemId: string;
  name: string;
  hsn: string;
  unit: string;
  qty: number;
  price: number;
  gstRate: number;
  discount: number; // percent
  /** Purchase price per unit when the line was saved, used for profit. */
  cost: number;
  taxable?: number;
  tax?: number;
  amount?: number;
}

export interface BillRow {
  id: string;
  kind: VoucherKind;
  /** Total of active credit notes against this invoice (sales only). */
  credited?: number;
  number: string;
  partyId: string;
  partyName: string;
  date: string;
  dueDate: string;
  placeOfSupply: string;
  interState: boolean;
  vehicleNumber: string;
  boxes: number;
  notes: string;
  subtotal: number;
  discount: number;
  taxable: number;
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
  recordStatus: 'Active' | 'Cancelled';
  cancelReason: string;
  createdAt: string;
  paid: number;
  balance: number;
  status: BillStatus;
}

export interface BillDetail extends BillRow {
  lines: SaleLine[];
  autoPayment: { amount: number; mode: PayMode } | null;
  otherPaid: number;
}

export interface Payment {
  id: string;
  kind: 'In' | 'Out';
  partyId: string;
  partyName: string;
  date: string;
  amount: number;
  mode: PayMode;
  reference: string;
  note: string;
  voucherId: string;
  auto: boolean;
  billNumber: string;
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  mode: PayMode;
}

export type ExpenseForm = Omit<Expense, 'id'>;

export interface VoucherInput {
  number: string;
  kind: VoucherKind;
  partyName: string;
  date: string;
  dueDate: string;
  placeOfSupply: string;
  vehicleNumber: string;
  boxes: number;
  notes: string;
  lines: SaleLine[];
  paidNow: number;
  payMode: PayMode;
}

export interface PaymentInput {
  kind: 'In' | 'Out';
  partyId: string;
  date: string;
  amount: number;
  mode: PayMode;
  reference: string;
  note: string;
  voucherId: string;
}

export interface PnL {
  revenue: number;
  cogs: number;
  grossProfit: number;
  operatingExpenses: number;
  netProfit: number;
  purchases: number;
  gstOut: number;
  gstIn: number;
  salesTotal: number;
  salesCount: number;
  purchaseCount: number;
  expenseCount: number;
}

export interface Profile {
  name: string;
  phone: string;
  city: string;
}

export interface Preferences {
  lowStockAlerts: boolean;
  fiscalYearStart: string; // MM-DD
}

export interface Membership {
  businessId: string;
  name: string;
  role: Role;
  product: 'suite' | 'shop';
}

export interface Page<T> {
  rows: T[];
  count: number;
}
