-- =====================================================================
-- Migration v30 : vignettes des photos d'annonces
-- À exécuter dans Supabase Studio → SQL Editor
--
-- POURQUOI
--   La liste des annonces affiche les photos dans des cartes de 280 px de
--   large, mais téléchargeait les fichiers en pleine résolution — 1 100 px et
--   une centaine de kilo-octets chacun. Avec 40 cartes par page, cela
--   représentait près de 4 Mo par visite, pour une qualité invisible à l'écran.
--
--   On enregistre donc, à l'envoi, une seconde version réduite de chaque photo.
--   Les cartes utilisent la vignette, la page de l'annonce garde la pleine
--   résolution. Le volume transféré est divisé par six environ.
--
--   Les annonces existantes n'ont pas de vignette : les cartes retombent alors
--   automatiquement sur la photo d'origine. L'outil de maintenance de
--   l'administration permet de générer les vignettes manquantes.
-- =====================================================================

ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS img_min    TEXT;
ALTER TABLE public.ads ADD COLUMN IF NOT EXISTS photos_min JSONB;

COMMENT ON COLUMN public.ads.img_min IS
  'Vignette (~420 px) de la photo principale, servie dans les cartes du listing';
COMMENT ON COLUMN public.ads.photos_min IS
  'Vignettes (~420 px) des photos, dans le même ordre que la colonne photos';

-- ---------------------------------------------------------------------
-- Vérification
-- ---------------------------------------------------------------------
-- SELECT column_name FROM information_schema.columns
--  WHERE table_name = 'ads' AND column_name IN ('img_min','photos_min');
--   → doit renvoyer les deux lignes
