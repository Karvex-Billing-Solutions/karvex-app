/** Units for items. The short form is what is saved and printed on bills. */
export const UNIT_OPTIONS: { value: string; label: string }[] = [
  { value: 'Nos', label: 'Nos' }, { value: 'Pcs', label: 'Pcs' }, { value: 'Box', label: 'Box' }, { value: 'Dozen', label: 'Dozen' },
  { value: 'Kg', label: 'Kg' }, { value: 'g', label: 'Gram (g)' }, { value: 'L', label: 'Litre (L)' }, { value: 'ml', label: 'ml' },
];

export const UNITS = UNIT_OPTIONS.map((u) => u.value);
