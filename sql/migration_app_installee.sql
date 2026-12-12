-- =====================================================================
-- Migration v30 : compteur d'applications installées (PWA)
-- À exécuter dans Supabase Studio → SQL Editor
--
-- Principe
--   Une application installée (PWA) s'ouvre en mode « standalone » :
--   sans la barre d'adresse du navigateur. Le site sait le détecter.
--   On marque donc les pages vues ouvertes depuis l'application, et on
--   compte les appareils distincts qui l'ont fait.
--
-- Ce que le compteur mesure réellement
--   • « Applications installées »  = appareils ayant déjà ouvert l'app au moins une fois
--   • « Actives sur 30 jours »     = appareils l'ayant ouverte dans le dernier mois
--
--   Une désinstallation n'est PAS détectable : ni Android ni iOS ne
--   préviennent le site. L'écart entre les deux chiffres est donc le
--   meilleur indicateur des abandons.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Nouvelle colonne sur le journal des pages vues
-- ---------------------------------------------------------------------
ALTER TABLE public.page_views
  ADD COLUMN IF NOT EXISTS is_standalone BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.page_views.is_standalone
  IS 'true si la page a été ouverte depuis l''application installée (PWA, mode standalone)';

-- Index partiel : seules les lignes « application » sont indexées, l'index reste minuscule
CREATE INDEX IF NOT EXISTS page_views_standalone_idx
  ON public.page_views (visitor_hash, created_at DESC)
  WHERE is_standalone;

-- ---------------------------------------------------------------------
-- 2. RPC d'enregistrement : on ajoute le paramètre p_is_standalone
--    L'ancienne signature est supprimée pour éviter toute ambiguïté.
--    Le paramètre a une valeur par défaut : un navigateur qui a encore
--    l'ancien app.js en cache continue de fonctionner.
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.track_page_view(TEXT, TEXT, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.track_page_view(
  p_path          TEXT,
  p_visitor_hash  TEXT,
  p_session_id    TEXT,
  p_referrer      TEXT    DEFAULT NULL,
  p_is_mobile     BOOLEAN DEFAULT false,
  p_is_standalone BOOLEAN DEFAULT false
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recent INT;
BEGIN
  IF p_path IS NULL OR length(p_path) = 0 OR length(p_path) > 300 THEN
    RETURN false;
  END IF;
  IF p_visitor_hash IS NULL OR length(p_visitor_hash) > 100 THEN
    RETURN false;
  END IF;
  IF p_session_id IS NULL OR length(p_session_id) > 100 THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_recent
  FROM public.page_views
  WHERE session_id = p_session_id
    AND path       = p_path
    AND created_at > now() - INTERVAL '1 minute';

  IF v_recent > 0 THEN
    RETURN false;
  END IF;

  INSERT INTO public.page_views (path, visitor_hash, session_id, referrer, is_mobile, is_standalone)
  VALUES (p_path, p_visitor_hash, p_session_id,
          left(coalesce(p_referrer, ''), 200),
          coalesce(p_is_mobile, false),
          coalesce(p_is_standalone, false));

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.track_page_view(TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN)
  TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. RPC de lecture, réservée aux administrateurs
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_app_stats()
RETURNS TABLE (
  installees       BIGINT,   -- appareils ayant ouvert l'app au moins une fois
  actives_30j      BIGINT,   -- appareils l'ayant ouverte dans les 30 derniers jours
  actives_7j       BIGINT,
  ouvertures_30j   BIGINT,   -- nombre de pages ouvertes depuis l'app sur 30 jours
  premiere_le      TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(DISTINCT visitor_hash) FROM public.page_views WHERE is_standalone)::BIGINT,
    (SELECT count(DISTINCT visitor_hash) FROM public.page_views
       WHERE is_standalone AND created_at >= now() - INTERVAL '30 days')::BIGINT,
    (SELECT count(DISTINCT visitor_hash) FROM public.page_views
       WHERE is_standalone AND created_at >= now() - INTERVAL '7 days')::BIGINT,
    (SELECT count(*) FROM public.page_views
       WHERE is_standalone AND created_at >= now() - INTERVAL '30 days')::BIGINT,
    (SELECT min(created_at) FROM public.page_views WHERE is_standalone);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_app_stats() TO authenticated;

-- ---------------------------------------------------------------------
-- Vérification rapide après exécution
-- ---------------------------------------------------------------------
-- SELECT * FROM public.get_app_stats();
