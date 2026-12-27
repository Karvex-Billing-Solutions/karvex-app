-- Team members are switched on per company by a KARVEX administrator. Off for every company, existing and new.
-- While it is off the owner cannot invite and open invitations cannot be accepted. People who are already
-- members keep working, and the owner can still change their role or remove them.

begin;

-- Owners can read it but not change it: the update grant on businesses names its columns, and this is not one.
alter table public.businesses add column team_enabled boolean not null default false;

alter table public.admin_actions drop constraint admin_actions_action_check;
alter table public.admin_actions add constraint admin_actions_action_check
  check (action in ('activate', 'suspend', 'restore', 'set_price', 'set_product', 'team_on', 'team_off'));

create or replace function public.admin_set_team(p_business uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := public._require_admin();
  v_biz   public.businesses;
begin
  if p_enabled is null then raise exception 'Choose on or off'; end if;
  select * into v_biz from public.businesses where id = p_business for update;
  if v_biz.id is null then raise exception 'Company not found'; end if;
  if v_biz.product <> 'suite' then raise exception 'Team members are available in KARVEX only'; end if;
  if v_biz.team_enabled = p_enabled then return; end if; -- already so: a retry changes nothing
  update public.businesses set team_enabled = p_enabled where id = p_business;
  insert into public.admin_actions (admin_id, action, target_user, details)
  values (v_admin, case when p_enabled then 'team_on' else 'team_off' end,
          (select user_id from public.business_members where business_id = p_business and role = 'owner' order by created_at limit 1),
          jsonb_build_object('company', v_biz.name));
end $$;
revoke execute on function public.admin_set_team(uuid, boolean) from public, anon;
grant execute on function public.admin_set_team(uuid, boolean) to authenticated;

-- As before, with each company's id and switch.
create or replace function public.admin_customer(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
begin
  perform public._require_admin();
  select public._admin_customer_row(u.id) || jsonb_build_object(
    'last_sign_in_at', u.last_sign_in_at,
    'mfa_enabled', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'),
    'business_names', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'created_at', b.created_at,
                                                                    'team_enabled', b.team_enabled) order by b.created_at)
                                  from public.business_members m join public.businesses b on b.id = m.business_id
                                 where m.user_id = u.id and m.role = 'owner'), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(s) - 'user_id' order by s.activated_at desc)
                            from public.subscription_payments s where s.user_id = u.id), '[]'::jsonb),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'action', a.action, 'details', a.details,
                                                             'admin_email', ae.email) order by a.at desc)
                           from public.admin_actions a left join auth.users ae on ae.id = a.admin_id
                          where a.target_user = u.id), '[]'::jsonb)
  ) into v
  from auth.users u where u.id = p_user;
  if v is null then raise exception 'Customer not found'; end if;
  return v;
end $$;

-- As before, refused while the switch is off.
create or replace function public.invite_member(p_business uuid, p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_state text;
  v_inv   public.invitations;
begin
  perform public._require_owner(p_business);
  if (select product from public.businesses where id = p_business) <> 'suite' then
    raise exception 'Invitations are available in KARVEX only';
  end if;
  if not (select team_enabled from public.businesses where id = p_business) then
    raise exception 'Inviting people is not turned on for your company. Contact KARVEX support.';
  end if;
  v_state := public.business_license_state(p_business);
  if v_state = 'suspended' then
    raise exception 'This KARVEX account is suspended, so people cannot be invited. Contact support.' using errcode = 'KX402';
  elsif v_state not in ('pro', 'trial') then
    raise exception 'Your KARVEX plan has ended. Renew it to invite people.' using errcode = 'KX402';
  end if;
  if p_role is null or p_role not in ('staff', 'accountant') then raise exception 'Choose Staff or Accountant'; end if;
  if char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  perform public.throttle('invite');

  -- One at a time per business, so the limit below cannot be raced.
  perform pg_advisory_xact_lock(hashtext('members:' || p_business::text));
  if exists (select 1 from public.business_members m join auth.users u on u.id = m.user_id
              where m.business_id = p_business and lower(u.email) = v_email) then
    raise exception '% is already a member', v_email;
  end if;
  if (select count(*) from public.business_members where business_id = p_business)
     + (select count(*) from public.invitations where business_id = p_business and status = 'pending'
           and expires_at > now() and email <> v_email) >= 5 then
    raise exception 'A company can have at most 5 people, including open invitations. Remove someone first.';
  end if;

  insert into public.invitations (business_id, email, role, invited_by) values (p_business, v_email, p_role, auth.uid())
  on conflict (business_id, email) where status = 'pending' do update
    set role = excluded.role, invited_by = excluded.invited_by, created_at = now(), expires_at = excluded.expires_at
  returning * into v_inv;
  return jsonb_build_object('id', v_inv.id, 'email', v_inv.email, 'role', v_inv.role, 'expires_at', v_inv.expires_at, 'expired', false);
end $$;

create or replace function public.my_invitations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'business_name', b.name, 'role', i.role, 'expires_at', i.expires_at)
                            order by i.created_at, i.id), '[]'::jsonb)
    from public.invitations i join public.businesses b on b.id = i.business_id
   where b.team_enabled and i.status = 'pending' and i.expires_at > now() and i.email = public._invitee_email()
$$;

create or replace function public.respond_invitation(p_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invitations;
begin
  if p_accept is null then raise exception 'Choose Join or Decline'; end if;
  -- The same answer for a wrong id and someone else's invitation.
  select * into v_inv from public.invitations where id = p_id and email = public._invitee_email() for update;
  if v_inv.status = 'accepted' and p_accept and exists
     (select 1 from public.business_members where business_id = v_inv.business_id and user_id = v_uid) then
    return v_inv.business_id; -- a retry after a lost reply
  end if;
  if v_inv.status = 'declined' and not p_accept then return null; end if;
  if v_inv.id is null or v_inv.status <> 'pending' or v_inv.expires_at <= now() then
    raise exception 'This invitation is no longer valid. Ask the owner to invite you again.';
  end if;
  if p_accept and not (select team_enabled from public.businesses where id = v_inv.business_id) then
    raise exception 'This company cannot add people right now. Ask its owner to contact KARVEX support.';
  end if;
  update public.invitations set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = v_inv.id;
  if not p_accept then return null; end if;
  insert into public.business_members (business_id, user_id, role) values (v_inv.business_id, v_uid, v_inv.role)
  on conflict do nothing; -- already a member: the role stays as it is
  return v_inv.business_id;
end $$;

commit;
