-- Collaboratori possono eliminare aziende assegnate a loro (es. non target).

drop policy if exists companies_delete_assigned on public.companies;

create policy companies_delete_assigned
  on public.companies for delete to authenticated
  using (
    public.is_active_user()
    and assigned_to = auth.uid()
  );
