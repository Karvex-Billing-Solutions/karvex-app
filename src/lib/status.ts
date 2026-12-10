import type { BillStatus } from '@/lib/types';

export const statusStyles: Record<BillStatus, string> = {
  Paid: 'pill-success',
  Partial: 'pill-info',
  Unpaid: 'pill-warning',
  Overdue: 'pill-danger',
  Cancelled: 'pill-neutral',
};
