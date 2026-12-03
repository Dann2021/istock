# Structure et Fonctionnement du Projet — Valmont Gestion

Ce document décrit l'architecture complète de **Valmont Gestion** (gestion commerciale multi-secteurs, point de vente en FCFA / XAF, facturation PDF, stocks, achats, traçabilité et console éditeur multi-magasins) ainsi que le rôle exact de chaque fichier **frontend** et **backend**, afin de faciliter toute évolution future.

---

## 1. Vue d'ensemble de l'architecture

L'application repose sur deux services principaux orchestrés en développement (ou via Docker en production) :

```text
+-------------------------------------------------------------------+
| Navigateur / PWA (React 19 + Vite + Tailwind v4 + TanStack Query) |
+---------------------------------+---------------------------------+
                                  | HTTP /api/* + SPA (port 3000)
                                  v
+-------------------------------------------------------------------+
| Serveur Frontal Node/Express (`server.ts` - port 3000)            |
|  - Sert le frontend (Vite middleware en dev, `dist/` en prod)     |
|  - Reverse-proxy transparent `/api/*` -> FastAPI (`127.0.0.1:8015`)|
|  - Auto-installe `.venv` et lance Redis local / FastAPI au besoin |
+---------------------------------+---------------------------------+
                                  | HTTP JSON + JWT Bearer (port 8015)
                                  v
+-------------------------------------------------------------------+
| Backend Python FastAPI (`backend/main.py` - port 8015)            |
|  - Modèles & validation : SQLModel + Pydantic v2 (`models.py`)    |
|  - Auth : Access JWT (15 min) + Refresh Token rotatif (30 j)      |
|  - Cache : Redis (`vg:*`) avec repli automatique en mémoire       |
|  - Base : SQLite (`data/electrostock.db`) ou PostgreSQL           |
+-------------------------------------------------------------------+
```

### Principes transversaux clés
- **Isolation multi-magasins (`magasin_id`)** : chaque requête métier extrait `magasin_id` et `role` depuis le JWT vérifié (`backend/deps.py`), jamais depuis le corps envoyé par le client.
- **Contrôle d'accès par rôle (RBAC)** :
  - `patron` : accès total au magasin, paramètres fiscaux/facture, gestion équipe/salaires, renouvellement de licence.
  - `gerant` : gestion des articles, achats, fournisseurs, dépenses, mouvements, traçabilité et exports.
  - `vendeur` (`Caisse / Vendeur`) : encaissement au comptoir, gestion des clients et consultation de **ses propres ventes uniquement**. Les prix d'achat (`prix_achat`), marges/bénéfices (`benefice`) et valorisations de stock à l'achat sont strictement masqués côté serveur et dans le PDF.
  - `editeur` : super-admin séparé accédant uniquement aux routes `/api/editeur/*` pour créer/suspendre/supprimer des magasins et gérer les licences.
- **Mode lecture seule si licence expirée** : la dépendance FastAPI `require_active_license` bloque toute écriture métier dès qu'une licence expire ou est révoquée tout en laissant la consultation et le renouvellement accessibles.
- **Journal d'audit immuable** : chaque action critique insère une ligne JSON avant/après dans `journal` (protégé par triggers SQL empêchant `UPDATE` et `DELETE`).

---

## 2. Fichiers à la racine du projet

| Fichier | Rôle et fonctionnement |
| --- | --- |
| `package.json` | Dépendances JS/TS (React 19, Vite 8, Tailwind v4, jsPDF, TanStack Query/Table, Recharts, Lucide) et scripts (`dev`, `build`, `lint`, `test`). |
| `server.ts` | Point d'entrée Node/Express sur le port `3000`. En dev, monte Vite en mode middleware (`appType: 'spa'`) ; en prod, sert `dist/`. Proxifie `/api/*` vers FastAPI (`BACKEND_HOST:BACKEND_PORT`). En l'absence de `EXTERNAL_BACKEND=true`, vérifie/crée `.venv`, démarre `redis-server` si installé et supervise `python -m backend.main`. |
| `vite.config.ts` | Configuration Vite + React + Tailwind CSS v4 + alias `@` -> racine + plugin PWA (`vite-plugin-pwa`, manifeste, Service Worker Workbox `NetworkFirst` sur `/api/*`). |
| `tsconfig.json` | Configuration TypeScript stricte côté frontend. |
| `index.html` | Page HTML racine, métadonnées SEO/PWA, thème sombre par défaut (`data-theme="dark"`), polices Google (`Plus Jakarta Sans`, `Public Sans`, `JetBrains Mono`). |
| `metadata.json` | Nom, description et métadonnées de l'application AI Studio. |
| `components.json` | Configuration shadcn/ui (chemins d'alias et style des composants). |
| `.env.example` | Modèle des variables d'environnement (`DATABASE_URL`, `REDIS_URL`, `REDIS_ENABLED`, `AUTH_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `EDITOR_ADMIN_PASSCODE`, `DEVISE_DEFAUT`, `APP_URL`, `BACKEND_PORT`). |
| `Dockerfile` | Image Docker Node.js pour le frontal / proxy Express (utilise `dist/` en production avec `EXTERNAL_BACKEND=true`). |
| `backend/Dockerfile` | Image Docker Python 3.11 slim autonome pour le backend FastAPI (`uvicorn backend.main:app --port 8015`). |
| `docker-compose.yml` | Stack complète optionnelle avec 3 services : `redis` (Redis 7 Alpine), `backend` (FastAPI) et `frontend` (Express + build React). |
| `.dockerignore` | Exclut `.venv`, `node_modules`, bases locales et caches lors des builds Docker. |
| `ARCHITECTURE.md` | Synthèse initiale de la base de données et des endpoints REST. |
| `structure.md` | Présent guide détaillé fichier par fichier pour la maintenance et l'extension du projet. |

---

## 3. Structure du Backend Python (`backend/`)

### 3.1 Couche socle & sécurité

- **`backend/__init__.py`** : Marqueur de package Python pour permettre les imports `backend.*`.
- **`backend/config.py`** : Charge `.env` (via `python-dotenv` si présent), définit les constantes (`DATABASE_URL`, `REDIS_URL`, `REDIS_ENABLED`, `AUTH_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `EDITOR_ADMIN_PASSCODE`, `DEVISE_DEFAUT`, `BACKEND_PORT`). Génère ou réutilise une clé secrète persistée dans `data/.auth_secret` si `AUTH_SECRET` n'est pas défini.
- **`backend/models.py`** : Cœur des schémas **SQLModel / Pydantic v2** :
  - **15 tables SQL** : `User`, `EditeurConfig`, `Magasin` (incluant `email`, `nif_rccm`, `pied_facture`, `taux_tva`), `Licence`, `Employe`, `Categorie`, `Fournisseur`, `Client` (incluant `email`, `adresse`), `Article`, `Vente` (incluant `montant_recu`, `monnaie_rendue`, `note`), `Ligne`, `Achat`, `AchatLigne`, `Mouvement`, `Depense`, `Journal`, `RefreshTokenRecord`.
  - **Schémas de requête/réponse API** : `ConnexionRequest`, `OnboardingRequest`, `ChangePasswordRequest`, `MagasinUpdateRequest`, `ClientPayloadRequest`, `ArticlePayloadRequest`, `VenteCreateRequest`, `AchatCreateRequest`, `DepenseCreateRequest`, `EditeurCreateMagasinRequest`, `SanteResponse`, etc.
- **`backend/database.py`** :
  - `create_db_engine(database_url)` : crée le moteur SQLAlchemy/SQLModel (avec `PRAGMA journal_mode=WAL` et `PRAGMA foreign_keys=ON` sur SQLite, ou pool `pool_pre_ping=True` sur PostgreSQL).
  - `init_schema(engine)` : crée les tables manquantes (`SQLModel.metadata.create_all`), exécute `_apply_schema_migrations()` pour ajouter sans perte les nouvelles colonnes sur une base existante (`ALTER TABLE ... ADD COLUMN`), et installe les triggers d'immuabilité sur `journal` (`trg_journal_no_update`, `trg_journal_no_delete`).
- **`backend/security.py`** :
  - Hashage des mots de passe par `hashlib.scrypt` + sel aléatoire et vérification en temps constant (`hmac.compare_digest`).
  - Génération et décodage JWT via `PyJWT` (`HS256`) pour 2 types de jetons : `access` (courte durée avec `jti` unique) et `refresh` (longue durée, hash SHA-256 stocké en base pour rotation et révocation).
  - Génération de clés de licence (`ELTC-XXXX-XXXX-XXXX`) et protection anti-CSV injection (`csv_safe_cell`).
- **`backend/cache.py`** :
  - `CacheManager` : encapsule `redis.Redis` avec dégradation gracieuse vers un cache mémoire thread-safe si Redis est indisponible.
  - Gère les clés JSON (`vg:magasin:{id}`, `vg:categories:{id}`, `vg:licence:{id}`, `vg:dashboard:{id}:...`, `vg:editeur:*`), le versionnement par magasin (`vg:store_ver:{id}` pour invalider instantanément les caches articles/dashboard lors d'une vente ou d'un achat) et la liste noire des `jti` révoqués (`vg:revoked_jti:{jti}`).
- **`backend/validators.py`** :
  - Définit `ValidationError` (retourne HTTP `400` avec `erreurs` par champ en français).
  - Contient les validateurs métier détaillés : `valider_onboarding`, `valider_magasin_update`, `valider_client`, `valider_employe`, `valider_article`, `valider_ajustement`, `valider_vente` (y compris cohérence `montant_recu >= total`), `valider_achat`, `valider_depense`, `valider_generation_licence`, `valider_creation_magasin_editeur`.
- **`backend/deps.py`** :
  - Dépendances FastAPI injectées dans les routes : `get_session`, `get_cache`, `get_current_auth` (vérifie JWT `access`, utilisateur actif, `jti` non révoqué), `require_roles(...)`, `require_active_license`, et `get_current_editeur`.

### 3.2 Logique métier, amorçage & point d'entrée

- **`backend/services.py`** : Toutes les opérations métier transactionnelles du magasin :
  - Gestion des sessions JWT/Refresh (`emettre_paire_tokens_magasin`, `rafraichir_session_magasin`, `revoquer_tokens_deconnexion`, `changer_mot_de_passe`).
  - Licences & Onboarding (`verifier_cle_disponible`, `onboarding_avec_licence`, `evaluer_licence`, `renouveler_licence`, `categories_par_secteur`).
  - Stock & Articles (`creer_article`, `modifier_article`, `supprimer_article`, `ajuster_stock`).
  - Ventes & Factures (`creer_vente` avec verrouillage optimiste de stock et calcul `monnaie_rendue`, `annuler_vente` avec réintégration de stock, `obtenir_vente_detail` enrichi avec `employe_poste`, coordonnées client et `article_imei`/`article_code_barres`).
  - Achats & Dépenses (`creer_achat` en statut `recu` ou `en_attente`, `recevoir_achat` pour réceptionner une commande en attente et incrémenter le stock, `annuler_achat`, `creer_depense`).
  - Analytique & Audit (`calculer_dashboard` avec `benefice_net_mois`, `valeur_stock_achat`, `valeur_stock_vente`, `repartition_paiements` strictement filtrés selon le rôle ; `tracabilite_article`, `tracabilite_employe`, `tracabilite_vente`, `lister_journal`, `exporter_rapport_csv` incluant l'export `clients`).
- **`backend/editeur_services.py`** : Logique métier de la console Super-Admin Éditeur :
  - Génération, prolongation, révocation et suppression des clés de licence.
  - Création tout-en-un de magasin + compte patron + licence + catégories sectorielles.
  - Vue d'ensemble multi-magasins (`lister_magasins_editeur`, `detail_magasin_editeur`), édition, suspension/réactivation (avec révocation immédiate des tokens), réinitialisation du mot de passe patron et suppression en cascade complète (y compris levée temporaire du trigger sur `journal` pour purger un magasin supprimé).
- **`backend/seed.py`** : Peuple la boutique de démonstration (`ÉlectroTech Libreville`, comptes `patron@electrotech.ga`, `gerant@electrotech.ga`, `caisse1@electrotech.ga`, `caisse2@electrotech.ga` avec mot de passe `Demo@2026!`, licences démo et jeu d'articles/ventes/achats/dépenses) si la base est vide.
- **`backend/main.py`** : Initialise l'application FastAPI (`create_app`), gère CORS dynamique, formate toutes les exceptions (`ValidationError`, `BusinessError`, `RequestValidationError`, `IntegrityError`) en JSON uniforme `{ "erreur": "..." }`, expose `GET /api/sante`, `/api/docs` (Swagger) et monte les 4 routeurs.
- **`backend/requirements.txt`** : Liste des paquets Python (`fastapi`, `uvicorn[standard]`, `sqlmodel`, `sqlalchemy`, `pydantic`, `PyJWT`, `redis`, `psycopg[binary]`, `python-dotenv`, etc.).

### 3.3 Routeurs FastAPI (`backend/routers/`)

| Fichier | Préfixe & responsabilités |
| --- | --- |
| `backend/routers/__init__.py` | Package Python des routeurs FastAPI. |
| `backend/routers/auth.py` | `/api/auth/*` : `verifier-cle`, `onboarding`, `connexion`, `refresh`, `deconnexion`, `moi`, `changer-mot-de-passe`. |
| `backend/routers/magasin.py` | `/api/*` : statut/renouvellement licence, `GET/PUT /api/magasin` (incluant `email`, `nif_rccm`, `taux_tva`, `pied_facture`), CRUD employés (`PATCH` rôle/poste/salaire/mot de passe), catégories, fournisseurs (`PUT` inclus) et clients (`nb_achats`, `total_depense`, historique `GET /api/clients/{id}/ventes`). |
| `backend/routers/commerce.py` | `/api/*` : articles (avec masquage `prix_achat` pour `vendeur`), mouvements & ajustements, ventes (`GET/POST`, détail facture, annulation), achats (`recevoir` / `annuler` sur commandes en attente), dépenses, dashboard, traçabilité (article/employé/vente), journal immuable et exports CSV (`ventes`, `depenses`, `stock`, `journal`, `clients`). |
| `backend/routers/editeur.py` | `/api/editeur/*` : état/initialisation/connexion/refresh/déconnexion éditeur, CRUD licences et administration complète des magasins. |

### 3.4 Tests Backend (`backend/tests/`)

- **`backend/tests/test_api.py`** : Suite de 13 tests d'intégration `unittest` utilisant `fastapi.testclient.TestClient` sur une base SQLite temporaire isolée (onboarding, JWT + rotation refresh token, révocation, RBAC & confidentialité vendeur, expiration licence en lecture seule, traçabilité, immuabilité du journal, admin éditeur, TVA/facture enrichie, réception d'achat en attente, changement de mot de passe et valorisation de stock).

---

## 4. Structure du Frontend React (`src/`)

### 4.1 Point d'entrée, styles & routage

- **`src/main.tsx`** : Monte React dans `#root`, importe `index.css` et enregistre le Service Worker PWA en production (`virtual:pwa-register`).
- **`src/index.css`** : Importe Tailwind CSS v4 (`@import "tailwindcss";`), définit les variables CSS clair/sombre (`--bg-canvas`, `--bg-surface`, `--primary`), `.tabular-nums` et les styles d'impression `@media print`.
- **`src/App.tsx`** : Configure `QueryClientProvider` (TanStack Query), `ThemeProvider`, `AuthProvider`, `BrowserRouter`, le composant `ProtectedRoute` (redirection si non connecté ou rôle non autorisé), `ThemedToaster` (`sonner`) et `OfflineIndicator`.

### 4.2 Contextes & Hooks (`src/contexts/`, `src/hooks/`)

- **`src/contexts/AuthContext.tsx`** : Stocke l'utilisateur, le magasin, l'état de la licence et les tokens en mémoire/`localStorage`. Vérifie la session au chargement (`api.moi()`), gère le rafraîchissement automatique quand un token expire (`onAuthInvalidated`) et expose `setSession`, `refreshMe`, `logout`.
- **`src/contexts/ThemeContext.tsx`** : Gère le thème `'dark' | 'light'` (persisté dans `localStorage` sous `espro_theme`, appliqué via classe `.dark` et attribut `data-theme`).
- **`src/hooks/useOnlineStatus.ts`** : Écoute `window.online` / `window.offline` pour signaler l'état réseau.
- **`src/hooks/usePWAInstall.ts`** : Capture `beforeinstallprompt`, détecte iOS et le mode `standalone`, et expose `install()` pour installer l'application.

### 4.3 Bibliothèque cliente, utilitaires & facturation (`src/lib/`)

- **`src/lib/types.ts`** : Définitions TypeScript complètes alignées avec les réponses FastAPI (`UserSession`, `Magasin`, `LicenceStatut`, `Article`, `Vente`, `VenteLigne`, `Achat`, `Client`, `Depense`, `DashboardData`, `JournalEntry`, `EditorMagasinSummary`, `EditorMagasinDetail`, etc.).
- **`src/lib/api.ts`** : Client `fetch` centralisé :
  - Injecte `Authorization: Bearer <token>`.
  - Gère automatiquement le `refresh_token` sur erreur `401` (avec verrou anti-appels concurrents pour le magasin et pour la console éditeur).
  - Expose la classe `ApiError` et toutes les méthodes typées de l'objet `api` + `downloadCsvReport`.
- **`src/lib/utils.ts`** : Fonctions utilitaires testables (`cn`, `formatFCFA`, `formatDate`, `formatDateTime`, `formatRoleLabel`, `formatPaymentLabel`, `formatActionLabel`, `computeCartTotals`, `pluralizeFr`, constante `STORE_SECTORS`).
- **`src/lib/invoicePdf.ts`** : Générateur de facture PDF A4 via `jsPDF` (`buildInvoicePdfDocument`, `generateInvoicePdfBytes`, `downloadSaleInvoicePdf`) :
  - En-tête magasin complet : nom, adresse, téléphone, e-mail, `NIF / RCCM`, devise.
  - Métadonnées facture : numéro `FAC-AAAA-XXXXX`, vente `#ID`, date/heure, badge statut `VALIDÉE` ou bandeau rouge `ANNULÉE`.
  - Bloc client & caisse : nom/téléphone/e-mail/adresse du client, caissier + poste, mode de règlement, nombre d'unités.
  - Tableau des articles : désignation, sous-ligne `N° série / Code` (IMEI ou code-barres), référence, quantité, P.U. et total ligne.
  - Bloc financier & pied de page : sous-total, remise, décomposition optionnelle `Total HT` + `TVA (X%)` si `taux_tva > 0`, `NET À PAYER`, `Montant reçu` & `Monnaie rendue`, bloc `OBSERVATIONS / GARANTIE`, et conditions personnalisées (`pied_facture`). **N'inclut jamais les coûts d'achat ni les marges.**
- **`src/lib/invoicePdf.test.ts`** & **`src/lib/logic.test.ts`** : Tests unitaires exécutables avec Node (`tsx --test`) vérifiant les calculs de panier, le formatage FCFA, la génération PDF complète et la non-fuite des prix d'achat.

### 4.4 Composants réutilisables (`src/components/` & `src/components/ui/`)

- **`src/components/AppLayout.tsx`** : Shell principal (barre latérale responsive + tiroir mobile, navigation filtrée par rôle, badge d'alerte licence, modal de renouvellement de clé pour le patron, modal "Mon mot de passe" pour tous les utilisateurs, bouton thème et déconnexion).
- **`src/components/BrandLogo.tsx`** : Logo vectoriel de l'application + nom dynamique du magasin.
- **`src/components/DataTable.tsx`** : Tableau générique typé basé sur TanStack Table v8 avec tri multi-colonnes, état de chargement squelette et état vide personnalisable.
- **`src/components/OfflineIndicator.tsx`** : Bandeau flottant discret en cas de perte réseau.
- **`src/components/PWAInstallButton.tsx`** : Bouton d'installation PWA + guide iOS/Desktop dans une modale.
- **`src/components/EditorCreateStoreDialog.tsx`** : Modale Super-Admin de création complète d'un magasin + patron + licence + secteur.
- **`src/components/EditorStoreDetailDialog.tsx`** : Modale Super-Admin multi-onglets (Administration, Équipe, Ventes/Stock bas, Licences) pour gérer un magasin existant.
- **`src/components/EditorDeleteStoreDialog.tsx`** : Modale de confirmation stricte (saisie du nom exact) avant suppression définitive d'un magasin.
- **`src/components/ui/{button,card,dialog,input,select,tabs}.tsx`** : Primitives UI accessibles (Radix UI / Tailwind CSS v4) assurant une charte visuelle homogène.

### 4.5 Pages métier (`src/pages/`)

| Page | Route | Accès | Fonctionnalités principales |
| --- | --- | --- | --- |
| `LoginPage.tsx` | `/connexion` | Public | Connexion e-mail/mot de passe + remplissage rapide des comptes démo. |
| `OnboardingPage.tsx` | `/activation` | Public | Activation en 2 étapes : vérification d'une clé de licence puis création du magasin (avec choix du secteur) et du compte patron. |
| `EditorAdminPage.tsx` | `/editeur` | Public + Passcode | Console Super-Admin : KPIs plateforme, liste/recherche/filtrage des magasins, création/détail/suspension/suppression de magasins, génération/prolongation/révocation de licences. |
| `DashboardPage.tsx` | `/` | Tous | KPIs du jour/mois (`CA`, `bénéfice brut`, `bénéfice net` après dépenses pour patron/gérant), graphique 7 jours (Recharts), valorisation du stock (coût vs vente), répartition par mode de paiement, alertes stock bas et top vendeurs. |
| `SalesPage.tsx` | `/ventes` | Tous | Point de vente (recherche par nom/référence/code-barres/IMEI, panier, remise, création rapide d'un client "+ Nouveau", saisie du montant reçu avec calcul de la monnaie à rendre, aperçu TVA, note de garantie/observation), historique des ventes, détail + téléchargement facture PDF + annulation motivée (patron/gérant). |
| `ArticlesPage.tsx` | `/articles` | Tous | Catalogue multi-secteurs, gestion des catégories, création/édition d'articles (cachant prix d'achat au vendeur), et modale d'ajustement manuel de stock (`inventaire`, `casse`, `retour`). |
| `ClientsPage.tsx` | `/clients` | Tous | Répertoire clients (téléphone, e-mail, adresse), statistiques de fidélité (`nb_achats`, `total_depense`), création/édition et modale d'historique des achats avec téléchargement direct de facture PDF. |
| `PurchasesPage.tsx` | `/achats` | Patron, Gérant | Réapprovisionnement multi-lignes avec choix du statut initial (`Reçu en stock` ou `Commande en attente`), réception ou annulation d'une commande en attente, et gestion/édition des fournisseurs. |
| `ExpensesPage.tsx` | `/depenses` | Patron, Gérant | Suivi et saisie des charges opérationnelles (loyer, électricité, salaires, transport…) impactant le bénéfice net mensuel. |
| `TraceabilityPage.tsx` | `/tracabilite` | Patron, Gérant | 4 onglets d'audit : par article (qui l'a vendu + mouvements), par employé (articles vendus / jamais vendus / remises), par vente (mouvements associés) et journal d'audit immuable paginé. |
| `ReportsPage.tsx` | `/rapports` | Patron, Gérant | Filtres par période et téléchargement CSV protégé (ventes, dépenses, état du stock, fichier clients & fidélité, journal d'audit). |
| `TeamPage.tsx` | `/equipe` | Patron | Création et gestion des comptes Gérant et Caisse/Vendeur (rôle, poste, salaire, activation/désactivation, réinitialisation du mot de passe). |
| `SettingsPage.tsx` | `/parametres` | Patron | Coordonnées du magasin, informations légales & facturation (`e-mail`, `NIF/RCCM`, `taux TVA %`, `pied de facture`), et gestion/renouvellement de la licence active. |

---

## 5. Guide pratique pour modifier ou ajouter des fonctionnalités

### A. Ajouter un nouveau champ en base de données (ex. sur `Client` ou `Magasin`)
1. **Modèle SQLModel & schéma Pydantic (`backend/models.py`)** : ajoutez l'attribut sur la classe `table=True` et sur le `*Request` correspondant.
2. **Migration non destructive (`backend/database.py`)** : ajoutez le tuple `(nom_colonne, definition_sql_sqlite_et_pg)` dans `_apply_schema_migrations()` pour que les bases déjà en production reçoivent `ALTER TABLE ... ADD COLUMN` automatiquement au redémarrage.
3. **Validation & Services (`backend/validators.py`, `backend/services.py`, `backend/routers/*.py`)** : validez et persistez le champ lors de la création/mise à jour.
4. **Types & API Frontend (`src/lib/types.ts`, `src/lib/api.ts`)** : ajoutez la propriété optionnelle/typée dans les interfaces TypeScript et les payloads `api.*`.
5. **Interface utilisateur (`src/pages/*.tsx`)** : reliez le champ dans le formulaire React concerné.

### B. Enrichir la facture PDF (`src/lib/invoicePdf.ts`)
- Toute la mise en page A4 se trouve dans `buildInvoicePdfDocument(vente, magasin)`.
- Pensez toujours à passer vos chaînes dynamiques dans `sanitizePdfText(...)` pour convertir les espaces insécables (`\u202f` généré par `Intl.NumberFormat` en français) et guillemets typographiques compatibles avec la police `helvetica` de `jsPDF`.
- Conservez la règle de confidentialité : ne jamais afficher `prix_achat_unitaire` ou `benefice` sur le PDF client.
- Ajoutez une assertion dans `src/lib/invoicePdf.test.ts` et lancez `npx tsx --test src/lib/invoicePdf.test.ts`.

### C. Ajouter une nouvelle route API FastAPI protégée
1. Créez la fonction métier dans `backend/services.py` (en filtrant toujours par `magasin_id`, en appelant `enregistrer_journal(...)` et en invalidant le cache `cache.invalidate_store(magasin_id)` si des données magasin/stock changent).
2. Ajoutez l'endpoint dans le routeur approprié (`backend/routers/commerce.py` ou `magasin.py`) avec :
   - `auth: AuthContext = Depends(require_roles("patron", "gerant"))` selon le rôle requis.
   - `dependencies=[Depends(require_active_license)]` pour toute route `POST`/`PUT`/`PATCH`/`DELETE`.
3. Ajoutez la méthode correspondante dans `src/lib/api.ts` et couvrez-la dans `backend/tests/test_api.py`.

### D. Ajouter une nouvelle page dans l'interface React
1. Créez `src/pages/MaNouvellePage.tsx`.
2. Déclarez la `<Route>` dans `src/App.tsx` (enveloppée dans `<ProtectedRoute roles={[...]}>` si réservée à certains rôles).
3. Ajoutez l'entrée de menu correspondante dans le tableau `NAV_ITEMS` et `PAGE_TITLES` de `src/components/AppLayout.tsx`.

---

## 6. Commandes utiles (développement, tests et Docker)

```bash
# 1. Lancer l'application complète en développement (Express :3000 + FastAPI :8015)
npm run dev

# 2. Exécuter les tests d'intégration backend (FastAPI + SQLModel)
.venv/bin/python -m unittest discover -s backend/tests -v

# 3. Exécuter les tests unitaires frontend (logique FCFA + génération PDF)
npm test

# 4. Vérifier la compilation TypeScript & Vite + ESLint
npm run lint
npm run build

# 5. Démarrer toute la stack avec Docker Compose (optionnel : Redis + FastAPI + Frontend)
docker compose up --build -d
```
