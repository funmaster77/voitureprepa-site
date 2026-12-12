-- =====================================================================
-- Migration v29 : date de dépôt immuable (submitted_at)
-- À exécuter dans Supabase Studio → SQL Editor
--
-- POURQUOI :
--   `created_at` est RÉÉCRIT à chaque validation d'annonce (il sert de point de
--   départ à la durée de mise en ligne : 3 / 6 / 12 mois). Conséquence : le calcul
--   « first_published_at - created_at » donnait un délai de modération proche de 0,
--   ce qui rendait l'indicateur admin faux.
--   `submitted_at` enregistre la date de dépôt réelle et n'est jamais modifié.
-- =====================================================================

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

COMMENT ON COLUMN public.ads.submitted_at IS
  'Date de dépôt initiale de l''annonce — immuable (contrairement à created_at qui est réinitialisé à chaque validation). Sert au calcul du délai de modération.';

-- Reprise de l'historique : pour les annonces déjà en base, la meilleure
-- approximation disponible est la plus ancienne date connue.
UPDATE public.ads
SET submitted_at = LEAST(created_at, COALESCE(first_published_at, created_at))
WHERE submitted_at IS NULL;

-- Toute nouvelle annonce reçoit automatiquement sa date de dépôt,
-- même si le front oublie de la transmettre.
ALTER TABLE public.ads
  ALTER COLUMN submitted_at SET DEFAULT now();
