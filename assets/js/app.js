/* ==========================================================
   VoiturePrepa.fr - Logique partagée
   ========================================================== */

// ---------- Paramètres du site éditables via l'admin (Tarifs & formules) ----------
const SITE_SETTINGS_KEY = "voitureprepa_site_settings";
const SITE_SETTINGS_DEFAULTS = {
  // Abonnements professionnels
  pack_gratuit_prix: 0,     pack_gratuit_max: 3,    pack_gratuit_duree: 3,
  pack_premium_prix: 200,   pack_premium_max: 10,   pack_premium_duree: 6,
  pack_performance_prix: 400, pack_performance_max: 999, pack_performance_duree: 12,
  // Particulier
  particulier_duree: 3,
  // Emails automatiques
  email_suggestion_jours: 14,
  email_renouvellement_jours: 14,
  // Prix minimum
  prix_min_voiture_bon: 4000,
  prix_min_voiture_endommage: 1000,
  prix_min_piece: 5,
  // Options à l'unité
  prix_photos_plus: 4.99,
  prix_urgence: 5.99,
  prix_remontada_quotidien: 34.99,
  prix_remontada_hebdo_court: 9.99,
  prix_remontada_hebdo_long: 14.99,
  // Inspections
  prix_inspection_bronze: 150,
  prix_inspection_argent: 300,
  prix_inspection_or: 500,
  // Durée d'immobilisation du véhicule pour chaque pack inspection (texte modifiable en admin)
  immob_inspection_bronze: "3 heures",
  immob_inspection_argent: "1 demi-journée",
  immob_inspection_or: "1 journée"
};
function loadSiteSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SITE_SETTINGS_KEY) || "{}"); } catch (e) {}
  return Object.assign({}, SITE_SETTINGS_DEFAULTS, saved);
}
function saveSiteSettings(map) {
  try { localStorage.setItem(SITE_SETTINGS_KEY, JSON.stringify(map)); } catch (e) {}
}

// ---------- v14 — Feature flags de lancement ----------
const LAUNCH_FLAGS_KEY = "voitureprepa_launch_flags";
const LAUNCH_FLAGS_DEFAULTS = {
  inspection_enabled: false,
  garages_enabled: false,
  pack_remontada_enabled: false,
  pack_urgence_enabled: false,
  pack_photos_paid: false,
  pack_pro_premium_enabled: false,
  pack_pro_performance_enabled: false,
  // v29 — Logique INVERSÉE (comme pack_photos_paid) : true = les 4 onglets de
  //   services sont MASQUÉS du menu (Inspection voiture, Protection achats,
  //   Garages spécialisés, Boost annonce). Piloté depuis Admin › Tarifs & formules.
  nav_services_hidden: false,
  // v29 — Logique INVERSÉE : true = les encarts « Espace publicitaire » sont
  //   MASQUÉS sur tout le site. Piloté depuis Admin › Tarifs & formules.
  ads_slots_hidden: false,
  /* v30 — Campagnes d'emails automatiques, pilotées séparément depuis
     Admin › Tarifs & formules. Les notifications transactionnelles
     (nouveau message, réponse au formulaire de contact) ne sont PAS
     concernées : les couper ferait manquer des ventes. */
  email_suggestion_enabled: true,      // Suggestion d'options, 14 j après le dépôt
  email_renouvellement_enabled: true   // Rappel de renouvellement, 14 j avant expiration
};
// Source de vérité = table Supabase `launch_flags`. localStorage sert de cache
// pour les checks synchrones (UX). Au chargement on revalide via _refreshLaunchFlagsFromDb.
let _flagsMemCache = null;
async function _refreshLaunchFlagsFromDb() {
  if (!window.VP_SB) return null;
  try {
    const flags = await VP_SB.loadLaunchFlags();
    if (flags && typeof flags === "object") {
      _flagsMemCache = Object.assign({}, LAUNCH_FLAGS_DEFAULTS, flags);
      try { localStorage.setItem(LAUNCH_FLAGS_KEY, JSON.stringify(_flagsMemCache)); } catch (e) {}
      // v29 — Les drapeaux arrivent de Supabase APRÈS le 1er rendu : on réapplique
      //   la visibilité des encarts pour éviter qu'ils clignotent à l'écran.
      try { if (typeof applyAdSlotsVisibility === "function") applyAdSlotsVisibility(); } catch (e) {}
      // v30 — Même raison pour les onglets de services du menu.
      try { if (typeof applyNavServicesVisibility === "function") applyNavServicesVisibility(); } catch (e) {}
      // v15 : applyDisplayedPrices écrase les overrides — on rappelle
      // applyLaunchFlagsToPacks juste après pour réimposer "0 €" / "En cours"
      try { if (typeof applyDisplayedPrices === "function") applyDisplayedPrices(); } catch(e){}
      try { if (typeof applyLaunchFlagsToPacks === "function") applyLaunchFlagsToPacks(); } catch(e){}
      return _flagsMemCache;
    }
  } catch (e) { console.warn("flags refresh:", e); }
  return null;
}
function loadLaunchFlags() {
  if (_flagsMemCache) return _flagsMemCache;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LAUNCH_FLAGS_KEY) || "{}"); } catch (e) {}
  return Object.assign({}, LAUNCH_FLAGS_DEFAULTS, saved);
}
async function saveLaunchFlags(map) {
  const old = loadLaunchFlags();
  const next = Object.assign({}, LAUNCH_FLAGS_DEFAULTS, map);
  _flagsMemCache = next;
  try { localStorage.setItem(LAUNCH_FLAGS_KEY, JSON.stringify(next)); } catch (e) {}
  if (window.VP_SB) {
    for (const k of Object.keys(next)) {
      if (next[k] !== old[k]) {
        try { await VP_SB.setLaunchFlag(k, !!next[k]); }
        catch (e) { console.error("setLaunchFlag KO:", k, e); }
      }
    }
  }
  // v15 : repaint des prix et des cartes packs après écriture
  try { if (typeof applyDisplayedPrices === "function") applyDisplayedPrices(); } catch(e){}
  try { if (typeof applyLaunchFlagsToPacks === "function") applyLaunchFlagsToPacks(); } catch(e){}
}
function isFeatureEnabled(name) { return !!loadLaunchFlags()[name]; }

/* v29 — Onglets de services masqués (Admin › Tarifs & formules) ----------------
   Un seul interrupteur retire du menu : Inspection voiture, Protection achats,
   Garages spécialisés et Boost annonce. La barre étant en flex, les onglets
   restants se recollent d'eux-mêmes : aucun blanc ne subsiste.
   L'administrateur garde le menu complet, pour pouvoir continuer à travailler
   sur ces pages pendant qu'elles sont masquées au public. */
function _navServicesHidden() {
  try {
    const s = getSession();
    if (s && s.role === "admin") return false;   // l'admin voit toujours tout
  } catch (e) {}
  /* v30 — CORRECTION : les drapeaux arrivent de Supabase APRÈS le premier rendu
     de l'en-tête. Sur la toute première page ouverte dans un navigateur neuf,
     le cache local est vide : on retombait sur la valeur par défaut (false) et
     les onglets de services s'affichaient alors qu'ils sont masqués.
     Tant que la réponse du serveur n'est pas connue, on masque : mieux vaut un
     onglet qui apparaît une demi-seconde plus tard qu'un onglet qui n'aurait
     jamais dû être visible. La visibilité est réappliquée dès la réponse
     (voir applyNavServicesVisibility). */
  if (!_flagsKnown()) return true;
  return !!loadLaunchFlags().nav_services_hidden;
}

/* Les drapeaux ont-ils déjà été lus quelque part (mémoire ou cache local) ? */
function _flagsKnown() {
  if (_flagsMemCache) return true;
  try { return !!localStorage.getItem(LAUNCH_FLAGS_KEY); } catch (e) { return false; }
}

/* v30 — Réapplique la visibilité des onglets de services une fois les drapeaux
   connus. Les liens sont toujours présents dans le DOM, marqués .nav-service :
   on ne rejoue pas le rendu complet de l'en-tête, qui écraserait l'état de la
   recherche déjà saisie. */
function applyNavServicesVisibility() {
  try {
    const hide = _navServicesHidden();
    document.querySelectorAll(".nav-cats a.nav-service").forEach(el => {
      el.style.display = hide ? "none" : "";
    });
  } catch (e) {}
}
// Pages concernées par l'interrupteur, pour bloquer aussi l'accès par URL directe
const NAV_SERVICES_PAGES = ["inspection", "protection", "garages", "tarifs"];

/* v29 — Espaces publicitaires (Admin › Tarifs & formules) ---------------------
   Masque tous les encarts « Espace publicitaire » du site.
   Point d'attention sur la mise en page : sur la page d'accueil l'encart est
   seul dans une <section class="section"> qui porte ses propres marges. Masquer
   uniquement l'encart laisserait donc un blanc. On remonte à la section parente
   quand elle ne contient que lui, ce qui supprime aussi ses marges.
   Contrairement aux onglets de services, l'administrateur voit le site comme le
   public : il n'y a rien à administrer sur un encart masqué. */
/* v30 — Point de passage unique des envois d'emails.
   Il ne filtre PAS : les notifications transactionnelles (nouveau message,
   réponse au formulaire de contact) partent toujours. Il centralise seulement
   la sérialisation et la gestion d'erreur, jusque-là recopiées à chaque appel.
   Les campagnes automatiques, elles, sont pilotées par leurs propres
   interrupteurs — voir campagneEmailActive(). */
function vpSendMail(endpoint, payload) {
  return fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).then(r => r.json().catch(() => ({ ok: r.ok })))
    .catch(err => { console.warn("vpSendMail", endpoint, err); return { ok: false, erreur: String(err) }; });
}

/* v30 — Une campagne d'emails automatiques est-elle active ?
   « suggestion » = Suggestion d'options · « renouvellement » = Rappel de renouvellement.
   Absence de la clé = active, pour ne pas couper silencieusement l'existant. */
function campagneEmailActive(nom) {
  const f = loadLaunchFlags();
  if (nom === "suggestion")    return f.email_suggestion_enabled    !== false;
  if (nom === "renouvellement") return f.email_renouvellement_enabled !== false;
  return true;
}

function _adSlotsHidden() {
  return !!loadLaunchFlags().ads_slots_hidden;
}
function applyAdSlotsVisibility() {
  try {
    const hide = _adSlotsHidden();
    document.querySelectorAll(".ad-slot").forEach(el => {
      let target = el;
      const p = el.parentElement;
      if (p && p.matches && p.matches("section.section") && p.children.length === 1) {
        target = p;  // encart seul dans sa section : on masque la section entière
      }
      target.style.display = hide ? "none" : "";
    });
  } catch (e) { console.warn("applyAdSlotsVisibility", e); }
}
const LAUNCH_DEV_MSG = "🚧 Ce service est en cours de développement. Il sera disponible prochainement.";
function gateLaunchPage(flagName, pageTitle, _reessai) {
  // v28 — Quelle que soit la décision (gated ou pas), on révèle la page
  // (sortie du masquage anti-FOUC).
  try { document.documentElement.classList.add('page-ready'); } catch(e){}
  /* v30 — Tant que les drapeaux ne sont pas connus, _navServicesHidden() répond
     « masqué » par prudence. Pour une page entière, cette prudence coûterait
     trop cher : on attend la réponse de Supabase avant de trancher, une seule
     fois, puis on décide avec ce qu'on a. */
  if (!_reessai && !_flagsKnown() && typeof _refreshLaunchFlagsFromDb === "function") {
    _refreshLaunchFlagsFromDb().then(function () { gateLaunchPage(flagName, pageTitle, true); });
    return;
  }
  // v29 — Si les onglets de services sont masqués, la page correspondante n'est
  //   pas non plus accessible en tapant son adresse directement.
  if (!_navServicesHidden() && isFeatureEnabled(flagName)) return;
  const container = document.querySelector(".container");
  if (!container) return;
  const bread = container.querySelector(".breadcrumb");
  container.innerHTML = "";
  if (bread) container.appendChild(bread);
  const box = document.createElement("main");
  box.style.cssText = "max-width:640px;margin:60px auto;background:#fff;padding:50px 40px;border-radius:10px;box-shadow:var(--shadow);text-align:center;";
  box.innerHTML = '<div style="font-size:64px;margin-bottom:16px;">🚧</div>' +
    '<h1 style="margin-bottom:14px;">' + (pageTitle || "Service") + '</h1>' +
    '<p style="font-size:18px;color:var(--text-muted);margin-bottom:8px;"><strong>En cours de développement</strong></p>' +
    '<p style="color:var(--text-muted);margin-top:18px;">Ce service sera disponible prochainement. Merci de votre patience.</p>' +
    '<p style="margin-top:30px;"><a href="index.html" class="btn btn-primary">← Retour à l\'accueil</a></p>';
  container.appendChild(box);
}
const PACK_LAUNCH_FLAG = {
  urgence: "pack_urgence_enabled",
  remontada: "pack_remontada_enabled",
  bronze: "inspection_enabled",
  silver: "inspection_enabled",
  gold: "inspection_enabled"
};
// ---------- fin v14 flags ----------

// v14 — applique l'état des flags sur les cartes de packs visibles
// Cartes marquées via data-launch-card="photos|urgence|remontada"
// Action (bouton/checkbox) marquée via data-launch-action
function applyLaunchFlagsToPacks() {
  const flags = loadLaunchFlags();
  // Mapping carte -> flag de disponibilité (true = service actif)
  const cardAvailable = {
    photos: true, // toujours disponible (juste gratuit ou payant selon flag)
    urgence: !!flags.pack_urgence_enabled,
    remontada: !!flags.pack_remontada_enabled,
    inspection: !!flags.inspection_enabled,
    pro_premium: !!flags.pack_pro_premium_enabled,
    pro_performance: !!flags.pack_pro_performance_enabled
  };
  document.querySelectorAll('[data-launch-card]').forEach(card => {
    const which = card.getAttribute('data-launch-card');
    // Pour les cartes inspection (.medal-card), le prix est dans .price (pas .price-tag)
    const priceEl = card.querySelector('.price-tag') || card.querySelector('.price') || card.querySelector('.launch-photos-price');
    const action = card.querySelector('[data-launch-action]');
    if (which === 'photos') {
      if (!flags.pack_photos_paid && priceEl) {
        priceEl.innerHTML = '0 €<small style="display:block;margin-top:2px;color:#1a7f37;">Offert au lancement</small>';
      }
    } else if (!cardAvailable[which]) {
      if (priceEl) {
        priceEl.innerHTML = '<span style="font-size:14px;font-weight:600;color:#a55;">🚧 En cours<br>de développement</span>';
        priceEl.style.lineHeight = '1.25';
      }
      if (action) {
        if (action.tagName === 'BUTTON') {
          action.disabled = true;
          action.style.opacity = '0.55';
          action.style.cursor = 'not-allowed';
          action.textContent = 'Indisponible';
        } else if (action.tagName === 'A') {
          action.removeAttribute('href');
          action.style.opacity = '0.55';
          action.style.cursor = 'not-allowed';
          action.style.pointerEvents = 'none';
          action.textContent = 'Indisponible';
        } else if (action.tagName === 'INPUT') {
          // v15 : checkbox/radio data-launch-action — désactiver + griser le label parent
          action.disabled = true;
          action.checked = false;
          action.style.cursor = 'not-allowed';
          const lbl = action.closest('label');
          if (lbl) { lbl.style.opacity = '0.55'; lbl.style.cursor = 'not-allowed'; }
        } else {
          const btn = action.querySelector('input,button,a');
          if (btn) {
            btn.disabled = true;
            if (btn.tagName === 'INPUT') btn.checked = false;
            btn.style.opacity = '0.55'; btn.style.cursor = 'not-allowed';
            const lbl = btn.closest('label');
            if (lbl) { lbl.style.opacity = '0.55'; lbl.style.cursor = 'not-allowed'; }
          }
        }
      }
      // Cartes Pro Premium/Performance (tarifs.html) : masquer aussi le badge "Recommandé"
      const featuredTag = card.querySelector('.featured-tag');
      if (featuredTag) featuredTag.style.display = 'none';
      // Cas particulier des cartes inspection (.medal-card) avec onclick inline
      if (card.classList.contains('medal-card')) {
        card.removeAttribute('onclick');
        card.style.cursor = 'not-allowed';
        card.style.pointerEvents = 'none';
      }
      card.style.opacity = '0.85';
    }
  });
  // v28 — Anti-FOUC : marque le body comme "flags appliqués"
  // pour révéler les prix masqués par CSS au démarrage.
  try { if (document.body) document.body.classList.add('flags-applied'); } catch(e){}
}




// ---------- Coordonnées des préfectures par département ----------
const DEPT_COORDS = {
  "01":[46.20,5.23],"02":[49.57,3.62],"03":[46.34,3.43],"04":[44.10,6.24],"05":[44.56,6.08],
  "06":[43.71,7.26],"07":[44.74,4.60],"08":[49.76,4.72],"09":[42.99,1.61],"10":[48.30,4.08],
  "11":[43.21,2.35],"12":[44.35,2.57],"13":[43.30,5.37],"14":[49.18,-0.37],"15":[44.93,2.45],
  "16":[45.65,0.16],"17":[45.75,-0.63],"18":[47.08,2.40],"19":[45.27,1.77],"2A":[41.92,8.74],
  "2B":[42.70,9.45],"21":[47.32,5.04],"22":[48.51,-2.78],"23":[46.17,1.87],"24":[45.18,0.72],
  "25":[47.24,6.02],"26":[44.93,4.89],"27":[49.02,1.15],"28":[48.44,1.49],"29":[48.39,-4.49],
  "30":[43.84,4.36],"31":[43.60,1.44],"32":[43.65,0.59],"33":[44.84,-0.58],"34":[43.61,3.88],
  "35":[48.12,-1.68],"36":[46.81,1.69],"37":[47.39,0.69],"38":[45.19,5.72],"39":[46.67,5.55],
  "40":[43.89,-0.50],"41":[47.59,1.33],"42":[45.43,4.39],"43":[45.04,3.88],"44":[47.22,-1.55],
  "45":[47.90,1.91],"46":[44.45,1.44],"47":[44.20,0.62],"48":[44.52,3.50],"49":[47.47,-0.55],
  "50":[49.11,-1.09],"51":[49.25,4.03],"52":[48.11,5.14],"53":[48.07,-0.77],"54":[48.69,6.18],
  "55":[48.99,5.37],"56":[47.66,-2.76],"57":[49.12,6.18],"58":[47.00,3.16],"59":[50.63,3.06],
  "60":[49.43,2.83],"61":[48.43,0.09],"62":[50.43,2.83],"63":[45.78,3.09],"64":[43.30,-0.37],
  "65":[43.23,0.08],"66":[42.70,2.90],"67":[48.57,7.75],"68":[47.75,7.34],"69":[45.76,4.84],
  "70":[47.62,6.16],"71":[46.78,4.85],"72":[48.00,0.20],"73":[45.57,5.92],"74":[46.07,6.40],
  "75":[48.86,2.35],"76":[49.44,1.10],"77":[48.54,2.66],"78":[48.80,2.13],"79":[46.32,-0.47],
  "80":[49.89,2.30],"81":[43.93,2.15],"82":[44.02,1.36],"83":[43.46,6.41],"84":[44.00,4.85],
  "85":[46.67,-1.43],"86":[46.58,0.34],"87":[45.84,1.27],"88":[48.17,6.45],"89":[47.80,3.57],
  "90":[47.64,6.86],"91":[48.63,2.34],"92":[48.83,2.27],"93":[48.91,2.45],"94":[48.78,2.45],
  "95":[49.05,2.08],
  // v30 — Provinces belges (centre approximatif de chaque province)
  "BE-BRU":[50.85,4.35], "BE-ANV":[51.20,4.70], "BE-BRF":[50.90,4.60],
  "BE-FLO":[51.05,3.05], "BE-FLE":[51.00,3.85], "BE-LIM":[51.00,5.40],
  "BE-BRW":[50.68,4.55], "BE-HAI":[50.45,3.95], "BE-LIE":[50.55,5.75],
  "BE-LUX":[49.95,5.50], "BE-NAM":[50.35,4.85],
  // Luxembourg
  "LU-CAP":[49.65,5.99], "LU-ESC":[49.5,5.98], "LU-LUX":[49.61,6.13], "LU-MER":[49.75,6.1], "LU-CLE":[50.05,6.03], "LU-DIE":[49.87,6.16], "LU-RED":[49.76,5.89], "LU-VIA":[49.93,6.2], "LU-WIL":[49.97,5.93], "LU-ECH":[49.81,6.42], "LU-GRE":[49.68,6.44], "LU-REM":[49.55,6.37],
  // Pays-Bas
  "NL-GR":[53.22,6.6], "NL-FR":[53.1,5.8], "NL-DR":[52.85,6.6], "NL-OV":[52.45,6.4], "NL-GE":[52.05,5.9], "NL-FL":[52.53,5.6], "NL-UT":[52.09,5.12], "NL-NH":[52.6,4.85], "NL-ZH":[51.98,4.45], "NL-ZE":[51.5,3.85], "NL-NB":[51.6,5.3], "NL-LI":[51.15,5.9],
  // Suisse
  "CH-VD":[46.57,6.52], "CH-VS":[46.2,7.6], "CH-GE":[46.2,6.14], "CH-BE":[46.95,7.45], "CH-FR":[46.8,7.15], "CH-SO":[47.21,7.53], "CH-NE":[46.99,6.93], "CH-JU":[47.35,7.15], "CH-BS":[47.56,7.59], "CH-BL":[47.48,7.73], "CH-AG":[47.39,8.06], "CH-ZH":[47.38,8.54], "CH-GL":[47.04,9.07], "CH-SH":[47.7,8.63], "CH-AR":[47.38,9.28], "CH-AI":[47.32,9.42], "CH-SG":[47.42,9.37], "CH-GR":[46.66,9.58], "CH-TG":[47.57,9.09], "CH-LU":[47.05,8.31], "CH-UR":[46.77,8.63], "CH-SZ":[47.02,8.65], "CH-OW":[46.88,8.25], "CH-NW":[46.96,8.39], "CH-ZG":[47.17,8.52], "CH-TI":[46.33,8.8],
  // Allemagne
  "DE-SH":[54.2,9.7], "DE-HH":[53.55,10.0], "DE-HB":[53.08,8.8], "DE-NI":[52.75,9.4], "DE-MV":[53.75,12.5], "DE-NW":[51.45,7.55], "DE-HE":[50.6,9.0], "DE-RP":[49.9,7.45], "DE-SL":[49.38,6.98], "DE-BE":[52.52,13.4], "DE-BB":[52.4,13.05], "DE-SN":[51.05,13.35], "DE-ST":[51.95,11.7], "DE-TH":[50.9,11.05], "DE-BW":[48.65,9.0], "DE-BY":[48.95,11.4],
  // Italie
  "IT-PIE":[45.05,7.9], "IT-VDA":[45.74,7.32], "IT-LIG":[44.35,8.8], "IT-LOM":[45.55,9.7], "IT-TAA":[46.45,11.2], "IT-VEN":[45.6,11.9], "IT-FVG":[46.1,13.1], "IT-EMR":[44.6,11.1], "IT-TOS":[43.45,11.2], "IT-UMB":[42.95,12.5], "IT-MAR":[43.4,13.15], "IT-LAZ":[41.95,12.7], "IT-ABR":[42.25,13.85], "IT-MOL":[41.68,14.6], "IT-CAM":[40.85,14.7], "IT-PUG":[41.05,16.5], "IT-BAS":[40.5,16.1], "IT-CAL":[39.05,16.5], "IT-SIC":[37.6,14.15], "IT-SAR":[40.1,9.1],
  // Espagne
  "ES-GA":[42.75,-7.9], "ES-AS":[43.3,-6.0], "ES-CB":[43.2,-4.0], "ES-PV":[43.0,-2.6], "ES-NC":[42.7,-1.65], "ES-RI":[42.3,-2.5], "ES-AR":[41.6,-0.9], "ES-MD":[40.42,-3.7], "ES-CL":[41.7,-4.75], "ES-CM":[39.5,-3.0], "ES-EX":[39.2,-6.1], "ES-CT":[41.8,1.7], "ES-VC":[39.4,-0.6], "ES-IB":[39.6,2.9], "ES-AN":[37.5,-4.5], "ES-MC":[38.0,-1.5], "ES-CE":[35.89,-5.32], "ES-ML":[35.29,-2.94], "ES-CN":[28.3,-16.5],
  // Portugal
  "PT-VC":[41.8,-8.55], "PT-BR":[41.55,-8.35], "PT-PO":[41.15,-8.4], "PT-VR":[41.4,-7.6], "PT-BA":[41.7,-6.85], "PT-AV":[40.65,-8.5], "PT-VI":[40.7,-7.9], "PT-GU":[40.55,-7.25], "PT-CO":[40.2,-8.3], "PT-LE":[39.8,-8.75], "PT-CB":[39.85,-7.5], "PT-LI":[38.75,-9.15], "PT-SA":[39.3,-8.6], "PT-SE":[38.45,-8.7], "PT-PA":[39.3,-7.6], "PT-EV":[38.55,-7.9], "PT-BE":[37.95,-7.85], "PT-FA":[37.2,-8.0], "PT-AC":[38.5,-28.2], "PT-MA":[32.75,-16.95],
  // Autriche
  "AT-WI":[48.21,16.37], "AT-NO":[48.35,15.75], "AT-BU":[47.5,16.45], "AT-KA":[46.75,13.85], "AT-ST":[47.25,15.2], "AT-OO":[48.15,13.95], "AT-SB":[47.45,13.15], "AT-TI":[47.15,11.4], "AT-VO":[47.25,9.85]
};

// Extrait les coords (lat, lng) d'une annonce avec un petit jitter aléatoire pour éviter les marqueurs empilés
function getAdCoords(ad) {
  if (ad.lat != null && ad.lng != null) return [ad.lat, ad.lng];
  if (!ad.departement) return null;
  // Le code de département peut être écrit « 6 », « 06 », « 75 », « 2A », « 971 »…
  const m = String(ad.departement).trim().match(/^([A-Z]{2}-[A-Z0-9]{2,3}|2A|2B|\d{1,3})/i);
  if (!m) return null;
  let code = m[1].toUpperCase();
  if (/^\d$/.test(code)) code = "0" + code;   // « 6 » → « 06 » (format de DEPT_COORDS)
  const c = DEPT_COORDS[code];
  if (!c) return null;
  // Jitter ±0.04° (≈ 4 km) basé sur l'id pour rester stable entre rechargements
  const s = String(ad.id);
  let h = 0;
  for (let i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) >>> 0;
  const jLat = ((h % 200) - 100) / 2500;          // ~±0.04
  const jLng = ((Math.floor(h/200) % 200) - 100) / 2500;
  return [c[0] + jLat, c[1] + jLng];
}

// ---------- Régions françaises → codes de départements ----------
// Sert à filtrer les annonces par région (les annonces portent un département).
const REGION_DEPTS = {
  "Île-de-France": ["75","77","78","91","92","93","94","95"],
  "Auvergne-Rhône-Alpes": ["1","3","7","15","26","38","42","43","63","69","73","74"],
  "Bourgogne-Franche-Comté": ["21","25","39","58","70","71","89","90"],
  "Bretagne": ["22","29","35","56"],
  "Centre-Val de Loire": ["18","28","36","37","41","45"],
  "Corse": ["2A","2B"],
  "Grand Est": ["8","10","51","52","54","55","57","67","68","88"],
  "Hauts-de-France": ["2","59","60","62","80"],
  "Normandie": ["14","27","50","61","76"],
  "Nouvelle-Aquitaine": ["16","17","19","23","24","33","40","47","64","79","86","87"],
  "Occitanie": ["9","11","12","30","31","32","34","46","48","65","66","81","82"],
  "Pays de la Loire": ["44","49","53","72","85"],
  "Provence-Alpes-Côte d'Azur": ["4","5","6","13","83","84"],
  "Guadeloupe": ["971"],
  "Martinique": ["972"],
  "Guyane": ["973"],
  "La Réunion": ["974"],
  "Mayotte": ["976"],
  // v30 — Belgique : les provinces jouent le rôle des départements
  "Bruxelles-Capitale": ["BE-BRU"],
  "Flandre": ["BE-ANV","BE-BRF","BE-FLO","BE-FLE","BE-LIM"],
  "Wallonie": ["BE-BRW","BE-HAI","BE-LIE","BE-LUX","BE-NAM"],
  // Luxembourg
  "District de Luxembourg": ["LU-CAP","LU-ESC","LU-LUX","LU-MER"],
  "District de Diekirch": ["LU-CLE","LU-DIE","LU-RED","LU-VIA","LU-WIL"],
  "District de Grevenmacher": ["LU-ECH","LU-GRE","LU-REM"],
  // Pays-Bas
  "Pays-Bas Nord": ["NL-GR","NL-FR","NL-DR"],
  "Pays-Bas Est": ["NL-OV","NL-GE","NL-FL"],
  "Pays-Bas Ouest": ["NL-UT","NL-NH","NL-ZH"],
  "Pays-Bas Sud": ["NL-ZE","NL-NB","NL-LI"],
  // Suisse
  "Région lémanique": ["CH-VD","CH-VS","CH-GE"],
  "Espace Mittelland": ["CH-BE","CH-FR","CH-SO","CH-NE","CH-JU"],
  "Suisse du Nord-Ouest": ["CH-BS","CH-BL","CH-AG"],
  "Zurich": ["CH-ZH"],
  "Suisse orientale": ["CH-GL","CH-SH","CH-AR","CH-AI","CH-SG","CH-GR","CH-TG"],
  "Suisse centrale": ["CH-LU","CH-UR","CH-SZ","CH-OW","CH-NW","CH-ZG"],
  "Tessin": ["CH-TI"],
  // Allemagne
  "Allemagne du Nord": ["DE-SH","DE-HH","DE-HB","DE-NI","DE-MV"],
  "Allemagne de l'Ouest": ["DE-NW","DE-HE","DE-RP","DE-SL"],
  "Allemagne de l'Est": ["DE-BE","DE-BB","DE-SN","DE-ST","DE-TH"],
  "Allemagne du Sud": ["DE-BW","DE-BY"],
  // Italie
  "Italie du Nord-Ouest": ["IT-PIE","IT-VDA","IT-LIG","IT-LOM"],
  "Italie du Nord-Est": ["IT-TAA","IT-VEN","IT-FVG","IT-EMR"],
  "Italie centrale": ["IT-TOS","IT-UMB","IT-MAR","IT-LAZ"],
  "Italie du Sud": ["IT-ABR","IT-MOL","IT-CAM","IT-PUG","IT-BAS","IT-CAL"],
  "Îles italiennes": ["IT-SIC","IT-SAR"],
  // Espagne
  "Espagne du Nord-Ouest": ["ES-GA","ES-AS","ES-CB"],
  "Espagne du Nord-Est": ["ES-PV","ES-NC","ES-RI","ES-AR"],
  "Madrid": ["ES-MD"],
  "Espagne centrale": ["ES-CL","ES-CM","ES-EX"],
  "Espagne de l'Est": ["ES-CT","ES-VC","ES-IB"],
  "Espagne du Sud": ["ES-AN","ES-MC","ES-CE","ES-ML"],
  "Îles Canaries": ["ES-CN"],
  // Portugal
  "Portugal Nord": ["PT-VC","PT-BR","PT-PO","PT-VR","PT-BA"],
  "Portugal Centre": ["PT-AV","PT-VI","PT-GU","PT-CO","PT-LE","PT-CB"],
  "Lisbonne et Vallée du Tage": ["PT-LI","PT-SA","PT-SE"],
  "Alentejo": ["PT-PA","PT-EV","PT-BE"],
  "Algarve": ["PT-FA"],
  "Régions autonomes (PT)": ["PT-AC","PT-MA"],
  // Autriche
  "Autriche de l'Est": ["AT-WI","AT-NO","AT-BU"],
  "Autriche du Sud": ["AT-KA","AT-ST"],
  "Autriche de l'Ouest": ["AT-OO","AT-SB","AT-TI","AT-VO"]
};

/* v30 — Ouverture à la Belgique.
   Les provinces belges se comportent exactement comme des départements
   français : même champ en base, même filtre, même marqueur sur la carte.
   Seul leur code les distingue — il commence par « BE- ». */
