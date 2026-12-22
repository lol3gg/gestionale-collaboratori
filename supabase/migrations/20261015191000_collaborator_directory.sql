-- Conteggi collaboratori senza scaricare tutte le aziende e tutti i log (tetto 1000 di PostgREST).
-- Solo gli admin. Una riga per profilo.

create or replace function public.collaborator_directory()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.require_active_user();
  if not public.is_admin() then
    raise exception 'Solo l''amministratore può vedere l''elenco';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(row) order by row.active desc, row.role asc, row.full_name asc)
    from (
      select
        p.id,
        p.full_name,
        p.email,
        p.role,
        p.active,
        p.approval_status,
        coalesce(p.daily_goal, 30) as daily_goal,
        p.created_at,
        (
          select count(*)::int
          from public.companies as c
          where c.assigned_to = p.id
        ) as assigned_companies,
        (
          select count(*)::int
          from public.call_logs as l
          where l.user_id = p.id
        ) as calls_total,
        (
          select count(*)::int
          from public.call_logs as l
          where l.user_id = p.id
            and l.outcome = 'accettato'
        ) as calls_accepted,
        (
          select count(*)::int
          from public.call_logs as l
          where l.user_id = p.id
            and l.outcome = 'rifiutato'
        ) as calls_rejected
      from public.profiles as p
    ) as row
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collaborator_directory() from public, anon;
grant execute on function public.collaborator_directory() to authenticated;

notify pgrst, 'reload schema';
