-- =====================================================================
-- Migration v30 : statut réel de confirmation d'email
-- À exécuter dans Supabase Studio → SQL Editor
--
-- CE QUE ÇA CORRIGE
--   L'administration affichait « ✓ Activé » en se fondant sur
--   `profiles.confirmed`, une colonne interne renseignée à l'inscription.
--   La confirmation réelle de l'adresse email vit ailleurs :
--   `auth.users.email_confirmed_at`. Un compte dont l'email n'avait jamais
--   été validé apparaissait donc comme actif.
--
--   `auth.users` n'est pas lisible depuis le navigateur : cette fonction
--   SECURITY DEFINER expose le strict nécessaire, aux administrateurs seuls.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.admin_email_confirmations()
RETURNS TABLE (
  id                 UUID,
  email              TEXT,
  email_confirme_le  TIMESTAMPTZ,
  derniere_connexion TIMESTAMPTZ,
  cree_le            TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Réservé aux administrateurs';
  END IF;

  RETURN QUERY
  SELECT u.id,
         u.email::TEXT,
         u.email_confirmed_at,
         u.last_sign_in_at,
         u.created_at
  FROM auth.users u;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_email_confirmations() TO authenticated;