const PAYS_REGIONS = {
  "France": ["Île-de-France","Auvergne-Rhône-Alpes","Bourgogne-Franche-Comté","Bretagne",
             "Centre-Val de Loire","Corse","Grand Est","Hauts-de-France","Normandie",
             "Nouvelle-Aquitaine","Occitanie","Pays de la Loire","Provence-Alpes-Côte d'Azur",
             "Guadeloupe","Martinique","Guyane","La Réunion","Mayotte"],
  "Belgique": ["Bruxelles-Capitale","Flandre","Wallonie"],
  "Luxembourg": ["District de Luxembourg","District de Diekirch","District de Grevenmacher"],
  "Pays-Bas": ["Pays-Bas Nord","Pays-Bas Est","Pays-Bas Ouest","Pays-Bas Sud"],
  "Suisse": ["Région lémanique","Espace Mittelland","Suisse du Nord-Ouest","Zurich","Suisse orientale","Suisse centrale","Tessin"],
  "Allemagne": ["Allemagne du Nord","Allemagne de l'Ouest","Allemagne de l'Est","Allemagne du Sud"],
  "Italie": ["Italie du Nord-Ouest","Italie du Nord-Est","Italie centrale","Italie du Sud","Îles italiennes"],
  "Espagne": ["Espagne du Nord-Ouest","Espagne du Nord-Est","Madrid","Espagne centrale","Espagne de l'Est","Espagne du Sud","Îles Canaries"],
  "Portugal": ["Portugal Nord","Portugal Centre","Lisbonne et Vallée du Tage","Alentejo","Algarve","Régions autonomes (PT)"],
  "Autriche": ["Autriche de l'Est","Autriche du Sud","Autriche de l'Ouest"]
};
const TOUS_PAYS = "Tous pays";
// Code ISO à deux lettres, pour restreindre la recherche d'adresse au bon pays
const ISO_PAYS = {
  "France": "fr", "Belgique": "be", "Luxembourg": "lu", "Pays-Bas": "nl",
  "Suisse": "ch", "Allemagne": "de", "Italie": "it", "Espagne": "es",
  "Portugal": "pt", "Autriche": "at"
};

/* Le pays se lit dans le code de la subdivision : « 59 » et « 2A » sont
   français, tout ce qui commence par deux lettres et un tiret appartient au
   pays correspondant. Aucune colonne supplémentaire en base. */
const PREFIXE_PAYS = {
  "BE": "Belgique", "LU": "Luxembourg", "NL": "Pays-Bas",
  "CH": "Suisse",   "DE": "Allemagne",  "IT": "Italie", "ES": "Espagne",
  "PT": "Portugal", "AT": "Autriche"
};
function paysOfDept(code) {
  const m = String(code || "").trim().toUpperCase().match(/^([A-Z]{2})-/);
  return (m && PREFIXE_PAYS[m[1]]) ? PREFIXE_PAYS[m[1]] : "France";
}
// Pays d'une région
function paysOfRegion(region) {
  for (const p in PAYS_REGIONS) {
    if (PAYS_REGIONS[p].indexOf(region) !== -1) return p;
  }
  return "France";
}
// Une annonce appartient-elle au pays demandé ?
function adInPays(ad, pays) {
  if (!pays || pays === TOUS_PAYS) return true;
  return paysOfDept(deptCodeOf(ad && ad.departement)) === pays;
}

// Extrait le code de département d'un libellé (« 75 Paris », « 06 - Alpes-Maritimes · Nice » → « 75 », « 6 »)
function deptCodeOf(departementLabel) {
  if (!departementLabel) return "";
  const first = String(departementLabel).trim().split(/[\s·]+/)[0].toUpperCase();
  if (first === "2A" || first === "2B") return first;
  return first.replace(/^0+/, "") || first; // retire les zéros de tête (« 06 » → « 6 »)
}

// Vérifie qu'une annonce appartient à la région sélectionnée
function adInRegion(ad, region) {
  // « Toute la France » est conservé : c'était la valeur avant l'ouverture à la
  // Belgique, et elle subsiste dans les recherches déjà sauvegardées.
  if (!region || region === TOUS_PAYS || region === "Toute la France") return true;
  const depts = REGION_DEPTS[region];
  if (!depts) return true; // région inconnue : on ne filtre pas
  return depts.includes(deptCodeOf(ad && ad.departement));
}

// ============================================================
// ENVOI D'EMAILS (EmailJS) — envoi réel de mails depuis le navigateur
// ------------------------------------------------------------
// POUR ACTIVER L'ENVOI RÉEL :
//   1. Créez un compte gratuit sur https://www.emailjs.com (200 emails/mois)
//   2. Connectez une boîte mail (Gmail, Outlook…) → vous obtenez un "Service ID"
//   3. Créez un template d'email → vous obtenez un "Template ID"
//      Variables à utiliser dans le template : {{to_email}} {{to_name}} {{account_type}} {{message}}
//   4. Dans Account → API Keys, copiez votre "Public Key"
//   5. Renseignez les 3 valeurs ci-dessous. L'envoi devient alors automatique et réel.
// Tant que ces champs sont vides, un email de confirmation SIMULÉ est affiché.
// ============================================================
const EMAILJS_CONFIG = {
  publicKey:  "",   // ex : "AbCdEf123456GhIjK"
  serviceId:  "",   // ex : "service_xxxxxxx"
  templateId: ""    // ex : "template_xxxxxxx"
};

function emailJsConfigured() {
  return !!(EMAILJS_CONFIG.publicKey && EMAILJS_CONFIG.serviceId && EMAILJS_CONFIG.templateId);
}

// Envoie un email. Renvoie une Promise : true = envoyé réellement, null = simulé, false = échec
function sendEmail(params) {
  if (emailJsConfigured() && typeof emailjs !== "undefined") {
    try { emailjs.init(EMAILJS_CONFIG.publicKey); } catch(e){}
    return emailjs.send(EMAILJS_CONFIG.serviceId, EMAILJS_CONFIG.templateId, params)
      .then(() => true)
      .catch(err => { console.error("Erreur EmailJS :", err); return false; });
  }
  // EmailJS non configuré → mode simulation
  return Promise.resolve(null);
}

// Construit le corps de l'email de confirmation d'inscription
function buildWelcomeEmail(prenom, accountType) {
  return "Bonjour " + (prenom || "") + ",\n\n"
    + "Bienvenue sur VoiturePrepa.fr ! Votre compte " + accountType + " a bien été créé.\n\n"
    + "Vous pouvez dès maintenant déposer des annonces, échanger des messages, "
    + "suivre vos favoris et sauvegarder vos recherches.\n\n"
    + "À très vite sur la plateforme,\nL'équipe VoiturePrepa.fr";
}

// ---------- Comptes utilisateurs (inscription + activation par email) ----------
const ACCOUNTS_KEY = "voitureprepa_accounts";

function loadAccounts() {
  try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]"); }
  catch(e) { return []; }
}
function saveAccounts(a) {
  try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(a)); } catch(e){}
}
function findAccount(email) {
  email = (email || "").toLowerCase().trim();
  return loadAccounts().find(a => (a.email || "").toLowerCase() === email);
}

// Règle de mot de passe : 8 caractères minimum, au moins 1 majuscule et 1 chiffre
function validatePassword(pwd) {
  return typeof pwd === "string" && pwd.length >= 8 && /[A-Z]/.test(pwd) && /[0-9]/.test(pwd);
}

// Enregistre un nouveau compte (non confirmé) et génère un jeton d'activation
function registerAccount(acc) {
  const accounts = loadAccounts();
  acc.token = "tok-" + Math.random().toString(36).slice(2, 11) + Date.now().toString(36);
  acc.confirmed = false;
  acc.created_at = new Date().toISOString();
  // Si l'email est déjà enregistré, on remplace l'ancien compte (maquette)
  const idx = accounts.findIndex(a => (a.email||"").toLowerCase() === (acc.email||"").toLowerCase());
  if (idx >= 0) accounts[idx] = acc; else accounts.push(acc);
  saveAccounts(accounts);
  return acc;
}

// Active un compte à partir de son jeton de confirmation
function confirmAccountByToken(token) {
  const accounts = loadAccounts();
  const acc = accounts.find(a => a.token === token);
  if (acc) { acc.confirmed = true; saveAccounts(accounts); return acc; }
  return null;
}

// ---------- Session / authentification (simulation) ----------
const SESSION_KEY = "voitureprepa_session";

function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); }
  catch(e) { return null; }
}
function isLoggedIn() { return !!getSession(); }
function loginAs(data) { localStorage.setItem(SESSION_KEY, JSON.stringify(data)); }
function logout() { localStorage.removeItem(SESSION_KEY); }

// Limite du nombre d'annonces selon le type de compte / pack professionnel
function getAdLimit() {
  const s = getSession();
  if (!s) return 0;
  if (s.type === "pro") {
    const st = loadSiteSettings();
    if (s.pack === "performance") return st.pack_performance_max >= 999 ? Infinity : st.pack_performance_max;
    if (s.pack === "premium")     return st.pack_premium_max;
    return st.pack_gratuit_max;                    // pack gratuit pro
  }
  return Infinity; // particulier : pas de limite (dépôt gratuit illimité)
}
// Annonces appartenant au compte connecté (filtre sur owner_id Supabase ou owner_email legacy)
function loadMyAds() {
  const s = getSession();
  if (!s) return [];
  const email = (s.email || "").toLowerCase().trim();
  const myId = s.id || null;
  return loadUserAds().filter(a => {
    // v29 — Un compte admin reçoit TOUTES les annonces via loadUserAds() (y compris
    //   celles supprimées par leur vendeur, nécessaires côté /admin). Sur "Mon compte",
    //   on est dans la vue vendeur : on masque explicitement les annonces supprimées,
    //   sinon elles réapparaissent après un clic sur "Supprimer".
    if (a.deleted_by_owner) return false;
    if (myId && a.owner_id === myId) return true;
    return (a.owner_email || "").toLowerCase().trim() === email;
  });
}
// Nombre d'annonces actuellement déposées par le compte connecté (hors refusées)
// typeFilter optionnel : "voiture" ou "piece" pour ne compter qu'un type
function countMyAds(typeFilter) {
  return loadMyAds().filter(a => {
    const st = getAdStatus(a);
    if (st === "rejected" || st === "sold") return false;
    if (typeFilter && a.type !== typeFilter) return false;
    return true;
  }).length;
}

// Durée de mise en ligne (en mois) d'une annonce selon le compte
//  Particulier & Pro Gratuit : 3 mois · Pro Premium : 6 mois · Pro Performance : 12 mois
function getAdDurationMonths() {
  const st = loadSiteSettings();
  const s = getSession();
  if (s && s.type === "pro") {
    if (s.pack === "performance") return st.pack_performance_duree;
    if (s.pack === "premium")     return st.pack_premium_duree;
    return st.pack_gratuit_duree; // pro gratuit
  }
  return st.particulier_duree; // particulier
}

// Formules d'abonnement professionnel (rang croissant : gratuit < premium < performance)
const PRO_PACKS = {
  gratuit:     { label:"Pack Gratuit",     prixLabel:"0 € / an",   annoncesLabel:"3 annonces en ligne",  duree:3,  photos:3,  rang:0 },
  premium:     { label:"Pack Premium",     prixLabel:"200 € / an", annoncesLabel:"10 annonces en ligne", duree:6,  photos:10, rang:1 },
  performance: { label:"Pack Performance", prixLabel:"400 € / an", annoncesLabel:"Annonces illimitées",  duree:12, photos:20, rang:2 }
};
// Change le pack du compte professionnel connecté (mise à niveau simulée)
function upgradeProPack(packKey) {
  if (packKey === "premium" && !isFeatureEnabled("pack_pro_premium_enabled")) {
    alert("🚧 Le Pack Premium est en cours de développement. Il sera disponible prochainement.");
    return false;
  }
  if (packKey === "performance" && !isFeatureEnabled("pack_pro_performance_enabled")) {
    alert("🚧 Le Pack Performance est en cours de développement. Il sera disponible prochainement.");
    return false;
  }
  const s = getSession();
  if (!s || s.type !== "pro" || !PRO_PACKS[packKey]) return false;
  s.pack = packKey;
  loginAs(s);
  // Met aussi à jour le compte enregistré
  const accounts = loadAccounts();
  const acc = accounts.find(a => (a.email || "").toLowerCase() === (s.email || "").toLowerCase());
  if (acc) { acc.pack = packKey; saveAccounts(accounts); }
  return true;
}

// v14 — Pack pro effectif (avec bascule auto vers Gratuit si expiré)
function getEffectiveProPack(session) {
  const s = session || getSession();
  if (!s || s.type !== "pro") return null;
  const exp = s.pack_expires_at;
  if (exp && Date.now() > exp && s.pack !== "gratuit") {
    s.pack = "gratuit";
    s.pack_expires_at = null;
    loginAs(s);
    try {
      const accounts = loadAccounts();
      const acc = accounts.find(a => (a.email || "").toLowerCase() === (s.email || "").toLowerCase());
      if (acc) { acc.pack = "gratuit"; acc.pack_expires_at = null; saveAccounts(accounts); }
    } catch (e) {}
    return "gratuit";
  }
  return s.pack || "gratuit";
}


// v14 — Remontée mensuelle des annonces des comptes Pack Performance
// À chaque chargement de page (ou DOMContentLoaded), si > 30 jours depuis la
// dernière remontée pour ce compte, on rafraîchit created_at de toutes ses
// annonces (effet : remises en tête de liste). Géré côté localStorage.
const PERF_BUMP_KEY = "voitureprepa_perf_last_bump";
function _loadPerfBumps() {
  try { return JSON.parse(localStorage.getItem(PERF_BUMP_KEY) || "{}"); }
  catch(e) { return {}; }
}
function _savePerfBumps(m) {
  try { localStorage.setItem(PERF_BUMP_KEY, JSON.stringify(m)); } catch(e){}
}
function bumpPerformanceAdsIfDue() {
  const s = (typeof getSession === "function") ? getSession() : null;
  if (!s || s.type !== "pro") return;
  const cur = (typeof getEffectiveProPack === "function") ? getEffectiveProPack(s) : (s.pack || "gratuit");
  if (cur !== "performance") return;
  const email = (s.email || "").toLowerCase().trim();
  if (!email) return;
  const bumps = _loadPerfBumps();
  const last = bumps[email] || 0;
  const now = Date.now();
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  if (now - last < THIRTY_DAYS) return;
  // Remontée : on remet created_at à maintenant pour toutes les annonces du compte
  try {
    const ads = (typeof loadUserAds === "function") ? loadUserAds() : [];
    let touched = 0;
    const iso = new Date(now).toISOString();
    ads.forEach(a => {
      if ((a.owner_email || "").toLowerCase().trim() === email) {
        a.created_at = iso;
        a.bumped_at = iso;
        a.bumped_by = "pack_performance";
        touched++;
      }
    });
    if (touched > 0 && typeof saveUserAds === "function") {
      saveUserAds(ads);
    }
    bumps[email] = now;
    _savePerfBumps(bumps);
    console.info("[VP] Remontée mensuelle Performance — " + touched + " annonces");
  } catch (e) { console.warn("bump perf erreur", e); }
}

// v14 — Souscription / renouvellement d'un pack pro depuis la page Tarifs
function subscribeProPack(packKey) {
  if (packKey !== "premium" && packKey !== "performance") return;
  const flag = "pack_pro_" + packKey + "_enabled";
  if (!isFeatureEnabled(flag)) {
    alert("🚧 Le " + (PRO_PACKS[packKey] && PRO_PACKS[packKey].label) + " est en cours de développement.");
    return;
  }
  const s = getSession();
  if (!s || s.type !== "pro") {
    alert("Connectez-vous à votre compte professionnel pour souscrire.");
    return;
  }
  const cur = getEffectiveProPack(s);
  if (cur === "performance" && packKey === "premium") {
    alert("Vous êtes déjà abonné au Pack Performance.\n\nLe Pack Premium n'est pas souscriptible tant que votre Pack Performance est actif.");
    return;
  }
  const settings = loadSiteSettings();
  const montant = (packKey === "premium" ? settings.pack_premium_prix : settings.pack_performance_prix) || 0;
  const labelMap = { premium: "Pack Premium", performance: "Pack Performance" };
  const isRenewal = (cur === packKey);
  const titre = "Abonnement Pro — " + labelMap[packKey] + (isRenewal ? " (renouvellement)" : "");
  // Durée d'abonnement : on prend la durée définie pour le pack (6 mois Premium / 12 mois Performance)
  // L'expiration part de la date de souscription (pas de cumul avec une éventuelle expiration restante).
  const settingsForDuree = loadSiteSettings();
  const dureeMois = (packKey === "premium" ? settingsForDuree.pack_premium_duree : settingsForDuree.pack_performance_duree) || (PRO_PACKS[packKey] && PRO_PACKS[packKey].duree) || 12;
  // v18 — Bascule sur la vraie passerelle de paiement (Stripe Checkout, demain MangoPay).
  // Tout le post-traitement (update profile.pack/pack_expires_at, insert revenues) est
  // effectue cote serveur par /api/stripe-webhook en lisant les metadata.
  if (typeof window.vpPay !== "function") {
    alert("Module de paiement non charge. Verifiez que payment.js + stripe-checkout.js sont inclus dans cette page.");
    return;
  }
  window.vpPay({
    amount: montant,
    label: titre,
    kind: "pro_pack",
    metadata: {
      user_id: s.id || "",
      pack: packKey,
      duree_mois: String(dureeMois),
      is_renewal: isRenewal ? "1" : "0"
    },
    customer_email: s.email || "",
    success_path: "/confirmation.html",
    cancel_path:  "/tarifs.html"
  });
}

// Nombre de photos autorisées selon le compte
//  Particulier : 3 (extensible à 10 via Pack Photos+) · Pro Gratuit : 3 · Premium : 10 · Performance : 20
function getPhotoLimit() {
  const s = getSession();
  if (s && s.type === "pro") {
    if (s.pack === "performance") return 20;
    if (s.pack === "premium")     return 10;
    return 3; // pro gratuit
  }
  return 3; // particulier (base)
}

// Nombre de photos autorisé pour une annonce donnée (le Pack Photos+ débloque 10 photos)
function adPhotoLimit(ad) {
  const s = getSession();
  if (s && s.type === "pro") return getPhotoLimit(); // 3 / 10 / 20 selon le pack pro
  const hasPhotosPack = ((ad && ad.options) || []).some(o => o.indexOf("Pack Photos+") === 0);
  return hasPhotosPack ? 10 : 3;
}

// Exige une connexion pour une action ; renvoie true si OK, sinon affiche un message et renvoie false
// Reste synchrone (signature legacy) : vpConfirm est en fire-and-forget — le caller renvoie false immédiatement
// et la redirection s'opère quand le user clique OK dans la modale.
function requireLogin(actionLabel) {
  if (isLoggedIn()) return true;
  vpConfirm("🔒 " + (actionLabel || "Cette action") + " nécessite un compte.\n\n" +
    "L'inscription est gratuite. Voulez-vous vous inscrire / vous connecter maintenant ?",
    { title: "Connexion requise", emoji: "🔒", okLabel: "Se connecter", cancelLabel: "Plus tard" }
  ).then(go => { if (go) window.location.href = "connexion.html"; });
  return false;
}

// ---------- Persistance des favoris (propres à chaque compte connecté) ----------
const USER_FAVS_KEY = "voitureprepa_user_favs"; // base — la clé réelle est suffixée par le compte

// Clé de stockage des favoris du compte connecté (null si personne n'est connecté)
function favsKey() {
  const s = getSession();
  if (!s) return null;
  const id = (s.email && s.email.toLowerCase().trim()) || s.provider || "membre";
  return USER_FAVS_KEY + "_" + id;
}

/* v30 — Les favoris appartiennent au COMPTE, plus à l'appareil.
   Ils ne vivaient que dans le localStorage du navigateur : un même compte
   affichait 5 favoris sur téléphone et 0 sur ordinateur, et tout disparaissait
   au moindre nettoyage du navigateur.
   La base est désormais la source de vérité. Le localStorage reste en cache,
   pour que le cœur soit déjà rempli au premier affichage (les cartes sont
   dessinées avant que la réponse du serveur n'arrive) et pour que le site
   reste utilisable hors connexion. */
let _favsCache = null;          // tableau d'identifiants (chaînes), null = pas encore lu
let _favsCacheKey = null;       // compte auquel ce cache appartient
let _favsCacheLoaded = false;   // la base a-t-elle répondu au moins une fois ?

function loadFavs() {
  const key = favsKey();
  if (!key) return []; // non connecté : aucun favori, même en mémoire
  // Le cache appartient à un compte précis : changer de compte l'invalide.
  if (_favsCache && _favsCacheKey === key) return _favsCache.slice();
  try { return JSON.parse(localStorage.getItem(key) || "[]"); }
  catch(e) { return []; }
}
function saveFavs(favs) {
  const key = favsKey();
  if (!key) return; // non connecté : rien n'est enregistré
  _favsCache = (favs || []).map(String);
  _favsCacheKey = key;
  try { localStorage.setItem(key, JSON.stringify(_favsCache)); } catch(e){}
}
function isFav(id) { return loadFavs().some(x => String(x) === String(id)); }
function toggleFav(id) {
  let favs = loadFavs().map(x => String(x));
  const sId = String(id);
  const nowFav = !favs.includes(sId);
  if (nowFav) favs.push(sId);
  else favs = favs.filter(x => x !== sId);
  saveFavs(favs);
  // La base est mise à jour en arrière-plan : le cœur répond immédiatement,
  // sans attendre le réseau. En cas d'échec, le cache local fait foi jusqu'à
  // la prochaine synchronisation.
  try {
    if (window.VP_SB && VP_SB.client) {
      const op = nowFav ? VP_SB.addFavorite(id) : VP_SB.removeFavorite(id);
      if (op && op.catch) op.catch(e => console.warn("favori non enregistré en base", e));
    }
  } catch (e) { console.warn("toggleFav", e); }
  // Met à jour le compteur de favoris de l'annonce (+1 ajout, -1 retrait)
  bumpAdFav(id, nowFav ? 1 : -1);
  return nowFav;
}
function countFavs() { return loadFavs().length; }

/* Reprise des favoris déposés sur cet appareil AVANT la mise en base.
   Une seule fois par compte et par navigateur : si la personne retire ensuite
   un favori depuis un autre appareil, il ne doit pas réapparaître ici. */
/* Le suffixe « _migres2 » relance la reprise une fois sur chaque appareil :
   la toute première version enregistrait les favoris par upsert, refusé par la
   politique RLS. La reprise avait alors été marquée comme faite alors qu'elle
   avait échoué. Repartir d'une nouvelle clé récupère ce qui reste en local. */
function _favsMigrationFaite() {
  const k = favsKey();
  if (!k) return true;
  try { return localStorage.getItem(k + "_migres2") === "1"; } catch (e) { return true; }
}
function _marquerFavsMigres() {
  const k = favsKey();
  if (!k) return;
  try { localStorage.setItem(k + "_migres2", "1"); } catch (e) {}
}

async function _refreshFavsCache() {
  if (!window.VP_SB || !VP_SB.client || !VP_SB.listFavorites) return;
  if (!getSession()) return;
  try {
    let distants = await VP_SB.listFavorites();
    distants = (distants || []).map(String);

    if (!_favsMigrationFaite()) {
      let locaux = [];
      const key = favsKey();
      try { locaux = JSON.parse(localStorage.getItem(key) || "[]").map(String); } catch (e) {}
      const manquants = locaux.filter(id => distants.indexOf(id) === -1);
      let echec = false;
      for (const id of manquants) {
        try { await VP_SB.addFavorite(id); distants.push(id); }
        catch (e) {
          console.warn("reprise du favori impossible :", id, e);
          echec = true;
          distants.push(id);   // on le garde en local : il ne doit pas disparaître
        }
      }
      /* La reprise n'est déclarée faite que si TOUT est passé. Sinon on
         réessaiera au prochain chargement — sans quoi des favoris que la base
         a refusés seraient définitivement perdus. */
      if (!echec) _marquerFavsMigres();
    }

    _favsCache = distants;
    _favsCacheKey = favsKey();
    _favsCacheLoaded = true;
    const key = favsKey();
    if (key) { try { localStorage.setItem(key, JSON.stringify(distants)); } catch (e) {} }

    // Repeint tout ce qui affiche des favoris
    refreshHeaderFavBadge();
    if (typeof renderResults === "function")     { try { renderResults(); } catch (e) {} }
    if (typeof refreshFavorites === "function")  { try { refreshFavorites(); } catch (e) {} }
    // Page d'une annonce : cœur sur la photo + bouton de la colonne de droite
    if (typeof refreshFavBtn === "function" && window._currentAdId != null) {
      try { refreshFavBtn(window._currentAdId); } catch (e) {}
    }
    if (typeof refreshDashboard === "function")  { try { refreshDashboard(); } catch (e) {} }
  } catch (e) { console.warn("refreshFavsCache", e); }
}

function refreshHeaderFavBadge() {
  const c = document.getElementById("hdr-fav-count");
  if (c) c.textContent = countFavs();
}

// Bascule le favori depuis une carte et met à jour le compteur du header
function toggleFavCard(id, btn) {
  if (!requireLogin("L'ajout aux favoris")) return;
  const nowFav = toggleFav(id);
  if (btn) {
    btn.textContent = nowFav ? "❤" : "♡";
    btn.classList.toggle("active", nowFav);
  }
  refreshHeaderFavBadge();
}

// ---------- Recherches sauvegardées (propres à chaque compte connecté) ----------
const USER_SEARCHES_KEY = "voitureprepa_user_searches"; // base — suffixée par le compte

// Clé de stockage des recherches du compte connecté (null si personne connecté)
function searchesKey() {
  const s = getSession();
  if (!s) return null;
  const id = (s.email && s.email.toLowerCase().trim()) || s.provider || "membre";
  return USER_SEARCHES_KEY + "_" + id;
}
function loadSearches() {
  const key = searchesKey();
  if (!key) return [];
  try { return JSON.parse(localStorage.getItem(key) || "[]"); }
  catch(e) { return []; }
}
function saveSearches(list) {
  const key = searchesKey();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(list)); } catch(e){}
}
// Enregistre une recherche ; renvoie l'objet créé, ou null si non connecté
function addSavedSearch(data) {
  const key = searchesKey();
  if (!key) return null;
  const list = loadSearches();
  const item = Object.assign({
    id: "search-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    created_at: new Date().toISOString()
  }, data);
  list.unshift(item);
  saveSearches(list);
  return item;
}
function deleteSavedSearch(id) {
  saveSearches(loadSearches().filter(s => String(s.id) !== String(id)));
}
function countSavedSearches() { return loadSearches().length; }

// Construit l'URL annonces.html correspondant à une recherche sauvegardée
function savedSearchUrl(s) {
  const p = new URLSearchParams();
  p.set("type", s.type || "voiture");
  ["q","marque","modele","prix_min","prix_max","region","departement",
   "km_min","km_max","ch_min","ch_max","stage",
   "cat_voiture","couleur","annee_min","annee_max",
   "cat_piece","sous_piece","etat_piece",
   "vente_en_ligne","avec_photo","sort"].forEach(k => {
    if (s[k]) p.set(k, s[k]);
  });
  if (s.carburants && s.carburants.length) p.set("carburants", s.carburants.join(","));
  if (s.etats && s.etats.length) p.set("etats", s.etats.join(","));
  if (s.vendeurs && s.vendeurs.length) p.set("vendeurs", s.vendeurs.join(","));
  if (s.inspections && s.inspections.length) p.set("inspections", s.inspections.join(","));
  if (s.urgent)  p.set("urgent", "1");
  if (s.premium) p.set("premium", "1");
  return "annonces.html?" + p.toString();
}

// ---------- Statistiques d'annonces : vues et favoris ----------
// v29 — Compteurs vues/favoris : migrés sur Supabase (ads.vues / ads.favoris).
//   - Avant : compteurs stockés en localStorage → incohérents entre appareils.
//   - Maintenant : les RPC increment_ad_view / adjust_ad_favoris incrémentent la
//     colonne côté serveur (SECURITY DEFINER). Rate limit léger côté client :
//     on n'incrémente qu'une seule fois par annonce et par session navigateur.
const AD_VIEWED_KEY = "voitureprepa_ad_viewed_session";
function _loadViewedSet() {
  try { return new Set(JSON.parse(sessionStorage.getItem(AD_VIEWED_KEY) || "[]")); }
  catch(e) { return new Set(); }
}
function _saveViewedSet(s) {
  try { sessionStorage.setItem(AD_VIEWED_KEY, JSON.stringify([...s])); } catch(e){}
}
// Incrémente le compteur de vues d'une annonce (une seule fois par session)
/* =====================================================================
   v29 — STATISTIQUES DE TRAFIC (pages vues / visites / visiteurs uniques)
   ---------------------------------------------------------------------
   Trois métriques, volontairement distinctes :
     • Pages vues        → une ligne par page ouverte
     • Visites           → un session_id, renouvelé après 30 min d'inactivité
     • Visiteurs uniques → un visitor_id stocké 1 an dans localStorage

   Sans cookie (localStorage uniquement), sans donnée personnelle :
   les identifiants sont aléatoires et ne sont rattachés à aucun compte.
   Exclus du comptage : les comptes admin et les robots (User-Agent).
   ===================================================================== */
const VP_VISITOR_KEY = "vp_visitor_id";
const VP_SESSION_KEY = "vp_session_id";
const VP_SESSION_TS  = "vp_session_last";
const VP_SESSION_TTL = 30 * 60 * 1000; // 30 min d'inactivité = nouvelle visite

// Identifiant navigateur, conservé 1 an (= "visiteur unique")
function _vpVisitorId() {
  try {
    let id = localStorage.getItem(VP_VISITOR_KEY);
    if (!id) {
      id = "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      localStorage.setItem(VP_VISITOR_KEY, id);
    }
    return id;
  } catch (e) { return "v-anonymous"; }
}

// Identifiant de visite : réinitialisé après 30 min SANS ACTIVITÉ.
//   v29 — Stocké en localStorage et non en sessionStorage : sessionStorage est vidé
//   à la fermeture de l'onglet et n'est pas partagé entre onglets. Résultat : fermer
//   puis rouvrir le site, ou ouvrir un second onglet, créait une nouvelle « visite »
//   même quelques minutes après. Avec localStorage + horodatage, la visite ne se
//   renouvelle réellement qu'après 30 minutes d'inactivité, quels que soient les
//   onglets ouverts ou fermés entre-temps.
function _vpSessionId() {
  try {
    const now  = Date.now();
    const last = parseInt(localStorage.getItem(VP_SESSION_TS) || "0", 10);
    let id = localStorage.getItem(VP_SESSION_KEY);
    if (!id || !last || (now - last) > VP_SESSION_TTL) {
      id = "s" + now.toString(36) + Math.random().toString(36).slice(2, 10);
      localStorage.setItem(VP_SESSION_KEY, id);
    }
    localStorage.setItem(VP_SESSION_TS, String(now));
    return id;
  } catch (e) { return "s-anonymous"; }
}

// Robots de crawl et d'aperçu de lien (WhatsApp, Facebook, Google…) : jamais comptés,
// sinon chaque partage WhatsApp gonflerait le nombre de visiteurs.
function _vpIsBot() {
  try {
    const ua = String(navigator.userAgent || "").toLowerCase();
    if (!ua) return true;
    return /bot|crawl|spider|slurp|whatsapp|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|embedly|pinterest|preview|headless|phantomjs|lighthouse|gtmetrix|pingdom|semrush|ahrefs|petalbot|yandex|applebot|duckduckbot/.test(ua);
  } catch (e) { return false; }
}

