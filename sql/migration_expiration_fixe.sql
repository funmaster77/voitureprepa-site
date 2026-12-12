-- =====================================================================
-- Migration v30 : date d'expiration fixe (facultative) pour une annonce
-- À exécuter dans Supabase Studio → SQL Editor
--
-- POURQUOI
--   L'expiration d'une annonce est calculée : date de publication + durée du
--   pack (3, 6 ou 12 mois). Pratique au quotidien, mais impossible à aligner
--   sur une date commune — par exemple pour que toutes les annonces déjà en
--   ligne tiennent jusqu'à une échéance choisie, sans toucher à leur date de
--   publication (qui sert aussi à l'affichage et au tri).
--
--   `expires_at` est une exception explicite : quand la colonne est renseignée,
--   elle l'emporte sur le calcul. Vide, tout se comporte comme avant.
-- =====================================================================

ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

COMMENT ON COLUMN public.ads.expires_at IS
  'Date d''expiration imposée. NULL = expiration calculée (created_at + duration_months).';

-- ---------------------------------------------------------------------
-- Application : toutes les annonces VALIDÉES et EN LIGNE expirent
-- le 21 décembre 2026 à 23 h 59.
-- Les annonces en attente, refusées, vendues ou supprimées ne sont pas touchées.
-- ---------------------------------------------------------------------
UPDATE public.ads
   SET expires_at = TIMESTAMPTZ '2026-12-21 23:59:59+01'
 WHERE status = 'approved'
   AND COALESCE(deleted_by_owner, false) = false;

-- ---------------------------------------------------------------------
-- Vérification
-- ---------------------------------------------------------------------
-- SELECT count(*) AS annonces_alignees
--   FROM public.ads
--  WHERE expires_at = TIMESTAMPTZ '2026-12-21 23:59:59+01';
--
-- Pour revenir en arrière (expiration de nouveau calculée) :
-- UPDATE public.ads SET expires_at = NULL WHERE expires_at IS NOT NULL;
