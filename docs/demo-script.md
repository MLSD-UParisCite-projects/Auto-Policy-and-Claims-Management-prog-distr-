# Script de Soutenance — Démonstration 10 minutes (Monsef & Oussama)

Ce scénario déroule en **10 minutes** un parcours complet de bout en bout — du clic de l'assuré jusqu'au Bonus-Malus, aux traces OpenTelemetry, au Chaos Engineering et au graphe Zero-Trust Kiali.

---

## Checklist avant de monter sur scène

### H-24 (Préparation)
- [ ] Les deux branches (`monsef` + `oussama`) sont fusionnées sur `main` et taguées **`v2.0.0`**.
- [ ] 4 photos d'accident de test prêtes dans un dossier local (ex: `frontend/e2e/fixtures/{front,rear,side,closeup}.jpg`).
- [ ] Vérifier `AI_MODE=mock` prêt en secours si l'API Vision externe a un quota ou latence réseau.
- [ ] Captures de secours dans `docs/screenshots/` (Jaeger, Kiali, Chaos, Cloud) au cas où le Wi-Fi coupe ; captures de l'interface dans [`docs/suivi/oussama/`](suivi/oussama/).

### H-15 min (Onglets ouverts)
1. **Fenêtre navigateur 1 (Assuré)** : ouverte sur l'app (`http://<URL>/`) — prêt à se connecter en **`jean` / `jean123`**.
2. **Fenêtre navigation privée 2 (Expert)** : ouverte sur l'app (`http://<URL>/`) — connectée en **`claire` / `claire123`**.
3. **Onglet 3** : **Jaeger UI** (`http://localhost:16686`).
4. **Onglet 4** : **Kiali** (`istioctl dashboard kiali` → Graph → namespace `auto-insurance`, cocher *Traffic Animation* & *Security / mTLS*).
5. **Terminal prêt** : à la racine du repo, prêt à exécuter `./scripts/chaos-demo.sh abort` et le test Zero-Trust `403`.

---

## Déroulé chronométré (8 actes — 10 minutes)

### Acte 1 `[00:00 – 01:00]` — Architecture & Authentification sécurisée *(Monsef)*
- **À l'écran** : schéma Mermaid du [`README.md`](../README.md) puis écran de login.
- **Actions** :
  1. Se connecter en **`jean` / `jean123`** (client `CLI-001`).
  2. Ouvrir DevTools → *Application → Cookies* : montrer le cookie JWT **`httpOnly`** (inaccessible au JS).
  3. Mentionner le **rate-limit Redis** (5 tentatives/min/IP) et le middleware **anti-spoofing** qui supprime tout `X-User-Role` forgé par le client.
- **Message clé jury** : *« Un seul point d'entrée (Gateway API + BFF), zéro CORS, authentification stateless et isolation stricte des données client. »*

---

### Acte 2 `[01:00 – 02:30]` — Déclaration de sinistre (FNOL) avec photos & Idempotence *(Oussama + Monsef)*
- **À l'écran** : Fenêtre 1 (`jean`) → *Mes Polices* (noter le **Bonus-Malus initial** de `POL-2026-001`, ex. `1.00`) → bouton **Déclarer un sinistre**.
- **Actions** :
  1. Assistant en 4 étapes (pensé pour le téléphone) : **Contrat** `POL-2026-001` → **Que s'est-il passé ?** (date d'hier, « Responsable : **Oui** » pour déclencher le Bonus-Malus à l'Acte 6, description guidée par les boutons « Où ? / Quoi ? / Blessés ? »).
  2. **Photos** : ajouter `front.jpg` et `side.jpg` dans la check-list (Avant, Arrière, Côté endommagé, Gros plan). Les photos sont compressées dans le navigateur et la **pré-évaluation IA démarre toute seule** (« Analyse terminée. »).
  3. **Vérifiez et envoyez** : le montant est prérempli avec le milieu de l'estimation ; saisir `1 800 €`, puis **Envoyer ma déclaration** (on peut double-cliquer : un seul dossier est créé).
- **Message clé jury** : *« Le frontend génère un `Idempotency-Key` UUID : même si l'utilisateur clique deux fois ou perd la 4G, PostgreSQL garantit un seul dossier `CLM-2026-NNNNNN` sans doublon. Et `claim-service` a interrogé `policy-service` en **gRPC `CheckCoverage`** (deadline 2s) pour vérifier la garantie et calculer la franchise. »*

---

### Acte 3 `[02:30 – 03:45]` — Pré-évaluation IA & Détection de fraude *(Oussama)*
- **À l'écran** : la carte « Pré-évaluation automatique » de l'étape Vérification (pièces détectées, gravité, fourchette, avertissements de qualité photo, mention « Estimation seulement »).
- **Points à montrer** :
  - Pièces endommagées identifiées, sévérité, fourchette de réparation estimée (Vision IA Claude/Gemini ou moteur déterministe `mock`).
  - **Score de fraude** (Isolation Forest + règles red-flags) enrichi en **gRPC** par l'historique de la police (`policy-service`).
- **Message clé jury** : *« L'IA est consultative : elle accélère le travail et détecte les signaux faibles, sans jamais prendre seule une décision financière à risque. »*

---