// Enregistre la page courante. Appelé une seule fois au chargement.
function trackPageView() {
  try {
    if (_vpIsBot()) return;

    // On ne compte pas la navigation des administrateurs (tests, modération…)
    try {
      const s = (typeof getSession === "function") ? getSession() : null;
      if (s && s.role === "admin") return;
    } catch (e) {}

    // Ni les pages d'administration elles-mêmes
    if (/\/admin(\.html)?(\?|#|\/|$)/.test(location.pathname)) return;

    if (typeof VP_SB === "undefined" || !VP_SB.client) return;

    // Chemin normalisé : on retire l'extension et les paramètres pour regrouper
    // proprement (/annonce.html?id=91 et /annonce.html?id=92 → /annonce.html)
    let path = location.pathname || "/";
    if (path.length > 1) path = path.replace(/\/+$/, "");
    if (!path) path = "/";

    // Provenance : domaine seul (pas l'URL complète, pour ne rien stocker de sensible)
    let ref = "";
    try {
      if (document.referrer) {
        const r = new URL(document.referrer);
        if (r.hostname && r.hostname !== location.hostname) ref = r.hostname;
      }
    } catch (e) {}

    const isMobile = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || "");

    // v30 — Application installée : une PWA s'ouvre sans barre d'adresse (standalone).
    //   C'est le seul signal dont dispose le site : ni Android ni iOS ne préviennent
    //   d'une installation ou d'une désinstallation.
    let enApp = false;
    try {
      enApp = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
           || navigator.standalone === true
           || (window.matchMedia && window.matchMedia("(display-mode: fullscreen)").matches)
           || (window.matchMedia && window.matchMedia("(display-mode: minimal-ui)").matches);
    } catch (e) {}

    VP_SB.client.rpc("track_page_view", {
      p_path:          path,
      p_visitor_hash:  _vpVisitorId(),
      p_session_id:    _vpSessionId(),
      p_referrer:      ref,
      p_is_mobile:     isMobile,
      p_is_standalone: enApp
    }).then(function (r) {
      // Silencieux : une stat ratée ne doit jamais gêner la navigation.
      if (r && r.error) console.warn("trackPageView", r.error.message || r.error);
    });
  } catch (e) { console.warn("trackPageView", e); }
}

async function bumpAdView(adId) {
  const key = String(adId);
  const set = _loadViewedSet();
  if (set.has(key)) return;                // déjà vue dans cette session → skip
  set.add(key); _saveViewedSet(set);
  // Incrément local optimiste pour un rendu immédiat
  const ad = _adsCache && _adsCache.find(a => String(a.id) === key);
  if (ad) ad.vues = (Number(ad.vues) || 0) + 1;
  // Persistance Supabase (fire-and-forget)
  // v29 — Supabase JS v2 : .rpc() ne retourne pas un Promise natif (pas de .catch direct).
  //   On passe par .then(r=>{...}) qui déclenche l'envoi et permet de détecter les erreurs.
  try {
    if (window.VP_SB && VP_SB.client) {
      VP_SB.client.rpc("increment_ad_view", { target_ad_id: Number(adId) })
        .then(r => { if (r && r.error) console.warn("increment_ad_view KO", r.error); });
    }
  } catch (e) { console.warn("bumpAdView", e); }
}
// Ajuste le compteur de favoris d'une annonce (+1 ajout, -1 retrait)
async function bumpAdFav(adId, delta) {
  const d = (delta > 0) ? 1 : -1;
  // Incrément local optimiste
  const ad = _adsCache && _adsCache.find(a => String(a.id) === String(adId));
  if (ad) ad.favoris = Math.max(0, (Number(ad.favoris) || 0) + d);
  try {
    if (window.VP_SB && VP_SB.client) {
      VP_SB.client.rpc("adjust_ad_favoris", { target_ad_id: Number(adId), delta: d })
        .then(r => { if (r && r.error) console.warn("adjust_ad_favoris KO", r.error); });
    }
  } catch (e) { console.warn("bumpAdFav", e); }
}
// Nombre de vues (source unique : colonne ads.vues en base)
function getAdVues(ad) {
  return Number(ad && ad.vues) || 0;
}
// Nombre de personnes ayant mis l'annonce en favori (source unique : ads.favoris)
function getAdFavoris(ad) {
  return Number(ad && ad.favoris) || 0;
}

// ---------- Persistance des annonces : Supabase + cache mémoire ----------
// v14 — migré sur Supabase. Le cache mémoire `_adsCache` permet de garder
// les signatures sync attendues partout dans le code (loadUserAds → tableau direct).
// Un appel `_refreshAdsCache()` au DOMContentLoaded charge la version DB.
let _adsCache = [];
let _adsCacheLoaded = false;

function _adFromDb(r) {
  // Mappe une ligne Supabase vers le format attendu par le code legacy
  if (!r) return r;
  return Object.assign({}, r, {
    // owner_email enrichi par le join (ou laissé tel quel si déjà présent)
    owner_email: (r.owner && r.owner.email) || r.owner_email || "",
    // options et photos sont déjà des tableaux (jsonb)
    options: Array.isArray(r.options) ? r.options : [],
    photos: Array.isArray(r.photos) ? r.photos : [],
    // v30 — Vignettes : même ordre que `photos`, vide pour les annonces antérieures
    photos_min: Array.isArray(r.photos_min) ? r.photos_min : [],
    // v15 : documents est un OBJET (clés controle_technique / piece_identite / carte_grise),
    // pas un tableau — on garde tel quel pour ne pas perdre les pieces jointes
    documents: (r.documents && typeof r.documents === "object" && !Array.isArray(r.documents))
      ? r.documents : null
  });
}

// v29 — PERFORMANCE : la colonne `documents` contient les fichiers (contrôle technique,
//   pièce d'identité, carte grise) encodés en base64 — plusieurs Mo par annonce. Elle n'est
//   lue QUE dans l'espace admin. La charger sur les pages publiques faisait télécharger des
//   dizaines de Mo à chaque visite → site très lent. On l'exclut donc partout sauf sur /admin.
const _ADS_PUBLIC_COLUMNS = "id,type,titre,prix,description,photos,img,photos_min,img_min,marque,modele,annee,km," +
  "km_moteur,carburant,boite,couleur,categorie,stage,etat,puissance_origine,puissance_actuelle," +
  "couple_origine,couple_actuel,nb_portes,nb_places,covering,turbo_type,turbo_marque,turbo_modele,pneus,chrono_100_200,statut_legal,pays_immat,cat,sous,poids,ville,departement," +
  "lat,lng,pro,pro_pack,vues,favoris,badges,options,status,reject_reason,vente_en_ligne," +
  "vente_en_ligne_pending,pieces_perf,owner_id,owner_email,created_at,updated_at," +
  "first_published_at,submitted_at,duration_months,duration_admin_override,expires_at,deleted_by_owner," +
  "deleted_by_owner_at,was_modified,modified_at,previous_status,modif_changes,is_renewal," +
  "sold_at,payment";

async function _refreshAdsCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client) return;
  try {
    // Sur l'espace admin uniquement, on récupère aussi les documents (lourds).
    const _isAdminPage = (typeof location !== "undefined") &&
                         /\/admin(\.html)?(\?|#|\/|$)/.test(location.pathname);
    const _cols = _isAdminPage ? "*" : _ADS_PUBLIC_COLUMNS;
    const { data, error } = await VP_SB.client
      .from("ads")
      .select(_cols)
      .order("created_at", { ascending: false });
    if (error) { console.warn("loadAds err", error); return; }
    _adsCache = (data || []).map(_adFromDb);
    _adsCacheLoaded = true;
    // Repaint toutes les vues qui consomment _adsCache
    if (typeof renderResults === "function")     { try { renderResults(); } catch(e) {} }     // annonces.html
    if (typeof refreshDashboard === "function")  { try { refreshDashboard(); } catch(e) {} }  // profil.html
    if (typeof refreshFavorites === "function")  { try { refreshFavorites(); } catch(e) {} }  // profil.html
    if (typeof showAccountBanner === "function") { try { showAccountBanner(); } catch(e) {} } // deposer.html (v19)
    if (typeof renderInspections === "function") { try { renderInspections(); } catch(e) {} } // admin.html
    if (typeof renderPublished === "function")   { try { renderPublished(); } catch(e) {} }   // admin.html
    if (typeof renderRejected === "function")    { try { renderRejected(); } catch(e) {} }    // admin.html
    if (typeof renderModQueue === "function")    { try { renderModQueue(); } catch(e) {} }    // admin.html
    if (typeof renderSold === "function")        { try { renderSold(); } catch(e) {} }        // admin.html
    if (typeof renderDeleted === "function")     { try { renderDeleted(); } catch(e) {} }     // admin.html (v29)
    if (typeof renderStats === "function")       { try { renderStats(); } catch(e) {} }       // admin.html
    if (typeof initPage === "function" && typeof PAGE_ACTIVE !== "undefined" && PAGE_ACTIVE === "accueil") {
      try { initPage(); } catch(e) {}
    }
  } catch (e) { console.warn("refreshAdsCache", e); }
}

function loadUserAds() {
  // v22/v29 — Sur les pages publiques + profil vendeur, on filtre les annonces "soft-supprimées"
  //   par leur propriétaire.
  //   v29 — Le bypass admin est désormais limité à la SEULE page /admin (détectée par URL).
  //   Auparavant il suffisait d'avoir une session de rôle "admin" : conséquence, un admin
  //   naviguant sur l'onglet Voitures, les pièces ou son profil voyait encore les annonces
  //   supprimées (elles semblaient "non supprimées"). Les annonces supprimées restent
  //   consultables là où c'est utile : la page d'administration.
  const isAdminPage = (typeof location !== "undefined") &&
                      /\/admin(\.html)?(\?|#|\/|$)/.test(location.pathname);
  if (isAdminPage) return _adsCache.slice();
  return _adsCache.filter(a => !a.deleted_by_owner);
}

/* v30 — Consultation d'une annonce supprimée, depuis l'administration.
   ---------------------------------------------------------------------
   Le lien « Voir » de l'onglet « Annonces supprimées » ouvre la page publique
   de l'annonce, laquelle filtre justement les annonces supprimées : le
   modérateur tombait donc sur « Annonce introuvable » précisément là où il
   avait besoin de regarder — litige, signalement, vérification avant purge.

   La fonction ci-dessous cherche dans le cache SANS ce filtre, et n'est
   utilisée qu'après vérification du rôle administrateur (voir estAdminConfirme).
   Aucune donnée supplémentaire n'est exposée : le cache ne contient que ce que
   les politiques de sécurité de la base autorisent déjà ce compte à lire. */
function trouverAnnonceMemeSupprimee(id) {
  return _adsCache.find(a => String(a.id) === String(id)) || null;
}

/* Rôle administrateur confirmé des DEUX côtés : session locale ET profil
   serveur. La même double condition que pour le lien « Administration » —
   un jeton Supabase encore valide sans session locale ne suffit pas. */
async function estAdminConfirme() {
  try {
    if (typeof getSession !== "function" || !getSession()) return false;
    if (!window.VP_SB) return false;
    const user = await VP_SB.getUser();
    if (!user) return false;
    const profil = await VP_SB.getMyProfile();
    return !!(profil && profil.role === "admin");
  } catch (e) { return false; }
}


// v17 — Géocodage Ville + département (via Nominatim) avant enregistrement annonce
// Renvoie { lat, lng } ou null. Avec timeout doux pour ne pas bloquer le dépôt.
async function geocodeCityForAd(ville, departement) {
  if (!ville) return null;
  try {
    // On nettoie le département (peut être "94" ou "94 Val-de-Marne · Le Perreux-sur-Marne")
    const brut = String(departement || "").trim();
    const pays = paysOfDept(brut);
    const etranger = pays !== "France";
    const deptCode = brut.match(/^([A-Z]{2}-[A-Z0-9]{2,3}|\d{1,3}|2A|2B)/i);
    /* Hors de France on ne transmet pas le code de subdivision : il ne veut
       rien dire pour Nominatim. Le nom de commune et le pays suffisent. */
    const q = ville + ((deptCode && !etranger) ? ", " + deptCode[1] : "") + ", " + pays;
    const url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes="
              + (ISO_PAYS[pays] || "fr") + "&q=" + encodeURIComponent(q);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(url, { signal: ctl.signal, headers: { "Accept-Language": "fr" } });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.length) return null;
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
  } catch (e) {
    console.warn("geocodeCityForAd", e);
    return null;
  }
}

/* v30 — Recherche de villes hors de France.
   -------------------------------------------------------------------------
   La France dispose d'une liste officielle et exhaustive (geo.api.gouv.fr),
   chargée en une fois : on la garde, elle est plus fiable et fonctionne même
   hors connexion.
   Pour les neuf autres pays, il n'existe pas d'équivalent commun. On interroge
   Photon (komoot), un service public bâti sur OpenStreetMap et prévu pour la
   saisie assistée — contrairement à Nominatim, dont les règles d'usage
   interdisent explicitement l'autocomplétion. Ni clé d'API, ni compte.

   Deux réglages qui changent tout à la pertinence :
   · le biais géographique (lat/lon de la subdivision choisie) fait remonter la
     ville la plus proche en premier — « Mila » donne Milan quand on cherche en
     Lombardie ;
   · le filtre sur le code pays écarte les homonymes des autres continents.

   Le service renvoie aussi les coordonnées : on les garde pour poser le
   marqueur exact sur la carte, ce qui évite un second appel au moment de
   l'enregistrement. */
const _villesCache = {};
async function rechercherVilles(q, pays, biais) {
  q = String(q || "").trim();
  if (q.length < 3) return [];
  const iso = (ISO_PAYS[pays] || "").toUpperCase();
  if (!iso) return [];
  const cle = iso + "|" + q.toLowerCase() + "|" + (biais ? biais.join(",") : "");
  if (_villesCache[cle]) return _villesCache[cle];
  try {
    let url = "https://photon.komoot.io/api/?limit=12&lang=fr"
            + "&osm_tag=place:city&osm_tag=place:town&osm_tag=place:village"
            + "&q=" + encodeURIComponent(q);
    if (biais && biais.length === 2) url += "&lat=" + biais[0] + "&lon=" + biais[1];
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    if (!res.ok) return [];
    const data = await res.json();
    const vus = new Set();
    const villes = (data.features || [])
      .filter(f => f.properties && f.properties.name && f.properties.countrycode === iso)
      .map(f => ({
        nom: f.properties.name,
        detail: [f.properties.county, f.properties.state].filter(Boolean).join(", "),
        lat: f.geometry && f.geometry.coordinates ? f.geometry.coordinates[1] : null,
        lng: f.geometry && f.geometry.coordinates ? f.geometry.coordinates[0] : null
      }))
      .filter(v => { const k = v.nom.toLowerCase(); if (vus.has(k)) return false; vus.add(k); return true; })
      .slice(0, 8);
    _villesCache[cle] = villes;
    return villes;
  } catch (e) {
    console.warn("rechercherVilles", e);
    return [];
  }
}

/* Coordonnées du centre d'une subdivision, pour orienter la recherche. */
function coordsDeSubdivision(code) {
  let c = String(code || "").trim().toUpperCase();
  if (/^\d$/.test(c)) c = "0" + c;
  return DEPT_COORDS[c] || null;
}

async function saveUserAd(ad) {
  // Ajout local immédiat (UX réactive)
  _adsCache.unshift(ad);
  // Push BLOQUANT vers Supabase pour que les erreurs remontent à l'appelant
  try {
    // v15 : si Supabase pas pret, on ECHOUE plutot que d'afficher un faux succes
    if (typeof VP_SB === "undefined" || !VP_SB.client) {
      // Retire l'entree optimiste du cache local
      const i0 = _adsCache.findIndex(a => a === ad);
      if (i0 >= 0) _adsCache.splice(i0, 1);
      alert("❌ Impossible d'enregistrer l'annonce : la connexion a la base de donnees n'est pas prete. Rechargez la page (Ctrl+Maj+R) et reessayez.");
      return null;
    }
    const user = await VP_SB.getUser();
    if (!user) {
      // Retire l'entree optimiste du cache local
      const i0 = _adsCache.findIndex(a => a === ad);
      if (i0 >= 0) _adsCache.splice(i0, 1);
      alert("⚠ Vous n'êtes pas connecté à Supabase.\n\nDéconnectez-vous puis reconnectez-vous via la page Connexion pour synchroniser votre compte.");
      return null;
    }
    const payload = Object.assign({}, ad);
    delete payload.owner;
    if (typeof payload.id === "number" || (typeof payload.id === "string" && !payload.id.startsWith("00"))) {
      delete payload.id;
    }
    // v15 : owner_id ET owner_email proviennent de l'auth Supabase
    // (et non de la session localStorage qui peut diverger après 2FA admin)
    payload.owner_id = user.id;
    payload.owner_email = (user.email || "").toLowerCase().trim();
    // v29 — Date de dépôt IMMUABLE. `created_at` est réécrit à chaque validation
    //   (il sert de point de départ à la durée de mise en ligne), il ne peut donc pas
    //   servir à mesurer le délai de modération. `submitted_at` n'est jamais modifié.
    if (!payload.submitted_at) payload.submitted_at = new Date().toISOString();
    // v17 — Géocoder la ville pour positionner correctement le marqueur sur la carte
    if ((payload.lat == null || payload.lng == null) && payload.ville) {
      const g = await geocodeCityForAd(payload.ville, payload.departement);
      if (g) { payload.lat = g.lat; payload.lng = g.lng; }
    }
    const { data, error } = await VP_SB.client.from("ads").insert(payload).select("*").maybeSingle();
    if (error) {
      console.error("insertAd err", error);
      alert("❌ Enregistrement de l'annonce impossible :\n" + (error.message || error.code || JSON.stringify(error)));
      // Retire l'entrée optimiste pour ne pas mentir à l'utilisateur
      const i = _adsCache.findIndex(a => a === ad);
      if (i >= 0) _adsCache.splice(i, 1);
      return null;
    }
    if (data) {
      const i = _adsCache.findIndex(a => a === ad);
      if (i >= 0) _adsCache[i] = _adFromDb(data);
      return _adFromDb(data);
    }
    return ad;
  } catch (e) {
    console.error("saveUserAd push", e);
    alert("❌ Erreur technique lors de l'enregistrement : " + (e.message || e));
    return null;
  }
}

// v22 — Suppression "côté vendeur" : l'annonce disparaît du compte/listing public,
//   mais reste dans la base avec son status d'origine pour rester visible côté admin
//   à l'emplacement où elle se trouvait (publiée, refusée, vendue...).
async function deleteUserAd(id) {
  // v29 — Bloquant + erreurs remontées : si on faisait fire-and-forget puis location.reload(),
  //   la requête PostgREST était parfois tuée avant d'atteindre Supabase → deleted_by_owner restait false.
  if (typeof VP_SB === "undefined" || !VP_SB.client) {
    throw new Error("Supabase non chargé — impossible de supprimer l'annonce.");
  }
  // UPDATE soft-delete (pas DELETE) — l'admin garde la trace de l'annonce
  // v29 — .select("id") pour compter les lignes réellement modifiées : un RLS qui
  //   refuse l'UPDATE ne renvoie PAS d'erreur, juste 0 ligne → l'annonce restait affichée.
  const { data, error } = await VP_SB.client.from("ads")
    .update({ deleted_by_owner: true, deleted_by_owner_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("soft-deleteAd err", error);
    throw new Error(error.message || "Suppression refusée par la base.");
  }
  if (!data || data.length === 0) {
    console.error("soft-deleteAd : 0 ligne modifiée (RLS ?) pour id=", id);
    throw new Error("La base a refusé la suppression (aucune ligne modifiée). "
      + "Cette annonce n'est probablement pas rattachée à votre compte (owner_id différent).");
  }
  // Marquage local APRÈS confirmation Supabase
  _adsCache = _adsCache.filter(a => String(a.id) !== String(id));
}

function updateUserAd(id, patch) {
  const ad = _adsCache.find(a => String(a.id) === String(id));
  if (!ad) return false;
  // Snapshot avant modif locale (pour rollback si Supabase refuse)
  const _snapshot = Object.assign({}, ad);
  Object.assign(ad, patch);
  (async () => {
    try {
      if (typeof VP_SB === "undefined" || !VP_SB.client) return;
      const payload = Object.assign({}, patch);
      delete payload.owner;
      delete payload.owner_email;
      const { error } = await VP_SB.client.from("ads").update(payload).eq("id", id);
      if (error) {
        console.error("updateAd err", error);
        // Rollback du cache local
        Object.keys(patch).forEach(k => { ad[k] = _snapshot[k]; });
        // Repaint des vues qui dépendent de l'annonce
        if (typeof refreshDashboard === "function") { try { refreshDashboard(); } catch(e) {} }
        alert("❌ Enregistrement impossible sur le serveur :\n" +
              (error.message || error.code || JSON.stringify(error)) +
              "\n\nLa modification n'a pas été conservée. Réessayez ou contactez le support.");
      }
    } catch (e) { console.warn("updateUserAd push", e); }
  })();
  return true;
}

// ---------- Annonces ----------
// La maquette ne contient aucune annonce de démonstration : seules les
// annonces réellement déposées par l'utilisateur (enregistrées dans le
// navigateur) sont affichées.
const MOCK_ADS = [];
loadUserAds().forEach(a => MOCK_ADS.unshift(a));

// ---------- Durée de mise en ligne puis expiration ----------
const AD_DURATION_MONTHS = 3; // valeur par défaut (particulier / annonces démo)

function getAdExpiry(ad) {
  if (!ad) return null;
  /* v30 — Date d'expiration imposée. Renseignée, elle l'emporte sur le calcul :
     elle permet d'aligner des annonces sur une échéance commune sans toucher à
     leur date de publication, qui sert aussi à l'affichage et au tri. */
  if (ad.expires_at) {
    const forcee = new Date(ad.expires_at);
    if (!isNaN(forcee.getTime())) return forcee;
  }
  if (!ad.created_at) return null;
  const d = new Date(ad.created_at);
  if (isNaN(d.getTime())) return null;
  // Chaque annonce porte sa propre durée (3 / 6 / 12 mois selon le pack au dépôt)
  const months = ad.duration_months || loadSiteSettings().particulier_duree;
  d.setMonth(d.getMonth() + months);
  return d;
}
function isAdExpired(ad) {
  const exp = getAdExpiry(ad);
  return exp ? (new Date() > exp) : false;
}
function adDaysLeft(ad) {
  const exp = getAdExpiry(ad);
  if (!exp) return null;
  return Math.ceil((exp - new Date()) / (1000 * 60 * 60 * 24));
}
function formatExpiry(ad) {
  const exp = getAdExpiry(ad);
  if (!exp) return "";
  const mois = ["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."];
  return exp.getDate() + " " + mois[exp.getMonth()] + " " + exp.getFullYear();
}
// Renouvelle gratuitement une annonce utilisateur (réinitialise la date de mise en ligne)
function renewUserAd(id) {
  const ads = loadUserAds();
  const ad = ads.find(a => String(a.id) === String(id));
  if (ad) {
    ad.created_at = new Date().toISOString();
    try { localStorage.setItem(USER_ADS_KEY, JSON.stringify(ads)); } catch(e){}
    return true;
  }
  return false;
}

// ---------- Statut de modération des annonces ----------
// "pending" = en attente de validation admin · "approved" = publiée · "rejected" = refusée
// Les annonces démo (MOCK_ADS sans champ status) sont considérées déjà approuvées.
function getAdStatus(ad) {
  return ad && ad.status ? ad.status : "approved";
}
// Une annonce est visible publiquement si approuvée ET non expirée
function isAdPublic(ad) {
  return getAdStatus(ad) === "approved" && !isAdExpired(ad);
}
// L'admin met à jour le statut d'une annonce utilisateur (Supabase + cache)
function setUserAdStatus(id, status, reason) {
  const ad = _adsCache.find(a => String(a.id) === String(id));
  if (!ad) return false;
  // Construit le patch à pousser en base
  const patch = { status: status };
  if (reason !== undefined) patch.reject_reason = reason;
  if (status === "approved") {
    if (!ad.first_published_at) patch.first_published_at = new Date().toISOString();
    // Pro : durée court depuis la 1re mise en ligne. Particulier : chaque revalidation repart.
    patch.created_at = ad.pro ? (ad.first_published_at || patch.first_published_at) : new Date().toISOString();
    patch.was_modified = false;
    patch.is_renewal = false;
    patch.modif_changes = [];
    // v17 — Si l'annonce avait une demande de vente en ligne en attente, l'approbation l'active
    if (ad.vente_en_ligne_pending) {
      patch.vente_en_ligne = true;
      patch.vente_en_ligne_pending = false;
    }
  } else if (status === "rejected") {
    // v17 — Refus d'une demande de vente en ligne : annule l'activation pour ne pas
    // afficher à tort « vente en ligne active » côté vendeur.
    if (ad.vente_en_ligne_pending) {
      patch.vente_en_ligne = false;
      patch.vente_en_ligne_pending = false;
    }
  }
  // updateUserAd met à jour cache ET push vers Supabase
  return updateUserAd(id, patch);
}

// ---------- Demandes d'inspection (rendez-vous à valider par l'administrateur) ----------
const INSPECTIONS_KEY = "voitureprepa_inspections";

// v15 : cache des inspections lues depuis Supabase. loadInspections() reste sync
// pour ne pas casser le code legacy ; _refreshInspectionsCache l'alimente en async.
let _inspCache = [];
let _inspCacheLoaded = false;
function _inspFromDb(r) {
  if (!r) return r;
  return Object.assign({}, r, {
    id: String(r.id),
    ad_id: r.ad_id,
    creneaux: Array.isArray(r.creneaux) ? r.creneaux : [],
    responses: Array.isArray(r.responses) ? r.responses : [],
    owner_email: r.owner_email || "",
    owner_name: r.owner_name || ""
  });
}
async function _refreshInspectionsCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client) return;
  try {
    const { data, error } = await VP_SB.client
      .from("inspections")
      .select("*, owner:profiles!inspections_owner_id_fkey(email,prenom,nom,raison_sociale)")
      .order("requested_at", { ascending: false });
    if (error) {
      // Fallback sans le join si la FK n'est pas reconnue
      const { data: data2, error: err2 } = await VP_SB.client
        .from("inspections").select("*").order("requested_at", { ascending: false });
      if (err2) { console.warn("loadInspections err", err2); return; }
      _inspCache = (data2 || []).map(_inspFromDb);
    } else {
      _inspCache = (data || []).map(r => {
        const enriched = _inspFromDb(r);
        if (r.owner) {
          enriched.owner_email = enriched.owner_email || r.owner.email || "";
          enriched.owner_name  = enriched.owner_name  || r.owner.raison_sociale || (r.owner.prenom + " " + (r.owner.nom||"")).trim();
        }
        return enriched;
      });
    }
    _inspCacheLoaded = true;
    // Repaint
    if (typeof renderInspections === "function")  { try { renderInspections(); } catch(e) {} }
    if (typeof renderInspectionsTab === "function") { try { renderInspectionsTab(); } catch(e) {} }
    if (typeof renderStats === "function")        { try { renderStats(); } catch(e) {} }
  } catch (e) { console.warn("refreshInspectionsCache", e); }
}


// Détail des 3 niveaux d'inspection (prix lus depuis les paramètres admin)
function computeInspectionNiveaux() {
  const s = loadSiteSettings();
  return {
    or:     { niveau:"Or",     formule:"Inspection Complète", prix:s.prix_inspection_or,     badge:"or",     immob:s.immob_inspection_or     || "1 journée" },
    argent: { niveau:"Argent", formule:"Inspection Premium",  prix:s.prix_inspection_argent, badge:"argent", immob:s.immob_inspection_argent || "1 demi-journée" },
    bronze: { niveau:"Bronze", formule:"Inspection Standard", prix:s.prix_inspection_bronze, badge:"bronze", immob:s.immob_inspection_bronze || "3 heures" }
  };
}
// Renvoie la durée d'immobilisation pour un niveau d'inspection (par clé "or/argent/bronze" ou par libellé "Or/Argent/Bronze")
function getInspectionImmob(niveauKeyOrLabel) {
  if (!niveauKeyOrLabel) return "";
  const k = String(niveauKeyOrLabel).toLowerCase();
  const key = (k === "gold" ? "or" : k === "silver" ? "argent" : k);
  const ni = INSPECTION_NIVEAUX[key];
  return ni ? (ni.immob || "") : "";
}
let INSPECTION_NIVEAUX = computeInspectionNiveaux();
// Politique d'engagement du rendez-vous d'inspection (affichée au vendeur et à l'admin)
const INSPECTION_POLICY =
  "En acceptant le créneau proposé, le vendeur s'engage à se présenter au rendez-vous à l'heure convenue. " +
  "Toute séance annulée moins de 48 h à l'avance ou non honorée est facturée à hauteur de 30 % du tarif initial.";

// Normalise une clé d'inspection (gold→or, silver→argent)
function normInspKey(k) {
  if (k === "gold")   return "or";
  if (k === "silver") return "argent";
  return k;
}

function loadInspections() {
  // v15 : cache Supabase prioritaire ; fallback localStorage si Supabase pas encore chargé
  if (_inspCacheLoaded || _inspCache.length) return _inspCache.slice();
  let list;
  try { list = JSON.parse(localStorage.getItem(INSPECTIONS_KEY) || "[]"); }
  catch(e) { return []; }
  let changed = false;
  list.forEach(r => {
    if (!Array.isArray(r.creneaux)) {
      r.creneaux = r.rdv_date
        ? [{ date:r.rdv_date, heure:r.rdv_heure || "", garage:r.rdv_garage || "", note:r.rdv_note || "" }]
        : [];
      if (r.status === "scheduled") r.status = "proposed";
      if (r.chosen === undefined) r.chosen = null;
      changed = true;
    }
  });
  if (changed) saveInspections(list);
  return list;
}
function saveInspections(list) {
  try { localStorage.setItem(INSPECTIONS_KEY, JSON.stringify(list)); } catch(e){}
}
// Crée une demande d'inspection « en attente » de validation de rendez-vous par l'admin
function addInspectionRequest(data) {
  const list = loadInspections();
  const localId = "insp-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
  const req = Object.assign({
    id: localId,
    status: "pending",   // pending → proposed → confirmed / declined ; ou refused
    requested_at: new Date().toISOString(),
    garage: "",          // garage partenaire choisi par le vendeur
    paid: false,         // paiement de l'inspection effectué par le vendeur
    creneaux: [],        // créneaux proposés par l'administrateur
    chosen: null         // index du créneau accepté par le vendeur
  }, data);
  list.unshift(req);
  saveInspections(list);
  // v21 — Persistance Supabase (fire-and-forget). Au retour on remplace l'id local par l'id Supabase.
  if (window.VP_SB && VP_SB.createInspection) {
    // owner_email / owner_name ne sont PAS des colonnes Supabase :
    // l'info est récupérée via le join sur profiles (owner_id). On les omet du payload.
    const payload = {
      status: req.status,
      requested_at: req.requested_at,
      niveau: req.niveau || null,
      formule: req.formule || null,
      prix: req.prix != null ? Number(req.prix) : null,
      vehicule: req.vehicule || null,
      ad_id: req.ad_id != null ? Number(req.ad_id) : null,
      garage: req.garage || null,
      paid: !!req.paid,
      source: req.source || null,
      creneaux: req.creneaux || [],
      chosen: req.chosen
    };
    VP_SB.createInspection(payload).then(row => {
      if (row && row.id) {
        // Remplace l'id local par l'id Supabase, sauve dans localStorage et refresh cache admin
        try {
          const cur = loadInspections();
          const idx = cur.findIndex(x => x.id === localId);
          if (idx >= 0) { cur[idx].id = row.id; saveInspections(cur); }
        } catch(e) {}
        if (typeof _refreshInspectionsCache === "function") _refreshInspectionsCache();
      }
    }).catch(err => console.warn("createInspection failed", err));
  }
  return req;
}
// Met à jour une demande d'inspection enregistrée (par id)
function updateInspection(id, patch) {
  const list = loadInspections();
  const r = list.find(x => x.id === id);
  if (!r) return false;
  Object.assign(r, patch);
  saveInspections(list);
  // v21 — Si l'id ressemble à un id Supabase (numérique ou UUID), persiste aussi en base.
  // Les ids locaux ("insp-...") sont ignorés (cas d'insertion Supabase en cours).
  const idStr = String(id);
  const isLocalId = idStr.indexOf("insp-") === 0;
  if (!isLocalId && window.VP_SB && VP_SB.updateInspection) {
    // Construit le patch en omettant les clés non persistées
    const sbPatch = {};
    // owner_email / owner_name ne sont pas persistés en base (join sur profiles)
    // v21 — Ajout des champs rapport (report, report_at, report_by) + badge_added + proposed_at + seller_response_at
    ["status","niveau","formule","prix","vehicule","ad_id",
     "garage","paid","source","creneaux","chosen","refus_motif","proposed_by",
     "report","report_at","report_by","badge_added",
     "proposed_at","seller_response_at"].forEach(k => {
       if (patch[k] !== undefined) sbPatch[k] = patch[k];
    });
    if (Object.keys(sbPatch).length) {
      VP_SB.updateInspection(id, sbPatch).then(() => {
        if (typeof _refreshInspectionsCache === "function") _refreshInspectionsCache();
      }).catch(err => console.warn("updateInspection failed", err));
    }
  }
  return true;
}
// Demandes d'inspection du compte connecté
function loadMyInspections() {
  const s = getSession();
  if (!s) return [];
  const email = (s.email || "").toLowerCase().trim();
  return loadInspections().filter(r => (r.owner_email || "").toLowerCase().trim() === email);
}

// ---------- Checkout sécurisé façon Stripe (simulation) ----------
// Maquette : aucun débit réel. Le formulaire reproduit fidèlement le
// comportement de Stripe (validation de carte, cartes de test, refus/acceptation).
// Une vraie intégration Stripe nécessiterait un serveur (clés secrètes, PaymentIntents).
let _payOnPaid = null, _payOnCancel = null, _payAmount = 0, _payBtnLabel = "Payer";
let _lastPaymentDecline = ""; // dernier motif de refus de carte — repris côté admin
function lastPaymentDecline() { return _lastPaymentDecline; }

