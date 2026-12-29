# Suivi Track O — Contrats, Évaluation IA & Frontend (`oussama`)

- **Branche** : `oussama`
- **Périmètre** : `policy-service/`, `assessment-service/`, `frontend/`, `protos/`, `.github/workflows/policy-service.yml`, `.github/workflows/assessment-service.yml`, `.github/workflows/frontend.yml`
- **Étapes** : 28 → 47

---

## Lancer en local

### Avec les vrais services (recommandé pour la démo)

Depuis la racine du dépôt :

```bash
docker compose up --build -d
```

| URL | Rôle |
| :--- | :--- |
| http://localhost:5173 | Application (Vite, proxy `/api` vers la gateway) |
| http://localhost:8000/docs | API Gateway (BFF) |
| http://localhost:8080/docs | policy-service (REST) — gRPC sur `:50051` |
| http://localhost:8082/docs | assessment-service (`AI_MODE=mock` par défaut) |
| http://localhost:16686 | Jaeger |

Comptes de démonstration : `jean` / `jean123` (assuré), `claire` / `claire123` (gestionnaire), `admin` / `admin123`.

### Frontend seul, sur données simulées (MSW)

```bash
cd frontend
npm ci
VITE_MOCK=1 npm run dev
```

### Tests du frontend

```bash
npm run lint && npm run typecheck && npm test          # 147 tests unitaires (Vitest)
npm run e2e                                             # Playwright sur MSW : parcours, axe, clavier
E2E_BASE_URL=http://localhost:5173 npx playwright test  # mêmes specs contre les vrais services
```

---

## Étapes et commits

### Backend contrats — `policy-service`

| Étape | Contenu | Commit |
| :--- | :--- | :--- |
| 28 | Configuration, erreurs RFC 9457, logs JSON | `a30c36f` |
| 29 | Contrat gRPC `protos/policy/v1/policy.proto` avec `buf lint` / `buf breaking` | `9915235` |
| 30 | Persistance PostgreSQL (SQLModel async + Alembic) | `2336a5e` |
| 31 | Concurrence optimiste `ETag` / `If-Match` (412 / 428) | `d0188b7` |
| 32 | Moteur de tarification + `POST /quotes`, bonus-malus français | `8a62630` |
| 33 | Serveur gRPC (`GetPolicy`, `CheckCoverage`) | `63db4c1` |
| 34 | Consommateur Redis Streams : sinistre responsable accepté → CRM × 1,25 (idempotent) | `a1deea5` |
| 35 | Statistiques, manifestes Kubernetes, CI | `c9e2444`, `e049d91` |

### Évaluation IA — `assessment-service`

| Étape | Contenu | Commit |
| :--- | :--- | :--- |
| 36 | Squelette, validation des photos, évaluation `mock` déterministe | `6549ed5` |
| 37 | Évaluation des dégâts par vision (Claude / Gemini, sortie structurée), fournisseur interchangeable | `25a61b9` |
| 38 | Score de fraude : Isolation Forest + règles explicables, historique du contrat via gRPC | `13cdc7f` |
| 39 | Persistance des évaluations et photos, PVC, CI | `3b367dc` |

### Frontend — `frontend/`

| Étape | Contenu | Commit |
| :--- | :--- | :--- |
| 40 | Vite + React + TypeScript + shadcn/ui, client API généré par Orval, MSW | `63e9e43` |
| 41 | Connexion, coque applicative par rôle, garde des routes ; services branchés sur l'infra compose commune | `f6543e1`, `bff5622` |
| 42 | Contrats, jauge bonus-malus, simulateur de tarif, édition admin avec `If-Match` | `12b10e9`, `fe02185` |
| 43 | Déclaration de sinistre en 4 étapes avec photos, pré-évaluation IA, envoi idempotent | `ff150bf`, `a759cbb` |
| 44 | Suivi en direct (SSE), chronologie, réponse aux demandes de précision | `639234b` |
| 45 | File du gestionnaire et poste de décision, raccourcis clavier, gestion du 409 | `5d12bd7` |
| 46 | Tableau de bord : indicateurs en direct, évolution sur 30 jours, graphiques accessibles | `39cd79f` |
| 47 | Parcours de bout en bout, accessibilité, performance, Kubernetes, CI | `2af4eee` |

---

## Étape 47 — qualité, e2e, déploiement

### Parcours de bout en bout (`e2e/golden-path.spec.ts`)

1. `jean` déclare un sinistre **responsable** avec **2 photos** sur un écran de téléphone.
2. `claire` l'ouvre dans la file et l'**accepte au clavier** (`A`, `Entrée`).
3. La page de `jean`, restée ouverte, passe à « Accepté » **sans rechargement**, avec la notification.
4. Le **bonus-malus** du contrat monte de 25 % et l'historique cite le sinistre.

