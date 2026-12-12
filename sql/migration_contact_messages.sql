-- =====================================================================
-- Migration v29 : messagerie de contact complète
-- À exécuter dans Supabase Studio → SQL Editor
--
-- Adaptée au schéma RÉEL de la table existante :
--   id · from_email · from_name · subject · body · user_id · reply
--   · replied_at · created_at
--
-- CE QUE ÇA CORRIGE
--   Le formulaire « Nous contacter » n'écrivait QUE dans le navigateur du
--   visiteur (localStorage) : VP_SB.sendContact n'était jamais appelé.
--   L'administrateur ne voyait donc jamais les messages de ses visiteurs.
--
-- CE QUE ÇA AJOUTE
--   · un fil de discussion (aller-retour admin ↔ expéditeur)
--   · un jeton public permettant à l'expéditeur de répondre depuis son email,
--     sans avoir besoin d'un compte
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Colonnes complémentaires
-- ---------------------------------------------------------------------
ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS status  TEXT        DEFAULT 'nouveau',
  ADD COLUMN IF NOT EXISTS token   UUID        DEFAULT gen_random_uuid(),
  ADD COLUMN IF NOT EXISTS last_at TIMESTAMPTZ DEFAULT now();

COMMENT ON COLUMN public.contact_messages.status  IS 'nouveau · repondu';
COMMENT ON COLUMN public.contact_messages.token   IS 'Jeton secret permettant à l''expéditeur de répondre depuis son email, sans compte';
COMMENT ON COLUMN public.contact_messages.last_at IS 'Date du dernier message du fil — sert au tri côté admin';

-- Reprise des lignes existantes
UPDATE public.contact_messages SET token   = gen_random_uuid() WHERE token   IS NULL;
UPDATE public.contact_messages SET last_at = created_at        WHERE last_at IS NULL;
UPDATE public.contact_messages
   SET status = CASE WHEN replied_at IS NOT NULL THEN 'repondu' ELSE 'nouveau' END
 WHERE status IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS contact_messages_token_idx   ON public.contact_messages (token);
CREATE INDEX        IF NOT EXISTS contact_messages_email_idx   ON public.contact_messages (lower(from_email));
CREATE INDEX        IF NOT EXISTS contact_messages_last_at_idx ON public.contact_messages (last_at DESC);

-- ---------------------------------------------------------------------
-- 2. Fil de discussion
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contact_replies (
  id          BIGSERIAL PRIMARY KEY,
  message_id  BIGINT      NOT NULL REFERENCES public.contact_messages(id) ON DELETE CASCADE,
  auteur      TEXT        NOT NULL,          -- 'admin' ou 'visiteur'
  auteur_nom  TEXT,
  corps       TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contact_replies_message_idx ON public.contact_replies (message_id, created_at);

-- ---------------------------------------------------------------------
-- 3. Sécurité (RLS)
--    · N'importe qui peut DÉPOSER un message (formulaire public)
--    · Seul un administrateur peut les LIRE et y répondre
--    · L'expéditeur passe par les fonctions à jeton ci-dessous
-- ---------------------------------------------------------------------
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_replies  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_messages_insert_public ON public.contact_messages;
CREATE POLICY contact_messages_insert_public ON public.contact_messages
  FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS contact_messages_admin_all ON public.contact_messages;
CREATE POLICY contact_messages_admin_all ON public.contact_messages
  FOR ALL USING (is_admin()) WITH CHECK (is_admin());

DROP POLICY IF EXISTS contact_replies_admin_all ON public.contact_replies;
CREATE POLICY contact_replies_admin_all ON public.contact_replies
  FOR ALL USING (is_admin()) WITH CHECK (is_admin());

-- ---------------------------------------------------------------------
-- 4. Lecture d'un fil par son jeton (page de réponse publique)
--    SECURITY DEFINER : contourne le RLS, mais UNIQUEMENT pour le fil dont
--    on connaît le jeton. Aucune donnée d'un autre visiteur n'est exposée.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_contact_thread(p_token UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m   public.contact_messages%ROWTYPE;
  fil JSONB;
BEGIN
  SELECT * INTO m FROM public.contact_messages WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Lien invalide ou expiré');
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'auteur', r.auteur, 'auteur_nom', r.auteur_nom,
           'corps', r.corps, 'created_at', r.created_at
         ) ORDER BY r.created_at), '[]'::jsonb)
    INTO fil
    FROM public.contact_replies r
   WHERE r.message_id = m.id;

  RETURN jsonb_build_object(
    'ok', true,
    'nom', m.from_name,
    'sujet', m.subject,
    'message', m.body,
    'created_at', m.created_at,
    'fil', fil
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_contact_thread(UUID) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Réponse de l'expéditeur via son jeton
--    Anti-abus : 5 réponses par heure au maximum sur un même fil.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reply_contact_thread(p_token UUID, p_corps TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  m       public.contact_messages%ROWTYPE;
  recents INT;
BEGIN
  IF p_corps IS NULL OR length(trim(p_corps)) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Message vide');
  END IF;
  IF length(p_corps) > 5000 THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Message trop long');
  END IF;

  SELECT * INTO m FROM public.contact_messages WHERE token = p_token;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Lien invalide ou expiré');
  END IF;

  SELECT count(*) INTO recents
    FROM public.contact_replies
   WHERE message_id = m.id AND auteur = 'visiteur'
     AND created_at > now() - INTERVAL '1 hour';
  IF recents >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Trop de messages envoyés — réessayez plus tard');
  END IF;

  INSERT INTO public.contact_replies (message_id, auteur, auteur_nom, corps)
  VALUES (m.id, 'visiteur', m.from_name, trim(p_corps));

  -- Le fil repasse en « nouveau » : l'administrateur doit le retraiter
  UPDATE public.contact_messages
     SET status = 'nouveau', last_at = now()
   WHERE id = m.id;

  RETURN jsonb_build_object('ok', true, 'sujet', m.subject, 'nom', m.from_name);
END;
$$;

GRANT EXECUTE ON FUNCTION public.reply_contact_thread(UUID, TEXT) TO anon, authenticated;