// Cartes de test : un numéro listé ici => paiement REFUSÉ avec le motif indiqué.
// Tout autre numéro valide (ex. 4242 4242 4242 4242) => paiement ACCEPTÉ.
const STRIPE_TEST_CARDS = {
  "4000000000000002": "Votre carte a été refusée.",
  "4000000000009995": "Paiement refusé : fonds insuffisants.",
  "4000000000000069": "Paiement refusé : la carte a expiré.",
  "4000000000000127": "Paiement refusé : le code de sécurité (CVC) est incorrect.",
  "4000000000000119": "Le paiement n'a pas pu être traité. Veuillez réessayer."
};

function formatEuro(n) {
  return (Number(n) || 0).toLocaleString('fr-FR') + " €";
}

// Validation de numéro de carte par l'algorithme de Luhn
function luhnValid(num) {
  num = (num || "").replace(/\D/g, "");
  if (num.length < 12 || num.length > 19) return false;
  let sum = 0, dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = parseInt(num[i], 10);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return sum % 10 === 0;
}
function cardBrand(digits) {
  if (/^4/.test(digits)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  if (/^3[47]/.test(digits)) return "Amex";
  return "";
}
function updateCardBrand(digits) {
  const el = document.getElementById("sc-brand");
  if (!el) return;
  const b = cardBrand(digits);
  el.textContent = b || "💳";
  el.className = "stripe-brand" + (b ? " has-brand" : "");
}
function formatCardNumber(input) {
  const v = input.value.replace(/\D/g, "").slice(0, 19);
  input.value = v.replace(/(.{4})/g, "$1 ").trim();
  updateCardBrand(v);
}
function formatCardExpiry(input) {
  let v = input.value.replace(/\D/g, "").slice(0, 4);
  if (v.length >= 3) v = v.slice(0, 2) + " / " + v.slice(2);
  input.value = v;
}
function setStripeFormDisabled(disabled) {
  ["sc-email","sc-number","sc-exp","sc-cvc","sc-name"].forEach(id => {
    const e = document.getElementById(id);
    if (e) e.disabled = disabled;
  });
}

// Cartes de test pré-remplies — permet de payer en un clic dans la maquette.
// « ok » → paiement accepté ; les autres numéros déclenchent un refus.
const _TEST_CARD_FILL = {
  ok:      "4242424242424242",
  refused: "4000000000000002",
  funds:   "4000000000009995"
};
function fillTestCard(kind) {
  const num = _TEST_CARD_FILL[kind];
  if (!num) return;
  const numEl   = document.getElementById("sc-number");
  const expEl   = document.getElementById("sc-exp");
  const cvcEl   = document.getElementById("sc-cvc");
  const nameEl  = document.getElementById("sc-name");
  const emailEl = document.getElementById("sc-email");
  const s = getSession();
  if (numEl) { numEl.value = num; formatCardNumber(numEl); }
  if (expEl) { expEl.value = "1230"; formatCardExpiry(expEl); } // expire 12 / 30
  if (cvcEl) cvcEl.value = "123";
  if (nameEl && !nameEl.value.trim()) {
    nameEl.value = (s && ([s.prenom, s.nom].filter(Boolean).join(" ") || s.raison)) || "Client Démo";
  }
  if (emailEl && !emailEl.value.trim()) {
    emailEl.value = (s && s.email) || "client@demo.fr";
  }
  const err = document.getElementById("sc-error");
  if (err) err.style.display = "none";
}

function injectPaymentModal() {
  if (document.getElementById("payment-modal")) return;
  const html = `
  <div class="modal-backdrop" id="payment-modal" onclick="if(event.target===this)closePaymentModal()">
    <div class="stripe-sheet">
      <div class="stripe-head">
        <div class="stripe-head-row">
          <span class="stripe-lock">🔒</span>
          <span class="stripe-head-title">Paiement sécurisé</span>
          <button class="stripe-close" onclick="closePaymentModal()" aria-label="Fermer">✕</button>
        </div>
        <div id="pay-label" class="stripe-merchant"></div>
      </div>
      <div class="stripe-body">
        <div class="stripe-amount">
          <div class="lbl">Montant à payer</div>
          <div id="pay-amount" class="amt"></div>
        </div>
        <div id="pay-breakdown" class="stripe-breakdown" style="display:none;"></div>
        <div id="pay-protection" class="stripe-protect" style="display:none;"></div>

        <form id="stripe-form" onsubmit="event.preventDefault();processStripePayment();">
          <label class="stripe-label" for="sc-email">E-mail</label>
          <input type="email" id="sc-email" class="stripe-input" placeholder="vous@email.fr" autocomplete="email">

          <label class="stripe-label" for="sc-number">Informations de carte</label>
          <div class="stripe-card-group">
            <div class="stripe-card-num">
              <input type="text" id="sc-number" class="stripe-input" placeholder="1234 1234 1234 1234"
                     inputmode="numeric" autocomplete="cc-number" maxlength="23" oninput="formatCardNumber(this)">
              <span id="sc-brand" class="stripe-brand">💳</span>
            </div>
            <div class="stripe-card-row">
              <input type="text" id="sc-exp" class="stripe-input" placeholder="MM / AA"
                     inputmode="numeric" autocomplete="cc-exp" maxlength="7" oninput="formatCardExpiry(this)">
              <input type="text" id="sc-cvc" class="stripe-input" placeholder="CVC"
                     inputmode="numeric" autocomplete="cc-csc" maxlength="4"
                     oninput="this.value=this.value.replace(/\\D/g,'')">
            </div>
          </div>

          <label class="stripe-label" for="sc-name">Nom du titulaire</label>
          <input type="text" id="sc-name" class="stripe-input" placeholder="Nom et prénom" autocomplete="cc-name">

          <div id="sc-error" class="stripe-error" style="display:none;"></div>

          <button type="submit" id="sc-pay-btn" class="stripe-pay-btn">Payer</button>
        </form>

        <div class="stripe-footer">
          <span class="stripe-lock">🔒</span> Paiement chiffré — Propulsé par <span class="stripe-wordmark">stripe</span>
        </div>
      </div>
    </div>
  </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
}

// Ouvre le checkout. options = { breakdown:[{label,value,muted}], footnote:"..." }
function openPaymentModal(montant, label, onPaid, onCancel, options) {
  injectPaymentModal();
  _payOnPaid = onPaid || null;
  _payOnCancel = onCancel || null;
  _lastPaymentDecline = "";
  options = options || {};
  _payAmount = Number(montant) || 0;

  document.getElementById("pay-label").textContent = label || "";
  document.getElementById("pay-amount").textContent = formatEuro(_payAmount);

  // Récapitulatif détaillé (frais de plateforme, versement au vendeur…)
  const bd = document.getElementById("pay-breakdown");
  if (options.breakdown && options.breakdown.length) {
    bd.innerHTML = options.breakdown.map(l =>
      `<div class="stripe-bd-line ${l.muted ? 'muted' : ''}"><span>${l.label}</span><span>${l.value}</span></div>`
    ).join("") + (options.footnote ? `<div class="stripe-bd-note">${options.footnote}</div>` : "");
    bd.style.display = "block";
  } else {
    bd.innerHTML = ""; bd.style.display = "none";
  }

  // Encart « Protection des Achats » — rassurance affichée au moment de payer
  const pp = document.getElementById("pay-protection");
  if (pp) {
    if (options.protectionHtml) {
      pp.innerHTML = options.protectionHtml;
      pp.style.display = "block";
    } else {
      pp.innerHTML = ""; pp.style.display = "none";
    }
  }

  // Réinitialise le formulaire
  ["sc-number","sc-exp","sc-cvc","sc-name"].forEach(id => {
    const e = document.getElementById(id); if (e) e.value = "";
  });
  const emailEl = document.getElementById("sc-email");
  if (emailEl) { const s = getSession(); emailEl.value = (s && s.email) || ""; }
  updateCardBrand("");
  const err = document.getElementById("sc-error");
  if (err) err.style.display = "none";
  setStripeFormDisabled(false);
  _payBtnLabel = "Payer " + formatEuro(_payAmount);
  const btn = document.getElementById("sc-pay-btn");
  btn.className = "stripe-pay-btn";
  btn.disabled = false;
  btn.textContent = _payBtnLabel;

  document.getElementById("payment-modal").classList.add("open");
  document.body.style.overflow = "hidden";
}

// Traite le paiement : valide la carte puis accepte ou refuse (cartes de test)
function processStripePayment() {
  const errBox = document.getElementById("sc-error");
  const btn = document.getElementById("sc-pay-btn");
  const showErr = msg => { errBox.textContent = msg; errBox.style.display = "block"; };
  errBox.style.display = "none";

  const numEl = document.getElementById("sc-number");
  const expEl = document.getElementById("sc-exp");
  const cvcEl = document.getElementById("sc-cvc");
  const nameEl = document.getElementById("sc-name");
  const emailEl = document.getElementById("sc-email");
  const digits = (numEl.value || "").replace(/\D/g, "");

  // --- Validation du format de la carte ---
  if (emailEl && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((emailEl.value || "").trim())) {
    showErr("Veuillez saisir une adresse e-mail valide."); emailEl.focus(); return;
  }
  if (!luhnValid(digits)) {
    showErr("Le numéro de carte est invalide."); numEl.focus(); return;
  }
  const expDigits = (expEl.value || "").replace(/\D/g, "");
  if (expDigits.length !== 4) {
    showErr("La date d'expiration est incomplète."); expEl.focus(); return;
  }
  const mm = parseInt(expDigits.slice(0, 2), 10);
  const yy = 2000 + parseInt(expDigits.slice(2), 10);
  if (mm < 1 || mm > 12) {
    showErr("Le mois d'expiration est invalide."); expEl.focus(); return;
  }
  const expEnd = new Date(yy, mm, 0, 23, 59, 59); // dernier jour du mois
  if (expEnd < new Date()) {
    showErr("La carte a expiré."); expEl.focus(); return;
  }
  if (!/^\d{3,4}$/.test((cvcEl.value || "").trim())) {
    showErr("Le code de sécurité (CVC) est invalide."); cvcEl.focus(); return;
  }
  if (!(nameEl.value || "").trim()) {
    showErr("Veuillez indiquer le nom du titulaire de la carte."); nameEl.focus(); return;
  }

  // --- État « traitement en cours » ---
  setStripeFormDisabled(true);
  btn.disabled = true;
  btn.className = "stripe-pay-btn processing";
  btn.innerHTML = `<span class="stripe-spinner"></span> Traitement du paiement…`;

  setTimeout(function () {
    const declineMsg = STRIPE_TEST_CARDS[digits];
    if (declineMsg) {
      // PAIEMENT REFUSÉ → aucun achat
      _lastPaymentDecline = declineMsg;
      setStripeFormDisabled(false);
      btn.disabled = false;
      btn.className = "stripe-pay-btn";
      btn.textContent = _payBtnLabel;
      showErr("⚠ " + declineMsg + " Aucun montant n'a été débité — l'achat n'est pas effectué.");
      return;
    }
    // PAIEMENT ACCEPTÉ → on confirme puis on déclenche l'achat
    btn.className = "stripe-pay-btn ok";
    btn.innerHTML = "✓ Paiement accepté";
    setTimeout(function () {
      const m = document.getElementById("payment-modal");
      if (m) m.classList.remove("open");
      document.body.style.overflow = "";
      const cb = _payOnPaid;
      _payOnPaid = null; _payOnCancel = null;
      if (cb) cb();
    }, 750);
  }, 1700);
}

function closePaymentModal() {
  const m = document.getElementById("payment-modal");
  if (m) m.classList.remove("open");
  document.body.style.overflow = "";
  const cb = _payOnCancel;
  _payOnPaid = null; _payOnCancel = null;
  if (cb) cb();
}

// ============================================================
// PROGRAMME « PROTECTION DES ACHATS VOITUREPREPA »
// ------------------------------------------------------------
// Protection nommée et concrète : l'acheteur sait exactement ce que
// la commission lui achète. Réutilisé sur protection.html, dans la
// modale de contact et dans la modale de paiement.
// ============================================================

// Les garanties concrètes incluses dans la Protection des Achats
const PROTECTION_PROMISES = [
  { ico:"🔒", titre:"Argent bloqué jusqu'au bout",
    desc:"Votre paiement est conservé jusqu'à validation et n'est versé au vendeur qu'une fois le véhicule reçu ou récupéré et les papiers de vente signés." },
  { ico:"📄", titre:"Contrôle des documents",
    desc:"Vérification de la carte grise, du contrôle technique et de la carte d'identité du vendeur." },
  { ico:"🛡️", titre:"Vérification administrative HistoVec",
    desc:"Contrôle officiel du véhicule via HistoVec : gage, vol déclaré, historique des sinistres." }
];

// Liste HTML des garanties (page Protection + modales)
function protectionPromisesHtml() {
  return PROTECTION_PROMISES.map(p =>
    `<div class="protect-promise">
       <span class="protect-promise-ico">${p.ico}</span>
       <div><strong>${escHtml(p.titre)}</strong><span>${p.desc}</span></div>
     </div>`).join("");
}

// Bloc de contraste « sur la plateforme = protégé / en dehors = aucun rempart »
function protectionContrastHtml() {
  return `
  <div class="protect-contrast">
    <div class="protect-col protect-col--safe">
      <div class="protect-col-head">✅ Sur VoiturePrepa</div>
      <ul>
        <li>Paiement sécurisé, fonds conservés jusqu'à validation</li>
        <li>Contrôle des documents (carte grise, CT, identité)</li>
        <li>Vérification HistoVec : gage, vol, sinistres</li>
        <li>En cas de litige, vous êtes accompagné</li>
      </ul>
    </div>
    <div class="protect-col protect-col--danger">
      <div class="protect-col-head">⚠️ En dehors de la plateforme</div>
      <ul>
        <li>Aucun rempart contre les fraudes</li>
        <li>Virement perdu : aucun recours possible</li>
        <li>Aucune vérification du véhicule ni du vendeur</li>
        <li>Vous êtes seul face à l'arnaque</li>
      </ul>
    </div>
  </div>
  <p class="protect-stat">
    📈 Les fraudes au virement (faux RIB), typiques des arnaques entre particuliers sur
    Leboncoin ou Vinted, ont progressé de <strong>+196 % en 2025</strong>.
    <span>Source : Cybermalveillance.gouv.fr — rapport 2025.</span>
  </p>`;
}

// Encart « Protection incluse » affiché dans la modale de paiement
function protectionCheckoutHtml() {
  return `<div class="protect-checkout">
    <div class="protect-checkout-head">🛡️ Protection des Achats VoiturePrepa incluse</div>
    <ul>
      <li>🔒 Argent bloqué jusqu'à réception ou récupération du véhicule</li>
      <li>📄 Contrôle des documents : carte grise, contrôle technique, identité</li>
      <li>🛡️ Vérification HistoVec : gage, vol, sinistres</li>
    </ul>
  </div>`;
}

// ---------- Modale d'avertissement avant de contacter un vendeur ----------
let _protectOnContinue = null;
function injectProtectionModal() {
  if (document.getElementById("protection-modal")) return;
  const html = `
  <div class="modal-backdrop" id="protection-modal" onclick="if(event.target===this)closeProtectionNotice()">
    <div class="modal">
      <div class="modal-head">
        <h3>🛡️ Restez protégé : échangez via VoiturePrepa</h3>
        <button class="close" onclick="closeProtectionNotice()" aria-label="Fermer">✕</button>
      </div>
      <div class="modal-body">
        <p style="margin-bottom:6px;font-size:14px;">
          Gardez la conversation et le paiement <strong>sur la plateforme</strong>.
          Tout paiement réalisé en dehors (virement, espèces avant remise…)
          vous fait perdre <strong>l'intégralité de la Protection des Achats</strong>.
        </p>
        ${protectionContrastHtml()}
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="closeProtectionNotice()">Annuler</button>
        <button class="btn btn-primary" onclick="continueProtectionNotice()">Continuer vers la messagerie sécurisée</button>
      </div>
    </div>
  </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
}
function openProtectionNotice(onContinue) {
  /* v29 — Si la « Protection des Achats » est désactivée dans l'administration,
     ce rappel n'a plus lieu d'être : il promet un paiement sécurisé, un contrôle
     des documents et un accompagnement en cas de litige — autant de garanties
     qui ne sont pas rendues tant que le service est coupé. On passe donc
     directement à la suite. */
  if (typeof isFeatureEnabled === "function" && !isFeatureEnabled("protection_enabled")) {
    if (typeof onContinue === "function") { try { onContinue(); } catch (e) { console.error(e); } }
    return;
  }
  injectProtectionModal();
  _protectOnContinue = onContinue || null;
  document.getElementById("protection-modal").classList.add("open");
  document.body.style.overflow = "hidden";
}
function closeProtectionNotice() {
  const m = document.getElementById("protection-modal");
  if (m) m.classList.remove("open");
  document.body.style.overflow = "";
  _protectOnContinue = null;
}
function continueProtectionNotice() {
  const cb = _protectOnContinue;
  const m = document.getElementById("protection-modal");
  if (m) m.classList.remove("open");
  document.body.style.overflow = "";
  _protectOnContinue = null;
  if (cb) cb();
}

// ---------- Mini-carte de France interactive pour le choix du garage d'inspection ----------
let _garageMaps = {}; // id de conteneur -> carte Leaflet

// Initialise (ou rafraîchit) une carte des garages partenaires dans un conteneur donné.
// Cliquer un marqueur renseigne le sélecteur <select id=selectId>.
function initGarageMiniMap(containerId, selectId) {
  if (typeof L === "undefined") return null; // Leaflet non chargé : le sélecteur suffit
  if (!document.getElementById(containerId)) return null;
  if (_garageMaps[containerId]) {
    const mp = _garageMaps[containerId];
    setTimeout(() => mp.invalidateSize(), 100);
    return mp;
  }
  const map = L.map(containerId).setView([46.6, 2.5], 5);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, attribution: "© OpenStreetMap"
  }).addTo(map);
  const icon = L.divIcon({
    className: "garage-mini-marker",
    html: '<div style="background:var(--orange);border:2px solid #fff;width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);box-shadow:0 2px 5px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);color:#fff;font-size:12px;">🔧</span></div>',
    iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -26]
  });
  getGarages().forEach(g => {
    L.marker([g.lat, g.lng], { icon: icon }).addTo(map)
      .bindPopup(`<strong>${g.nom}</strong><br><span style="color:#666;">${g.dept} · ${g.ville}</span><br>`
        + `<a href="#" onclick="pickGarageFromMap('${selectId}',${g.id});return false;">✓ Choisir ce garage</a>`);
  });
  // Lorsque le vendeur change le sélecteur, on recentre la carte sur le garage choisi
  const sel = document.getElementById(selectId);
  if (sel) {
    sel.addEventListener("change", () => {
      const g = getGarages().find(x => (x.nom + " — " + x.ville) === sel.value);
      if (g) map.setView([g.lat, g.lng], 10);
    });
  }
  _garageMaps[containerId] = map;
  setTimeout(() => map.invalidateSize(), 100);
  return map;
}

// Sélectionne un garage depuis un marqueur de la carte
function pickGarageFromMap(selectId, garageId) {
  const g = getGarages().find(x => x.id === garageId);
  const sel = document.getElementById(selectId);
  if (g && sel) {
    sel.value = g.nom + " — " + g.ville;
    sel.dispatchEvent(new Event("change"));
  }
}

// ---------- Modèles d'emails automatiques (modifiables par l'administrateur) ----------
const EMAIL_TEMPLATES_KEY = "voitureprepa_email_templates";
const EMAIL_TEMPLATES_DEFAULT = [
  {
    id: "suggestion",
    titre: "Suggestion d'options",
    quand: "Envoyé 14 jours après le dépôt, si aucune option payante n'a été souscrite",
    objet: "Boostez votre annonce et vendez plus vite",
    corps: "Bonjour [Prénom],\n\n"
      + "Pour gagner en visibilité et capter un maximum d'acheteurs, plusieurs options sont disponibles :\n\n"
      + "⚡ Pack Urgence (5,99 €) — étiquette spéciale « Urgente » et filtre dédié dans les recherches, pendant 3 mois.\n"
      + "🚀 Pack Remontada — votre annonce remonte en tête de liste des résultats, avec l'étiquette « Premium ». "
      + "Formules : Quotidien 34,99 € / Hebdo court 9,99 € / Hebdo long 14,99 €.\n\n"
      + "Rendez-vous sur la page « Boost annonce » pour en profiter.\n\n"
      + "L'équipe VoiturePrepa.fr",
    cta_label: "Booster mon annonce",
    cta_url: "tarifs.html"
  },
  {
    id: "renouvellement",
    titre: "Rappel de renouvellement",
    quand: "Envoyé 2 semaines avant l'expiration de l'annonce — particuliers uniquement",
    objet: "Renouvelez gratuitement votre annonce",
    corps: "Bonjour [Prénom],\n\n"
      + "Votre annonce « [Titre de l'annonce] » arrive à expiration dans 14 jours.\n\n"
      + "Bonne nouvelle : le renouvellement est entièrement gratuit ! "
      + "Prolongez votre annonce de 3 mois supplémentaires en un seul clic.\n\n"
      + "⚠️ Les options payantes prises lors du dépôt doivent être reconduites séparément.\n\n"
      + "L'équipe VoiturePrepa.fr",
    cta_label: "Renouveler gratuitement",
    cta_url: "profil.html"
  }
];
function loadEmailTemplates() {
  try {
    const saved = JSON.parse(localStorage.getItem(EMAIL_TEMPLATES_KEY) || "null");
    if (Array.isArray(saved) && saved.length === EMAIL_TEMPLATES_DEFAULT.length) {
      // Les métadonnées (titre, quand) restent celles du défaut ; l'objet et le corps sont éditables
      return EMAIL_TEMPLATES_DEFAULT.map((def, i) => ({
        id: def.id, titre: def.titre, quand: def.quand,
        objet: (saved[i] && saved[i].objet) || def.objet,
        corps: (saved[i] && saved[i].corps != null) ? saved[i].corps : def.corps,
        cta_label: (saved[i] && saved[i].cta_label != null) ? saved[i].cta_label : def.cta_label,
        cta_url: (saved[i] && saved[i].cta_url) || def.cta_url
      }));
    }
  } catch (e) {}
  return EMAIL_TEMPLATES_DEFAULT.map(t => Object.assign({}, t));
}
function saveEmailTemplates(list) {
  try { localStorage.setItem(EMAIL_TEMPLATES_KEY, JSON.stringify(list)); } catch (e) {}
}

// ---------- Signalements d'annonces (à vérifier par l'administrateur) ----------
const REPORTS_KEY = "voitureprepa_reports";
function loadReports() {
  try { return JSON.parse(localStorage.getItem(REPORTS_KEY) || "[]"); }
  catch(e) { return []; }
}
function saveReports(list) {
  try { localStorage.setItem(REPORTS_KEY, JSON.stringify(list)); } catch(e){}
}
// Enregistre un signalement d'annonce
function addReport(data) {
  const list = loadReports();
  const rep = Object.assign({
    id: "rep-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    status: "pending",   // pending → dismissed (classé) / handled (annonce retirée)
    reported_at: new Date().toISOString()
  }, data);
  list.unshift(rep);
  saveReports(list);
  return rep;
}
// Met à jour un signalement
function updateReport(id, patch) {
  const list = loadReports();
  const r = list.find(x => x.id === id);
  if (!r) return false;
  Object.assign(r, patch);
  saveReports(list);
  return true;
}

/* ---------- Messages de contact (formulaire « Nous contacter ») ----------
   v29 — CORRECTION MAJEURE : les messages n'étaient enregistrés QUE dans le
   localStorage du visiteur. L'administrateur, qui lit son propre localStorage,
   ne voyait donc jamais les messages de ses visiteurs — uniquement ceux qu'il
   avait envoyés lui-même depuis son navigateur. La fonction VP_SB.sendContact
   existait mais n'était jamais appelée.
   Désormais : écriture réelle en base Supabase, et lecture depuis la base
   côté administration. Le localStorage ne sert plus que de cache d'affichage. */
const CONTACT_KEY = "voitureprepa_contact_messages";
let _contactCache = [];
let _contactCacheLoaded = false;

function loadContactMessages() {
  if (_contactCacheLoaded) return _contactCache.slice();
  try { return JSON.parse(localStorage.getItem(CONTACT_KEY) || "[]"); }
  catch (e) { return []; }
}
function saveContactMessages(list) {
  try { localStorage.setItem(CONTACT_KEY, JSON.stringify(list)); } catch(e){}
}

// Rafraîchit la liste depuis Supabase (page d'administration uniquement :
// le RLS réserve la lecture aux comptes administrateurs).
async function _refreshContactCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client || !VP_SB.listContactMessages) return;
  try {
    const rows = await VP_SB.listContactMessages();
    _contactCache = (rows || []).map(r => Object.assign({}, r, {
      id: r.id,
      status: r.status || "nouveau",
      fil: r.fil || []
    }));
    _contactCacheLoaded = true;
    saveContactMessages(_contactCache);
    if (typeof renderContactMessages === "function") {
      try { renderContactMessages(); } catch (e) {}
    }
  } catch (e) {
    // Un visiteur non-admin reçoit un refus du RLS : c'est normal, on se tait.
    if (!/permission|denied|row-level/i.test(String(e && e.message))) {
      console.warn("_refreshContactCache", e);
    }
  }
}

// Enregistre un message envoyé via le formulaire de contact
async function addContactMessage(data) {
  const payload = {
    nom: data.nom, email: data.email,
    sujet: data.sujet, message: data.message
  };

  let saved = null;
  if (typeof VP_SB !== "undefined" && VP_SB.client && VP_SB.sendContact) {
    try {
      saved = await VP_SB.sendContact(payload);
    } catch (e) {
      console.error("sendContact", e);
      const det = (e && (e.message || e.hint || e.details)) || String(e);
      // Message explicite si la migration SQL n'a pas encore été appliquée
      if (/column|schema cache|does not exist|contact_replies/i.test(det)) {
        throw new Error("La base n'est pas encore à jour (migration SQL manquante). Détail : " + det);
      }
      throw new Error("Envoi impossible : " + det);
    }
  } else {
    throw new Error("Service indisponible — veuillez réessayer dans un instant.");
  }

  // Notification email à l'administrateur (Brevo via /api/notify-new-message)
  try {
    vpSendMail("/api/notify-new-message", {
        recipient_email: "ralet.thomas@hotmail.fr",
        recipient_name: "Admin VoiturePrepa",
        sender_name: (data.nom || "Visiteur") + " (" + (data.email || "—") + ")",
        ad_title: "Contact : " + (data.sujet || "Sans sujet"),
        ad_id: null,
        thread_id: "contact-" + Date.now(),
        message_preview: (data.message || "").substring(0, 500)
    });
  } catch (e) { console.warn("notify-contact try", e); }

  return saved;
}

// Met à jour un message de contact dans le cache local (l'écriture en base
// se fait via VP_SB.addContactReply depuis la page d'administration).
function updateContactMessage(id, patch) {
  const m = _contactCache.find(x => String(x.id) === String(id));
  if (!m) return false;
  Object.assign(m, patch);
  saveContactMessages(_contactCache);
  return true;
}

// ---------- Avis acheteurs sur les vendeurs (après transaction finalisée) ----------
const REVIEWS_KEY = "voitureprepa_reviews";
// v23 — Cache des avis Supabase (table `reviews`) + localStorage en fallback
let _reviewsCache = [];
let _reviewsCacheLoaded = false;

// Normalise une ligne Supabase reviews → format attendu par le code legacy
function _reviewFromDb(r) {
  if (!r) return r;
  const reviewee = r.reviewee || {};
  const reviewer = r.reviewer || {};
  const reviewerName = reviewer.raison_sociale ||
    [(reviewer.prenom || "").trim(), (reviewer.nom || "").trim()].filter(Boolean).join(" ") ||
    reviewer.email || "Acheteur";
  return {
    id: r.id,
    created_at: r.created_at,
    seller_email: reviewee.email || "",
    seller_id: r.reviewee_id || null,
    buyer_email: reviewer.email || "",
    buyer_name: reviewerName,
    buyer_id: r.reviewer_id || null,
    transaction_id: r.transaction_id,
    note: r.rating,
    commentaire: r.comment || "",
    // Champs legacy conservés vides — l'UI fait des fallbacks sur le titre via la transaction
    ad_id: null,
    ad_titre: ""
  };
}

async function _refreshReviewsCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client) return;
  try {
    // Tentative avec join (récupère email/nom des deux participants)
    const { data, error } = await VP_SB.client.from("reviews")
      .select("*, reviewee:profiles!reviews_reviewee_id_fkey(email,prenom,nom,raison_sociale), reviewer:profiles!reviews_reviewer_id_fkey(email,prenom,nom,raison_sociale)")
      .order("created_at", { ascending: false });
    if (error) {
      // Fallback sans le join si la FK n'est pas reconnue
      const { data: data2, error: err2 } = await VP_SB.client.from("reviews").select("*").order("created_at", { ascending: false });
      if (err2) { console.warn("loadReviews err", err2); return; }
      _reviewsCache = (data2 || []).map(_reviewFromDb);
    } else {
      _reviewsCache = (data || []).map(_reviewFromDb);
    }
    _reviewsCacheLoaded = true;
    if (typeof renderReviewsTab === "function")    { try { renderReviewsTab(); } catch(e) {} }
    if (typeof renderAdminReviews === "function")  { try { renderAdminReviews(); } catch(e) {} }
    if (typeof renderSellerCard === "function" && typeof window !== "undefined" && window._currentAdId) {
      // Repaint la carte vendeur sur annonce.html après chargement des avis
      try {
        const ad = (typeof loadUserAds === "function" ? loadUserAds() : []).find(a => String(a.id) === String(window._currentAdId));
        if (ad) renderSellerCard(ad);
      } catch(e) {}
    }
  } catch (e) { console.warn("refreshReviewsCache", e); }
}

function loadReviews() {
  // v23 — Cache Supabase prioritaire ; fallback localStorage si Supabase pas encore chargé
  if (_reviewsCacheLoaded || _reviewsCache.length) return _reviewsCache.slice();
  try { return JSON.parse(localStorage.getItem(REVIEWS_KEY) || "[]"); }
  catch(e) { return []; }
}
function saveReviews(list) {
  // localStorage en fallback pour les avis legacy. Supabase reste la source de vérité.
  try { localStorage.setItem(REVIEWS_KEY, JSON.stringify(list)); } catch(e){}
}
// Enregistre un avis acheteur sur un vendeur (local + push Supabase fire-and-forget)
function addReview(data) {
  const localId = "avis-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
  const rev = Object.assign({
    id: localId,
    created_at: new Date().toISOString()
  }, data);
  // 1) Sauvegarde locale immédiate pour l'UX
  const list = loadReviews().slice();
  list.unshift(rev);
  saveReviews(list);
  _reviewsCache.unshift(rev);
  // 2) Push Supabase si on a un transaction_id numérique et un seller_id
  if (window.VP_SB && VP_SB.createReview && data.transaction_id != null) {
    const txId = parseInt(data.transaction_id, 10);
    const txn = (typeof loadTransactions === "function" ? loadTransactions() : [])
                  .find(x => String(x.id) === String(data.transaction_id));
    const reviewee_id = (txn && txn.seller_id) || data.seller_id || null;
    if (reviewee_id && !isNaN(txId) && String(txId) === String(data.transaction_id)) {
      VP_SB.createReview({
        reviewee_id: reviewee_id,
        rating: Number(data.note) || 0,
        comment: String(data.commentaire || data.comment || ""),
        transaction_id: txId
      }).then(row => {
        if (row && row.id) {
          // Remplace l'id local par l'id Supabase dans le cache + localStorage
          try {
            const cur = JSON.parse(localStorage.getItem(REVIEWS_KEY) || "[]");
            const idx = cur.findIndex(x => x.id === localId);
            if (idx >= 0) { cur[idx].id = row.id; localStorage.setItem(REVIEWS_KEY, JSON.stringify(cur)); }
          } catch(e) {}
          const idxC = _reviewsCache.findIndex(x => x.id === localId);
          if (idxC >= 0) _reviewsCache[idxC].id = row.id;
        }
        if (typeof _refreshReviewsCache === "function") _refreshReviewsCache();
      }).catch(err => console.warn("createReview Supabase KO", err));
    }
  }
  return rev;
}
// Avis reçus par un vendeur (identifié par son email)
function reviewsForSeller(email) {
  email = (email || "").toLowerCase().trim();
  if (!email) return [];
  return loadReviews().filter(r => (r.seller_email || "").toLowerCase().trim() === email);
}
// Note moyenne d'un vendeur : { avg, count } ou null si aucun avis
function sellerRating(email) {
  const revs = reviewsForSeller(email);
  if (!revs.length) return null;
  const sum = revs.reduce((s, r) => s + (Number(r.note) || 0), 0);
  return { avg: Math.round((sum / revs.length) * 10) / 10, count: revs.length };
}
// Représentation en étoiles d'une note sur 5 (ex : 4 → ★★★★☆)
function starsHtml(note) {
  const n = Math.max(0, Math.min(5, Math.round(Number(note) || 0)));
  return "★★★★★".slice(0, n) + "☆☆☆☆☆".slice(0, 5 - n);
}