Il passe contre les vrais services (gateway → claim-service → outbox → Redis Streams → SSE, et policy-service pour le bonus-malus) et sur les données simulées. En CI, le job `stack-e2e` démarre toute la pile avec `docker compose` (`AI_MODE=mock`) et lance les tests qui ont besoin des vrais services.

### Accessibilité

- **axe-core** (`e2e/a11y.spec.ts`) sur 19 écrans (pages, étapes du formulaire, boîtes de dialogue), en thème clair et sombre, sur téléphone et ordinateur : **76 combinaisons, 0 violation grave ou critique** (WCAG 2.2 AA).
- Corrigé grâce à ces tests : contraste des pastilles de statut en thème clair (passées de 3,9–4,4:1 à 5,2–6,3:1), étiquettes dans les segments de graphique, noms accessibles qui ne contenaient pas le texte visible (menu du compte, cartes de contrat).
- **Clavier** (`e2e/keyboard.spec.ts`) : sur 8 pages, chaque arrêt de tabulation est visible et montre le focus. Les parcours principaux se font entièrement au clavier (déclaration, file et décisions du gestionnaire, 5 dossiers traités sans souris dans `e2e/review.spec.ts`).

### Performance (build de production servi par nginx, vrais services)

| Page | Lighthouse mobile (4G lente simulée) | Lighthouse ordinateur |
| :--- | :--- | :--- |
| Connexion | Performance 93 · Accessibilité 100 · Bonnes pratiques 100 | 100 · 100 · 100 |
| Tableau de bord | 90 · 100 · 100 | 99 · 100 · 100 |
| Accueil assuré | 88 · 100 · 100 | — |
| Détail du contrat | 88 · 100 · 100 | — |
| File gestionnaire | — | 99 · 100 · 100 |

- Bundle initial : **159 Ko gzip** (objectif < 250 Ko), contre 202 Ko avant l'étape 47 : zod et react-hook-form ne sont plus chargés par la page de connexion, l'anglais est chargé à la demande, la boîte d'édition des contrats (admin) et la bibliothèque de graphiques sont dans leurs propres morceaux.
- Chaque route est découpée automatiquement (TanStack Router), les miniatures de photos sont en `loading="lazy"`.
- Accueil et détail du contrat restent à 88 sur mobile simulé : le reste du bundle initial est le socle (React DOM, routeur, cache de requêtes, i18n).

### Kubernetes (`frontend/k8s/`)

