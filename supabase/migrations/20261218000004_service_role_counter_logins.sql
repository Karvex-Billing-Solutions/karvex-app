-- The counter-logins server function runs as service_role. It checks that the caller owns the business,
-- reads the business's product, and adds the new counter as a member. Earlier hardening left service_role
-- with no table rights, so every owner was refused. Grant only what the function uses.
grant select on public.businesses to service_role;
grant select, insert on public.business_members to service_role;