// ---------- Transactions d'achat (vente en ligne sécurisée) ----------
const TXN_KEY = "voitureprepa_transactions";
// v18 — Cache transactions Supabase + fallback localStorage pour les anciennes legacy
let _txnsCache = [];
let _txnsCacheLoaded = false;

function _txnFromDb(r) {
  if (!r) return r;
  const buyer = r.buyer || {};
  const seller = r.seller || {};
  const ad = r.ad || {};
  const adType = ad.type || "voiture";
  const adPrix = ad.prix || r.amount || 0;
  return {
    id: r.id,
    ad_id: r.ad_id,
    ad_titre: ad.titre || "",
    ad_img: (Array.isArray(ad.photos) && ad.photos[0]) || "",
    prix: adPrix,
    type: adType,
    buyer_email: buyer.email || "",
    buyer_name: buyer.prenom || buyer.raison_sociale || "Acheteur",
    buyer_phone: buyer.telephone || "",
    seller_email: seller.email || "",
    seller_name: seller.prenom || seller.raison_sociale || "Vendeur",
    seller_phone: seller.telephone || "",
    status: r.status || "pending",
    created_at: r.created_at,
    paid_at: r.paid_at,
    released_at: r.released_at,
    commission: r.commission || 0,
    commission_rate: (typeof commissionRate === "function") ? commissionRate(adType) : 3,
    protection_fee: r.buyer_fee || 0,
    protection_rate: (typeof BUYER_PROTECTION_RATE !== "undefined") ? BUYER_PROTECTION_RATE : 2,
    stripe_session_id: r.stripe_session_id,
    _source: "supabase"
  };
}

async function _refreshTxnsCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.listMyTransactionsWithJoin) return;
  try {
    const list = await VP_SB.listMyTransactionsWithJoin();
    _txnsCache = (list || []).map(_txnFromDb);
    _txnsCacheLoaded = true;
    if (typeof renderTransactionsTab === "function") { try { renderTransactionsTab(); } catch(e) {} }
    if (typeof renderAdminTransactions === "function") { try { renderAdminTransactions(); } catch(e) {} }
    if (typeof renderAdminCommissions === "function") { try { renderAdminCommissions(); } catch(e) {} }
  } catch (e) {
    console.warn("[_refreshTxnsCache]", e);
  }
}

function loadTransactions() {
  const dbList = _txnsCache.slice();
  let localList = [];
  try { localList = JSON.parse(localStorage.getItem(TXN_KEY) || "[]"); }
  catch(e) {}
  return [...dbList, ...localList].sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime();
    const tb = new Date(b.created_at || 0).getTime();
    return tb - ta;
  });
}
function saveTransactions(list) {
  try {
    const legacyOnly = (list || []).filter(t => t._source !== "supabase");
    localStorage.setItem(TXN_KEY, JSON.stringify(legacyOnly));
  } catch(e){}
}
// Commission prélevée par la plateforme sur chaque vente (en %)
const COMMISSION_RATES = { voiture: 3, piece: 10 };
// Taux applicable selon le type d'annonce (voiture = 3 %, pièce = 10 %)
function commissionRate(type) {
  return type === "voiture" ? COMMISSION_RATES.voiture : COMMISSION_RATES.piece;
}
// Montant de commission (€, arrondi) pour un prix et un type donnés
function commissionAmount(prix, type) {
  return Math.round((Number(prix) || 0) * commissionRate(type) / 100);
}

// Frais de protection acheteur — programme « Protection des Achats VoiturePrepa ».
// Payés par l'ACHETEUR, en plus du prix, clairement étiquetés « protection acheteur ».
const BUYER_PROTECTION_RATE = 2; // %
function buyerProtectionFee(prix) {
  return Math.round((Number(prix) || 0) * BUYER_PROTECTION_RATE / 100);
}
// Téléphone enregistré d'un compte — dévoilé uniquement une fois la transaction engagée
function userPhone(email) {
  const acc = findAccount(email);
  return (acc && acc.telephone) || "";
}

// Crée une transaction d'achat
//  Voiture : paid (fonds bloqués) → received (fonds débloqués par l'acheteur)
//  Pièce   : paid → shipped → received
function addTransaction(data) {
  const list = loadTransactions();
  const prix = Number(data.prix) || 0;
  const t = Object.assign({
    id: "txn-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    status: "paid",
    created_at: new Date().toISOString(),
    commission_rate: commissionRate(data.type),       // part vendeur (3 % / 10 %)
    commission: commissionAmount(prix, data.type),
    protection_rate: BUYER_PROTECTION_RATE,           // part acheteur (2 %)
    protection_fee: buyerProtectionFee(prix)
  }, data);
  list.unshift(t);
  saveTransactions(list);

  // v26 — C1 : push fire-and-forget vers Supabase (pattern reviews/messages).
  // Le webhook Stripe gère déjà la majorité des transactions (achats Stripe Test Mode).
  // Ce push couvre les cas hors webhook : flux internes, paiements simulés, packs gratuits.
  (async () => {
    if (typeof window === "undefined" || !window.VP_SB || typeof window.VP_SB.createTransaction !== "function") return;
    try {
      const adIdNum = parseInt(data.ad_id, 10);
      if (isNaN(adIdNum)) return;
      const payload = {
        ad_id: adIdNum,
        seller_id: data.seller_id || null,
        amount: prix,
        buyer_fee: t.protection_fee || 0,
        seller_fee: t.commission || 0,
        commission: t.commission || 0,
        status: t.status || "paid",
        paid_at: t.paid_at || t.created_at
      };
      const inserted = await window.VP_SB.createTransaction(payload);
      if (inserted && inserted.id) t.supabase_id = inserted.id;
    } catch (e) {
      console.warn("[addTransaction] push Supabase a échoué (fire-and-forget):", e && (e.message || e));
    }
  })();

  return t;
}
async function updateTransaction(id, patch) {
  // v18 — Tente d'abord un UPDATE Supabase (transactions modernes, id numerique).
  // Expose l'erreur dans window._lastTxnError pour que les appelants puissent l'afficher.
  window._lastTxnError = null;
  if (typeof window !== "undefined" && window.VP_SB && window.VP_SB.client) {
    const numId = parseInt(id, 10);
    if (!isNaN(numId) && String(numId) === String(id)) {
      try {
        // .select() renvoie les lignes affectees, ce qui permet de detecter
        // les RLS qui bloquent silencieusement (data vide alors qu'il existe une ligne).
        const { data, error } = await window.VP_SB.client
          .from("transactions").update(patch).eq("id", numId).select();
        if (error) {
          console.error("[updateTransaction] supabase error:", error);
          window._lastTxnError = "Supabase: " + (error.message || error.details || JSON.stringify(error));
          return false;
        }
        if (!data || data.length === 0) {
          console.warn("[updateTransaction] no row updated (RLS or id introuvable)", numId);
          window._lastTxnError = "Aucune ligne mise a jour (RLS bloque ou id introuvable)";
          return false;
        }
        const cached = _txnsCache.find(t => String(t.id) === String(numId));
        if (cached) Object.assign(cached, patch);
        return true;
      } catch (e) {
        console.error("[updateTransaction] exception:", e);
        window._lastTxnError = "Exception: " + (e.message || String(e));
        return false;
      }
    }
  }
  // Fallback localStorage (transactions legacy avec id "txn-XXX")
  let localList = [];
  try { localList = JSON.parse(localStorage.getItem(TXN_KEY) || "[]"); } catch(e) {}
  const t = localList.find(x => String(x.id) === String(id));
  if (!t) {
    window._lastTxnError = "Transaction introuvable (ni Supabase ni legacy)";
    return false;
  }
  Object.assign(t, patch);
  try { localStorage.setItem(TXN_KEY, JSON.stringify(localList)); } catch(e) {}
  return true;
}
// Transactions où le compte est acheteur
function myPurchases(email) {
  email = (email || "").toLowerCase().trim();
  if (!email) return [];
  return loadTransactions().filter(t => (t.buyer_email || "").toLowerCase().trim() === email);
}
// Transactions où le compte est vendeur
function mySales(email) {
  email = (email || "").toLowerCase().trim();
  if (!email) return [];
  return loadTransactions().filter(t => (t.seller_email || "").toLowerCase().trim() === email);
}

// ---------- Journal comptable : packs, abonnements et inspections payés ----------
// Sert au suivi comptable de l'administrateur (toutes les recettes de la plateforme).
// v19 — Source principale : table Supabase `revenues` (alimentee par le webhook Stripe).
//       Fallback localStorage pour la maquette / les recettes legacy non migrees.
const REVENUE_KEY = "voitureprepa_revenue";
let _revenuesCache = null;
async function _refreshRevenuesCache() {
  try {
    if (typeof VP_SB === "undefined" || !VP_SB.listRevenues) return;
    const list = await VP_SB.listRevenues();
    if (Array.isArray(list)) {
      _revenuesCache = list;
      // Re-render les onglets admin qui dependent des recettes
      if (typeof renderAccounting === "function") { try { renderAccounting(); } catch(e){} }
      if (typeof renderStatsTab === "function") { try { renderStatsTab(); } catch(e){} }
    }
  } catch (e) { console.warn("[revenues] refresh KO", e); }
}
function loadRevenue() {
  // Cache Supabase prioritaire si charge ; sinon fallback localStorage (legacy)
  if (Array.isArray(_revenuesCache)) {
    // Merge avec localStorage pour ne rien perdre des anciennes recettes maquette
    let local = [];
    try { local = JSON.parse(localStorage.getItem(REVENUE_KEY) || "[]"); } catch(e){}
    // Dedupe sur stripe_session_id ou id ; on garde les entrees Supabase en priorite
    const seen = new Set();
    const out = [];
    _revenuesCache.forEach(r => {
      const k = r.stripe_session_id || ("sb:" + r.id);
      seen.add(k);
      out.push(r);
    });
    local.forEach(r => {
      const k = r.stripe_session_id || ("ls:" + r.id);
      if (!seen.has(k)) out.push(r);
    });
    return out;
  }
  try { return JSON.parse(localStorage.getItem(REVENUE_KEY) || "[]"); }
  catch(e) { return []; }
}
function saveRevenue(list) {
  try { localStorage.setItem(REVENUE_KEY, JSON.stringify(list)); } catch(e){}
}
// Enregistre une recette. category : "abonnement" | "pack" | "inspection"
function addRevenue(data) {
  if (!data || (Number(data.amount) || 0) <= 0) return null;
  const list = loadRevenue();
  const entry = Object.assign({
    id: "rev-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    date: new Date().toISOString()
  }, data);
  list.unshift(entry);
  saveRevenue(list);

  // v26 — C1 : push fire-and-forget vers Supabase (pattern reviews/messages).
  // Le webhook Stripe insère déjà ses propres recettes. Ce push couvre les flux
  // internes (refunds, packs gratuits, ajustements admin).
  (async () => {
    if (typeof window === "undefined" || !window.VP_SB || typeof window.VP_SB.addRevenue !== "function") return;
    try {
      const adIdNum = parseInt(data.ad_id, 10);
      const txnIdNum = parseInt(data.transaction_id, 10);
      const payload = {
        category: data.category || "boost",
        label: data.label || "Recette",
        amount: Number(data.amount) || 0,
        payer: data.payer || "",
        paid_at: entry.date,
        created_at: entry.date
      };
      if (!isNaN(adIdNum)) payload.ad_id = adIdNum;
      if (!isNaN(txnIdNum)) payload.transaction_id = txnIdNum;
      if (data.stripe_session_id) payload.stripe_session_id = data.stripe_session_id;
      await window.VP_SB.addRevenue(payload);
    } catch (e) {
      console.warn("[addRevenue] push Supabase a échoué (fire-and-forget):", e && (e.message || e));
    }
  })();

  return entry;
}

// ---------- Messagerie : conversations acheteur ↔ vendeur ----------
// v23 — Migration localStorage → Supabase (tables conversations + messages).
// Stratégie hybride : création locale immédiate (UX), push Supabase fire-and-forget.
// Un thread Supabase est lié par `supabase_conv_id` (bigint). Les threads "contact-*"
// (réponses admin aux messages de contact) restent purement locaux.
const THREADS_KEY = "voitureprepa_threads";
const _emailEq = (a, b) => (a || "").toLowerCase().trim() === (b || "").toLowerCase().trim();

let _threadsCache = [];        // version dérivée de Supabase (conversations + messages)
let _threadsCacheLoaded = false;

// Charge depuis Supabase les conversations + messages où l'utilisateur participe.
// Reconstruit le format legacy (thread avec buyer/seller emails + tableau messages).
async function _refreshThreadsCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client) return;
  const user = (await VP_SB.getUser().catch(() => null));
  if (!user) { _threadsCache = []; return; }
  try {
    const myId = user.id;
    const { data: convs, error } = await VP_SB.client.from("conversations")
      .select(`*,
        a:profiles!conversations_participant_a_fkey(id,email,prenom,nom,raison_sociale),
        b:profiles!conversations_participant_b_fkey(id,email,prenom,nom,raison_sociale),
        ad:ads!conversations_ad_id_fkey(id,titre,img,owner_id)`)
      .or("participant_a.eq." + myId + ",participant_b.eq." + myId)
      .order("last_message_at", { ascending: false });
    if (error) { console.warn("loadThreads err", error); return; }
    /* v29 — Applique le masquage par participant. Le filtre existait dans
       VP_SB.listMyConversations, mais la messagerie interroge la table
       directement ici : les conversations masquées revenaient donc à chaque
       rechargement, avec tout leur historique. */
    const convList = (convs || []).filter(cv => {
      if (cv.participant_a === myId) return !cv.hidden_for_a;
      if (cv.participant_b === myId) return !cv.hidden_for_b;
      return true;
    });
    const msgsArrays = await Promise.all(convList.map(c =>
      VP_SB.client.from("messages").select("*").eq("conversation_id", c.id).order("created_at").then(r => r.data || [])
    ));
    _threadsCache = convList.map((c, i) => _threadFromDb(c, msgsArrays[i], myId));
    _threadsCacheLoaded = true;
    // v29 — Remonte vers le serveur les conversations restées purement locales
    try { await _migrerFilsLocaux(); } catch (e) { console.warn("migration fils locaux", e); }
    if (typeof renderMessagesTab === "function")     { try { renderMessagesTab(); } catch(e) {} }
    if (typeof renderAdminMessages === "function")   { try { renderAdminMessages(); } catch(e) {} }
    if (typeof refreshHeaderMsgBadge === "function") { try { refreshHeaderMsgBadge(); } catch(e) {} }
  } catch (e) { console.warn("refreshThreadsCache", e); }
}

/* =====================================================================
   v29 — Remontée des conversations restées locales
   ---------------------------------------------------------------------
   Avant les correctifs, une conversation pouvait n'exister que dans le
   navigateur où elle avait été créée : elle était donc invisible sur les
   autres appareils du MÊME compte, et invisible pour l'interlocuteur.
   Cette fonction crée la conversation côté serveur puis y renvoie les
   messages, une seule fois. Les fils du formulaire de contact
   (« contact-… ») ne sont pas concernés : ils vivent ailleurs.
   ===================================================================== */
async function _migrerFilsLocaux() {
  if (typeof VP_SB === "undefined" || !VP_SB.client || !VP_SB.sendMessage) return;
  let locaux = [];
  try { locaux = JSON.parse(localStorage.getItem(THREADS_KEY) || "[]"); } catch (e) { return; }

  const aMigrer = locaux.filter(t =>
    t && !t.supabase_conv_id
      && String(t.id || "").indexOf("contact-") !== 0
      && String(t.ad_id || "").indexOf("contact-") !== 0
      && (t.messages || []).length > 0);
  if (!aMigrer.length) return;

  const user = await VP_SB.getUser().catch(() => null);
  if (!user) return;
  const monEmail = (user.email || "").toLowerCase().trim();

  for (const t of aMigrer) {
    try {
      await _pushThreadToSupabase(t, t);
      const maj = (JSON.parse(localStorage.getItem(THREADS_KEY) || "[]") || [])
        .find(x => String(x.id) === String(t.id));
      const convId = maj && maj.supabase_conv_id;
      if (!convId) continue;   // vendeur non résolu : on réessaiera plus tard

      // On ne renvoie que MES messages : ceux de l'autre partie lui appartiennent
      // et seront remontés depuis SON appareil.
      const miens = (t.messages || []).filter(m => _emailEq(m.from_email, monEmail));
      for (const m of miens) {
        await VP_SB.sendMessage(convId, m.text || "");
      }
      // La copie locale a fait son office : on la retire pour éviter les doublons
      const reste = (JSON.parse(localStorage.getItem(THREADS_KEY) || "[]") || [])
        .filter(x => String(x.id) !== String(t.id));
      localStorage.setItem(THREADS_KEY, JSON.stringify(reste));
      console.info("Conversation locale remontée vers le serveur :", t.ad_titre || t.id);
    } catch (e) {
      console.warn("migration conversation locale KO", t && t.id, e);
    }
  }
  // Recharge la liste serveur pour afficher les conversations migrées
  try {
    const myId = user.id;
    const { data: convs } = await VP_SB.client.from("conversations")
      .select(`*,
        a:profiles!conversations_participant_a_fkey(id,email,prenom,nom,raison_sociale),
        b:profiles!conversations_participant_b_fkey(id,email,prenom,nom,raison_sociale),
        ad:ads!conversations_ad_id_fkey(id,titre,img,owner_id)`)
      .or("participant_a.eq." + myId + ",participant_b.eq." + myId)
      .order("last_message_at", { ascending: false });
    const list = (convs || []).filter(cv => {
      if (cv.participant_a === myId) return !cv.hidden_for_a;
      if (cv.participant_b === myId) return !cv.hidden_for_b;
      return true;
    });
    const msgs = await Promise.all(list.map(cv =>
      VP_SB.client.from("messages").select("*").eq("conversation_id", cv.id)
        .order("created_at").then(r => r.data || [])));
    _threadsCache = list.map((cv, i) => _threadFromDb(cv, msgs[i], myId));
  } catch (e) { console.warn("rechargement après migration", e); }
}

// Construit un thread legacy à partir d'une conversation Supabase + ses messages
function _threadFromDb(conv, msgs, myId) {
  const a = conv.a || {};
  const b = conv.b || {};
  const ad = conv.ad || {};
  /* v29 — Dans la messagerie on n'affiche que le PRÉNOM (ou la raison sociale
     pour un professionnel). Le nom de famille et l'adresse email n'ont pas à
     circuler entre membres : c'est une donnée personnelle, et l'email exposé
     invite à sortir de la plateforme, ce que la Protection des Achats vise
     précisément à éviter. Repli sur la partie avant l'@ si aucun prénom. */
  const nameOf = (p) => {
    if (!p) return "Membre";
    if (p.raison_sociale && p.raison_sociale.trim()) return p.raison_sociale.trim();
    const prenom = (p.prenom || "").trim();
    if (prenom) return prenom;
    const nom = (p.nom || "").trim();
    if (nom) return nom;
    const mail = (p.email || "").trim();
    return mail ? mail.split("@")[0] : "Membre";
  };
  // L'acheteur = celui qui n'est PAS le propriétaire de l'annonce. Si pas d'annonce, on garde a/b tels quels.
  let buyerProfile, sellerProfile;
  if (ad && ad.owner_id) {
    sellerProfile = (a.id === ad.owner_id) ? a : b;
    buyerProfile  = (a.id === ad.owner_id) ? b : a;
  } else {
    // Convention : participant_a = buyer (alphabétique), participant_b = seller
    buyerProfile = a; sellerProfile = b;
  }
  /* v29 — Les marqueurs de lecture doivent être indexés par l'EMAIL DU LECTEUR :
     c'est ainsi que threadUnreadCount les recherche. L'ancienne version les
     indexait par identifiant d'EXPÉDITEUR — ils ne correspondaient donc jamais,
     et le compteur de non-lus ne retombait jamais à zéro.
     Un message envoyé par A et marqué lu l'a été par B : on en déduit la date
     de dernière lecture de B. */
  const reads = {};
  const emailDe = (p) => (p && p.email ? p.email.toLowerCase().trim() : "");
  (msgs || []).forEach(m => {
    if (!m.read_at || !m.sender_id) return;
    const lecteur = (m.sender_id === a.id) ? emailDe(b) : emailDe(a);
    if (!lecteur) return;
    if (!reads[lecteur] || new Date(m.read_at) > new Date(reads[lecteur])) {
      reads[lecteur] = m.read_at;
    }
  });
  return {
    id: "sb-" + conv.id,         // préfixé pour le distinguer des threads locaux
    supabase_conv_id: conv.id,
    ad_id: ad.id || conv.ad_id || null,
    ad_titre: ad.titre || "Annonce",
    ad_img: ad.img || "",
    buyer_email: (buyerProfile.email || "").toLowerCase().trim(),
    buyer_name: nameOf(buyerProfile),
    buyer_id: buyerProfile.id || null,
    seller_email: (sellerProfile.email || "").toLowerCase().trim(),
    seller_name: nameOf(sellerProfile),
    seller_id: sellerProfile.id || null,
    messages: (msgs || []).map(m => ({
      id: "sb-msg-" + m.id,
      supabase_msg_id: m.id,
      from_email: (m.sender_id === buyerProfile.id) ? (buyerProfile.email || "").toLowerCase().trim() : (sellerProfile.email || "").toLowerCase().trim(),
      from_name:  (m.sender_id === buyerProfile.id) ? nameOf(buyerProfile) : nameOf(sellerProfile),
      from_user_id: m.sender_id,
      text: m.body || "",
      at: m.created_at
    })),
    reads: reads,
    created_at: conv.created_at,
    updated_at: conv.last_message_at || conv.created_at
  };
}

function loadThreads() {
  // v23 — Merge cache Supabase (prioritaire) + localStorage (legacy + threads "contact-*")
  const localList = (function(){
    try { return JSON.parse(localStorage.getItem(THREADS_KEY) || "[]"); }
    catch(e) { return []; }
  })();
  if (!_threadsCacheLoaded && !_threadsCache.length) return localList;
  // Indexe les threads Supabase par (ad_id + buyer_email + seller_email) pour dédup
  const seen = new Set();
  const keyOf = t => String(t.ad_id || "") + "|" + (t.buyer_email || "") + "|" + (t.seller_email || "");
  const out = [];
  _threadsCache.forEach(t => { seen.add(keyOf(t)); out.push(t); });
  localList.forEach(t => { if (!seen.has(keyOf(t))) out.push(t); });
  return out;
}
function saveThreads(list) {
  // Sauvegarde uniquement les threads NON-Supabase (id n'est pas préfixé "sb-")
  const localOnly = list.filter(t => !t.id || String(t.id).indexOf("sb-") !== 0);
  try { localStorage.setItem(THREADS_KEY, JSON.stringify(localOnly)); } catch(e){}
}

// Récupère (ou crée) la conversation entre un acheteur et un vendeur pour une annonce.
// data = { ad_id, ad_titre, ad_img, buyer_email, buyer_name, seller_email, seller_name }
// v23 — Crée aussi côté Supabase si ad_id numérique + recipient user_id résolvable.
function getOrCreateThread(data) {
  const list = loadThreads();
  let t = list.find(x => String(x.ad_id) === String(data.ad_id)
    && _emailEq(x.buyer_email, data.buyer_email)
    && _emailEq(x.seller_email, data.seller_email));
  if (t) return t;
  const now = new Date().toISOString();
  const localId = "thread-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  t = {
    id: localId,
    ad_id: data.ad_id, ad_titre: data.ad_titre || "Annonce", ad_img: data.ad_img || "",
    buyer_email: (data.buyer_email || "").toLowerCase().trim(), buyer_name: data.buyer_name || "Acheteur",
    seller_email: (data.seller_email || "").toLowerCase().trim(), seller_name: data.seller_name || "Vendeur",
    messages: [], reads: {}, created_at: now, updated_at: now
  };
  // Sauvegarde locale immédiate (UX synchrone)
  const localList = (function(){ try { return JSON.parse(localStorage.getItem(THREADS_KEY) || "[]"); } catch(e) { return []; } })();
  localList.unshift(t);
  try { localStorage.setItem(THREADS_KEY, JSON.stringify(localList)); } catch(e){}
  // Push Supabase si possible (fire-and-forget)
  _pushThreadToSupabase(t, data).catch(err => console.warn("pushThread KO", err));
  return t;
}

/* v29 — Variante ASYNCHRONE de getOrCreateThread.
   ---------------------------------------------------------------------
   La version ci-dessus lance l'enregistrement serveur en tâche de fond puis
   rend la main. Or l'appelant (bouton « Contacter le vendeur ») redirigeait
   aussitôt vers la messagerie : la navigation interrompait l'enregistrement,
   la conversation n'existait donc jamais côté serveur et le vendeur ne voyait
   jamais le message — il restait dans le seul navigateur de l'acheteur.
   Cette version attend que la conversation soit réellement créée. */
async function getOrCreateThreadAsync(data) {
  const list = loadThreads();
  const dejaLa = list.find(x => String(x.ad_id) === String(data.ad_id)
    && _emailEq(x.buyer_email, data.buyer_email)
    && _emailEq(x.seller_email, data.seller_email));
  if (dejaLa && dejaLa.supabase_conv_id) return dejaLa;

  const t = dejaLa || getOrCreateThread(data);
  try {
    await _pushThreadToSupabase(t, data);
  } catch (e) {
    console.warn("getOrCreateThreadAsync : enregistrement serveur impossible", e);
  }
  // Relit le fil pour récupérer le supabase_conv_id qui vient d'être posé
  return loadThreads().find(x => String(x.id) === String(t.id)) || t;
}

// Tente de créer la conversation côté Supabase et lie le thread local au conv id
async function _pushThreadToSupabase(thread, data) {
  if (typeof VP_SB === "undefined" || !VP_SB.client || !VP_SB.getOrCreateConversation) return;
  // ad_id doit être numérique (les threads support "contact-*" restent locaux)
  const adIdNum = parseInt(thread.ad_id, 10);
  if (isNaN(adIdNum) || String(adIdNum) !== String(thread.ad_id)) return;
  const user = await VP_SB.getUser().catch(() => null);
  if (!user) return;
  // Résout le user_id de l'autre participant
  const otherEmail = _emailEq(thread.buyer_email, (user.email || "")) ? thread.seller_email : thread.buyer_email;
  let otherId = null;
  /* v29 — Résolution du destinataire, du plus fiable au moins fiable.
     Auparavant on partait du cache local des annonces : sur mobile il n'est
     souvent pas encore chargé au moment du clic, on basculait alors sur une
     recherche de profil par email que le RLS refuse à un utilisateur ordinaire.
     Aucun destinataire n'était résolu, donc aucune conversation créée — alors
     que l'email de notification, lui, partait quand même. */

  // Cas 1 : on lit le propriétaire de l'annonce DIRECTEMENT en base.
  //   La lecture des annonces est publique : c'est la source la plus sûre.
  try {
    const { data: adRow } = await VP_SB.client
      .from("ads").select("owner_id").eq("id", adIdNum).maybeSingle();
    if (adRow && adRow.owner_id && adRow.owner_id !== user.id) otherId = adRow.owner_id;
  } catch (e) { console.warn("[pushThread] lecture annonce KO", e); }

  // Cas 2 : repli sur le cache local (utile hors ligne ou si la lecture échoue)
  if (!otherId) {
    const ad = (typeof loadUserAds === "function" ? loadUserAds() : []).find(a => String(a.id) === String(adIdNum));
    if (ad && ad.owner_id && ad.owner_id !== user.id) otherId = ad.owner_id;
  }

  // Cas 3 : on est le vendeur, l'autre est l'acheteur → recherche par email
  //   (peut être refusée par le RLS selon la configuration des profils)
  if (!otherId && otherEmail) {
    const { data: prof } = await VP_SB.client.from("profiles").select("id").eq("email", otherEmail).maybeSingle();
    if (prof) otherId = prof.id;
  }

  if (!otherId) {
    console.warn("[pushThread] destinataire non résolu — conversation NON créée", {
      annonce: adIdNum, autre_email: otherEmail, fil: thread && thread.id
    });
    return;
  }
  try {
    const conv = await VP_SB.getOrCreateConversation(otherId, adIdNum);
    if (conv && conv.id) {
      // Lie le thread local au Supabase conv id
      try {
        const cur = JSON.parse(localStorage.getItem(THREADS_KEY) || "[]");
        const idx = cur.findIndex(x => x.id === thread.id);
        if (idx >= 0) {
          cur[idx].supabase_conv_id = conv.id;
          localStorage.setItem(THREADS_KEY, JSON.stringify(cur));
        }
      } catch(e) {}
      // Refresh cache pour fusion immédiate
      if (typeof _refreshThreadsCache === "function") _refreshThreadsCache();
  try { refreshHeaderMsgBadge(); } catch (e) {}
    }
  } catch (e) { console.warn("getOrCreateConversation KO", e); }
}

function getThread(id) {
  return loadThreads().find(t => String(t.id) === String(id)) || null;
}

// Ajoute un message dans une conversation ; renvoie le message créé ou null
// v23 — Push Supabase si le thread a un supabase_conv_id (fire-and-forget)
function addThreadMessage(threadId, fromEmail, fromName, text) {
  const list = loadThreads();
  const t = list.find(x => String(x.id) === String(threadId));
  if (!t || !(text || "").trim()) return null;
  const now = new Date().toISOString();
  const msg = {
    id: "m-" + Date.now() + "-" + Math.random().toString(36).slice(2, 5),
    from_email: (fromEmail || "").toLowerCase().trim(),
    from_name: fromName || "Membre",
    text: text.trim(), at: now
  };
  t.messages.push(msg);
  t.updated_at = now;
  if (!t.reads) t.reads = {};
  t.reads[msg.from_email] = now;
  // Sauvegarde locale (le thread peut être en cache Supabase ou local)
  if (String(t.id).indexOf("sb-") !== 0) {
    // Thread local : sauvegarde localStorage
    saveThreads(loadThreads().slice());
    // Note : on relit + sauve via loadThreads pour ne pas écraser les threads Supabase
    try {
      const cur = JSON.parse(localStorage.getItem(THREADS_KEY) || "[]");
      const idx = cur.findIndex(x => x.id === t.id);
      if (idx >= 0) {
        cur[idx].messages = t.messages;
        cur[idx].updated_at = t.updated_at;
        cur[idx].reads = t.reads;
        localStorage.setItem(THREADS_KEY, JSON.stringify(cur));
      }
    } catch(e) {}
  } else {
    // Thread Supabase : ajout au cache mémoire pour répercussion UI immédiate
    const cached = _threadsCache.find(x => x.id === t.id);
    if (cached) {
      cached.messages = t.messages.slice();
      cached.updated_at = t.updated_at;
      cached.reads = Object.assign({}, t.reads);
    }
  }
  // Push Supabase si le thread est lié à une conversation Supabase
  if (window.VP_SB && VP_SB.sendMessage) {
    if (t.supabase_conv_id) {
      VP_SB.sendMessage(t.supabase_conv_id, text.trim())
        .then(() => { if (typeof _refreshThreadsCache === "function") _refreshThreadsCache(); })
        .catch(err => console.warn("sendMessage Supabase KO", err));
    } else if (String(t.id).indexOf("contact-") !== 0) {
      /* v29 — Rattrapage : le fil n'a pas encore de conversation serveur (création
         interrompue par une navigation, ou perte de réseau). On la crée puis on
         envoie le message. Sans cela le message restait purement local et le
         destinataire ne le voyait jamais. */
      (async () => {
        try {
          await _pushThreadToSupabase(t, t);
          const maj = loadThreads().find(x => String(x.id) === String(t.id));
          if (maj && maj.supabase_conv_id) {
            await VP_SB.sendMessage(maj.supabase_conv_id, text.trim());
            if (typeof _refreshThreadsCache === "function") _refreshThreadsCache();
          } else {
            console.warn("Message non transmis au serveur : conversation non créée.", t);
            // v29 — On prévient l'expéditeur : sans cela il croit son message
            //   délivré alors que le destinataire ne le recevra jamais.
            try {
              alert("⚠ Votre message n'a pas pu être transmis au destinataire.\n\n"
                  + "Il reste enregistré sur cet appareil et sera renvoyé "
                  + "automatiquement dès que la connexion au serveur sera rétablie.");
            } catch (e) {}
          }
        } catch (e) { console.warn("rattrapage envoi message KO", e); }
      })();
    }
  }

  // v27 — Notification email au destinataire (Brevo via /api/notify-new-message)
  // Fire-and-forget : on ne bloque pas l'UI, un échec ne casse pas l'envoi du message.
  // Throttle 5 min côté serveur pour éviter le spam.
  try {
    const senderEmail = (fromEmail || "").toLowerCase().trim();
    const buyerEmail = (t.buyer_email || "").toLowerCase().trim();
    const sellerEmail = (t.seller_email || "").toLowerCase().trim();
    const recipientEmail = (senderEmail === buyerEmail) ? sellerEmail : buyerEmail;
    const recipientName = (senderEmail === buyerEmail) ? (t.seller_name || "") : (t.buyer_name || "");
    if (recipientEmail && recipientEmail !== senderEmail) {
      vpSendMail("/api/notify-new-message", {
          recipient_email: recipientEmail,
          recipient_name: recipientName,
          sender_name: fromName || "Un utilisateur",
          ad_title: t.ad_titre || t.ad_title || "",
          ad_id: t.ad_id || null,
          thread_id: String(t.id),
          message_preview: text.trim().substring(0, 500)
      });
    }
  } catch (e) {
    console.warn("notify-new-message exception", e);
  }

  return msg;
}