`Deployment` + `Service` `frontend:8080` (servi par la `HTTPRoute` de l'étape 22 sur `/`), `HorizontalPodAutoscaler` (2 → 4), `PodDisruptionBudget`, `ServiceAccount` sans jeton. Le conteneur nginx tourne en utilisateur 101, système de fichiers en lecture seule (`/tmp` en mémoire), sans capacités, profil seccomp `RuntimeDefault`. Ajouté au `kustomization.yaml` racine ; le rendu complet (73 objets) est validé par kubeconform : 56 valides, 0 invalide, 17 ressources Istio / Gateway API non vérifiables par schéma.

### Démo complète sur Minikube

Essai le 29/12/2026 : Minikube 1.39 (Kubernetes 1.37, 4 CPU, 6 Go), Istio 1.32 (profil `demo`), Gateway API 1.2.1, les 5 images construites localement et chargées avec `minikube image load`, accès par `kubectl -n auto-insurance port-forward svc/public-istio 8080:80`.

- Tous les pods démarrent avec leur sidecar (2/2), mTLS `STRICT`.
- Les 5 tests e2e « vrais services » passent contre `http://localhost:8080` (parcours complet avec hausse du bonus-malus, deux suivis en direct, conflit 409, tableau de bord).
- Zero-Trust : `api-gateway → claim-service` passe, `policy-service → claim-service` est bloqué (coupé par la `NetworkPolicy` avant d'atteindre Istio, donc un délai dépassé plutôt qu'un `403`).

Pour y arriver, quatre réglages hors du dépôt (voir « Points remontés à Monsef ») :

1. overlay Minikube copié hors du dépôt (cycle kustomize) ;
2. Istio installé avec le plugin CNI (`istioctl install --set profile=demo --set components.cni.enabled=true`), sinon le conteneur `istio-init` (root, `NET_ADMIN`) est refusé par Pod Security `restricted` ;
3. une `ConfigMap` `istio-gatewayclass-defaults` dans `istio-system` (label `gateway.istio.io/defaults-for-class: istio`) qui ajoute `seccompProfile: RuntimeDefault` au pod `public-istio`, refusé sinon ;
4. une `AuthorizationPolicy` qui autorise le port 80 du pod `public-istio` : `deny-all` s'applique aussi à la passerelle, et toute requête recevait `403 RBAC: access denied`.

### CI (`.github/workflows/frontend.yml`)

`check` (lint, types, dérive du client Orval, 147 tests, build) → `e2e` (Playwright sur MSW : parcours, axe, clavier) et `stack-e2e` (pile complète `docker compose`) → `image` (scan Trivy, push amd64 + arm64 sur `main`).

---

## Captures (vrais services)

| | |
| :---: | :---: |
| ![Connexion](oussama/01-login-mobile.png) | ![Accueil assuré](oussama/02-accueil-assure-mobile.png) |
| Connexion (téléphone) | Accueil de l'assuré |
| ![Photos](oussama/04-declaration-photos-mobile.png) | ![Vérification](oussama/05-declaration-verification-mobile.png) |
| Déclaration : check-list des photos | Déclaration : pré-évaluation IA et montant |
| ![Suivi](oussama/06-suivi-sinistre-mobile.png) | ![Contrat](oussama/03-contrat-bonus-malus-mobile.png) |
| Suivi du sinistre | Contrat et bonus-malus |

![File du gestionnaire](oussama/07-file-gestionnaire.png)
*File du gestionnaire : priorité, fraude, ancienneté (orange après 24 h, rouge après 48 h).*

![Poste de décision](oussama/08-poste-decision.png)
*Poste de décision : dossier et calcul de l'indemnisation, photos, analyse automatique (« Recommandation »).*

![Refus avec modèles](oussama/09-refus-modeles.png)
*Refus : motif obligatoire, modèles, `Ctrl + Entrée`.*

![Tableau de bord](oussama/10-tableau-de-bord.png)
*Tableau de bord (données réelles de l'environnement de test).*

![Tableau de bord, thème sombre](oussama/11-tableau-de-bord-sombre.png)

---

## Points remontés à Monsef

- **Overlays Kubernetes** : `k8s/overlays/minikube` et `k8s/overlays/cloud` déclarent `resources: ../../..` ; ce dossier contient l'overlay lui-même, et `kubectl kustomize` refuse avec « cycle detected ». `kubectl apply -k k8s/overlays/minikube` échoue donc. Piste : un dossier de base (par ex. `deploy/base/kustomization.yaml`) qui liste `k8s`, `service-mesh` et les `<service>/k8s`, référencé par la racine et par les overlays.
- **Pod Security `restricted` + Istio** : avec l'installation du README, `istio-init` est refusé et aucun pod ne démarre. Ajouter `--set components.cni.enabled=true` à `istioctl install` dans le README.
- **Passerelle `public-istio`** : le pod généré n'a pas de profil seccomp et est refusé par `restricted`. Corrigé par la `ConfigMap` de valeurs par défaut de la classe `istio` (ou `spec.infrastructure.parametersRef` sur la `Gateway`).
- **`deny-all` bloque l'entrée** : aucune règle n'autorise le trafic externe vers le pod `public-istio`, donc toute l'application répond `403 RBAC: access denied`. À ajouter dans `service-mesh/authz-allow.yaml` : une règle `ALLOW` avec `selector: gateway.networking.k8s.io/gateway-name: public` sur le port 80.
- **Premier démarrage de `claim-service`** : l'init `alembic-migrate` échoue si Postgres n'est pas encore prêt et reste bloqué en `Init:Error` ; il a fallu supprimer le pod. Une attente de Postgres dans l'init (ou des tentatives répétées) éviterait ça.
- **Script de démo, acte zero-trust** : sur Minikube, `policy-service → claim-service` est coupé par la `NetworkPolicy` (délai dépassé) avant qu'Istio ne réponde `403` ; le `403 RBAC: access denied` annoncé ne s'affiche que si la `NetworkPolicy` laisse passer.
- **Cache des indicateurs** : la gateway garde `dashboard:kpis` 30 s dans Redis ; un nouveau sinistre a mis 30,7 s à apparaître sur le tableau de bord. Supprimer la clé à la réception d'un événement sinistre rendrait la mise à jour immédiate.
- **Liste des sinistres** : `GET /claims` ne filtre que par `status` et `policyId` ; la file trie et pagine donc dans le navigateur. Des paramètres `sort`, `page`, `size`, `fraudLevel` permettraient de passer côté serveur sans changer l'interface.
- **Contrat OpenAPI de la gateway** : pas de corps de requête documenté pour les `POST` / `PUT` relayés, pas de paramètres de liste ; le frontend type ces appels depuis les contrats de `policy-service` et `assessment-service`.
- **Limitation des connexions** : la limite lit l'IP dans `X-Forwarded-For`, que le client contrôle.
- **Date d'incident** : claim-service compare avec la date UTC ; juste après minuit en France, la date du jour est refusée.
