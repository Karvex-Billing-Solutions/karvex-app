import type { BillStatus } from '@/store/StoreContext';

export const statusStyles: Record<BillStatus, string> = {
  Paid: 'pill-success',
  Partial: 'pill-info',
  Unpaid: 'pill-warning',
  Overdue: 'pill-danger',
};
