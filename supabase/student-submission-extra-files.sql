-- Let students add extra PDFs to a task without resetting Graded.
-- Paste into the Supabase SQL editor.

drop policy if exists "students update own submissions" on public.student_submissions;
create policy "students update own submissions"
  on public.student_submissions for update
  to authenticated
  using (auth.uid() = student_id)
  with check (auth.uid() = student_id);

create or replace function public.student_submissions_keep_graded()
returns trigger
language plpgsql
as $$
begin
  if public.is_course_staff() then
    return new;
  end if;
  if old.status = 'approved' then
    new.status := 'approved';
  elsif old.status = 'resubmit' then
    new.status := 'submitted';
  end if;
  return new;
end;
$$;

drop trigger if exists student_submissions_keep_graded on public.student_submissions;
create trigger student_submissions_keep_graded
  before update on public.student_submissions
  for each row
  execute procedure public.student_submissions_keep_graded();
