-- =====================================================================
-- Migration v30 : favoris enregistrés en base
-- À exécuter dans Supabase Studio → SQL Editor
--
-- CE QUE ÇA CORRIGE
--   Les favoris ne vivaient que dans le localStorage du navigateur. Un même
--   compte affichait donc 5 favoris sur téléphone et 0 sur ordinateur, et tout
--   était perdu au moindre nettoyage du navigateur.
--   Ils appartiennent désormais au compte, pas à l'appareil.
--
--   Les favoris déjà enregistrés localement sont repris automatiquement à la
--   première connexion sur chaque appareil : rien n'est perdu.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.favorites (
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ad_id      BIGINT      NOT NULL REFERENCES public.ads(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, ad_id)
);

-- Lecture rapide « les favoris de ce membre » et « qui a mis cette annonce en favori »
CREATE INDEX IF NOT EXISTS favorites_user_idx ON public.favorites (user_id);
CREATE INDEX IF NOT EXISTS favorites_ad_idx   ON public.favorites (ad_id);

ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;

-- Chacun ne voit et ne modifie que ses propres favoris.
DROP POLICY IF EXISTS favorites_select_own ON public.favorites;
CREATE POLICY favorites_select_own ON public.favorites
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS favorites_insert_own ON public.favorites;
CREATE POLICY favorites_insert_own ON public.favorites
  FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS favorites_delete_own ON public.favorites;
CREATE POLICY favorites_delete_own ON public.favorites
  FOR DELETE USING (user_id = auth.uid());

-- L'administration peut consulter l'ensemble (statistiques, modération).
DROP POLICY IF EXISTS favorites_select_admin ON public.favorites;
CREATE POLICY favorites_select_admin ON public.favorites
  FOR SELECT USING (is_admin());

GRANT SELECT, INSERT, DELETE ON public.favorites TO authenticated;

-- ---------------------------------------------------------------------
-- Vérification
-- ---------------------------------------------------------------------
-- SELECT to_regclass('public.favorites') AS table_favoris;
--   → doit renvoyer « favorites »
