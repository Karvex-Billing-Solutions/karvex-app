-- Members and invitations (KARVEX only; KARVEX Shop keeps its counter logins).
--
-- The owner invites a person by email as staff or accountant and shares the app's address with them (for
-- example on WhatsApp). There is no secret in the link: an invitation can be accepted only by an account
-- signed in with that same, confirmed email address, once, within 7 days.
--
-- A business has one owner, who cannot be removed or demoted here, and nobody can be made an owner.
-- Inviting needs an active plan. Removing a member and changing a role always work, so an owner can end
-- a former employee's access after the plan has ended.
--
-- Only adds things: no existing business, member or bill is changed.

begin;

create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.businesses (id) on delete cascade,
  email        text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  role         text not null check (role in ('staff', 'accountant')),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  invited_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '7 days',
  responded_at timestamptz
);
-- One open invitation per person and business; inviting again renews it.
create unique index invitations_open_unique on public.invitations (business_id, email) where status = 'pending';
create index invitations_open_email_idx on public.invitations (email) where status = 'pending';

-- Reached only through the functions below.
alter table public.invitations enable row level security;
revoke all on public.invitations from anon, authenticated;

insert into public.rate_limits values ('invite', 20, 3600); -- invitations an owner can send in an hour

create or replace function public._require_owner(p_business uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.member_role(p_business) is distinct from 'owner' then
    raise exception 'You do not have permission to manage members. Only the owner can.' using errcode = '42501';
  end if;
end $$;

-- The caller's confirmed email address, or null (not confirmed, second step missing, or a counter login).
create or replace function public._invitee_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(btrim(u.email)) from auth.users u
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null
     and public.mfa_satisfied() and not public._is_counter_account(u.id)
$$;

/* Owner ---------------------------------------------------------------------------------------- */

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

create or replace function public.cancel_invitation(p_business uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_owner(p_business);
  update public.invitations set status = 'cancelled', responded_at = now()
   where id = p_id and business_id = p_business and status = 'pending';
  if not found and not exists (select 1 from public.invitations where id = p_id and business_id = p_business and status = 'cancelled') then
    raise exception 'This invitation is no longer open. Refresh the page.';
  end if;
end $$;

create or replace function public.list_members(p_business uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._require_owner(p_business);
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email, 'role', m.role, 'joined_at', m.created_at,
                         'name', coalesce(nullif(btrim(p.name), ''), left(u.raw_user_meta_data ->> 'name', 100), ''))
                       order by (m.role = 'owner') desc, m.created_at, u.id)
        from public.business_members m join auth.users u on u.id = m.user_id
             left join public.profiles p on p.user_id = u.id
       where m.business_id = p_business), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'expires_at', i.expires_at,
                                          'expired', i.expires_at <= now()) order by i.created_at desc, i.id)
        from public.invitations i where i.business_id = p_business and i.status = 'pending'), '[]'::jsonb));
end $$;

create or replace function public.set_member_role(p_business uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  perform public._require_owner(p_business);
  if p_role is null or p_role not in ('staff', 'accountant') then raise exception 'Choose Staff or Accountant'; end if;
  select role into v_role from public.business_members where business_id = p_business and user_id = p_user for update;
  if v_role is null then raise exception 'This person is no longer a member. Refresh the page.'; end if;
  if v_role not in ('staff', 'accountant') then raise exception 'The role of the % cannot be changed', v_role; end if;
  update public.business_members set role = p_role where business_id = p_business and user_id = p_user and role <> p_role;
end $$;

-- Ends the person's access at once. Their account and the records they entered stay.
create or replace function public.remove_member(p_business uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text;
begin
  perform public._require_owner(p_business);
  select role into v_role from public.business_members where business_id = p_business and user_id = p_user for update;
  if v_role is null then return; end if; -- already removed: a retry is harmless
  if v_role not in ('staff', 'accountant') then raise exception 'The % cannot be removed here', v_role; end if;
  delete from public.business_members where business_id = p_business and user_id = p_user;
end $$;

/* Invited person ------------------------------------------------------------------------------- */

create or replace function public.my_invitations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'business_name', b.name, 'role', i.role, 'expires_at', i.expires_at)
                            order by i.created_at, i.id), '[]'::jsonb)
    from public.invitations i join public.businesses b on b.id = i.business_id
   where i.status = 'pending' and i.expires_at > now() and i.email = public._invitee_email()
$$;

-- Joins (returns the business id) or declines (returns null).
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
  update public.invitations set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now()
   where id = v_inv.id;
  if not p_accept then return null; end if;
  insert into public.business_members (business_id, user_id, role) values (v_inv.business_id, v_uid, v_inv.role)
  on conflict do nothing; -- already a member: the role stays as it is
  return v_inv.business_id;
end $$;

revoke execute on function public._require_owner(uuid), public._invitee_email() from public, anon, authenticated;
revoke execute on function public.invite_member(uuid, text, text), public.cancel_invitation(uuid, uuid),
  public.list_members(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.my_invitations(), public.respond_invitation(uuid, boolean) from public, anon;
grant execute on function public.invite_member(uuid, text, text), public.cancel_invitation(uuid, uuid),
  public.list_members(uuid), public.set_member_role(uuid, uuid, text), public.remove_member(uuid, uuid),
  public.my_invitations(), public.respond_invitation(uuid, boolean) to authenticated;

commit;
