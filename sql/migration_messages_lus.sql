-- =====================================================================
-- Migration v29 : marquage « lu » des messages, enregistré en base
-- À exécuter dans Supabase Studio → SQL Editor
--
-- CE QUE ÇA CORRIGE
--   Le marquage « lu » n'était conservé que dans le navigateur, et
--   uniquement pour les conversations locales : `saveThreads` écarte les
--   fils du serveur. Résultat : le compteur de messages non lus revenait
--   au chargement suivant, indéfiniment, et différait d'un appareil à
--   l'autre.
--   Le marquage vit désormais en base, dans messages.read_at.
-- =====================================================================

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;

COMMENT ON COLUMN public.messages.read_at IS
  'Date à laquelle le DESTINATAIRE a lu le message (NULL = non lu)';

CREATE INDEX IF NOT EXISTS messages_conv_read_idx
  ON public.messages (conversation_id, read_at);

-- ---------------------------------------------------------------------
-- Marque comme lus tous les messages d'une conversation qui ne viennent
-- PAS de l'utilisateur courant. SECURITY DEFINER car un participant n'a
-- pas le droit de modifier un message qu'il n'a pas écrit.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_messages_read(p_conv_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  moi UUID := auth.uid();
  c   public.conversations%ROWTYPE;
  n   INT;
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

  UPDATE public.messages
     SET read_at = now()
   WHERE conversation_id = p_conv_id
     AND sender_id IS DISTINCT FROM moi
     AND read_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;

  RETURN jsonb_build_object('ok', true, 'marques', n);
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_messages_read(BIGINT) TO authenticated;
