import { useState } from 'react';
import { useStore, type Party } from '@/store/StoreContext';
import { formatINR } from '@/data/mockData';
import { Phone, MapPin, Mail, Plus, Pencil, Trash2, Search } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmProvider';

const empty: Omit<Party, 'id'> = { name: '', type: 'Customer', city: '', phone: '', email: '', gstin: '' };

export default function PartyList({ kind }: { kind: 'Customer' | 'Supplier' }) {
  const { parties, partyBalances, addParty, updateParty, deleteParty } = useStore();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Omit<Party, 'id'>>({ ...empty, type: kind });

  const list = parties
    .filter((p) => p.type === kind)
    .filter((p) => `${p.name} ${p.city} ${p.phone}`.toLowerCase().includes(query.toLowerCase()));

  const openAdd = () => { setEditId(null); setForm({ ...empty, type: kind }); setOpen(true); };
  const openEdit = (p: Party) => { setEditId(p.id); setForm({ name: p.name, type: p.type, city: p.city, phone: p.phone, email: p.email, gstin: p.gstin }); setOpen(true); };

  const save = () => {
    if (!form.name.trim()) { notify('Name is required', 'error'); return; }
    if (form.phone && !/^[\d\s+()-]{8,}$/.test(form.phone)) { notify('Enter a valid phone number', 'error'); return; }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) { notify('Enter a valid email', 'error'); return; }
    if (editId) { updateParty(editId, form); notify(`${kind} updated`); }
    else { addParty(form); notify(`${kind} added`); }
    setOpen(false);
  };

  const remove = async (p: Party) => {
    const ok = await confirm({ title: `Delete ${p.name}?`, message: `This ${kind.toLowerCase()} will be removed from your records.`, confirmLabel: 'Delete' });
    if (ok) { deleteParty(p.id); notify(`${kind} deleted`, 'info'); }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${kind.toLowerCase()}s...`} className={`${inputClass} pl-9`} />
        </div>
        <button onClick={openAdd} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-3 py-2 rounded-lg transition whitespace-nowrap">
          <Plus className="h-4 w-4" /> Add {kind}
        </button>
      </div>

      {list.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400">
          No {kind.toLowerCase()}s found. Click "Add {kind}" to create one.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {list.map((p) => {
          const bal = partyBalances.find((b) => b.partyId === p.id);
          const outstanding = bal ? Math.abs(bal.balance) : 0;
          return (
            <div key={p.id} className="bg-white rounded-2xl p-5 border border-slate-200 hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`h-11 w-11 rounded-xl flex items-center justify-center text-white font-semibold shrink-0 ${kind === 'Customer' ? 'bg-gradient-to-br from-emerald-500 to-teal-600' : 'bg-gradient-to-br from-sky-500 to-indigo-600'}`}>
                    {p.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500">{kind}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => openEdit(p)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"><Pencil className="h-4 w-4" /></button>
                  <button onClick={() => remove(p)} className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                </div>
              </div>

              <div className="mt-4 space-y-1.5 text-sm">
                <p className="flex items-center gap-2 text-slate-600"><MapPin className="h-4 w-4 text-slate-400" /> {p.city || '—'}</p>
                <p className="flex items-center gap-2 text-slate-600"><Phone className="h-4 w-4 text-slate-400" /> {p.phone || '—'}</p>
                <p className="flex items-center gap-2 text-slate-600 truncate"><Mail className="h-4 w-4 text-slate-400" /> {p.email || '—'}</p>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <p className="text-xs text-slate-500">{kind === 'Customer' ? 'Receivable' : 'Payable'}</p>
                  <p className={`text-sm font-semibold ${outstanding > 0 ? (kind === 'Customer' ? 'text-emerald-600' : 'text-rose-600') : 'text-slate-400'}`}>
                    {outstanding > 0 ? formatINR(outstanding) : 'Cleared'}
                  </p>
                </div>
                {bal && outstanding > 0 && (
                  <span className={`text-xs font-medium px-2 py-1 rounded-full ${bal.balance >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{bal.balance >= 0 ? 'Cr' : 'Dr'}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={open}
        title={editId ? `Edit ${kind}` : `Add ${kind}`}
        subtitle="Contact and GST details"
        onClose={() => setOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="px-4 py-2 text-sm rounded-lg text-slate-600 hover:bg-slate-100">Cancel</button>
            <button onClick={save} className="px-4 py-2 text-sm rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium">Save</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name" className="sm:col-span-2"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="City"><input className={inputClass} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email" className="sm:col-span-2"><input className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="GSTIN" className="sm:col-span-2"><input className={inputClass} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
