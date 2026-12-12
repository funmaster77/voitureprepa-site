-- =====================================================================
-- Migration v29 : suppression d'une conversation
-- À exécuter dans Supabase Studio → SQL Editor
--
-- PRINCIPE RETENU : masquage par participant, pas effacement.
--   Chaque participant peut retirer la conversation de SA messagerie.
--   L'autre garde la sienne intacte. Personne ne peut donc effacer
--   l'historique de son interlocuteur — protection essentielle en cas de
--   litige sur la Protection des Achats.
--   L'effacement réel reste possible, mais depuis l'administration seule.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colonnes de masquage
-- ---------------------------------------------------------------------
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS hidden_for_a TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hidden_for_b TIMESTAMPTZ;

COMMENT ON COLUMN public.conversations.hidden_for_a IS 'Date à laquelle participant_a a masqué la conversation de sa messagerie (NULL = visible)';
COMMENT ON COLUMN public.conversations.hidden_for_b IS 'Date à laquelle participant_b a masqué la conversation de sa messagerie (NULL = visible)';

-- ---------------------------------------------------------------------
-- 2. Masquer / réafficher pour l'utilisateur courant
--    Refuse l'opération si une transaction non finalisée est liée à
--    l'annonce : l'échange peut servir de preuve.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hide_conversation(p_conv_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c        public.conversations%ROWTYPE;
  moi      UUID := auth.uid();
  en_cours INT;
BEGIN
  IF moi IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Non connecté');
  END IF;

  SELECT * INTO c FROM public.conversations WHERE id = p_conv_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Conversation introuvable');
  END IF;
  IF c.participant_a <> moi AND c.participant_b <> moi THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Cette conversation ne vous appartient pas');
  END IF;

  -- Transaction en cours sur la même annonce entre les deux mêmes personnes ?
  IF c.ad_id IS NOT NULL THEN
    SELECT count(*) INTO en_cours
      FROM public.transactions t
     WHERE t.ad_id = c.ad_id
       AND t.status IS DISTINCT FROM 'received'
       AND (t.buyer_id IN (c.participant_a, c.participant_b)
        AND t.seller_id IN (c.participant_a, c.participant_b));
    IF en_cours > 0 THEN
      RETURN jsonb_build_object('ok', false, 'erreur',
        'Une transaction est en cours sur cette annonce. La conversation doit rester accessible tant que la vente n''est pas finalisée.');
    END IF;
  END IF;

  IF c.participant_a = moi THEN
    UPDATE public.conversations SET hidden_for_a = now() WHERE id = p_conv_id;
  ELSE
    UPDATE public.conversations SET hidden_for_b = now() WHERE id = p_conv_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.hide_conversation(BIGINT) TO authenticated;

-- ---------------------------------------------------------------------
-- 3. Effacement DÉFINITIF — administration uniquement
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_conversation(p_conv_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Réservé aux administrateurs');
  END IF;

  DELETE FROM public.messages      WHERE conversation_id = p_conv_id;
  DELETE FROM public.conversations WHERE id = p_conv_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.delete_conversation(BIGINT) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. Lecture des conversations et messages par l'administrateur
--    Nécessaire pour l'outil de modération de la page d'administration.
-- ---------------------------------------------------------------------
DROP POLICY IF EXISTS conversations_admin_select ON public.conversations;
CREATE POLICY conversations_admin_select ON public.conversations
  FOR SELECT USING (is_admin());

DROP POLICY IF EXISTS messages_admin_select ON public.messages;
CREATE POLICY messages_admin_select ON public.messages
  FOR SELECT USING (is_admin());