// Conversations où l'utilisateur est acheteur ou vendeur (plus récentes d'abord)
function threadsForUser(email) {
  email = (email || "").toLowerCase().trim();
  if (!email) return [];
  return loadThreads()
    .filter(t => _emailEq(t.buyer_email, email) || _emailEq(t.seller_email, email))
    .sort((a, b) => new Date(b.updated_at || 0) - new Date(a.updated_at || 0));
}

// Marque une conversation comme lue par un utilisateur (horodatage)
/* v29 — Pastille « messages non lus » de l'en-tête.
   Elle n'existait pas : seul l'onglet Favoris en avait une, et la fonction
   refreshHeaderMsgBadge appelée après le chargement des conversations
   n'était définie nulle part. */
function refreshHeaderMsgBadge() {
  const el = document.getElementById("hdr-msg-count");
  if (!el) return;
  const s = (typeof getSession === "function") ? getSession() : null;
  const n = s ? unreadMessagesTotal(s.email) : 0;
  el.textContent = n;
  // Mise en évidence tant qu'il reste des messages non lus
  el.style.background = n > 0 ? "var(--red, #e6453b)" : "";
}

function markThreadRead(threadId, email) {
  const list = loadThreads();
  const t = list.find(x => String(x.id) === String(threadId));
  if (!t) return;
  if (!t.reads) t.reads = {};
  t.reads[(email || "").toLowerCase().trim()] = new Date().toISOString();
  saveThreads(list);
  try { refreshHeaderMsgBadge(); } catch (e) {}

  /* v29 — Enregistrement du marquage EN BASE pour les conversations du serveur.
     saveThreads n'écrit que les fils locaux (identifiants sans préfixe « sb- ») :
     le marquage des conversations du serveur n'était donc jamais conservé et le
     compteur de non-lus réapparaissait à chaque rechargement, sur chaque appareil. */
  if (t.supabase_conv_id && typeof VP_SB !== "undefined" && VP_SB.markMessagesRead) {
    VP_SB.markMessagesRead(t.supabase_conv_id)
      .then(r => {
        if (r && r.ok === false) console.warn("markMessagesRead refusé :", r.erreur);
      })
      .catch(e => {
        const msg = (e && (e.message || e.details)) || String(e);
        if (/read_at|column|schema cache|mark_messages_read/i.test(msg)) {
          console.error("Marquage « lu » impossible — migration SQL manquante "
            + "(sql/migration_messages_lus.sql). Détail :", msg);
        } else {
          console.warn("markMessagesRead", msg);
        }
      });
  }
}

// Nombre de messages non lus d'une conversation pour un utilisateur
function threadUnreadCount(t, email) {
  email = (email || "").toLowerCase().trim();
  const last = (t.reads && t.reads[email]) ? new Date(t.reads[email]) : new Date(0);
  return (t.messages || []).filter(m =>
    !_emailEq(m.from_email, email) && new Date(m.at) > last).length;
}

// Total de messages non lus pour un utilisateur (toutes conversations)
function unreadMessagesTotal(email) {
  return threadsForUser(email).reduce((s, t) => s + threadUnreadCount(t, email), 0);
}

// ---------- Formatage de date conviviale pour les annonces ----------
function formatAdDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  const diffH = Math.floor(diffMin / 60);
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  const hhmm = d.getHours().toString().padStart(2,"0") + "h" + d.getMinutes().toString().padStart(2,"0");
  if (diffMin < 1) return "à l'instant";
  if (diffMin < 60) return "il y a " + diffMin + " min";
  if (sameDay) return "Aujourd'hui à " + hhmm;
  if (isYesterday) return "Hier à " + hhmm;
  if (diffH < 24 * 7) return "il y a " + Math.floor(diffH / 24) + " jour" + (Math.floor(diffH/24)>1?"s":"");
  // Au-delà : date complète en français
  const mois = ["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."];
  return d.getDate() + " " + mois[d.getMonth()] + " " + d.getFullYear() + " à " + hhmm;
}

// ---------- Garages fictifs (mock) ----------
// v26 — Vidé : tous les garages sont désormais gérés via l'admin "Garages partenaires"
// (table Supabase `garages`). Plus aucun garage en dur dans le code.
const MOCK_GARAGES = [];

// ---------- Garages partenaires ajoutés par l'administrateur ----------
// MOCK_GARAGES est la liste de garages par défaut. L'administrateur peut en
// ajouter d'autres depuis l'espace admin ; ils sont conservés dans localStorage
// et apparaissent partout (annuaire, carte de France, choix d'inspection).
const PARTNER_GARAGES_KEY = "voitureprepa_partner_garages";

function loadPartnerGarages() {
  try { return JSON.parse(localStorage.getItem(PARTNER_GARAGES_KEY) || "[]"); }
  catch (e) { return []; }
}
function savePartnerGarages(list) {
  try { localStorage.setItem(PARTNER_GARAGES_KEY, JSON.stringify(list)); } catch (e) {}
}
// Cache des garages réels stockés dans Supabase (table `garages`)
// Alimenté en async par _refreshGaragesCache (DOMContentLoaded).
let _garagesCache = [];
let _garagesCacheLoaded = false;
async function _refreshGaragesCache() {
  if (typeof VP_SB === "undefined" || !VP_SB.client) return;
  try {
    const { data, error } = await VP_SB.client.from("garages")
      .select("*").eq("active", true).order("nom");
    if (error) { console.warn("refreshGaragesCache", error); return; }
    _garagesCache = (data || []).map(g => Object.assign({}, g, {
      // Normalise les champs pour matcher le format MOCK_GARAGES
      dept: g.departement || g.dept || "",
      prestations: Array.isArray(g.specialites) ? g.specialites.join(", ") : (g.specialites || g.prestations || "")
    }));
    _garagesCacheLoaded = true;
    // Repaint éventuel du <select> de la modale d'inspection si elle est ouverte
    try {
      const sel = document.getElementById("pm-garage");
      if (sel && sel.offsetParent !== null) {
        const current = sel.value;
        sel.innerHTML = `<option value="">Sélectionner un garage</option>` +
          getGarages().map(g => `<option value="${g.nom} — ${g.ville}">${g.nom} (${g.ville})</option>`).join("");
        if (current) sel.value = current;
      }
    } catch(e) {}
  } catch (e) { console.warn("refreshGaragesCache", e); }
}
// Liste complète : garages Supabase (réels) + garages par défaut (démo) + garages localStorage
// Les garages Supabase ont priorité — on les liste en premier et on filtre les doublons par nom+ville.
function getGarages() {
  const supa = _garagesCache || [];
  const legacy = [...MOCK_GARAGES, ...loadPartnerGarages()];
  const key = (g) => ((g.nom || "") + "|" + (g.ville || "")).toLowerCase();
  const seen = new Set(supa.map(key));
  return [...supa, ...legacy.filter(g => !seen.has(key(g)))];
}
// Ajoute un garage partenaire et renvoie l'objet créé
function addPartnerGarage(data) {
  const list = loadPartnerGarages();
  const g = {
    id: Date.now(),
    custom: true,
    nom: (data.nom || "").trim(),
    ville: (data.ville || "").trim(),
    dept: String(data.dept || "").trim(),
    lat: parseFloat(data.lat),
    lng: parseFloat(data.lng),
    prestations: (data.prestations || "").trim()
  };
  list.push(g);
  savePartnerGarages(list);
  return g;
}
// Supprime un garage ajouté par l'admin (les garages par défaut sont conservés)
function deletePartnerGarage(id) {
  savePartnerGarages(loadPartnerGarages().filter(g => g.id !== id));
}

// ---------- Échappement HTML — anti-XSS pour les chaînes saisies par l'utilisateur ----------
function escHtml(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escAttr(s) {
  return escHtml(s).replace(/"/g, "&quot;");
}

// ---------- SEO : surcharges back-office des balises meta ----------
// Les valeurs éditées dans l'onglet admin « SEO » sont stockées ici et appliquées
// au chargement de chaque page (title, meta description, OG, Twitter Card).
// Sur un site en production, ces valeurs seraient stockées en base et servies
// directement par le serveur (le navigateur ne ferait pas de surcharge en JS).
const SEO_OVERRIDES_KEY = "voitureprepa_seo_overrides";

function loadSeoOverrides() {
  try { return JSON.parse(localStorage.getItem(SEO_OVERRIDES_KEY) || "{}"); }
  catch (e) { return {}; }
}
function saveSeoOverrides(map) {
  try { localStorage.setItem(SEO_OVERRIDES_KEY, JSON.stringify(map)); } catch (e) {}
}
function currentPageId() {
  const p = (location.pathname || "").split("/").pop() || "";
  return p || "index.html";
}
function applySeoOverrides() {
  const map = loadSeoOverrides();
  const ov = map[currentPageId()];
  if (!ov) return;
  if (ov.title) {
    const t = document.querySelector("title");
    if (t) t.textContent = ov.title;
    document.querySelectorAll('meta[property="og:title"], meta[name="twitter:title"]')
      .forEach(m => m.setAttribute("content", ov.title));
  }
  if (ov.description) {
    const d = document.querySelector('meta[name="description"]');
    if (d) d.setAttribute("content", ov.description);
    document.querySelectorAll('meta[property="og:description"], meta[name="twitter:description"]')
      .forEach(m => m.setAttribute("content", ov.description));
  }
}

// ---------- Espace administrateur : auth réelle via Supabase + role=admin ----------
// Le contrôle réel est côté serveur (RLS Supabase + helper SQL is_admin()).
// Côté client, on vérifie au chargement de admin.html que la session Supabase
// courante appartient à un profil avec role='admin'. Un flag local sert juste
// à éviter de re-fetcher le profil à chaque clic.
const ADMIN_LOCAL_FLAG = "vp_admin_session_ok";

async function isAdminAuthed() {
  try {
    if (!window.VP_SB) return false;
    // v15 : VP_SB.getUser() retourne directement l'objet user (pas { user })
    const user = await VP_SB.getUser();
    if (!user) { localStorage.removeItem(ADMIN_LOCAL_FLAG); return false; }
    const profile = await VP_SB.getMyProfile();
    const isAdmin = !!(profile && profile.role === "admin");
    if (!isAdmin) { localStorage.removeItem(ADMIN_LOCAL_FLAG); return false; }
    // v15 : exige que le 2FA OTP ait été validé (flag posé par adminVerifyOtp).
    // Le simple fait d'être role=admin ne suffit pas : sécurité supplémentaire.
    return localStorage.getItem(ADMIN_LOCAL_FLAG) === "1";
  } catch (e) {
    console.warn("isAdminAuthed:", e);
    return false;
  }
}

// Version synchrone optimiste pour les UI qui ne peuvent pas await
// (ex: rendu d'un bouton). Le vrai contrôle reste async + serveur.
function isAdminAuthedSync() {
  return localStorage.getItem(ADMIN_LOCAL_FLAG) === "1";
}

// v15 : applique la visibilité des liens [data-admin-only] selon role=admin.
// IMPORTANT : ne touche PAS à ADMIN_LOCAL_FLAG (réservé au 2FA OTP).
// Ce check sert uniquement à masquer le lien du footer aux non-admins.
async function applyAdminLinksVisibility() {
  /* v29 — Le site manipule DEUX notions de « connecté » :
       · la session locale (getSession) qui pilote l'en-tête
       · le jeton Supabase (VP_SB.getUser) qui pilote les droits serveur
     Elles peuvent diverger : un jeton Supabase encore valide alors que la
     session locale a été effacée. Le lien « Administration » s'affichait alors
     dans le pied de page à un visiteur qui, lui, voyait « Se connecter ».
     On exige désormais les DEUX pour afficher le lien. */
  let isAdmin = false;

  let sessionLocale = null;
  try { sessionLocale = (typeof getSession === "function") ? getSession() : null; } catch (e) {}

  if (window.VP_SB && sessionLocale) {
    try {
      const user = await VP_SB.getUser();
      if (user) {
        const profile = await VP_SB.getMyProfile();
        isAdmin = !!(profile && profile.role === "admin");
      }
    } catch(e) { /* silencieux : on garde l'état par défaut */ }
  }

  document.querySelectorAll("[data-admin-only]").forEach(el => {
    el.style.display = isAdmin ? "" : "none";
  });


  // Signale l'incohérence : jeton serveur présent sans session locale.
  // Le drapeau 2FA doit alors être retiré, sinon la page admin se croirait
  // encore autorisée alors que l'utilisateur se pense déconnecté.
  if (!sessionLocale) {
    try {
      if (localStorage.getItem("vp_admin_session_ok") === "1") {
        localStorage.removeItem("vp_admin_session_ok");
        console.warn("Session locale absente : accès administrateur révoqué.");
      }
    } catch (e) {}
  }
}

// Étape 1 du 2FA : vérifier email + password + role=admin, puis déconnecter
// (on ne crée pas de session tant que l'OTP n'est pas vérifié)
async function adminVerifyCredentials(email, pwd) {
  email = (email || "").trim().toLowerCase();
  pwd   = pwd || "";
  if (!email || !pwd) return "Email et mot de passe requis.";
  if (!window.VP_SB) return "Supabase non chargé. Rechargez la page.";
  try {
    const { error } = await VP_SB.signIn(email, pwd);
    if (error) {
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("invalid login")) return "Email ou mot de passe incorrect.";
      if (msg.includes("not confirmed")) return "Email non confirmé. Vérifiez votre boîte mail.";
      return error.message || "Connexion impossible.";
    }
    const profile = await VP_SB.getMyProfile();
    await VP_SB.signOut(); // On déconnecte : la session sera créée à la fin du flux OTP
    if (!profile || profile.role !== "admin") {
      return "Ce compte n'a pas les droits administrateur.";
    }
    return "";
  } catch (e) {
    console.error("adminVerifyCredentials:", e);
    return "Connexion impossible : " + (e.message || e);
  }
}

// Étape 2 : envoie un code OTP à 6 chiffres par email (via Supabase + Brevo)
async function adminSendOtp(email) {
  if (!window.VP_SB || !VP_SB.client) return "Supabase non chargé.";
  try {
    const { error } = await VP_SB.client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }
    });
    if (error) {
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("rate")) return "Trop de tentatives, réessayez dans une minute.";
      return "Envoi du code échoué : " + error.message;
    }
    return "";
  } catch (e) {
    return "Envoi du code échoué : " + (e.message || e);
  }
}

// Étape 3 : valide le code OTP et crée la session
async function adminVerifyOtp(email, code) {
  if (!window.VP_SB || !VP_SB.client) return "Supabase non chargé.";
  if (!code) return "Saisissez le code reçu par email.";
  try {
    const { error } = await VP_SB.client.auth.verifyOtp({
      email, token: code, type: "email"
    });
    if (error) {
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("expired")) return "Code expiré. Recommencez la connexion.";
      if (msg.includes("invalid") || msg.includes("token")) return "Code invalide.";
      return "Code invalide : " + error.message;
    }
    // Re-vérifie role=admin (sécurité supplémentaire)
    const profile = await VP_SB.getMyProfile();
    if (!profile || profile.role !== "admin") {
      await VP_SB.signOut();
      return "Ce compte n'a pas les droits administrateur.";
    }
    localStorage.setItem(ADMIN_LOCAL_FLAG, "1");
    return "";
  } catch (e) {
    console.error("adminVerifyOtp:", e);
    return "Vérification échouée : " + (e.message || e);
  }
}

// Compat : ancien nom (au cas où d'autres pages l'appellent encore)
async function adminLoginAttempt(email, pwd) {
  return adminVerifyCredentials(email, pwd);
}

async function adminLogout() {
  // v15 : on retire seulement le flag OTP (sortie du mode admin).
  // La session Supabase générale est conservée : l'utilisateur reste
  // identifié comme role=admin, donc le bouton "Administration" du footer
  // reste visible pour pouvoir revenir au gate sans devoir se reconnecter.
  localStorage.removeItem(ADMIN_LOCAL_FLAG);
}

// ---------- Helpers ----------
function $(s, p=document){ return p.querySelector(s); }
function $$(s, p=document){ return Array.from(p.querySelectorAll(s)); }

/* v30 — Sélecteur de régions groupé par pays.
   Avec l'ouverture à la Belgique, la liste mêlait 18 régions françaises et
   3 belges sans repère. Les <optgroup> les séparent visuellement, sans
   changer les valeurs enregistrées.
   `pays` limite la liste à un seul pays (filtre Pays), vide = les deux. */
function fillRegionSelect(sel, placeholder, pays) {
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = "";
  if (placeholder) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = placeholder; sel.appendChild(o);
  }
  Object.keys(PAYS_REGIONS).forEach(p => {
    if (pays && pays !== p) return;
    const g = document.createElement("optgroup");
    g.label = p;
    PAYS_REGIONS[p].forEach(r => {
      const o = document.createElement("option");
      o.value = r; o.textContent = r; g.appendChild(o);
    });
    sel.appendChild(g);
  });
  if (prev && Array.prototype.some.call(sel.options, o => o.value === prev)) sel.value = prev;
}

/* v30 — Sélecteur Pays, alimenté depuis PAYS_REGIONS : ajouter un pays à la
   table suffit, aucune liste en dur à tenir à jour dans les pages. */
function fillPaysSelect(sel, placeholder) {
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = "";
  if (placeholder) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = placeholder; sel.appendChild(o);
  }
  Object.keys(PAYS_REGIONS).forEach(p => {
    const o = document.createElement("option");
    o.value = p; o.textContent = p; sel.appendChild(o);
  });
  if (prev && Array.prototype.some.call(sel.options, o => o.value === prev)) sel.value = prev;
}

/* Liste des départements / provinces, éventuellement limitée à un pays. */
function departementsDuPays(pays) {
  const tous = (typeof DATA !== "undefined" && DATA.departements) ? DATA.departements : [];
  if (!pays) return tous;
  return tous.filter(d => paysOfDept(d.code) === pays);
}

function fillSelect(sel, opts, placeholder) {
  if (!sel) return;
  sel.innerHTML = "";
  if (placeholder) {
    const o = document.createElement("option");
    o.value = ""; o.textContent = placeholder; sel.appendChild(o);
  }
  opts.forEach(v => {
    const o = document.createElement("option");
    if (typeof v === "object") { o.value = v.value; o.textContent = v.label; }
    else { o.value = v; o.textContent = v; }
    sel.appendChild(o);
  });
  /* v30 — Signale que la liste vient d'être reconstruite. Les champs de
     recherche greffés sur une liste déroulante (dépôt d'annonce) s'en servent
     pour remettre leur cache à jour : sans cela, filtrer un modèle après avoir
     changé de marque afficherait l'ancienne liste. */
  try { sel.dispatchEvent(new CustomEvent("vp:options")); } catch (e) {}
}

// ---------- Recherche depuis la barre du header ----------
function doHeaderSearch() {
  const q = document.getElementById("hdr-search-q").value.trim();
  const cat = document.getElementById("hdr-search-cat").value;
  const reg = document.getElementById("hdr-search-reg").value;
  // v15 : plus d'option "Tout" ni "garage", cat vaut "voiture" ou "piece"
  let url = (cat === "piece") ? "annonces.html?type=piece" : "annonces.html?type=voiture";
  const params = [];
  if (q) params.push("q=" + encodeURIComponent(q));
  if (reg && reg !== TOUS_PAYS && reg !== "Toute la France") params.push("region=" + encodeURIComponent(reg));
  if (params.length) url += (url.includes("?") ? "&" : "?") + params.join("&");
  window.location = url;
}

// Adapte le placeholder selon la catégorie
function updateHeaderPlaceholder(cat) {
  const inp = document.getElementById("hdr-search-q");
  if (!inp) return;
  // v15 : uniquement voiture ou piece
  if (cat === "piece") inp.placeholder = "Turbo, échappement, suspension, jantes...";
  else inp.placeholder = "Marque, modèle, stage, type de préparation...";
  fitHeaderCat();
}

// Ajuste la largeur d'un <select> de l'en-tête à l'option choisie, pour que le
// texte s'affiche en entier sans rogner les autres champs ni le bouton « Rechercher ».
function fitHeaderSelect(selId, padding) {
  const sel = document.getElementById(selId);
  if (!sel || !sel.options[sel.selectedIndex]) return;
  let meas = document.getElementById("hdr-sel-measure");
  if (!meas) {
    meas = document.createElement("span");
    meas.id = "hdr-sel-measure";
    meas.style.cssText = "position:absolute;left:-9999px;top:-9999px;white-space:nowrap;" +
      "font-weight:700;font-size:14px;";
    document.body.appendChild(meas);
  }
  meas.textContent = sel.options[sel.selectedIndex].text;
  // box-sizing:border-box : la largeur inclut le padding ; +padding pour la flèche
  sel.style.width = (meas.offsetWidth + padding) + "px";
}
// « Tout / Voitures / Pièces » et « Localisation » s'ajustent chacun à l'option
// choisie, pour rester lisibles sans rogner le bouton « Rechercher ».
function fitHeaderCat() { fitHeaderSelect("hdr-search-cat", 56); }
function fitHeaderReg() { fitHeaderSelect("hdr-search-reg", 52); }

