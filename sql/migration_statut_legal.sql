-- =====================================================================
-- Migration v30 : statut légal et pays d'immatriculation
-- À exécuter dans Supabase Studio → SQL Editor
--
-- POURQUOI
--   Sur un marché de véhicules préparés, la question qui décide de l'achat
--   n'est pas « combien de chevaux ? » mais « est-ce que je peux rouler
--   avec ? ». Elle restait jusqu'ici noyée dans la description, quand elle
--   était posée. Elle devient une information à part entière, obligatoire au
--   dépôt et affichée sur l'annonce.
--
--   Le pays d'immatriculation compte tout autant depuis l'ouverture du site à
--   dix pays : les règles d'homologation diffèrent d'un pays à l'autre, et un
--   véhicule conforme en Allemagne ne l'est pas forcément en France.
--
--   Ces deux champs engagent le vendeur : c'est lui qui répond de leur
--   exactitude.
-- =====================================================================

ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS statut_legal TEXT;
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS pays_immat   TEXT;

COMMENT ON COLUMN public.ads.statut_legal IS
  'Véhicules uniquement — « Homologué / conforme pour la route » ou « Modifié – homologation à vérifier »';
COMMENT ON COLUMN public.ads.pays_immat IS
  'Véhicules uniquement — pays d''immatriculation / de circulation déclaré par le vendeur';

-- ---------------------------------------------------------------------
-- Vérification
-- ---------------------------------------------------------------------
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name = 'ads' AND column_name IN ('statut_legal','pays_immat');
--   → doit renvoyer les deux lignes
