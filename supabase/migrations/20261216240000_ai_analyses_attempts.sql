-- Diagnostica delle analisi AI: per ogni modello provato, com'è andata (occupato, lento, ok...).
alter table public.ai_analyses add column attempts jsonb;