// ---------- Header / Footer injection ----------
function renderHeader(active) {
  const _gs = getSession();
  if (_gs && _gs.type === "garage") {
    document.body.insertAdjacentHTML("afterbegin", `
  <header class="site-header">
    <div class="header-top">
      <a href="espace-garage.html" class="logo">
        <img src="assets/img/logo.png" alt="VoiturePrepa.fr" class="logo-img"
             onerror="this.style.display='none';var f=this.parentNode.querySelector('.logo-fallback');if(f)f.style.display='inline-flex';">
        <span class="logo-fallback" style="display:none;"><span class="logo-icon">VP</span>voitureprepa.fr</span>
      </a>
      <div class="header-actions">
        <a href="espace-garage.html" class="btn-login" title="Espace garage">🔧 ${_gs.prenom || "Mon garage"}</a>
        <a href="#" class="btn-login" style="font-size:13px;" onclick="logout();location.href='index.html';return false;">Déconnexion</a>
      </div>
    </div>
  </header>`);
    return;
  }
  /* v30 — Les 4 onglets de services sont toujours écrits dans la page, marqués
     .nav-service, et simplement masqués en ligne. Ils peuvent ainsi être
     réaffichés sans reconstruire l'en-tête quand les drapeaux arrivent de
     Supabase, une fraction de seconde après le premier rendu. */
  const _svcHide = _navServicesHidden() ? ' style="display:none;"' : '';
  const html = `
  <header class="site-header">
    <div class="header-top">
      <a href="index.html" class="logo">
        <img src="assets/img/logo.png" alt="VoiturePrepa.fr" class="logo-img"
             onerror="this.style.display='none';var f=this.parentNode.querySelector('.logo-fallback');if(f)f.style.display='inline-flex';">
        <span class="logo-fallback" style="display:none;"><span class="logo-icon">VP</span>voitureprepa.fr</span>
      </a>
      <form class="search-bar" onsubmit="event.preventDefault(); doHeaderSearch();">
        <select id="hdr-search-cat" class="search-cat" onchange="updateHeaderPlaceholder(this.value)">
          <option value="voiture" selected>Voitures</option>
          <option value="piece">Pièces</option>
        </select>
        <input id="hdr-search-q" type="text" placeholder="Rechercher une voiture, une pièce, un garage..." />
        <select id="hdr-search-reg" onchange="fitHeaderReg()">
          <option>${TOUS_PAYS}</option>
          ${Object.keys(PAYS_REGIONS).map(p =>
            `<optgroup label="${p}">` +
            PAYS_REGIONS[p].map(r => `<option>${r}</option>`).join("") +
            `</optgroup>`).join("")}
        </select>
        <button type="submit">Rechercher</button>
      </form>
      <div class="header-actions">
        ${(() => {
          const s = getSession();
          if (s) {
            const accLink = (s.type === "garage")
              ? `<a href="espace-garage.html" class="btn-login" title="Espace garage">🔧 ${s.prenom || "Mon garage"}</a>`
              : `<a href="profil.html" class="btn-login" title="Mon compte">👤 <span class="compte-txt">${s.prenom || "Mon compte"}</span></a>`;
            return accLink +
              `<a href="#" class="btn-login" style="font-size:13px;" onclick="logout();location.href='index.html';return false;">Déconnexion</a>`;
          }
          return `<a href="connexion.html" class="btn-login">Se connecter</a>`;
        })()}
        ${(getSession() && getSession().type === "garage") ? "" : `<a href="deposer.html" class="btn-deposer">+ Déposer une annonce</a>`}
        <!-- v30 — Administration remontée en haut de page : elle était en pied de
             page, tout en bas, alors que c'est l'entrée la plus utilisée par
             l'administrateur. Masquée par défaut, révélée par
             applyAdminLinksVisibility() une fois les DEUX conditions réunies
             (session locale + profil serveur de rôle admin). -->
        <a href="admin.html" class="btn-admin" data-admin-only style="display:none;" title="Espace d'administration">🔧 <span class="admin-txt">Administration</span></a>
      </div>
    </div>
    <nav class="nav-cats">
      <div class="nav-cats-inner">
        ${getSession() ? "" : `<a href="inscription.html" class="nav-signup">Créer un compte</a>`}
        <a href="annonces.html?type=voiture" class="${active==='voitures'?'active':''}"><svg viewBox="0 0 32 19" width="22" height="13" aria-hidden="true" style="vertical-align:-2px;margin-right:4px;"><path fill="currentColor" d="M2.6 13.7 L2.6 11 C2.6 10 3.2 9.3 4.2 9.1 L10 8 L13 4.2 C13.7 3.4 14.7 3 15.8 3 L19.7 3 C20.8 3 21.8 3.4 22.6 4.2 L25.7 7.5 L27.7 8.2 C28.6 8.5 29.2 9.3 29.2 10.3 L29.2 12.7 C29.2 13.3 28.8 13.7 28.2 13.7 Z"/><circle cx="9" cy="14" r="3.4" fill="currentColor"/><circle cx="22.5" cy="14" r="3.4" fill="currentColor"/><circle cx="9" cy="14" r="1.25" fill="#fff"/><circle cx="22.5" cy="14" r="1.25" fill="#fff"/></svg>Voitures</a>
        <a href="annonces.html?type=piece" class="${active==='pieces'?'active':''}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><rect x="7.5" y="2.5" width="9" height="7.6" rx="2.2" fill="currentColor"/><rect x="8.4" y="4.5" width="7.2" height="1.4" fill="#fff"/><rect x="8.4" y="6.8" width="7.2" height="1.4" fill="#fff"/><path fill="currentColor" d="M9.8 10.1 L14.2 10.1 L13.1 16.2 L10.9 16.2 Z"/><circle cx="12" cy="18.7" r="3.4" fill="currentColor"/><circle cx="12" cy="18.7" r="1.3" fill="#fff"/></svg>Pièces</a>
        <a href="inspection.html" class="nav-service ${active==='inspection'?'active':''}"${_svcHide}><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><circle cx="10" cy="10" r="6.3" fill="none" stroke="currentColor" stroke-width="2.6"/><line x1="14.7" y1="14.7" x2="21" y2="21" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>Inspection voiture</a>
        <a href="protection.html" class="nav-service ${active==='protection'?'active':''}"${_svcHide}><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><path fill="currentColor" d="M12 2.2 L20 5.2 L20 11 C20 16.4 16.6 20.7 12 22 C7.4 20.7 4 16.4 4 11 L4 5.2 Z"/><path fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M8.2 11.9 L11 14.7 L15.9 8.9"/></svg>Protection achats</a>
        <a href="garages.html" class="nav-service ${active==='garages'?'active':''}"${_svcHide}><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><path fill="currentColor" d="M2.6 11 L12 3.8 L21.4 11 Z"/><rect x="4.6" y="10.4" width="14.8" height="10.8" fill="currentColor"/><rect x="8.4" y="13.4" width="7.2" height="7.8" fill="#fff"/><rect x="8.4" y="15.4" width="7.2" height="1.1" fill="currentColor"/><rect x="8.4" y="17.6" width="7.2" height="1.1" fill="currentColor"/></svg>Garages spécialisés</a>
        <a href="tarifs.html" class="nav-service ${active==='tarifs'?'active':''}"${_svcHide}><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><path fill="currentColor" d="M12 2.4 L21 12 L16 12 L16 21.4 L8 21.4 L8 12 L3 12 Z"/></svg>Boost annonce</a>
        <a href="profil.html" class="${active==='profil'?'active':''}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><circle cx="12" cy="7.8" r="4.3" fill="currentColor"/><path fill="currentColor" d="M3.6 21.2 C3.6 16 7.5 13 12 13 C16.5 13 20.4 16 20.4 21.2 Z"/></svg>Mon compte</a>
        ${getSession() ? `<a href="profil.html?tab=favoris" class="nav-fav ${active==='favoris'?'active':''}" title="Mes favoris"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><path fill="currentColor" d="M12 21 C12 21 3 14.8 3 8.7 C3 5.5 5.5 3.2 8.5 3.2 C10.3 3.2 11.4 4.3 12 5.4 C12.6 4.3 13.7 3.2 15.5 3.2 C18.5 3.2 21 5.5 21 8.7 C21 14.8 12 21 12 21 Z"/></svg>Favoris <span class="fav-count" id="hdr-fav-count">${countFavs()}</span></a>` : ""}
        ${getSession() ? `<a href="profil.html?tab=messages" class="${active==='messages'?'active':''}" title="Ma messagerie"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px;margin-right:4px;"><rect x="2.5" y="3.6" width="19" height="13" rx="3.2" fill="currentColor"/><path fill="currentColor" d="M7.6 16.4 L7.6 21.6 L14.2 16.4 Z"/></svg>Messagerie <span class="fav-count" id="hdr-msg-count">${unreadMessagesTotal((getSession() || {}).email)}</span></a>` : ""}
      </div>
    </nav>
  </header>`;
  document.body.insertAdjacentHTML("afterbegin", html);

  // Restaure la recherche depuis l'URL : le mot saisi reste dans la case « Recherche »
  const sp = new URLSearchParams(location.search);
  const qVal = sp.get("q");
  if (qVal) {
    const qi = document.getElementById("hdr-search-q");
    if (qi) qi.value = qVal;
  }
  const regVal = sp.get("region");
  if (regVal) {
    const ri = document.getElementById("hdr-search-reg");
    if (ri) ri.value = regVal;
  }
  const typeVal = sp.get("type");
  if (typeVal === "voiture" || typeVal === "piece") {
    const ci = document.getElementById("hdr-search-cat");
    if (ci) { ci.value = typeVal; updateHeaderPlaceholder(typeVal); }
  }
  // Ajuste la largeur des sélecteurs (catégorie + localisation) aux options choisies
  fitHeaderCat();
  fitHeaderReg();
}

function renderFooter() {
  const html = `
  <footer class="site-footer">
    <div class="footer-cols">
      <div>
        <h4 style="color:var(--orange);">VoiturePrepa.fr</h4>
        <p style="font-size:14px;color:#bbb;margin-top:8px;">
          La plateforme spécialisée dans les voitures préparées,
          sportives et pièces de performance.
          Mise en relation sécurisée entre passionnés.
        </p>
      </div>
      <div>
        <h4>Acheter</h4>
        <a href="annonces.html?type=voiture">Voitures préparées</a>
        <a href="annonces.html?type=piece">Pièces détachées</a>
        <a href="garages.html">Annuaire garages</a>
        <a href="inspection.html">Inspection véhicule</a>
        <a href="protection.html">Protection des achats</a>
      </div>
      <div>
        <h4>Vendre</h4>
        <a href="deposer.html">Déposer une annonce</a>
        <a href="tarifs.html">Boost mon annonce</a>
        <a href="abonnement-pro.html">Devenir Pro</a>
        <a href="profil.html">Mon compte</a>
      </div>
      <div>
        <h4>Aide & légal</h4>
        <a href="apropos.html">À propos</a>
        <a href="contact.html">Contact</a>
        <a href="cgu.html">CGU / CGV</a>
        <a href="confidentialite.html">Politique de confidentialité</a>
        <a href="mentions.html">Mentions légales</a>
      </div>
    </div>
    <div class="footer-bottom">
      © ${new Date().getFullYear()} VoiturePrepa.fr — Paiement sécurisé Stripe / Mangopay — RGPD compliant
    </div>
  </footer>`;
  document.body.insertAdjacentHTML("beforeend", html);
}

// ---------- Renderers ----------
// Image neutre « Pas de photo » — utilisée quand aucune photo n'est fournie
function noPhotoPlaceholder() {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">'
    + '<rect width="600" height="400" fill="#e9e9ec"/>'
    + '<g transform="translate(300,170)" fill="none" stroke="#b4b4bd" stroke-width="6">'
    + '<rect x="-48" y="-28" width="96" height="64" rx="8"/>'
    + '<circle cx="0" cy="6" r="17"/>'
    + '<rect x="-34" y="-42" width="32" height="16" rx="4"/>'
    + '</g>'
    + '<text x="300" y="258" font-size="22" text-anchor="middle" fill="#9a9aa3" font-family="sans-serif">Pas de photo</text>'
    + '</svg>';
  return "data:image/svg+xml;base64," + btoa(svg);
}


// v17 — Cache des logos pro pour les cartes d'annonces (owner_id → logo_url)
const _proLogoCache = (typeof window !== "undefined" && window._proLogoCache) || {};
if (typeof window !== "undefined") window._proLogoCache = _proLogoCache;
function getProLogoForAd(ad) {
  if (!ad || !ad.owner_id) return null;
  return _proLogoCache[String(ad.owner_id)] || null;
}
// Hydrate les logos en batch : appelle 1 fois pour récupérer tous les pros et alimenter le cache
async function preloadProLogos() {
  if (!window.VP_SB || !VP_SB.client) return;
  try {
    const { data, error } = await VP_SB.client.from("profiles")
      .select("id, logo_url").eq("type","pro").not("logo_url","is",null);
    if (error || !Array.isArray(data)) return;
    data.forEach(p => { if (p.id && p.logo_url) _proLogoCache[String(p.id)] = p.logo_url; });
  } catch (e) { /* silencieux */ }
}
// Déclenche le préchargement au chargement de chaque page
if (typeof window !== "undefined") {
  if (document.readyState === "complete" || document.readyState === "interactive") {
    setTimeout(preloadProLogos, 200);
  } else {
    document.addEventListener("DOMContentLoaded", () => setTimeout(preloadProLogos, 200));
  }
}

function renderAdCard(ad) {
  const badges = (ad.badges||[]).map(b=>{
    const lbl = {urgent:"⚡ Urgente",premium:"⭐ Premium",pro:"PRO",or:"🥇 Or",argent:"🥈 Argent",bronze:"🥉 Bronze"}[b]||b;
    return `<span class="badge badge-${b}">${lbl}</span>`;
  }).join("");
  const url = `annonce.html?id=${ad.id}`;
  const chTxt = (ad.puissance_actuelle != null && ad.puissance_actuelle !== "") ? `<span>⚡ ${parseInt(ad.puissance_actuelle)} ch</span>` : "";
  const sub = ad.type==="voiture"
    ? `<span>${ad.annee}</span><span>${(ad.km||0).toLocaleString('fr-FR')} km</span><span>${ad.carburant||''}</span>${chTxt}`
    : `<span>${ad.cat||''}</span><span>${ad.sous||''}</span>`;
  const fav = isFav(ad.id);
  const prix = (Number(ad.prix)||0).toLocaleString('fr-FR');
  // v29 — Badge "Stage" en bleu à côté du prix (annonces voiture uniquement).
  //   Repère visuel fort dans le listing : le niveau de préparation est le critère
  //   n°1 sur ce type de marché.
  const stageBadge = (ad.type === "voiture" && ad.stage && String(ad.stage).trim())
    ? `<span class="an-stage-badge">${escHtml(ad.stage)}</span>`
    : "";
  /* v29 — Pastille « État du véhicule » dans le listing, aux mêmes couleurs que
     sur la page d'une annonce : vert (Projet terminé / Bon), orange (Projet à
     finir), rouge (Endommagé). C'est un critère décisif à l'achat, il doit se
     lire avant même d'ouvrir l'annonce. */
  const etatBadge = (function () {
    if (ad.type !== "voiture") return "";
    const v = String(ad.etat || "").trim();
    if (!v) return "";
    const s = v.toLowerCase();
    let cls = "gray";
    if (s.indexOf("endommag") >= 0) cls = "red";
    else if (s.indexOf("à finir") >= 0 || s.indexOf("a finir") >= 0) cls = "orange";
    else if (s.indexOf("termin") >= 0 || s.indexOf("bon") >= 0) cls = "green";
    return `<span class="an-etat-badge ${cls}">${escHtml(v)}</span>`;
  })();
  // v29 — Chrono 100-200 km/h affiché sur la photo (annonces voiture uniquement).
  //   Sur ce marché c'est LE chiffre qui permet de comparer deux préparations
  //   d'un coup d'œil, plus parlant que la puissance seule.
  //   Placé en bas à gauche : les badges occupent le haut, le cœur le coin haut droit.
  const chronoVal = parseFloat(ad.chrono_100_200);
  const chronoBadge = (ad.type === "voiture" && chronoVal > 0)
    ? `<div class="an-chrono-badge" title="Chrono 100-200 km/h">
         <span class="an-chrono-lbl">100-200</span>
         <span class="an-chrono-val">${String(chronoVal).replace(".", ",")} s</span>
       </div>`
    : "";
  /* v30 — Mini-galerie : les photos défilent depuis la liste, sans ouvrir
     l'annonce. Flèches au survol sur ordinateur, balayage du doigt sur mobile.
     Seule la première photo est chargée au rendu ; les suivantes le sont à la
     demande (et la suivante est préchargée), pour ne pas alourdir une page qui
     affiche des dizaines d'annonces. Limité à 8 vues par carte. */
  /* v30 — On sert la VIGNETTE dans les cartes : elles font 280 px de large, la
     pleine résolution (1 100 px, ~100 Ko) n'y apporte rien de visible et pesait
     près de 4 Mo par page de listing. Les annonces déposées avant la mise en
     place des vignettes n'en ont pas : on retombe alors sur la photo d'origine,
     sans rupture d'affichage. */
  const _photos = (Array.isArray(ad.photos) ? ad.photos : []).filter(Boolean);
  const _min = Array.isArray(ad.photos_min) ? ad.photos_min : [];
  const _reduire = (url, i) => (_min[i] || url);
  const basees = (ad.img && _photos.indexOf(ad.img) === -1)
    ? [ad.img_min || ad.img].concat(_photos.map(_reduire))
    : _photos.map(_reduire);
  const vues = basees.filter(Boolean).slice(0, 8);
  if (!vues.length) vues.push(ad.img_min || ad.img || "");
  const multi = vues.length > 1;
  const slides = vues.map(function (ph, i) {
    return i === 0
      ? `<div class="an-slide is-on" style="background-image:url('${escAttr(ph)}');" role="img" aria-label="Photo : ${escAttr(ad.titre)}"></div>`
      : `<div class="an-slide" data-bg="${escAttr(ph)}"></div>`;
  }).join("");
  const galerie = multi ? `
        <button type="button" class="an-nav prev" onclick="anCardSlide(this,-1);return false;" aria-label="Photo précédente">‹</button>
        <button type="button" class="an-nav next" onclick="anCardSlide(this,1);return false;" aria-label="Photo suivante">›</button>
        <div class="an-dots">${vues.map((_, i) => `<i${i === 0 ? ' class="on"' : ''}></i>`).join("")}</div>` : "";
  // La carte est un <div> : le lien (titre) est « étiré » sur toute la carte via CSS,
  // ce qui évite d'imbriquer le bouton favori dans un <a> (HTML invalide).
  return `
    <div class="an-card">
      <div class="an-img" data-idx="0">
        ${slides}${galerie}
        <div class="an-badges">${badges}</div>
        ${chronoBadge}
        ${getProLogoForAd(ad) ? `<div class="an-pro-logo" title="Annonce d'un professionnel"><img src="${getProLogoForAd(ad)}" alt="logo pro"></div>` : ""}
        <button class="fav ${fav?'active':''}" onclick="toggleFavCard(${ad.id},this);" aria-label="Ajouter aux favoris" title="Ajouter aux favoris">${fav?'❤':'♡'}</button>
      </div>
      <div class="an-body">
        <div class="an-price-row"><span class="an-price">${prix} €</span>${stageBadge}</div>
        ${etatBadge}
        <a class="an-title an-card-link" href="${url}">${escHtml(ad.titre)}</a>
        <div class="an-meta">${sub}<span>${ad.departement||''}</span></div>
        ${ad.created_at ? `<div class="an-date">📅 ${formatAdDate(ad.created_at)}</div>` : ""}
      </div>
    </div>`;
}

/* v30 — Défilement des photos sur une carte du listing.
   `el` peut être une flèche ou directement le conteneur .an-img (cas du
   balayage tactile) : on remonte au conteneur dans les deux cas. */
function anCardSlide(el, sens) {
  const boite = (el && el.closest) ? el.closest(".an-img") : null;
  if (!boite) return;
  const vues = boite.querySelectorAll(".an-slide");
  if (vues.length < 2) return;
  let i = parseInt(boite.getAttribute("data-idx") || "0", 10) || 0;
  i = (i + sens + vues.length) % vues.length;
  boite.setAttribute("data-idx", String(i));
  const charger = function (n) {
    const v = vues[n];
    if (v && !v.style.backgroundImage && v.getAttribute("data-bg")) {
      v.style.backgroundImage = "url('" + v.getAttribute("data-bg") + "')";
    }
  };
  charger(i);
  charger((i + 1) % vues.length);   // la suivante est prête avant d'être demandée
  charger((i - 1 + vues.length) % vues.length);
  vues.forEach(function (v, n) { v.classList.toggle("is-on", n === i); });
  boite.querySelectorAll(".an-dots i").forEach(function (d, n) {
    d.classList.toggle("on", n === i);
  });
}

/* Balayage tactile, posé une seule fois sur le document : fonctionne pour
   toutes les cartes, y compris celles rendues après coup.

   v30 — CORRECTION : la première version se contentait de comparer les points
   de départ et d'arrivée. Elle ne marchait pas sur téléphone, car dès qu'un
   geste commence le navigateur décide lui-même s'il s'agit d'un défilement de
   page ; quand il s'en saisit, il émet `touchcancel` et jamais `touchend` —
   notre code n'était donc jamais appelé.
   Désormais on tranche dès les premiers pixels : geste horizontal, on le
   revendique (preventDefault) et le navigateur nous le laisse ; geste vertical,
   on se retire immédiatement pour que la page défile normalement. Le
   `touch-action: pan-y` posé sur .an-img dit la même chose au navigateur en
   amont, avant même le premier événement. */
(function () {
  if (typeof document === "undefined") return;
  let boite = null, x0 = 0, y0 = 0, axe = null;   // axe : "x", "y" ou null (indécis)

  function debut(e) {
    /* v30 — CORRECTION : on ne peut PAS partir de e.target.closest(".an-img").
       Le titre de la carte est un lien « étiré » : son ::after recouvre toute
       la carte, photo comprise, avec un z-index supérieur aux photos. Le doigt
       touche donc le <a>, qui vit dans .an-body — closest(".an-img") renvoyait
       null et le balayage n'était jamais amorcé. On remonte à la carte, puis on
       redescend à la photo, et on vérifie que le doigt s'est bien posé dessus. */
    const t = e.target;
    const carte = (t && t.closest) ? t.closest(".an-card") : null;
    const b = carte ? carte.querySelector(".an-img") : null;
    if (!b || b.querySelectorAll(".an-slide").length < 2) { boite = null; return; }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
    const r = b.getBoundingClientRect();
    if (x0 < r.left || x0 > r.right || y0 < r.top || y0 > r.bottom) { boite = null; return; }
    boite = b; axe = null;
  }

  function bouge(e) {
    if (!boite || !e.touches.length) return;
    const dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (axe === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;   // trop tôt pour décider
      axe = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axe === "y") { boite = null; return; }          // c'est un défilement de page
    }
    if (axe === "x" && e.cancelable) e.preventDefault();  // le geste nous appartient
  }

  function fin(e) {
    if (!boite) return;
    if (axe === "x") {
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 30) {
        anCardSlide(boite, dx < 0 ? 1 : -1);
        if (e.cancelable) e.preventDefault();   // pas d'ouverture d'annonce derrière
      }
    }
    boite = null; axe = null;
  }

  function annule() { boite = null; axe = null; }

  document.addEventListener("touchstart",  debut,  { passive: true });
  document.addEventListener("touchmove",   bouge,  { passive: false });
  document.addEventListener("touchend",    fin,    { passive: false });
  document.addEventListener("touchcancel", annule, { passive: true });
})();

// ---------- URL params helper ----------
function getParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

// ============================================================
// MODALE "Souscrire / Commander un pack" partagée Tarifs+Inspection
// ============================================================

// Catalogue des packs/services proposés
function computePacks() {
  const s = loadSiteSettings();
  return {
    // Packs Boost annonce (particuliers)
    photos:    { name:"Pack Photos+",          price:(isFeatureEnabled("pack_photos_paid") ? s.prix_photos_plus : 0),           kind:"boost",      cta:"Souscrire" },
    urgence:   { name:"Pack Urgence",          price:s.prix_urgence,               kind:"boost",      cta:"Souscrire" },
    remontada: { name:"Pack Remontada",        price:s.prix_remontada_hebdo_court, kind:"boost",      cta:"Souscrire" },
    // Inspections véhicule (réservé aux véhicules "Projet terminé / Bon")
    bronze:    { name:"Inspection Standard",   price:s.prix_inspection_bronze,     kind:"inspection", cta:"Commander", filter:"bon" },
    silver:    { name:"Inspection Premium",    price:s.prix_inspection_argent,     kind:"inspection", cta:"Commander", filter:"bon" },
    gold:      { name:"Inspection Complète",   price:s.prix_inspection_or,         kind:"inspection", cta:"Commander", filter:"bon" }
  };
}
let PACKS = computePacks();

// Les 3 formules du Pack Remontada (choisies au moment de la souscription)
function computeRemontada() {
  const s = loadSiteSettings();
  return {
    "Quotidien":   { price:s.prix_remontada_quotidien,   desc:"Remontée en tête de liste chaque jour pendant 30 jours" },
    "Hebdo court": { price:s.prix_remontada_hebdo_court, desc:"Remontée en tête de liste chaque semaine pendant 8 semaines" },
    "Hebdo long":  { price:s.prix_remontada_hebdo_long,  desc:"Remontée en tête de liste chaque semaine pendant 12 semaines" }
  };
}
let REMONTADA_FORMULES = computeRemontada();

let _currentPack = null;
let _currentPackKey = null;            // clé du pack courant ("remontada", "urgence"...)
let _packTypeFilter = null;            // v14 : "piece" ou "voiture" pour ne montrer que ces annonces dans openPackModal
let _currentFormule = "Hebdo court";   // formule Remontada sélectionnée
let _packTarget = "existing"; // "new" | "existing"
let _preSelectedAdId = null;  // si ?boost=<id> dans l'URL

// Prix unitaire courant : tient compte de la formule choisie pour le Pack Remontada
function getPackUnitPrice() {
  if (!_currentPack) return 0;
  if (_currentPackKey === "remontada") {
    return (REMONTADA_FORMULES[_currentFormule] || {}).price || _currentPack.price;
  }
  return _currentPack.price;
}

// Renvoie true si l'annonce a déjà, en cours, le pack actuellement sélectionné
function adAlreadyHasCurrentPack(ad) {
  if (!ad) return false;
  if (_currentPack && _currentPack.kind === "inspection") {
    // Une demande d'inspection est déjà en cours (non clôturée) pour cette annonce
    return loadMyInspections().some(r =>
      String(r.ad_id) === String(ad.id) && r.status !== "refused");
  }
  const opts = ad.options || [];
  if (_currentPackKey === "urgence")   return opts.some(o => o.indexOf("Pack Urgence") === 0);
  if (_currentPackKey === "remontada") return opts.some(o => o.indexOf("Pack Remontada") === 0);
  if (_currentPackKey === "photos")    return opts.some(o => o.indexOf("Pack Photos+") === 0);
  return false;
}

// Injecte la modale HTML une seule fois en bas du body
function injectPackModal() {
  if (document.getElementById("pack-modal")) return;
  const html = `
  <div class="modal-backdrop" id="pack-modal" onclick="if(event.target===this)closePackModal()">
    <div class="modal">
      <div class="modal-head">
        <h3 id="pm-title">Souscrire au pack</h3>
        <button class="close" onclick="closePackModal()" aria-label="Fermer">✕</button>
      </div>
      <div class="modal-body">
        <p class="text-muted" id="pm-intro" style="margin-bottom:14px;"></p>
        <div id="pm-formule-block" style="display:none;margin-bottom:18px;">
          <label class="form-label" style="font-size:14px;font-weight:600;">Choisissez votre formule de remontée :</label>
          <div id="pm-formule-list" style="margin-top:8px;"></div>
        </div>
        <div id="pm-garage-block" style="display:none;margin-bottom:18px;">
          <label class="form-label" style="font-size:14px;font-weight:600;">Garage partenaire où réaliser l'inspection :</label>
          <select id="pm-garage" style="width:100%;padding:9px 11px;border:1px solid var(--border);border-radius:6px;margin:6px 0;font-size:14px;">
            <option value="">Sélectionner un garage</option>
          </select>
          <div id="pm-garage-map" style="height:240px;border-radius:8px;overflow:hidden;z-index:1;"></div>
          <p class="form-hint" style="margin-top:4px;">Cliquez sur un marqueur de la carte pour choisir le garage.</p>
        </div>
        <div id="pm-inspection-mention" style="display:none;margin-bottom:16px;background:#fff8e8;border:1px solid #e6cf9a;border-radius:8px;padding:12px 14px;">
          <div id="pm-inspection-immob" style="background:#e0f2fe;border:1px solid #7dd3fc;border-radius:6px;padding:10px 12px;margin-bottom:10px;color:#075985;font-size:13px;line-height:1.55;">
            🕒 <strong>Temps d'immobilisation du véhicule</strong><br>
            <span id="pm-inspection-immob-text">—</span>
          </div>
          <strong style="font-size:13px;display:block;margin-bottom:6px;">⚠️ Ce que comprend — et ne comprend pas — l'inspection</strong>
          <p style="margin:0 0 7px;font-size:12.5px;line-height:1.55;color:#5a4a20;">
            L'inspection VoiturePrepa.fr est un <strong>constat de l'état apparent du véhicule</strong>
            réalisé à une date donnée, à partir des éléments visibles, accessibles et testables sans
            démontage. Le rapport décrit des observations : il ne constitue <strong>ni une
            certification, ni une garantie de bon fonctionnement</strong>, et ne se substitue pas à la
            garantie légale des vices cachés due par le vendeur. Il n'engage le garage que pour un
            examen réalisé avec soin et compétence.
          </p>
          <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.55;color:#5a4a20;">
            <li>La mention « Contrôlé par un professionnel » signifie que le véhicule a été vérifié selon une liste précise de points de contrôle — non qu'il est garanti.</li>
            <li>La responsabilité du garage s'arrête à la réalisation du contrôle ; la vente reste sous l'entière responsabilité du vendeur particulier.</li>
            <li>En clair : le garage ne garantit pas que le véhicule ne tombera pas en panne après la vente.</li>
          </ul>
        </div>
        <div class="pack-choice">
          <div class="pchoice" id="ch-new" onclick="selectPackTarget('new')">
            <div class="ico">➕</div>
            <strong id="pm-ch-new-title">Nouvelle annonce</strong>
            <small id="pm-ch-new-sub">Je vais déposer une annonce maintenant</small>
          </div>
          <div class="pchoice active" id="ch-existing" onclick="selectPackTarget('existing')">
            <div class="ico">📋</div>
            <strong id="pm-ch-existing-title">Annonce(s) déjà en ligne</strong>
            <small id="pm-ch-existing-sub">J'ai une ou plusieurs annonces actives</small>
          </div>
        </div>
        <div id="pm-existing-block">
          <label class="form-label" id="pm-pick-label" style="font-size:14px;">Sélectionnez la ou les annonces :</label>
          <div class="an-pick-list" id="pm-an-list"></div>
          <p id="pm-no-eligible" class="text-muted" style="font-size:13px;margin-top:8px;display:none;">
            Aucune de vos annonces actuelles ne remplit les conditions pour ce service.
          </p>
          <div class="total-box">
            <span class="lbl"><span id="pm-count">0</span> annonce(s) sélectionnée(s)</span>
            <span class="amt" id="pm-total">0,00 €</span>
          </div>
        </div>
        <div id="pm-new-block" style="display:none;">
          <div class="alert alert-info" style="margin:8px 0;">
            Vous allez être redirigé vers la page de dépôt d'annonce. Le service sera automatiquement
            associé après la publication.
          </div>
        </div>
        <p class="form-hint mt-2">💡 Paiement sécurisé via notre partenaire (Stripe / Mangopay).</p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" onclick="closePackModal()">Annuler</button>
        <button class="btn btn-primary" id="pm-confirm" onclick="confirmPack()">Continuer</button>
      </div>
    </div>
  </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
}

function openPackModal(packKey, typeFilter) {
  // v14 : garde flag de lancement
  const _flag = PACK_LAUNCH_FLAG[packKey];
  if (_flag && !isFeatureEnabled(_flag)) { alert(LAUNCH_DEV_MSG); return; }
  injectPackModal();
  _currentPack = PACKS[packKey];
  _currentPackKey = packKey;
  _packTypeFilter = typeFilter || null;
  if (!_currentPack) return;

  const isInspection = _currentPack.kind === "inspection";

  // Pack Remontada : choix de la formule (Quotidien / Hebdo court / Hebdo long)
  const formuleBlock = document.getElementById("pm-formule-block");
  if (packKey === "remontada") {
    _currentFormule = "Hebdo court"; // formule par défaut
    // v20 — Recompute les formules au cas où loadSiteSettings n'était pas pret au load initial
    try { REMONTADA_FORMULES = computeRemontada(); } catch (e) {}
    formuleBlock.style.display = "block";
    // v20 — Fond colore + titre prominent pour que le bloc choix ne passe pas inapercu
    formuleBlock.style.background = "#fff8e8";
    formuleBlock.style.border = "2px solid #f0c060";
    formuleBlock.style.borderRadius = "8px";
    formuleBlock.style.padding = "12px 14px";
    const fNames = Object.keys(REMONTADA_FORMULES || {});
    if (fNames.length === 0) {
      console.warn("[pack-modal] REMONTADA_FORMULES vide, fallback statique");
      // Fallback statique au cas ou loadSiteSettings echoue completement
      REMONTADA_FORMULES = {
        "Quotidien":   { price: 34.99, desc: "Remontée en tête de liste chaque jour pendant 30 jours" },
        "Hebdo court": { price: 9.99,  desc: "Remontée en tête de liste chaque semaine pendant 8 semaines" },
        "Hebdo long":  { price: 14.99, desc: "Remontée en tête de liste chaque semaine pendant 12 semaines" }
      };
    }
    document.getElementById("pm-formule-list").innerHTML =
      Object.keys(REMONTADA_FORMULES).map(name => {
        const f = REMONTADA_FORMULES[name];
        const active = name === _currentFormule;
        return `<div class="pm-formule${active ? ' active' : ''}" data-formule="${name}" onclick="selectRemontadaFormule('${name}')">
          <div class="pm-formule-radio"></div>
          <div class="pm-formule-info">
            <strong>${name} — ${(f.price || 0).toFixed(2).replace(".", ",")} €</strong>
            <span>${escHtml(f.desc)}</span>
          </div>
        </div>`;
      }).join("");
  } else {
    formuleBlock.style.display = "none";
    formuleBlock.style.background = "";
    formuleBlock.style.border = "";
    formuleBlock.style.padding = "";
  }

  // Inspection : choix du garage partenaire par le vendeur
  const garageBlock = document.getElementById("pm-garage-block");
  const inspMention = document.getElementById("pm-inspection-mention");
  if (isInspection) {
    garageBlock.style.display = "block";
    if (inspMention) inspMention.style.display = "block";
    // Affiche la durée d'immobilisation propre au pack choisi
    try {
      const inspKey = normInspKey(_currentPackKey);
      const niInfo = INSPECTION_NIVEAUX[inspKey];
      const immobTxt = niInfo && niInfo.immob ? niInfo.immob : "";
      const niLabel = niInfo && niInfo.formule ? (niInfo.formule + " — " + niInfo.niveau) : "Inspection";
      const txtEl = document.getElementById("pm-inspection-immob-text");
      if (txtEl) txtEl.innerHTML = `Pour la formule <strong>${niLabel}</strong>, prévoyez environ <strong>${immobTxt || "—"}</strong> d'immobilisation du véhicule au garage. Le rendez-vous est fixé avec le garage sélectionné après votre souscription.`;
    } catch(e) {}
    document.getElementById("pm-garage").innerHTML =
      `<option value="">Sélectionner un garage</option>` +
      getGarages().map(g => `<option value="${g.nom} — ${g.ville}">${g.nom} (${g.ville})</option>`).join("");
  } else {
    garageBlock.style.display = "none";
    if (inspMention) inspMention.style.display = "none";
  }

  refreshPackPriceDisplay();
  document.getElementById("pm-intro").textContent = isInspection
    ? "Pour quel véhicule souhaitez-vous commander cette inspection ?"
    : "À quelle annonce souhaitez-vous appliquer ce pack ?";
  document.getElementById("pm-ch-new-title").textContent = isInspection
    ? "Nouveau véhicule à vendre" : "Nouvelle annonce";
  document.getElementById("pm-ch-new-sub").textContent = isInspection
    ? "Je vais déposer une annonce et commander l'inspection" : "Je vais déposer une annonce maintenant";
  document.getElementById("pm-ch-existing-title").textContent = isInspection
    ? "Véhicule(s) déjà en ligne" : "Annonce(s) déjà en ligne";
  document.getElementById("pm-ch-existing-sub").textContent = isInspection
    ? "J'ai une ou plusieurs annonces de véhicules actives" : "J'ai une ou plusieurs annonces actives";
  document.getElementById("pm-pick-label").textContent = isInspection
    ? "Sélectionnez le(s) véhicule(s) à inspecter :" : "Sélectionnez la ou les annonces à booster :";

  // Filtre éventuel : inspection réservée aux véhicules en bon état
  let eligible = loadMyAds();
  if (_currentPack.filter === "bon") {
    eligible = eligible.filter(a => a.etat === "Projet terminé / Bon");
  }
  // v14 : filtre par type d'annonce (voiture / piece) — utilisé par les sous-onglets pro
  if (_packTypeFilter === "piece") {
    eligible = eligible.filter(a => a.type === "piece");
  } else if (_packTypeFilter === "voiture") {
    eligible = eligible.filter(a => a.type !== "piece");
  }
  const list = document.getElementById("pm-an-list");
  if (!eligible.length) {
    list.innerHTML = "";
    document.getElementById("pm-no-eligible").style.display = "block";
  } else {
    document.getElementById("pm-no-eligible").style.display = "none";
    list.innerHTML = eligible.map(a => {
      // Un pack déjà souscrit et en cours ne peut pas être repris une 2e fois
      const taken = adAlreadyHasCurrentPack(a);
      return `
      <label class="an-pick" data-id="${a.id}" style="${taken ? 'opacity:.6;background:#f4f4f4;cursor:not-allowed;' : ''}">
        <input type="checkbox" onchange="updatePackTotal()" ${taken ? 'disabled' : ''}>
        <img src="${a.img}" alt="">
        <div class="info">
          <strong>${escHtml(a.titre)}</strong>
          <span>${taken
            ? '✓ Pack déjà actif sur cette annonce'
            : ((a.prix||0).toLocaleString('fr-FR') + ' € · ' + (a.etat || a.cat || ''))}</span>
        </div>
      </label>`;
    }).join("");
  }

  _packTarget = "existing";
  selectPackTarget("existing");

  // Si l'utilisateur vient avec ?boost=<id> dans l'URL, on coche cette annonce
  if (_preSelectedAdId) {
    const cb = document.querySelector('#pm-an-list .an-pick[data-id="'+_preSelectedAdId+'"] input[type="checkbox"]');
    if (cb && !cb.disabled) { cb.checked = true; updatePackTotal(); }
  }

  document.getElementById("pack-modal").classList.add("open");
  document.body.style.overflow = "hidden";
  // v20 — Scroll au sommet du body de la modal pour s'assurer que le bloc choix
  // de formule Remontada soit immediatement visible (et pas cache sous l'ad picker)
  try {
    const _mb = document.querySelector("#pack-modal .modal-body");
    if (_mb) _mb.scrollTop = 0;
    const _modalWrap = document.querySelector("#pack-modal .modal");
    if (_modalWrap) _modalWrap.scrollTop = 0;
  } catch (e) {}

  // Inspection : carte de France interactive pour choisir le garage
  if (isInspection) initGarageMiniMap("pm-garage-map", "pm-garage");
}

function closePackModal() {
  const m = document.getElementById("pack-modal");
  if (m) m.classList.remove("open");
  document.body.style.overflow = "";
}

function selectPackTarget(target) {
  _packTarget = target;
  document.getElementById("ch-new").classList.toggle("active", target === "new");
  document.getElementById("ch-existing").classList.toggle("active", target === "existing");
  document.getElementById("pm-new-block").style.display = (target === "new") ? "block" : "none";
  document.getElementById("pm-existing-block").style.display = (target === "existing") ? "block" : "none";
}

function updatePackTotal() {
  const checked = document.querySelectorAll('#pm-an-list input[type="checkbox"]:checked');
  const n = checked.length;
  document.getElementById("pm-count").textContent = n;
  document.getElementById("pm-total").textContent = (n * getPackUnitPrice()).toFixed(2).replace(".", ",") + " €";
}

// Met à jour le titre (avec le prix de la formule) et recalcule le total
function refreshPackPriceDisplay() {
  if (!_currentPack) return;
  const isInspection = _currentPack.kind === "inspection";
  const priceStr = getPackUnitPrice().toFixed(2).replace(".", ",") + " €";
  const titleEl = document.getElementById("pm-title");
  if (titleEl) titleEl.textContent =
    (isInspection ? "Commander : " : "Souscrire au ") + _currentPack.name + " (" + priceStr + ")";
  updatePackTotal();
}

// Sélection d'une formule du Pack Remontada
function selectRemontadaFormule(name) {
  if (!REMONTADA_FORMULES[name]) return;
  _currentFormule = name;
  document.querySelectorAll("#pm-formule-list .pm-formule").forEach(el => {
    el.classList.toggle("active", el.dataset.formule === name);
  });
  refreshPackPriceDisplay();
}

