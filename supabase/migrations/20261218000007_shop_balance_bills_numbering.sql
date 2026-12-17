-- KARVEX Shop:
-- 1. Bill numbers start at INV-1 and count up without leading zeros (KARVEX keeps INV-0001).
-- 2. A sale may carry the customer's mobile number (10 digits), kept on the customer.
-- 3. A sale with money still to come (a "balance" bill) needs the customer's name and mobile number.
do $$
declare
  d text;
  decl_old text := E'  v_number     text := btrim(coalesce(p ->> ''number'', ''''));';
  party_old text := E'  -- Party: reuse by name, or create.\n';
  insert_old text := E'    insert into public.parties (business_id, name, type, state) values (p_business, v_name, v_party_type, v_pos)\n    returning * into v_party;\n  end if;';
  num_old text := 'v_number := v_prefix || case when v_seq < 10000 then lpad(v_seq::text, 4, ''0'') else v_seq::text end;';
begin
  d := pg_get_functiondef('public.save_voucher(uuid, uuid, jsonb)'::regprocedure);
  if (length(d) - length(replace(d, decl_old, ''))) / length(decl_old) <> 1 then raise exception 'save_voucher: v_number declaration not found once'; end if;
  if (length(d) - length(replace(d, party_old, ''))) / length(party_old) <> 1 then raise exception 'save_voucher: party comment not found once'; end if;
  if (length(d) - length(replace(d, insert_old, ''))) / length(insert_old) <> 1 then raise exception 'save_voucher: party insert not found once'; end if;
  if (length(d) - length(replace(d, num_old, ''))) / length(num_old) <> 1 then raise exception 'save_voucher: numbering not found once'; end if;

  d := replace(d, decl_old, decl_old || E'\n  v_phone      text := btrim(coalesce(p ->> ''party_phone'', ''''));');
  d := replace(d, party_old,
       E'  -- A phone number is 10 digits; a shop sale with money still to come needs the customer''s name and number.\n'
    || E'  if v_phone <> '''' and v_phone !~ ''^[6-9][0-9]{9}$'' then\n'
    || E'    raise exception ''Enter a 10-digit mobile number for the customer'';\n'
    || E'  end if;\n'
    || E'  if v_biz.product = ''shop'' and v_kind = ''Sale'' and v_old.id is null and v_paid_now < v_total then\n'
    || E'    if lower(v_name) = ''walk-in customer'' then raise exception ''Enter the customer name for a balance bill''; end if;\n'
    || E'    if v_phone = '''' then raise exception ''Enter the customer mobile number for a balance bill''; end if;\n'
    || E'  end if;\n'
    || party_old);
  d := replace(d, insert_old,
       E'    insert into public.parties (business_id, name, type, state, phone) values (p_business, v_name, v_party_type, v_pos, v_phone)\n'
    || E'    returning * into v_party;\n'
    || E'  elsif v_phone <> '''' and v_party.phone is distinct from v_phone then\n'
    || E'    update public.parties set phone = v_phone where id = v_party.id returning * into v_party;\n'
    || E'  end if;');
  d := replace(d, num_old,
       'v_number := v_prefix || case when v_biz.product = ''shop'' or v_seq >= 10000 then v_seq::text else lpad(v_seq::text, 4, ''0'') end;');
  execute d;
end $$;
