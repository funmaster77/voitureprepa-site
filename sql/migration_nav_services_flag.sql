-- =====================================================================
-- v29 : interrupteur « Masquer les onglets de services »
--
-- FACULTATIF — la ligne est créée automatiquement dans launch_flags la
-- première fois que vous basculez l'interrupteur dans l'admin (upsert).
-- Ce script sert uniquement à initialiser le drapeau à l'avance.
--
-- Logique INVERSÉE, comme pack_photos_paid :
--   true  = les 4 onglets sont MASQUÉS (Inspection voiture, Protection achats,
--           Garages spécialisés, Boost annonce)
--   false = onglets affichés normalement
-- =====================================================================

INSERT INTO public.launch_flags (key, enabled)
VALUES ('nav_services_hidden', false)
ON CONFLICT (key) DO NOTHING;
