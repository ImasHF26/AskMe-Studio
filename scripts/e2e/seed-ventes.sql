-- Base de test pour les scénarios E2E : à exécuter en superutilisateur sur le serveur des sources.
--   psql -U postgres -c "CREATE DATABASE ventes;"  puis  psql -U postgres -d ventes -f seed-ventes.sql
CREATE TABLE IF NOT EXISTS public.orders (
  id serial PRIMARY KEY, country text, product text, amount numeric(12,2), customer_email text, created_at date
);
TRUNCATE public.orders;
INSERT INTO public.orders (country, product, amount, customer_email, created_at)
SELECT (ARRAY['Maroc','France','Espagne'])[1 + i % 3], (ARRAY['Laptop','Phone','Tablet','Watch'])[1 + i % 4],
       round((50 + random() * 950)::numeric, 2), 'client' || i || '@exemple.ma', date '2024-01-01' + (i % 365)
FROM generate_series(1, 300) i;

-- Rôle en lecture seule recommandé pour chaque source AskMe.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lecteur') THEN CREATE ROLE lecteur LOGIN PASSWORD 'lecteur'; END IF;
END $$;
GRANT CONNECT ON DATABASE ventes TO lecteur;
GRANT USAGE ON SCHEMA public TO lecteur;
GRANT SELECT ON public.orders TO lecteur;

-- Table sonde : le rôle a le droit d'y écrire, mais la transaction READ ONLY d'AskMe doit l'en empêcher.
CREATE TABLE IF NOT EXISTS public.audit_probe (v text);
GRANT SELECT, INSERT ON public.audit_probe TO lecteur;
