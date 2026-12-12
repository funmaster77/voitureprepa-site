-- =====================================================================
-- Migration v30 : suppression d'un compte depuis l'administration
-- À exécuter dans Supabase Studio → SQL Editor
--
-- CE QUE ÇA FAIT
--   Permet à l'administrateur d'effacer un compte SANS ACTIVITÉ : comptes de
--   test, inscriptions jamais utilisées, doublons. Dès que le membre a laissé
--   une trace (annonce, transaction, avis, inspection, conversation, garage),
--   la suppression est refusée et la fonction dit précisément ce qui bloque.
--
-- POURQUOI CE GARDE-FOU
--   Effacer un compte actif ferait disparaître des ventes de l'historique et
--   laisserait des avis ou des conversations sans interlocuteur. Pour ces
--   comptes-là, le bannissement reste l'outil adapté : il coupe l'accès sans
--   détruire l'historique.
--
-- NOTE SUR LA ROBUSTESSE
--   Les noms de colonnes varient d'une table à l'autre (`owner_id` ici,
--   `user_id` là). Plutôt que de les figer — une erreur de nom faisait échouer
--   toute la suppression — la fonction lit le schéma réel et ne teste que les
--   colonnes qui existent vraiment.
--
-- ⚠ La suppression est DÉFINITIVE et ne peut pas être annulée.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  -- Tables porteuses d'activité, et colonnes susceptibles de désigner le membre
  cibles JSONB := jsonb_build_object(
    'ads',           jsonb_build_array('owner_id', 'user_id'),
    'transactions',  jsonb_build_array('buyer_id', 'seller_id'),
    'reviews',       jsonb_build_array('reviewer_id', 'reviewee_id'),
    'inspections',   jsonb_build_array('owner_id', 'user_id'),
    'conversations', jsonb_build_array('participant_a', 'participant_b'),
    'garages',       jsonb_build_array('owner_id', 'user_id')
  );
  libelles JSONB := jsonb_build_object(
    'ads',           'annonce(s)',
    'transactions',  'transaction(s)',
    'reviews',       'avis',
    'inspections',   'inspection(s)',
    'conversations', 'conversation(s)',
    'garages',       'fiche(s) garage'
  );
  r_role     TEXT;
  r_email    TEXT;
  n          BIGINT;
  blocages   TEXT[] := '{}';
  t          TEXT;
  cols_cand  TEXT[];
  cols_ok    TEXT[];
  cond       TEXT;
BEGIN
  IF NOT is_admin() THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Réservé aux administrateurs');
  END IF;

  IF p_user_id = auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Vous ne pouvez pas supprimer votre propre compte');
  END IF;

  SELECT p.role, u.email::TEXT INTO r_role, r_email
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = p_user_id;

  IF r_email IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Compte introuvable');
  END IF;

  IF r_role = 'admin' THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Impossible de supprimer un administrateur');
  END IF;

  -- ------------------------------------------------------------------
  -- Recensement de l'activité
  -- ------------------------------------------------------------------
  FOR t IN SELECT jsonb_object_keys(cibles) LOOP
    CONTINUE WHEN to_regclass('public.' || quote_ident(t)) IS NULL;

    cols_cand := ARRAY(SELECT jsonb_array_elements_text(cibles -> t));

    SELECT array_agg(c.column_name::TEXT)
      INTO cols_ok
      FROM information_schema.columns c
     WHERE c.table_schema = 'public'
       AND c.table_name   = t
       AND c.column_name::TEXT = ANY (cols_cand);

    CONTINUE WHEN cols_ok IS NULL;

    SELECT string_agg(quote_ident(x) || ' = $1', ' OR ')
      INTO cond
      FROM unnest(cols_ok) AS x;

    EXECUTE 'SELECT count(*) FROM public.' || quote_ident(t) || ' WHERE ' || cond
      INTO n USING p_user_id;

    IF n > 0 THEN
      blocages := blocages || (n || ' ' || (libelles ->> t));
    END IF;
  END LOOP;

  IF array_length(blocages, 1) > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'actif', true,
      'email', r_email,
      'blocages', to_jsonb(blocages),
      'erreur', 'Ce compte a de l''activité : ' || array_to_string(blocages, ', ')
    );
  END IF;

  -- ------------------------------------------------------------------
  -- Aucune activité : on détache ou efface ce qui est rattaché,
  -- puis le compte lui-même.
  -- ------------------------------------------------------------------
  IF to_regclass('public.favorites') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.favorites WHERE user_id = $1' USING p_user_id;
  END IF;

  -- Les messages du formulaire de contact sont conservés, mais détachés :
  -- ils n'ont simplement plus d'auteur inscrit.
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'contact_messages'
                AND column_name = 'user_id') THEN
    EXECUTE 'UPDATE public.contact_messages SET user_id = NULL WHERE user_id = $1' USING p_user_id;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'reports'
                AND column_name = 'reporter_id') THEN
    EXECUTE 'DELETE FROM public.reports WHERE reporter_id = $1' USING p_user_id;
  END IF;

  BEGIN
    DELETE FROM public.profiles WHERE id = p_user_id;
    DELETE FROM auth.users      WHERE id = p_user_id;
  EXCEPTION WHEN foreign_key_violation THEN
    RETURN jsonb_build_object(
      'ok', false,
      'erreur', 'Des données restent rattachées à ce compte en base. ' ||
                'Suppression impossible sans intervention manuelle — bannissez-le.'
    );
  END;

  RETURN jsonb_build_object('ok', true, 'email', r_email);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID) TO authenticated;

-- ---------------------------------------------------------------------
-- Vérification
-- ---------------------------------------------------------------------
-- SELECT proname FROM pg_proc WHERE proname = 'admin_delete_user';
--   → doit renvoyer « admin_delete_user »
