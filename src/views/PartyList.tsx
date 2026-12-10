import { useState } from 'react';
import type { PartyForm, PartyWithBalance as Party } from '@/lib/types';
import { EMAIL_RE, formatINR } from '@/lib/format';
import { STATES, gstinError, stateFromGstin, stateName } from '@/lib/gst';
import { Phone, MapPin, Mail, Plus, Pencil, Trash2, Search } from 'lucide-react';
import Modal from '@/components/Modal';
import Field, { inputClass } from '@/components/Field';
import { useToast } from '@/components/toast-context';
import { useConfirm } from '@/components/confirm-context';
import ExportButtons from '@/components/ExportButtons';
import { type ExportDoc } from '@/lib/exporter';
import { useBusy } from '@/lib/useBusy';
import { useDebounced, usePage } from '@/lib/hooks';
import Pager from '@/components/Pager';
import { LoadError } from '@/components/QueryState';
import * as api from '@/lib/api';
import { useParties, useSave } from '@/lib/queries';
import { useBusiness } from '@/store/session';

const PAGE = 48;
const empty: PartyForm = { name: '', type: 'Customer', phone: '', email: '', gstin: '', address: '', city: '', state: '', openingBalance: 0 };

export default function PartyList({ kind }: { kind: 'Customer' | 'Supplier' }) {
  const { canWrite, businessId } = useBusiness();
  const { notify } = useToast();
  const { confirm } = useConfirm();
  const [busy, run] = useBusy();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Party | null>(null);
  const editId = editing?.id ?? null;
  const [form, setForm] = useState<PartyForm>({ ...empty, type: kind });
  const search = useDebounced(query.trim());
  const [page, setPage] = usePage(`${kind}|${search}`);
  const q = useParties({ type: kind, search, sort: 'name', page, size: PAGE });
  const saveParty = useSave('party', (b, a: { id?: string; form: PartyForm; updatedAt?: string }) => api.saveParty(b, a.id, a.form, a.updatedAt));
  const deleteParty = useSave('party', (b, id: string) => api.deleteParty(b, id));

  const isCustomer = kind === 'Customer';
  const list = q.data?.rows ?? [];

  const exportDoc = async (): Promise<ExportDoc> => {
    const all = await api.listAllParties(businessId, { type: kind, search, sort: 'name' });
    return {
      title: `${kind}s`,
      subtitle: search ? `Filtered by "${search}"` : undefined,
      filename: `${kind.toLowerCase()}s`,
      tables: [{
        name: `${kind}s`,
        columns: [
          { header: 'Name' }, { header: 'City' }, { header: 'State' }, { header: 'Phone' }, { header: 'Email' }, { header: 'GSTIN' },
          { header: isCustomer ? 'Receivable' : 'Payable', kind: 'money' },
        ],
        rows: all.map((p) => [p.name, p.city, stateName(p.state), p.phone, p.email, p.gstin, p.balance]),
      }],
    };
  };

  const openAdd = () => { setEditing(null); setForm({ ...empty, type: kind }); setOpen(true); };
  const openEdit = (p: Party) => {
    setEditing(p);
    setForm({ name: p.name, type: p.type, phone: p.phone, email: p.email, gstin: p.gstin, address: p.address, city: p.city, state: p.state, openingBalance: p.openingBalance });
    setOpen(true);
  };

  const save = () => run(async () => {
    const problem = !form.name.trim() ? `Enter the ${kind.toLowerCase()} name`
      : gstinError(form.gstin) || (form.email && !EMAIL_RE.test(form.email) ? 'Enter a valid email address' : '');
    if (problem) { notify(problem, 'error'); return; }
    try {
      await saveParty.mutateAsync({ id: editId ?? undefined, form: { ...form, name: form.name.trim() }, updatedAt: editing?.updatedAt });
      notify(`${kind} ${editId ? 'updated' : 'added'}`);
      setOpen(false);
    } catch (e) {
      notify(api.friendlyError(e).message, 'error');
    }
  });

  const remove = async (p: Party) => {
    const ok = await confirm({ title: `Delete ${p.name}?`, message: `This ${kind.toLowerCase()} will be removed from your records. Parties with bills or payments cannot be deleted.`, confirmLabel: 'Delete' });
    if (!ok) return;
    await run(async () => {
      try {
        await deleteParty.mutateAsync(p.id);
        notify(`${kind} deleted`, 'info');
      } catch (e) {
        notify(api.friendlyError(e).message, 'error');
      }
    });
  };

  const onGstin = (value: string) => {
    const gstin = value.toUpperCase();
    const st = stateFromGstin(gstin);
    setForm({ ...form, gstin, state: st || form.state });
  };

  return (
    <div className="space-y-4">
      <div className="card p-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${kind.toLowerCase()}s...`} className={`${inputClass} pl-9`} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportButtons build={exportDoc} />
          {canWrite && (
            <button onClick={openAdd} className="btn btn-primary">
              <Plus className="h-4 w-4" /> Add {kind}
            </button>
          )}
        </div>
      </div>

      {q.isError && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <div className="card empty-state">Loading…</div>}
      {q.isSuccess && list.length === 0 && (
        <div className="card empty-state">
          {search ? `No ${kind.toLowerCase()}s match your search.` : `No ${kind.toLowerCase()}s yet.${canWrite ? ` Click "Add ${kind}" to create one.` : ''}`}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {list.map((p) => {
          const bal = p.balance;
          return (
            <div key={p.id} className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-md flex items-center justify-center bg-brand-50 text-brand-800 border border-brand-100 text-sm font-semibold shrink-0">
                    {p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 truncate">{p.gstin || 'No GSTIN'}</p>
                  </div>
                </div>
                {canWrite && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => openEdit(p)} aria-label={`Edit ${p.name}`} className="icon-btn"><Pencil className="h-4 w-4" /></button>
                    <button onClick={() => remove(p)} disabled={busy} aria-label={`Delete ${p.name}`} className="icon-btn icon-btn-danger"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )}
              </div>

              <div className="mt-4 space-y-1.5 text-sm">
                <p className="flex items-center gap-2 text-slate-600"><MapPin className="h-4 w-4 text-slate-500" /> {[p.city, stateName(p.state)].filter(Boolean).join(', ') || '—'}</p>
                <p className="flex items-center gap-2 text-slate-600"><Phone className="h-4 w-4 text-slate-500" /> {p.phone || '—'}</p>
                <p className="flex items-center gap-2 text-slate-600 truncate"><Mail className="h-4 w-4 text-slate-500" /> {p.email || '—'}</p>
              </div>

              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <p className="text-xs text-slate-500">{bal < 0 ? 'Advance' : isCustomer ? 'Receivable' : 'Payable'}</p>
                  <p className={`text-sm font-semibold ${bal === 0 ? 'text-slate-500' : bal < 0 ? 'text-sky-700' : isCustomer ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {bal === 0 ? 'Settled' : formatINR(Math.abs(bal))}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {(q.data?.count ?? 0) > PAGE && (
        <div className="card overflow-hidden"><Pager page={page} size={PAGE} count={q.data?.count ?? 0} onPage={setPage} loading={q.isFetching} /></div>
      )}

      <Modal
        open={open}
        title={editId ? `Edit ${kind}` : `Add ${kind}`}
        subtitle="Contact and GST details"
        onClose={() => setOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <button onClick={() => setOpen(false)} className="btn btn-secondary">Cancel</button>
            <button onClick={save} disabled={busy} className="btn btn-primary disabled:opacity-60">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Name" className="sm:col-span-2"><input className={inputClass} maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="GSTIN (optional)"><input className={inputClass} value={form.gstin} maxLength={15} placeholder="27ABCDE1234F1Z5" onChange={(e) => onGstin(e.target.value)} /></Field>
          <Field label="State">
            <select className={inputClass} value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
              <option value="">Select state</option>
              {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} - {s.name}</option>)}
            </select>
          </Field>
          <Field label="Address" className="sm:col-span-2"><input className={inputClass} maxLength={500} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="City"><input className={inputClass} maxLength={100} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Phone"><input className={inputClass} maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Email"><input className={inputClass} maxLength={200} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label={isCustomer ? 'Opening balance (they owe you)' : 'Opening balance (you owe them)'}>
            <input type="number" step="0.01" className={inputClass} value={form.openingBalance || ''} placeholder="0" onChange={(e) => setForm({ ...form, openingBalance: +e.target.value })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
