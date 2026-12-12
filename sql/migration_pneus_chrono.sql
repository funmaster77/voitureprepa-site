-- =====================================================================
-- Migration v29 : type de pneus + chrono 100-200 km/h sur la table ads
-- À exécuter dans Supabase Studio → SQL Editor (comme migration_turbo_columns.sql)
-- =====================================================================

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS pneus          TEXT,
  ADD COLUMN IF NOT EXISTS chrono_100_200 NUMERIC;

COMMENT ON COLUMN public.ads.pneus          IS 'Type de pneus : PNEUS ROUTE, SEMI-SLICKS ou SLICKS';
COMMENT ON COLUMN public.ads.chrono_100_200 IS 'Chrono 100-200 km/h en secondes (ex : 8.45)';
