import { describe, expect, it } from 'vitest';
import { friendlyError } from '@/lib/api';

describe('friendlyError', () => {
  it('explains a bill that cannot be deleted because its goods were sold', () => {
    const e = friendlyError({ code: 'P0001', message: 'Cannot cancel PUR-0001. Not enough stock for Bangda: only 90 Nos available' });
    expect(e.message).toBe('Cannot delete PUR-0001: some Bangda from this bill has already been sold (only 90 Nos left in stock). Edit the bill instead, or delete those sales first.');
  });
  it('passes through the item delete refusal from the database', () => {
    const msg = 'Cannot delete Bangda: it is on bill PUR-0002, which is not deleted. Delete that bill first, or keep the item.';
    expect(friendlyError({ code: 'P0001', message: msg }).message).toBe(msg);
  });
});
