-- Bills list: who made each bill (the owner, staff, or a billing-counter login), so a shop owner can see
-- what was billed at the counter. Only the user id is added; the app shows it as "Owner" or the counter's
-- username from list_counter_logins (owner only). The column is appended, so the view keeps its other columns.
create or replace view public.bill_rows with (security_invoker = true) as
select v.id, v.business_id, v.kind, v.number, v.party_id, v.party_name, v.date, v.due_date, v.place_of_supply,
       v.inter_state, v.vehicle_number, v.boxes, v.notes, v.subtotal, v.discount, v.taxable, v.gst, v.cgst, v.sgst,
       v.igst, v.round_off, v.total, v.status as record_status, v.cancel_reason, v.cancelled_at, v.created_at,
       case when v.status = 'Cancelled' then 0 else v.paid end as paid,
       case when v.status = 'Cancelled' then 0 else greatest(v.total - v.credited - v.paid, 0) end as balance,
       public.bill_status(v.status, v.total - v.credited, v.paid, v.due_date) as status,
       case when v.status = 'Cancelled' then 0 else v.credited end as credited,
       v.created_by
  from public.vouchers v;
