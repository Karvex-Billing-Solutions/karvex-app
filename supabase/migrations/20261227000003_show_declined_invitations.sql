-- Settings → Members: tell the owner when an invited person declined (before, the invitation just left the
-- list). A declined invitation stays listed for 30 days, until the owner dismisses it, invites the person
-- again, or they join. It does not count towards the limit of people. No table is changed.

begin;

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
                         'expired', i.status = 'pending' and i.expires_at <= now(),
                         'declined_at', case when i.status = 'declined' then i.responded_at end)
                       order by i.created_at desc, i.id)
        from public.invitations i
       where i.business_id = p_business
         and (i.status = 'pending'
              or (i.status = 'declined' and i.responded_at > now() - interval '30 days'
                  -- only the last word: not if they were invited again since, or are a member now
                  and not exists (select 1 from public.invitations n
                                   where n.business_id = i.business_id and n.email = i.email and n.id <> i.id
                                     and (n.status = 'pending' or n.created_at > i.created_at))
                  and not exists (select 1 from public.business_members m join auth.users u on u.id = m.user_id
                                   where m.business_id = i.business_id and lower(u.email) = i.email)))), '[]'::jsonb));
end $$;

-- Cancels an open invitation, or dismisses a declined one (its answer date is kept).
create or replace function public.cancel_invitation(p_business uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._require_owner(p_business);
  update public.invitations set status = 'cancelled', responded_at = coalesce(responded_at, now())
   where id = p_id and business_id = p_business and status in ('pending', 'declined');
  if not found and not exists (select 1 from public.invitations where id = p_id and business_id = p_business and status = 'cancelled') then
    raise exception 'This invitation is no longer open. Refresh the page.';
  end if;
end $$;

commit;
