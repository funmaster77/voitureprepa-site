/* =====================================================================
   VoiturePrepa.fr — Service worker
   ---------------------------------------------------------------------
   OBJECTIF : permettre l'installation du site sur l'écran d'accueil et
   afficher une page correcte en l'absence de connexion.

   PARTI PRIS : « RÉSEAU D'ABORD », sur TOUT.
   ---------------------------------------------------------------------
   Un service worker classique sert d'abord sa copie locale, pour aller plus
   vite. C'est aussi le piège le plus courant : après une mise en ligne, des
   visiteurs continuent de voir l'ancienne version pendant des jours, sans
   comprendre pourquoi, et sans qu'un simple rechargement n'y change rien.

   Ici, chaque requête part donc sur le réseau. Le cache n'intervient que si
   le réseau échoue. Conséquence : le site affiché est TOUJOURS celui qui
   vient d'être déployé. On perd le gain de vitesse théorique ; on gagne
   l'assurance de ne jamais servir une page périmée — ce qui, sur un site
   d'annonces mis à jour plusieurs fois par semaine, vaut bien plus.

   POUR TOUT DÉSACTIVER en cas de problème : voir la fin de ce fichier.
   ===================================================================== */

const VERSION = "vp-v1";
const CACHE = "voitureprepa-" + VERSION;

/* Seuls des fichiers stables sont conservés : l'habillage et la page de repli.
   Aucune page d'annonce, aucune donnée : elles changent trop souvent. */
const RESSOURCES_DE_BASE = [
  "/hors-ligne.html",
  "/assets/css/style.css",
  "/assets/img/logo.png",
  "/assets/img/pwa/icone-192.png"
];

self.addEventListener("install", (e) => {
  // Prend la main sans attendre la fermeture des onglets ouverts
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      // addAll échoue en bloc si un seul fichier manque : on tolère les absences
      Promise.allSettled(RESSOURCES_DE_BASE.map((u) => c.add(u)))
    )
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((noms) => Promise.all(
        noms.filter((n) => n.startsWith("voitureprepa-") && n !== CACHE)
            .map((n) => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;

  // On ne touche qu'aux lectures de notre propre site.
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // Supabase, cartes, polices : laissés au navigateur

  e.respondWith(
    fetch(req)
      .then((rep) => {
        // Copie conservée uniquement pour le mode hors ligne
        if (rep && rep.ok && rep.type === "basic") {
          const copie = rep.clone();
          caches.open(CACHE).then((c) => c.put(req, copie)).catch(() => {});
        }
        return rep;
      })
      .catch(() =>
        caches.match(req).then((cache) => {
          if (cache) return cache;
          // Page demandée et introuvable en cache : écran « hors connexion »
          if (req.mode === "navigate") return caches.match("/hors-ligne.html");
          return new Response("", { status: 504, statusText: "Hors connexion" });
        })
      )
  );
});

/* Permet à la page de demander une désinstallation propre du worker. */
self.addEventListener("message", (e) => {
  if (e.data === "vp-desinstaller") {
    self.registration.unregister()
      .then(() => caches.keys())
      .then((noms) => Promise.all(noms.map((n) => caches.delete(n))));
  }
});

/* =====================================================================
   PROCÉDURE DE RETRAIT
   ---------------------------------------------------------------------
   Si ce service worker pose le moindre problème, remplacer TOUT le contenu
   de ce fichier par les quatre lignes ci-dessous, puis le mettre en ligne.
   Les navigateurs le récupéreront, se désinscriront d'eux-mêmes et videront
   leur cache. Le site redeviendra un site classique, sans rien casser.

     self.addEventListener("install", () => self.skipWaiting());
     self.addEventListener("activate", (e) => {
       e.waitUntil(self.registration.unregister()
         .then(() => caches.keys())
         .then((n) => Promise.all(n.map((c) => caches.delete(c)))));
     });
   ===================================================================== */
