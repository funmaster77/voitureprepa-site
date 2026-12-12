-- =====================================================================
-- Migration v29 : statistiques de trafic du site (pages vues / visites / visiteurs)
-- À exécuter dans Supabase Studio → SQL Editor
--
-- Trois métriques distinctes seront calculées à partir de cette table :
--   • Pages vues       = nombre de lignes
--   • Visites          = nombre de session_id distincts (session = 30 min d'inactivité)
--   • Visiteurs uniques= nombre de visitor_hash distincts
--
-- Aucun cookie n'est utilisé (localStorage + sessionStorage côté navigateur),
-- et aucune donnée personnelle n'est stockée : le visitor_hash est un identifiant
-- aléatoire généré par le navigateur, non rattaché à une identité.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Table des pages vues
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.page_views (
  id           BIGSERIAL PRIMARY KEY,
  path         TEXT        NOT NULL,              -- ex : /annonces.html
  visitor_hash TEXT        NOT NULL,              -- identifiant navigateur (localStorage, 1 an)
  session_id   TEXT        NOT NULL,              -- identifiant de session (sessionStorage / 30 min)
  referrer     TEXT,                              -- provenance (domaine uniquement)
  is_mobile    BOOLEAN     DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE  public.page_views              IS 'Journal des pages vues — statistiques de trafic (sans cookie, sans donnée personnelle)';
COMMENT ON COLUMN public.page_views.visitor_hash IS 'Identifiant aléatoire du navigateur (localStorage, 1 an) — sert à compter les visiteurs uniques';
COMMENT ON COLUMN public.page_views.session_id   IS 'Identifiant de session (sessionStorage, renouvelé après 30 min d''inactivité) — sert à compter les visites';

-- Index pour des agrégations rapides sur les périodes récentes
CREATE INDEX IF NOT EXISTS page_views_created_at_idx   ON public.page_views (created_at DESC);
CREATE INDEX IF NOT EXISTS page_views_path_idx         ON public.page_views (path);
CREATE INDEX IF NOT EXISTS page_views_visitor_hash_idx ON public.page_views (visitor_hash);
CREATE INDEX IF NOT EXISTS page_views_session_id_idx   ON public.page_views (session_id);

-- ---------------------------------------------------------------------
-- 2. RLS : personne ne lit ni n'écrit directement, tout passe par les RPC
-- ---------------------------------------------------------------------
ALTER TABLE public.page_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS page_views_admin_select ON public.page_views;
CREATE POLICY page_views_admin_select ON public.page_views
  FOR SELECT USING (is_admin());

-- ---------------------------------------------------------------------
-- 3. RPC d'enregistrement d'une page vue
--    SECURITY DEFINER : contourne le RLS pour l'INSERT uniquement.
--    Anti-flood : une même page n'est comptée qu'une fois par minute
--    pour une même session (protège des F5 en rafale).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.track_page_view(
  p_path         TEXT,
  p_visitor_hash TEXT,
  p_session_id   TEXT,
  p_referrer     TEXT    DEFAULT NULL,
  p_is_mobile    BOOLEAN DEFAULT false
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recent INT;
BEGIN
  -- Garde-fous : on refuse les valeurs vides ou absurdes
  IF p_path IS NULL OR length(p_path) = 0 OR length(p_path) > 300 THEN
    RETURN false;
  END IF;
  IF p_visitor_hash IS NULL OR length(p_visitor_hash) > 100 THEN
    RETURN false;
  END IF;
  IF p_session_id IS NULL OR length(p_session_id) > 100 THEN
    RETURN false;
  END IF;

  -- Anti-rechargement : même page + même session dans la dernière minute → ignorée
  SELECT count(*) INTO v_recent
  FROM public.page_views
  WHERE session_id = p_session_id
    AND path       = p_path
    AND created_at > now() - INTERVAL '1 minute';

  IF v_recent > 0 THEN
    RETURN false;
  END IF;

  INSERT INTO public.page_views (path, visitor_hash, session_id, referrer, is_mobile)
  VALUES (p_path, p_visitor_hash, p_session_id, left(coalesce(p_referrer, ''), 200), coalesce(p_is_mobile, false));

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.track_page_view(TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. RPC de lecture des statistiques (réservé aux administrateurs)
--    p_days : 7, 30, 365… ou NULL pour « depuis le début »
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_traffic_stats(p_days INT DEFAULT 30)
RETURNS TABLE (
  pages_vues        BIGINT,
  visites           BIGINT,
  visiteurs_uniques BIGINT,
  pages_par_visite  NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs';
  END IF;

  v_since := CASE WHEN p_days IS NULL THEN '-infinity'::timestamptz
                  ELSE now() - (p_days || ' days')::interval END;

  RETURN QUERY
  SELECT
    count(*)::BIGINT                          AS pages_vues,
    count(DISTINCT session_id)::BIGINT        AS visites,
    count(DISTINCT visitor_hash)::BIGINT      AS visiteurs_uniques,
    CASE WHEN count(DISTINCT session_id) = 0 THEN 0
         ELSE round(count(*)::numeric / count(DISTINCT session_id), 1) END AS pages_par_visite
  FROM public.page_views
  WHERE created_at >= v_since;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_traffic_stats(INT) TO authenticated;

-- ---------------------------------------------------------------------
-- 5. RPC : pages les plus consultées
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_top_pages(p_days INT DEFAULT 30, p_limit INT DEFAULT 10)
RETURNS TABLE (
  path       TEXT,
  pages_vues BIGINT,
  visiteurs  BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs';
  END IF;

  v_since := CASE WHEN p_days IS NULL THEN '-infinity'::timestamptz
                  ELSE now() - (p_days || ' days')::interval END;

  RETURN QUERY
  SELECT pv.path,
         count(*)::BIGINT                     AS pages_vues,
         count(DISTINCT pv.visitor_hash)::BIGINT AS visiteurs
  FROM public.page_views pv
  WHERE pv.created_at >= v_since
  GROUP BY pv.path
  ORDER BY count(*) DESC
  LIMIT greatest(1, least(coalesce(p_limit, 10), 50));
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_top_pages(INT, INT) TO authenticated;

-- ---------------------------------------------------------------------
-- 6. RPC : évolution jour par jour (pour un futur graphique)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_traffic_daily(p_days INT DEFAULT 30)
RETURNS TABLE (
  jour              DATE,
  pages_vues        BIGINT,
  visites           BIGINT,
  visiteurs_uniques BIGINT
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
  SELECT pv.created_at::date                     AS jour,
         count(*)::BIGINT                        AS pages_vues,
         count(DISTINCT pv.session_id)::BIGINT   AS visites,
         count(DISTINCT pv.visitor_hash)::BIGINT AS visiteurs_uniques
  FROM public.page_views pv
  WHERE pv.created_at >= now() - (coalesce(p_days, 30) || ' days')::interval
  GROUP BY pv.created_at::date
  ORDER BY jour;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_traffic_daily(INT) TO authenticated;
