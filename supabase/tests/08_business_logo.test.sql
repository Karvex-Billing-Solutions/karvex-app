-- Shop logo: owners set or remove it; only small PNG, JPEG or WebP data URLs are accepted;
-- staff and other businesses cannot change it.
begin;
select plan(9);

create temp table t as
select tests.create_user('logo-owner@test.local') as owner,
       tests.create_user('logo-staff@test.local') as staff,
       tests.create_user('logo-other@test.local') as other;
grant select on t to public;
alter table t add column biz uuid, add column other_biz uuid;
update t set biz = (tests.seed_business(owner, 'Logo Medical') ->> 'business')::uuid,
             other_biz = (tests.seed_business(other, 'Other Shop') ->> 'business')::uuid;
insert into public.business_members (business_id, user_id, role) select biz, staff, 'staff' from t;

select is((select logo from public.businesses where id = (select biz from t)), '', 'a business starts without a logo');

select tests.login_as(owner) from t;
select lives_ok(format($$update public.businesses set logo = 'data:image/png;base64,iVBORw0KGgo=' where id = %L$$, (select biz from t)),
  'the owner can set a PNG logo');
select is((select logo from public.businesses where id = (select biz from t)), 'data:image/png;base64,iVBORw0KGgo=', 'and it is saved');
select throws_ok(format($$update public.businesses set logo = 'data:image/svg+xml;base64,PHN2Zz4=' where id = %L$$, (select biz from t)),
  '23514', null, 'an SVG logo is refused');
select throws_ok(format($$update public.businesses set logo = 'javascript:alert(1)' where id = %L$$, (select biz from t)),
  '23514', null, 'anything that is not an image is refused');
select throws_ok(format($$update public.businesses set logo = 'data:image/png;base64,' || repeat('A', 300000) where id = %L$$, (select biz from t)),
  '23514', null, 'a logo that is too large is refused');
select lives_ok(format($$update public.businesses set logo = '' where id = %L$$, (select biz from t)),
  'the owner can remove the logo');

-- Staff: the update matches no row (owners only), so nothing changes.
select tests.login_as(staff) from t;
update public.businesses set logo = 'data:image/png;base64,iVBORw0KGgo=' where id = (select biz from t);
select tests.logout();
select is((select logo from public.businesses where id = (select biz from t)), '', 'staff cannot change the logo');

-- Another business's owner cannot change it either.
select tests.login_as(other) from t;
update public.businesses set logo = 'data:image/png;base64,iVBORw0KGgo=' where id = (select biz from t);
select tests.logout();
select is((select logo from public.businesses where id = (select biz from t)), '', 'another business cannot change the logo');

select * from finish();
rollback;