### Acte 4 `[03:45 – 05:00]` — Triage STP & Revue par l'expert *(Monsef + Oussama)*
- **À l'écran** : basculer sur la **Fenêtre 2 (`claire` — Expert)**, côte à côte avec la **Fenêtre 1 (`jean`)**.
- **Actions** :
  1. Expliquer les **3 règles de triage** dans `claim-service/domain/triage.py` :
     - Petit sinistre sain (`fraude < 0.3`, indemnisation `≤ 500 €`, photos cohérentes, pas de revue humaine demandée par l'IA) → **STP automatique (`APPROVED`)**.
     - Risque fraude élevé (`fraude ≥ 0.70`) → priorité **`HIGH`** (`UNDER_REVIEW`).
     - Sinistre standard (notre cas `1 800 €`) → priorité **`NORMAL`** (`UNDER_REVIEW`), avec dégradation gracieuse si l'IA est hors ligne.
  2. Sur l'écran de `claire` (**File des sinistres**, triée par priorité puis ancienneté, ancienneté orange après 24 h et rouge après 48 h) : ouvrir le dossier avec `Entrée`. Le poste de décision montre en 3 colonnes le dossier + le calcul de l'indemnisation (déclaré − franchise, plafonné), les photos (zoom, flèches) et l'**analyse automatique** (« Recommandation », jamais « Décision » : score de fraude, signaux, écarts vs dossiers habituels).
  3. Appuyer sur **`A`** puis `Entrée` pour **Accepter** (`POST /api/v1/claims/{id}/transitions`) : le dossier suivant s'ouvre aussitôt. Montrer aussi `?` (raccourcis) et `R` (refus avec modèles de motif).
  4. *(Option)* Ouvrir le même dossier dans un second onglet `claire` et décider des deux côtés : le second reçoit un **409**, la file revient à l'état serveur et un message indique « déjà traité par un collègue ».

---

### Acte 5 `[05:00 – 06:00]` — Mise à jour temps réel via SSE *(Monsef)*
- **À l'écran** : **Fenêtre 1 (`jean`)**, visible en même temps que le clic de `claire`.
- **Effet direct** : sans recharger la page, le statut du sinistre de `jean` passe instantanément de **`UNDER_REVIEW`** à **`APPROVED`** et la nouvelle entrée apparaît dans la timeline !
- **Message clé jury** : *« `claim-service` écrit le changement d'état et l'événement CloudEvents dans la **même transaction PostgreSQL** (pattern Transactional Outbox). Le relais pousse dans Redis Streams `claims.events`, et `api-gateway` diffuse en **Server-Sent Events** filtré par `clientId` avec reprise `Last-Event-ID`. »*

---

### Acte 6 `[06:00 – 07:00]` — Mise à jour asynchrone du Bonus-Malus & KPIs *(Oussama + Monsef)*
- **À l'écran** :
  1. Retourner sur la police `POL-2026-001` : le **coefficient Bonus-Malus (CRM)** a automatiquement été majoré de **+25 %** (`× 1.25`, règle du Code des assurances français) suite au sinistre responsable approuvé — **sans aucun couplage HTTP direct** entre `claim-service` et `policy-service` !
  2. Ouvrir le **Tableau de bord** (`claire` ou `admin` → `GET /api/v1/dashboard/kpis`) : sinistres ouverts, traitement automatique, délai moyen, **ratio sinistres / primes**, bonus-malus moyen, avec l'évolution sur 30 jours ; graphiques par jour / statut / niveau de fraude et « Estimation IA face au montant accepté », chacun avec sa **vue tableau** (accessibilité). Stats agrégées en parallèle (`asyncio.gather`) + cache Redis 30 s (d'où jusqu'à 30 s de délai avant qu'un nouveau sinistre apparaisse).

---

### Acte 7 `[07:00 – 08:15]` — Trace distribuée OpenTelemetry dans Jaeger *(Monsef)*
- **À l'écran** : **Onglet 3 (Jaeger UI)**.
- **Actions** :
  1. Sélectionner le service `api-gateway` → **Find Traces** → ouvrir la trace du `POST /api/v1/claims`.
  2. Montrer sur une seule frise temporelle :
     `api-gateway (HTTP)` → `claim-service (HTTP)` → `gRPC CheckCoverage (policy-service)` → `PostgreSQL` → `Redis Streams (W3C traceparent)`.
  3. Montrer brièvement un log JSON contenant le même `trace_id`.

---

### Acte 8 `[08:15 – 10:00]` — Chaos Engineering, Kiali & Zero-Trust *(Monsef)*
- **À l'écran** : **Terminal** + **Onglet 4 (Kiali)** côte à côte.
- **Actions** :
  1. Lancer en direct (ou montrer le résultat enregistré dans [`docs/resilience.md`](resilience.md)) :
     ```bash
     BASE_URL=http://<GATEWAY_IP> DURATION=15s ./scripts/chaos-demo.sh abort
     ```
  2. Dans **Kiali**, montrer :
     - Les **cadenas mTLS `STRICT`** sur toutes les liaisons inter-services.
     - L'arête rouge/orange apparaissant sur `policy-service` (30 % d'erreurs 503 injectées) pendant que le taux de succès client reste **> 98 %** grâce aux retries Envoy et au Circuit Breaker (`outlierDetection`).
  3. Conclure en rappelant la **défense Zero-Trust 3 couches** (Istio `AuthorizationPolicy` + K8s `NetworkPolicy` + PSA `restricted`) : un appel non autorisé `policy-service → claim-service` est immédiatement bloqué avec **`403 RBAC: access denied`**.

---

## Plan B (en cas de coupure réseau le jour J)

1. Tout le parcours **Actes 1 à 7** fonctionne **100 % hors-ligne** en local avec `docker compose up` et `AI_MODE=mock` (y compris Postgres, Redis Streams, SSE, Bonus-Malus et Jaeger sur `http://localhost:16686`).
2. Pour l'**Acte 8** (Chaos / Kiali / Cloud), basculer sur les chiffres mesurés et captures enregistrés dans [`docs/resilience.md`](resilience.md) et [`docs/cloud.md`](cloud.md).
