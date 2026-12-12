-- =====================================================================
-- Migration v30 : activation manuelle d'un compte par l'administrateur
-- À exécuter dans Supabase Studio → SQL Editor
--
-- POURQUOI
--   Les emails de confirmation partent parfois en indésirables : des comptes
--   restent bloqués alors que la personne a bien voulu s'inscrire.
--   Cette fonction permet à l'administrateur de confirmer l'adresse à sa
--   place, depuis l'interface, sans passer par le SQL à chaque fois.
--
-- ⚠ À utiliser en connaissance de cause : confirmer une adresse revient à
--   affirmer que la personne en est bien propriétaire. À réserver aux
--   inscriptions dont vous êtes sûr.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.admin_confirm_email(p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u_id  UUID;
  deja  TIMESTAMPTZ;
BEGIN
  IF NOT is_admin() THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Réservé aux administrateurs');
  END IF;

  SELECT id, email_confirmed_at INTO u_id, deja
  FROM auth.users
  WHERE lower(email) = lower(trim(p_email));

  IF u_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'erreur', 'Compte introuvable');
  END IF;
  IF deja IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'deja_confirme', true, 'confirme_le', deja);
  END IF;

  -- ⚠ Ne PAS toucher à confirmed_at : c'est une colonne générée par Supabase,
  --   calculée automatiquement à partir de email_confirmed_at.
  UPDATE auth.users
     SET email_confirmed_at = now()
   WHERE id = u_id;

  -- On aligne aussi le drapeau interne du profil
  UPDATE public.profiles SET confirmed = true WHERE id = u_id;

  RETURN jsonb_build_object('ok', true, 'id', u_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_confirm_email(TEXT) TO authenticated;