function confirmPack() {
  // Libellé du pack, complété de la formule choisie pour le Pack Remontada
  const packLabel = _currentPack.name +
    (_currentPackKey === "remontada" ? " — formule " + _currentFormule : "");
  if (_packTarget === "new") {
    closePackModal();
    const param = (_currentPack.kind === "inspection" ? "inspection" : "pack");
    let url = "deposer.html?" + param + "=" + encodeURIComponent(_currentPack.name);
    if (_currentPackKey === "remontada") url += "&formule=" + encodeURIComponent(_currentFormule);
    window.location.href = url;
    return;
  }
  const checked = document.querySelectorAll('#pm-an-list input[type="checkbox"]:checked');
  if (!checked.length) {
    alert("Veuillez sélectionner au moins une annonce.");
    return;
  }
  const selectedAds = Array.from(checked).map(c => {
    const id = c.closest(".an-pick").dataset.id;
    return loadMyAds().find(a => a.id == id);
  }).filter(Boolean);
  const titres = selectedAds.map(a => "• " + a.titre).join("\n");
  const total = (selectedAds.length * getPackUnitPrice()).toFixed(2).replace(".", ",");

  // Souscription d'une inspection : choix du garage, paiement Stripe, puis demande de rendez-vous
  // v23 — Bascule sur Stripe Checkout via vpPay (au lieu de la modale simulee openPaymentModal)
  if (_currentPack.kind === "inspection") {
    const ni = INSPECTION_NIVEAUX[normInspKey(_currentPackKey)];
    const garage = (document.getElementById("pm-garage") || {}).value || "";
    if (!garage) {
      alert("Veuillez sélectionner le garage partenaire où réaliser l'inspection.");
      return;
    }
    const s = getSession();
    const montant = selectedAds.length * ni.prix;
    closePackModal();

    // Fonction d'application (creation des demandes + recette) — utilisee au retour Stripe
    function _applyInspections() {
      selectedAds.forEach(a => {
        addInspectionRequest({
          niveau: ni.niveau, formule: ni.formule, prix: ni.prix,
          vehicule: a.titre, ad_id: a.id,
          owner_email: (s && s.email) || "", owner_name: (s && (s.prenom || s.raison)) || "",
          source: "Annonce déjà en ligne", garage: garage, paid: true
        });
        addRevenue({ category:"inspection", label:"Inspection " + ni.niveau, amount:ni.prix, payer:(s && s.email) || "" });
      });
      showInspectionConfirmModal({
        niveau: ni.niveau,
        formule: ni.formule,
        total: total,
        immob: ni.immob || "",
        garage: garage || "",
        vehicules: selectedAds.map(a => a.titre || ("#" + a.id))
      });
    }

    // v23 — Pas de vpPay disponible (legacy) → fallback openPaymentModal
    if (typeof window.vpPay !== "function") {
      openPaymentModal(montant,
        "Inspection " + ni.niveau + " — " + selectedAds.length + " véhicule(s)",
        _applyInspections);
      return;
    }

    // Sauve l'etat pour le retour Stripe (cf. detectAfterInspectionPack)
    try {
      localStorage.setItem("voitureprepa_inspection_pending_v23", JSON.stringify({
        ts: Date.now(),
        niveau_key: normInspKey(_currentPackKey),
        niveau: ni.niveau,
        formule: ni.formule,
        prix_unit: ni.prix,
        immob: ni.immob || "",
        garage: garage,
        ad_ids: selectedAds.map(a => a.id),
        titres: selectedAds.map(a => a.titre),
        montant: montant,
        payer: (s && s.email) || "",
        payer_name: (s && (s.prenom || s.raison)) || ""
      }));
    } catch (e) { console.warn("save inspection pending KO", e); }

    window.vpPay({
      amount: montant,
      label: "Inspection " + ni.niveau + " — " + selectedAds.length + " véhicule(s)",
      kind: "inspection",
      metadata: {
        niveau: ni.niveau,
        garage: garage,
        ad_ids: selectedAds.map(a => a.id).join(","),
        source: "tarifs_inspection"
      },
      customer_email: (s && s.email) || "",
      success_path: location.pathname + "?after_inspection=ok",
      cancel_path:  location.pathname + "?after_inspection=cancel"
    });
    return;
  }

  // Souscription d'un pack de boost (Photos+, Urgence, Remontada) : paiement puis application
  const montant = selectedAds.length * getPackUnitPrice();
  const boostBadge = _currentPackKey === "urgence" ? "urgent"
                   : (_currentPackKey === "remontada" ? "premium" : null);
  closePackModal();

  // Fonction d'application du pack (commune au cas payant et gratuit)
  function _applyPack() {
    selectedAds.forEach(a => {
      if (adAlreadyHasCurrentPack(a)) return;
      const opts = (a.options || []).slice();
      opts.push(packLabel);
      const patch = { options: opts };
      if (boostBadge) {
        const bdg = (a.badges || []).slice();
        if (bdg.indexOf(boostBadge) === -1) bdg.push(boostBadge);
        patch.badges = bdg;
      }
      updateUserAd(a.id, patch);
      addRevenue({ category:"pack", label:packLabel, amount:getPackUnitPrice(), payer:(getSession() && getSession().email) || "" });
    });
    const photosNote = _currentPackKey === "photos"
      ? "\n\n📷 Pour ajouter vos photos supplémentaires, ouvrez « Modifier » sur l'annonce depuis « Mon compte »."
      : "";
    const totalLine = montant === 0
      ? "\n\n🎁 Pack offert au lancement — aucun paiement nécessaire."
      : "\n\nTotal payé : " + total + " €";
    alert("✅ " + packLabel + " appliqué à " + selectedAds.length + " annonce(s) :\n\n" + titres + totalLine + photosNote);
  }

  // v14 : si le pack est gratuit (Photos+ au lancement), on saute la modale de paiement
  if (montant === 0) { _applyPack(); return; }

  // v20 Lot 4b' — Paiement boost via Stripe Checkout (vpPay) au lieu de la modale simulee.
  const _sess = getSession();
  if (typeof window.vpPay !== "function") {
    openPaymentModal(montant, packLabel + " — " + selectedAds.length + " annonce(s)", _applyPack);
    return;
  }
  try {
    localStorage.setItem("voitureprepa_boost_pending_v20", JSON.stringify({
      ts: Date.now(),
      packKey: _currentPackKey,
      packLabel: packLabel,
      formule: (_currentPackKey === "remontada" ? _currentFormule : null),
      badge: boostBadge,
      ad_ids: selectedAds.map(a => a.id),
      titres: selectedAds.map(a => a.titre),
      montant: montant,
      unitPrice: getPackUnitPrice(),
      payer: (_sess && _sess.email) || ""
    }));
  } catch (e) { console.warn("save boost pending KO", e); }
  window.vpPay({
    amount: montant,
    label: packLabel + " — " + selectedAds.length + " annonce(s)",
    kind: "boost",
    metadata: {
      pack_key: _currentPackKey,
      ad_ids: selectedAds.map(a => a.id).join(","),
      ad_id: (selectedAds.length === 1 ? String(selectedAds[0].id) : ""),  // v26 — compat webhook bloc 3
      formule: (_currentPackKey === "remontada" ? _currentFormule : ""),     // v26 — cron-remontada lit pack_key/formule
      source: "tarifs_boost"
    },
    customer_email: (_sess && _sess.email) || "",
    success_path: location.pathname + "?after_boost_pack=ok",
    cancel_path:  location.pathname + "?after_boost_pack=cancel"
  });
}

// v20 — Detection retour Stripe pour souscription boost depuis tarifs/profil
async function detectAfterBoostPack() {
  const params = new URLSearchParams(location.search);
  const after = params.get("after_boost_pack");
  if (!after) return;
  // v20 — Si Stripe a renvoye un ?stripe_session colle apres notre param, on prend
  // juste le 1er segment avant un eventuel ? ou &
  var afterClean = String(after).split(/[?&]/)[0];
  // v20 — Attend que le cache Supabase soit charge avant d'appliquer le boost,
  // sinon loadMyAds() retourne [] (le cache _adsCache est lazy-loaded) et le
  // boost n'est jamais applique. On refresh explicitement la cache avant.
  if (afterClean === "ok" && typeof _refreshAdsCache === "function") {
    try { await _refreshAdsCache(); } catch (e) { console.warn("refresh ads cache KO", e); }
  }
  setTimeout(function () {
    var state = null;
    try { state = JSON.parse(localStorage.getItem("voitureprepa_boost_pending_v20") || "null"); } catch(e) {}
    if (!state) {
      try { history.replaceState(null, "", location.pathname); } catch(e) {}
      return;
    }
    if (afterClean === "ok") {
      var titres = (state.titres || []).map(function(t){ return "• " + t; }).join("\n");
      try {
        (state.ad_ids || []).forEach(function(id) {
          var ads = (typeof loadMyAds === "function") ? loadMyAds() : [];
          var a = ads.find(function(x){ return String(x.id) === String(id); });
          if (!a) {
            // Cache pas encore pret : on patch directement Supabase avec les nouvelles options
            if (typeof updateUserAd === "function") {
              var newOpts = [state.packLabel];
              var newBadges = state.badge ? ["pro", state.badge] : ["pro"];
              var fallbackPatch = { options: newOpts, badges: newBadges };
              // v20 — Pack Urgence/Remontada : remet la date de mise en ligne a maintenant
              // pour que l'annonce remonte en tete des resultats tries par date.
              if (state.packKey === "urgence" || state.packKey === "remontada") {
                fallbackPatch.created_at = new Date().toISOString();
              }
              updateUserAd(id, fallbackPatch);
            }
            return;
          }
          var opts = (a.options || []).slice();
          if (opts.indexOf(state.packLabel) === -1) opts.push(state.packLabel);
          var patch = { options: opts };
          if (state.badge) {
            var bdg = (a.badges || []).slice();
            if (bdg.indexOf(state.badge) === -1) bdg.push(state.badge);
            patch.badges = bdg;
          }
          // v20 — Pack Urgence/Remontada : remet la date de mise en ligne a maintenant
          // pour que l'annonce remonte en tete des resultats tries par date.
          if (state.packKey === "urgence" || state.packKey === "remontada") {
            patch.created_at = new Date().toISOString();
          }
          // v20 — Ecrit l'info paiement sur l'annonce pour pouvoir rembourser plus tard
          // (admin clique Refuser → /api/refund-stripe-session avec stripe_session_id).
          var sessId = params.get("stripe_session") || "";
          var perAdAmount = (Number(state.unitPrice) || (Number(state.montant) / Math.max(1, (state.ad_ids||[]).length)) || 0);
          // v26 — Pack Remontada : init compteurs pour cron-remontada (fallback si user revient avant webhook)
          var nowIsoBoost = new Date().toISOString();
          patch.payment = {
            required: true,
            status: "accepté",
            amount: perAdAmount,
            stripe_session_id: sessId,
            pack_key: state.packKey,
            paid_at: nowIsoBoost
          };
          if (state.packKey === "remontada") {
            var formule = state.formule || "Hebdo court";
            patch.payment.formule = formule;
            patch.payment.bumps_max = formule === "Quotidien" ? 30
                                    : formule === "Hebdo court" ? 8
                                    : 12;
            patch.payment.bumps_interval_hours = formule === "Quotidien" ? 24 : 168;
            patch.payment.bumps_done = 1;
            patch.payment.last_bump_at = nowIsoBoost;
          }
          patch.payment_status = "accepté";
          if (typeof updateUserAd === "function") updateUserAd(id, patch);
        });
      } catch (e) { console.warn("apply boost KO", e); }
      var totalStr = (Number(state.montant) || 0).toFixed(2).replace(".", ",");
      alert("Pack " + state.packLabel + " applique avec succes !\n\n" + titres +
            "\n\nTotal paye : " + totalStr + " EUR\n\nVotre boost est desormais actif.");
    } else if (afterClean === "cancel") {
      alert("Paiement annule. Aucun pack n'a ete applique a votre/vos annonce(s).");
    }
    try { localStorage.removeItem("voitureprepa_boost_pending_v20"); } catch(e) {}
    try { history.replaceState(null, "", location.pathname); } catch(e) {}
    if (afterClean === "ok") {
      setTimeout(function () {
        // v20 — Pack Photos+ : redirige vers l'edition de l'annonce pour permettre
        // a l'utilisateur d'ajouter ses photos supplementaires (le pack debloque
        // jusqu'a 10 photos). Au save, l'annonce repasse en attente de moderation.
        if (state && state.packKey === "photos" && state.ad_ids && state.ad_ids.length === 1) {
          location.href = "profil.html?edit_photos=" + encodeURIComponent(state.ad_ids[0]);
        } else {
          location.href = "profil.html";
        }
      }, 200);
    }
  }, 200);
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", detectAfterBoostPack);
  } else {
    detectAfterBoostPack();
  }
}

// v23 — Detection retour Stripe pour souscription Inspection (depuis tarifs/profil/annonce)
async function detectAfterInspectionPack() {
  const params = new URLSearchParams(location.search);
  const after = params.get("after_inspection");
  if (!after) return;
  const afterClean = String(after).split(/[?&]/)[0];
  if (afterClean === "ok" && typeof _refreshAdsCache === "function") {
    try { await _refreshAdsCache(); } catch (e) { console.warn("refresh ads cache KO", e); }
  }
  setTimeout(function () {
    let state = null;
    try { state = JSON.parse(localStorage.getItem("voitureprepa_inspection_pending_v23") || "null"); } catch(e) {}
    if (!state) {
      try { history.replaceState(null, "", location.pathname); } catch(e) {}
      return;
    }
    if (afterClean === "ok") {
      try {
        (state.ad_ids || []).forEach(function(id, i) {
          const titre = (state.titres || [])[i] || ("#" + id);
          if (typeof addInspectionRequest === "function") {
            addInspectionRequest({
              niveau: state.niveau,
              formule: state.formule,
              prix: state.prix_unit,
              vehicule: titre,
              ad_id: id,
              owner_email: state.payer || "",
              owner_name: state.payer_name || "",
              source: "Souscription depuis l'annonce",
              garage: state.garage || "",
              paid: true
            });
          }
          if (typeof addRevenue === "function") {
            addRevenue({
              category: "inspection",
              label: "Inspection " + state.niveau,
              amount: state.prix_unit,
              payer: state.payer || ""
            });
          }
        });
        // Affichage de la confirmation
        if (typeof showInspectionConfirmModal === "function") {
          const totalStr = (state.montant || 0).toFixed(2).replace(".", ",");
          showInspectionConfirmModal({
            niveau: state.niveau,
            formule: state.formule,
            total: totalStr,
            immob: state.immob || "",
            garage: state.garage || "",
            vehicules: state.titres || []
          });
        }
      } catch (e) { console.warn("apply inspection on Stripe return KO", e); }
    } else if (afterClean === "cancel") {
      // Pas d'inspection cree, on informe le user
      try {
        if (typeof vpAlert === "function") {
          vpAlert("Paiement annulé — votre demande d'inspection n'a pas été créée. Vous pouvez réessayer à tout moment.",
            { title: "Paiement annulé", emoji: "⚠️" });
        } else {
          alert("Paiement annulé — la demande d'inspection n'a pas été créée.");
        }
      } catch(e) {}
    }
    // Nettoie l'état + l'URL
    try { localStorage.removeItem("voitureprepa_inspection_pending_v23"); } catch(e){}
    try { history.replaceState(null, "", location.pathname); } catch(e) {}
  }, 200);
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", detectAfterInspectionPack);
  } else {
    detectAfterInspectionPack();
  }
}

// Détecte ?boost=<id> sur les pages où la modale est utilisée
function detectBoostParam() {
  const id = new URLSearchParams(location.search).get("boost");
  if (id) _preSelectedAdId = parseInt(id);
}


// ---------- Affichage dynamique des prix sur les pages vitrine ----------
function refreshPricesFromSettings() {
  PACKS = computePacks();
  REMONTADA_FORMULES = computeRemontada();
  INSPECTION_NIVEAUX = computeInspectionNiveaux();
}
function _fmtPrice(n) {
  const v = Number(n);
  const opts = (v % 1 !== 0)
    ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    : { maximumFractionDigits: 0 };
  return v.toLocaleString('fr-FR', opts);
}

function applyDisplayedPrices() {
  const s = loadSiteSettings();
  document.querySelectorAll('[data-price]').forEach(el => {
    const key = el.getAttribute('data-price');
    if (s[key] == null) return;
    const fmt = el.getAttribute('data-format') || '{value} €';
    el.innerHTML = fmt.replace('{value}', _fmtPrice(s[key]));
  });
  document.querySelectorAll('[data-price-range]').forEach(el => {
    const parts = el.getAttribute('data-price-range').split(',');
    if (parts.length < 2 || s[parts[0]] == null || s[parts[1]] == null) return;
    const fmt = el.getAttribute('data-format') || '{min} € à {max} €';
    el.innerHTML = fmt
      .replace('{min}', _fmtPrice(s[parts[0]]))
      .replace('{max}', _fmtPrice(s[parts[1]]));
  });
  document.querySelectorAll('[data-settings]').forEach(el => {
    let map;
    try { map = JSON.parse(el.getAttribute('data-settings')); } catch (e) { return; }
    let txt = el.getAttribute('data-format') || '';
    for (const ph in map) {
      const v = s[map[ph]];
      if (v != null) txt = txt.replace('{' + ph + '}', _fmtPrice(v));
    }
    el.innerHTML = txt;
  });
  document.querySelectorAll('option[data-launch-flag]').forEach(opt => {
    const flag = opt.getAttribute('data-launch-flag');
    if (!flag) return;
    if (!isFeatureEnabled(flag)) {
      const base = (opt.getAttribute('data-original-label') || opt.textContent || '').split('—')[0].trim();
      opt.textContent = (base || 'Pack') + ' — 🚧 en cours de développement';
      opt.disabled = true;
      opt.style.color = '#999';
    }
  });
}

// v21 — Modales bleues unifiées (vpAlert / vpConfirm) qui remplacent alert/confirm natifs
//   Conserve l'icône d'origine (✅, ⚠️, etc.) si le message commence par un emoji.
function _vpExtractLeadEmoji(msg) {
  if (typeof msg !== "string") return { emoji: "", rest: String(msg || "") };
  // Capture la première grappe d'emojis (couvre la majorité des emojis composés)
  const m = msg.match(/^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\uFE0F\u200D]*)\s*([\s\S]*)$/u);
  if (m) return { emoji: m[1], rest: m[2] };
  return { emoji: "", rest: msg };
}
function _vpEscapeHtml(s) {
  if (s == null) return "";
  return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function _vpBuildModal(opts) {
  opts = opts || {};
  const messageHtml = opts.messageHtml || _vpEscapeHtml(opts.message || "")
    .replace(/\n/g, "<br>");
  const lead = _vpExtractLeadEmoji(opts.message || "");
  const headerEmoji = opts.emoji || lead.emoji || "ℹ️";
  const headerTitle = opts.title || (opts.kind === "confirm" ? "Confirmation requise" : "Information");
  const okLabel = opts.okLabel || (opts.kind === "confirm" ? "OK" : "OK, j'ai compris");
  const cancelLabel = opts.cancelLabel || "Annuler";
  const showCancel = opts.kind === "confirm";

  const id = "vp-alert-modal-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
  const html = `
    <div id="${id}" style="
      position:fixed; inset:0; background:rgba(15,23,42,.55);
      display:flex; align-items:center; justify-content:center; z-index:99999;
      padding:16px; box-sizing:border-box;">
      <div style="
        background:#fff; border-radius:14px; max-width:520px; width:100%;
        box-shadow:0 18px 50px rgba(0,0,0,.25); overflow:hidden;
        font-family:system-ui,sans-serif;">
        <div style="background:linear-gradient(135deg,#1c4f86 0%,#2563eb 100%);
                    color:#fff; padding:16px 22px; display:flex; align-items:center; gap:12px;">
          <span style="font-size:22px; line-height:1;">${headerEmoji}</span>
          <div style="font-size:17px; font-weight:700; line-height:1.25;">${_vpEscapeHtml(headerTitle)}</div>
        </div>
        <div style="padding:18px 22px; font-size:14px; color:#1c2a3a; line-height:1.55;">
          ${messageHtml}
        </div>
        <div style="padding:14px 22px; border-top:1px solid #e2e8f0; text-align:right;
                    display:flex; gap:10px; justify-content:flex-end;">
          ${showCancel ? `<button type="button" data-vp-cancel
                    style="background:#e2e8f0; color:#1c2a3a; border:none; padding:9px 18px;
                           border-radius:8px; font-weight:600; font-size:14px; cursor:pointer;">
            ${_vpEscapeHtml(cancelLabel)}
          </button>` : ""}
          <button type="button" data-vp-ok
                  style="background:#1c4f86; color:#fff; border:none; padding:10px 22px;
                         border-radius:8px; font-weight:600; font-size:14px; cursor:pointer;">
            ${_vpEscapeHtml(okLabel)}
          </button>
        </div>
      </div>
    </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
  return document.getElementById(id);
}
// vpAlert : remplaçant non-bloquant d'alert() — retourne une Promise mais peut être ignorée
function vpAlert(message, opts) {
  return new Promise(resolve => {
    const modal = _vpBuildModal(Object.assign({ message: message, kind: "alert" }, opts || {}));
    const close = () => { try { modal.remove(); } catch(e){} resolve(true); };
    modal.querySelector("[data-vp-ok]").addEventListener("click", close);
    modal.addEventListener("click", e => { if (e.target === modal) close(); });
  });
}
// vpConfirm : remplaçant async de confirm() — usage : if (await vpConfirm("Sûr ?")) { ... }
function vpConfirm(message, opts) {
  return new Promise(resolve => {
    const modal = _vpBuildModal(Object.assign({ message: message, kind: "confirm" }, opts || {}));
    modal.querySelector("[data-vp-ok]").addEventListener("click", () => { modal.remove(); resolve(true); });
    modal.querySelector("[data-vp-cancel]").addEventListener("click", () => { modal.remove(); resolve(false); });
  });
}
// Monkey-patch window.alert pour utiliser la modale bleue (drop-in, aucun code à modifier)
//   IMPORTANT : confirm() reste natif car il est synchrone — utiliser vpConfirm() à la place.
if (typeof window !== "undefined" && !window._vpAlertPatched) {
  window._vpAlertPatched = true;
  window.alert = function(msg) { vpAlert(msg); };
}

// v21 — Modale custom de confirmation de paiement d'inspection (remplace alert())
//   Permet d'afficher tout le contenu (formule, véhicules, immobilisation, politique 48h)
//   dans une fenêtre dimensionnée pour ne jamais nécessiter de défilement.
function showInspectionConfirmModal(opts) {
  opts = opts || {};
  const niveau = opts.niveau || "";
  const formule = opts.formule || "";
  const total = opts.total != null ? opts.total : "0,00";
  const immob = opts.immob || "";
  const garage = opts.garage || "";
  const vehicules = Array.isArray(opts.vehicules) ? opts.vehicules : [];

  // Retire éventuellement une instance précédente
  try { const old = document.getElementById("vp-insp-confirm-modal"); if (old) old.remove(); } catch(e) {}

  const vehList = vehicules.length
    ? `<ul style="margin:6px 0 0;padding-left:22px;color:#1c2a3a;font-size:13.5px;line-height:1.5;">` +
      vehicules.map(v => `<li>${escHtml ? escHtml(v) : v}</li>`).join("") + `</ul>`
    : "";
  const immobLine = immob
    ? `<div style="background:#e0f2fe;border:1px solid #7dd3fc;border-radius:6px;padding:9px 11px;margin-top:10px;font-size:13px;color:#075985;">🕒 <strong>Temps d'immobilisation prévu :</strong> ${immob}</div>`
    : "";
  const garageLine = garage
    ? `<div style="font-size:13px;color:#475569;margin-top:6px;">🛠️ Garage choisi : <strong>${escHtml ? escHtml(garage) : garage}</strong></div>`
    : "";

  const html = `
    <div id="vp-insp-confirm-modal" style="
      position:fixed; inset:0; background:rgba(15,23,42,.55);
      display:flex; align-items:center; justify-content:center; z-index:99999;
      padding:16px; box-sizing:border-box;">
      <div style="
        background:#fff; border-radius:14px; max-width:560px; width:100%;
        box-shadow:0 18px 50px rgba(0,0,0,.25); overflow:hidden;
        font-family:system-ui,sans-serif;">
        <div style="background:linear-gradient(135deg,#1c4f86 0%,#2563eb 100%);
                    color:#fff; padding:18px 22px; display:flex; align-items:center; gap:10px;">
          <span style="font-size:24px;">✅</span>
          <div>
            <div style="font-size:18px; font-weight:700;">Inspection ${niveau} confirmée</div>
            <div style="font-size:13px; opacity:.92; margin-top:2px;">${formule} — Paiement de ${total} €</div>
          </div>
        </div>
        <div style="padding:18px 22px;">
          <div style="font-size:14px; color:#1c2a3a; font-weight:600;">
            Véhicule${vehicules.length > 1 ? "s" : ""} concerné${vehicules.length > 1 ? "s" : ""} :
          </div>
          ${vehList}
          ${garageLine}
          ${immobLine}
          <div style="background:#e8f4ff; border-left:4px solid #1c4f86; border-radius:6px;
                      padding:11px 13px; margin-top:14px; font-size:13px; color:#1c2a3a; line-height:1.55;">
            📅 <strong>Prochaine étape :</strong> vous serez notifié dès que des créneaux de
            rendez-vous seront proposés au garage choisi. Retrouvez le suivi dans
            <em>Mon compte → onglet Inspections</em>.
          </div>
          <div style="background:#fff8e8; border:1px solid #e6cf9a; border-radius:6px;
                      padding:11px 13px; margin-top:10px; font-size:12.5px; color:#5a4a20; line-height:1.55;">
            ⚠️ <strong>Engagement :</strong> en acceptant le créneau proposé, le vendeur
            s'engage à se présenter au rendez-vous à l'heure convenue. Toute séance annulée
            moins de 48 h à l'avance ou non honorée est facturée à hauteur de 30 % du tarif initial.
          </div>
        </div>
        <div style="padding:14px 22px; border-top:1px solid #e2e8f0; text-align:right;">
          <button type="button" onclick="document.getElementById('vp-insp-confirm-modal').remove()"
                  style="background:#1c4f86; color:#fff; border:none; padding:10px 22px;
                         border-radius:8px; font-weight:600; font-size:14px; cursor:pointer;">
            OK, j'ai compris
          </button>
        </div>
      </div>
    </div>`;
  document.body.insertAdjacentHTML("beforeend", html);
}

// ---------- Init on page load ----------
document.addEventListener("DOMContentLoaded", () => {
  applySeoOverrides();
  applyDisplayedPrices();
  if (typeof SKIP_CHROME === "undefined") {
    if (typeof PAGE_ACTIVE !== "undefined") renderHeader(PAGE_ACTIVE);
    else renderHeader();
    renderFooter();
  }
  // v15 : masque les liens admin pour les non-admins (footer)
  try { applyAdminLinksVisibility(); } catch(e) {}
  detectBoostParam();
  if (typeof _refreshLaunchFlagsFromDb === "function") _refreshLaunchFlagsFromDb();
  if (typeof _refreshAdsCache === "function") _refreshAdsCache();
  // v30 — Favoris : la base fait foi, le cache local n'est qu'un premier rendu.
  if (typeof _refreshFavsCache === "function") _refreshFavsCache();
  if (typeof _refreshInspectionsCache === "function") _refreshInspectionsCache();
  if (typeof _refreshGaragesCache === "function") _refreshGaragesCache();
  if (typeof _refreshReviewsCache === "function") _refreshReviewsCache();
  if (typeof _refreshTxnsCache === "function") _refreshTxnsCache();
  /* v29 — CORRECTION : le cache des conversations n'était initialisé nulle part
     au chargement d'une page. Il ne se remplissait qu'APRÈS l'envoi d'un
     message, si bien que le destinataire ne voyait jamais une conversation
     tant qu'il n'y écrivait pas lui-même — les données étaient pourtant
     correctement enregistrées côté serveur. */
  if (typeof _refreshThreadsCache === "function") _refreshThreadsCache();
  try { if (typeof bumpPerformanceAdsIfDue === "function") bumpPerformanceAdsIfDue(); } catch(e){}
  try { applyAdSlotsVisibility(); } catch(e){}
  // v29 — Statistiques de trafic : léger différé pour ne pas retarder l'affichage
  try { setTimeout(function(){ if (typeof trackPageView === "function") trackPageView(); }, 800); } catch(e){}
  if (typeof initPage === "function") initPage();
  // v28 — Anti-FOUC pages gated : révéler la page après initPage()
  // (gateLaunchPage l'a déjà fait si la page était gated, mais on couvre les autres cas).
  try { document.documentElement.classList.add('page-ready'); } catch(e){}
});
/* =====================================================================
   v31 — Installation du site sur l'écran d'accueil (PWA)
   ---------------------------------------------------------------------
   L'enregistrement est volontairement tardif (après le chargement complet)
   et entièrement optionnel : s'il échoue, ou si le navigateur ne le gère
   pas, le site fonctionne exactement comme avant. Aucun affichage, aucune
   donnée et aucun parcours ne dépendent de ce service worker.
   ===================================================================== */
(function () {
  try {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol !== "https:" && location.hostname !== "localhost") return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js")
        .catch(function (e) { console.warn("Service worker non enregistré :", e); });
    });
  } catch (e) { /* silencieux : jamais bloquant */ }
})();

/* =====================================================================
   v31 — Bandeau « Installer l'application »
   ---------------------------------------------------------------------
   Les navigateurs ne proposent quasiment jamais l'installation d'eux-mêmes :
   Chrome attend plusieurs visites espacées, et Safari ne propose rien du
   tout. Sans invitation visible, la fonction existe sans être utilisée.

   Deux cas, car les deux systèmes n'offrent pas les mêmes moyens :
   · Android : le navigateur nous confie une invitation d'installation
     (beforeinstallprompt) que l'on déclenche au clic — un vrai bouton.
   · iPhone : aucune interface n'existe côté Apple. On ne peut qu'expliquer
     le geste : Partager → Sur l'écran d'accueil.

   Garde-fous : rien ne s'affiche si l'application est déjà installée, si la
   personne a refusé dans les 60 derniers jours, ni dans l'administration.
   ===================================================================== */
(function () {
  const CLE_REFUS = "vp_install_refuse_le";
  const JOURS_AVANT_RELANCE = 60;
  let invitation = null;          // l'objet remis par Chrome

  function dejaInstallee() {
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
      if (navigator.standalone) return true;              // iOS
      if (new URLSearchParams(location.search).get("source") === "pwa") return true;
    } catch (e) {}
    return false;
  }
  function refuseRecemment() {
    try {
      const t = parseInt(localStorage.getItem(CLE_REFUS) || "0", 10);
      return t && (Date.now() - t) < JOURS_AVANT_RELANCE * 86400000;
    } catch (e) { return false; }
  }
  function estIOS() {
    const ua = navigator.userAgent || "";
    // iPadOS se fait passer pour un Mac : on le reconnaît à l'écran tactile
    return /iPad|iPhone|iPod/.test(ua) ||
           (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  function surMobile() {
    return window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
  }
  function pageAdmin() {
    return /\/admin(\.html)?(\?|#|\/|$)/.test(location.pathname);
  }

  function fermer(definitif) {
    const b = document.getElementById("vp-install");
    if (b) b.remove();
    if (definitif) { try { localStorage.setItem(CLE_REFUS, String(Date.now())); } catch (e) {} }
  }

  function afficher(mode) {    // mode : "android" ou "ios"
    if (document.getElementById("vp-install")) return;
    const b = document.createElement("div");
    b.id = "vp-install";
    b.className = "vp-install" + (mode === "ios" ? " ios" : "");
    b.innerHTML =
      '<img src="/assets/img/pwa/icone-192.png" alt="">' +
      '<div class="vp-install-txt">' +
        '<strong>Installer VoiturePrepa</strong>' +
        '<span>' + (mode === "ios"
          ? "Appuyez sur <b>Partager</b> ⬆ puis « <b>Sur l\'écran d\'accueil</b> »"
          : "Accès direct depuis votre écran d'accueil") + '</span>' +
      '</div>' +
      (mode === "ios"
        ? '<button type="button" class="vp-install-ok" data-ferme>J\'ai compris</button>'
        : '<button type="button" class="vp-install-ok" data-installe>Installer</button>') +
      '<button type="button" class="vp-install-x" data-ferme aria-label="Masquer">✕</button>';
    document.body.appendChild(b);

    b.querySelectorAll("[data-ferme]").forEach(function (el) {
      el.addEventListener("click", function () { fermer(true); });
    });
    const bInstall = b.querySelector("[data-installe]");
    if (bInstall) bInstall.addEventListener("click", async function () {
      if (!invitation) { fermer(false); return; }
      fermer(false);
      try {
        invitation.prompt();
        const choix = await invitation.userChoice;
        if (choix && choix.outcome !== "accepted") {
          try { localStorage.setItem(CLE_REFUS, String(Date.now())); } catch (e) {}
        }
      } catch (e) { console.warn("install", e); }
      invitation = null;
    });
  }

  // Android : le navigateur nous confie l'invitation, on la garde pour notre bouton
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    invitation = e;
    if (pageAdmin() || dejaInstallee() || refuseRecemment()) return;
    setTimeout(function () { afficher("android"); }, 2500);
  });

  // iPhone : aucune invitation n'existe, on explique le geste
  window.addEventListener("load", function () {
    if (!estIOS() || !surMobile()) return;
    if (pageAdmin() || dejaInstallee() || refuseRecemment()) return;
    setTimeout(function () { afficher("ios"); }, 3500);
  });

  // Installée pendant la visite : le bandeau n'a plus lieu d'être
  window.addEventListener("appinstalled", function () { fermer(false); invitation = null; });
})();

// v28 — Fallback safety : si JS plante, on révèle quand même la page après 2s.
try { setTimeout(function(){ document.documentElement.classList.add('page-ready'); }, 2000); } catch(e){}
