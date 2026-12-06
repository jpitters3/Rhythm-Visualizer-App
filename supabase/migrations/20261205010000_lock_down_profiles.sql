-- Users could make themselves admin or Pro by updating their own profile, and
-- anyone (signed out included) could read every profile: names, goals, Stripe ids.

-- 1. Role, subscription and Stripe columns: browser callers can't set them.
-- Not SECURITY DEFINER, so current_user is the caller: edge functions
-- (service_role) and definer functions (postgres) pass through.
create or replace function public.protect_profile_privileges()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'student';
    new.subscription_tier := 'player';
    new.subscription_status := null;
    new.subscription_expires_at := null;
    new.subscription_resumes_at := null;
    new.subscription_source := null;
    new.stripe_customer_id := null;
    new.stripe_subscription_id := null;
  elsif (new.role, new.subscription_tier, new.subscription_status, new.subscription_expires_at,
         new.subscription_resumes_at, new.subscription_source, new.stripe_customer_id, new.stripe_subscription_id)
        is distinct from
        (old.role, old.subscription_tier, old.subscription_status, old.subscription_expires_at,
         old.subscription_resumes_at, old.subscription_source, old.stripe_customer_id, old.stripe_subscription_id) then
    raise exception 'Role and subscription can only be changed by the server' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_privileges on public.profiles;
create trigger protect_profile_privileges
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- 2. Full rows: yourself, teachers and admins only.
drop policy if exists "Public profiles are viewable by everyone." on public.profiles;
create policy "Own profile, or teachers and admins"
  on public.profiles for select
  using (auth.uid() = user_id or (select public.current_user_role()) in ('admin', 'teacher'));

-- What everyone may see of other people (shared pages, feed, community).
-- Runs as its owner, so it bypasses the policy above for these columns only.
create or replace view public.public_profiles as
  select user_id, username, avatar_url, bio from public.profiles;
grant select on public.public_profiles to anon, authenticated;
