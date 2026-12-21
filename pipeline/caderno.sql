-- Caderno do Compendium de Tagmar: perguntas e notas de cada usuário.
-- Rode uma vez no SQL Editor do projeto Supabase.

create table if not exists public.caderno_itens (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  tipo text not null check (tipo in ('pergunta', 'nota')),
  verbete text,
  titulo text not null default '' check (char_length(titulo) <= 2000),
  corpo text not null default '' check (char_length(corpo) <= 60000),
  modo text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create index if not exists caderno_itens_usuario on public.caderno_itens (user_id, atualizado_em desc);

-- Cada pessoa só enxerga e altera as próprias linhas.
alter table public.caderno_itens enable row level security;

drop policy if exists "caderno: ler o que é meu" on public.caderno_itens;
create policy "caderno: ler o que é meu" on public.caderno_itens
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "caderno: criar o que é meu" on public.caderno_itens;
create policy "caderno: criar o que é meu" on public.caderno_itens
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "caderno: alterar o que é meu" on public.caderno_itens;
create policy "caderno: alterar o que é meu" on public.caderno_itens
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "caderno: apagar o que é meu" on public.caderno_itens;
create policy "caderno: apagar o que é meu" on public.caderno_itens
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.caderno_itens from anon;
grant select, insert, update, delete on public.caderno_itens to authenticated;
