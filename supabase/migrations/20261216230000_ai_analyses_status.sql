-- Analisi AI generate in sottofondo: la funzione `coach` crea la riga "in corso" e risponde subito,
-- poi la completa (o segna l'errore). L'app controlla la riga finché non è pronta: così un'attesa
-- lunga del modello gratuito non si perde se il telefono spegne lo schermo o si cambia pagina.
alter table public.ai_analyses
  alter column text drop not null,
  alter column model drop not null,
  add column status text not null default 'done' check (status in ('pending', 'done', 'error')),
  add column error text check (char_length(error) <= 300),
  add column updated_at timestamptz not null default now();
