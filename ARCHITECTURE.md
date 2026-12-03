# Architecture — ÉlectroStock Pro (Gestion de magasin d'électronique sous licence)

## 1. Vue d'ensemble & Stack

- **Backend** : API REST Python 3.11 (`backend/`), authentification JWT (HMAC-SHA256), hashage des mots de passe par `scrypt` + sel aléatoire, base relationnelle **SQLite** en développement et **PostgreSQL** en production (via variable `DATABASE_URL`).
- **Frontend (Étape 2)** : React (Vite), React Router, Tailwind CSS (`darkMode: ["selector", '[data-theme="dark"]']`), shadcn/ui (Radix), `lucide-react`, Recharts, TanStack Query, TanStack Table, React Hook Form + Zod.
- **Devise & Langue** : Interface 100 % en français, montants entiers en **FCFA (XAF)** sans décimales.

---

## 2. Arborescence des dossiers

```text
/
├── ARCHITECTURE.md
├── .env.example
├── backend/
│   ├── __init__.py
│   ├── config.py          # Configuration, constantes, lecture des variables d'env
│   ├── database.py        # Schéma SQL (14 tables + triggers d'immuabilité du journal)
│   ├── security.py        # Hashage scrypt, JWT HMAC-SHA256, échappement CSV
│   ├── validators.py      # Validation stricte des entrées (messages en français)
│   ├── services.py        # Règles métier, transactions atomiques, licences, traçabilité
│   ├── seed.py            # Jeu de données de démonstration (ÉlectroTech Cameroun, FCFA)
│   ├── main.py            # Serveur HTTP REST API (/api/*), RBAC, isolation magasin_id
│   ├── requirements.txt   # Dépendances optionnelles pour déploiement PostgreSQL/ASGI
│   └── tests/
│       └── test_api.py    # Suite de tests d'intégration (auth, RBAC, stock, licences, traçabilité)
└── src/                   # Application React (Étape 2 après confirmation)
```

---

## 3. Diagramme des relations (14 modèles)

```text
+---------+       1:N       +-----------+       1:N       +-----------+
|  User   |---------------->|  Employe  |<----------------|  Magasin  |
+---------+                 +-----------+                 +-----------+
     | 1                         |                              |
     | (patron_id)               | 1:N                          | 1:1 / 1:N
     +-------------------------->|                              v
                                 |                        +-----------+
                                 |                        |  Licence  |
                                 |                        +-----------+
                                 |
     +---------------------------+---------------------------+
     |                           |                           |
     v                           v                           v
+---------+                 +---------+                 +---------+
|  Vente  |---- 1:N ------->|  Ligne  |<---- N:1 -------| Article |<--- N:1 --- Categorie
+---------+                 +---------+                 +---------+
     |                           ^                           ^
     | (client_id opt.)          | (vente_id / achat_id)     |
     v                           |                           |
+---------+                 +-----------+               +---------+
| Client  |                 | Mouvement |               |  Achat  |<--- N:1 --- Fournisseur
+---------+                 +-----------+               +---------+

+---------+                 +-----------+
| Depense |                 |  Journal  |  (INSERT uniquement — triggers SQL bloquent UPDATE/DELETE)
+---------+                 +-----------+
```

Toutes les tables métier (`employe`, `categorie`, `fournisseur`, `client`, `article`, `vente`, `achat`, `mouvement`, `depense`, `journal`, `licence`) portent `magasin_id` et sont systématiquement filtrées côté backend selon le `magasin_id` contenu dans le jeton JWT.

---

## 4. Matrice des rôles (RBAC)

| Capacité | `patron` | `gerant` | `vendeur` |
| --- | :---: | :---: | :---: |
| Tableau de bord complet + Bénéfices | Oui | Oui | Ses ventes uniquement (sans bénéfice) |
| Déclarer une vente | Oui | Oui | Oui |
| Voir toutes les ventes | Oui | Oui | Ses propres ventes uniquement |
| Annuler une vente (avec motif) | Oui | Oui | Non |
| Articles : lecture + stock | Oui | Oui | Oui (sans `prix_achat`) |
| Articles : création / prix / suppression | Oui | Oui | Non |
| Achats & Fournisseurs | Oui | Oui | Non |
| Mouvements & Ajustements stock | Oui | Oui | Non |
| Dépenses | Oui | Oui | Non |
| Traçabilité & Journal d'audit | Oui | Oui | Non |
| Gestion des employés & salaires | Oui | Non | Non |
| Paramètres magasin & renouvellement licence | Oui | Non | Non |

---

## 5. Catalogue des routes API REST (`/api/*`)

### Santé, Auth & Onboarding
- `GET /api/sante` — État de l'API et de la base
- `POST /api/auth/verifier-cle` — Vérifie une clé d'activation avant création de compte
- `POST /api/auth/onboarding` — Active la clé + crée le compte `patron` + crée le `Magasin`
- `POST /api/auth/connexion` — Connexion par e-mail + mot de passe -> JWT + statut licence
- `GET /api/auth/moi` — Profil connecté, magasin et état de la licence

### Licence & Panneau Admin Éditeur
- `GET /api/licence/statut` — Statut (`valide`, `bientot_expiree`, `expiree`, `revoquee`) et jours restants
- `POST /api/licences/renouveler` — Saisie d'une nouvelle clé d'activation (`patron`)
- `POST /api/editeur/initialiser` — Configuration initiale du mot de passe éditeur (si non défini via env)
- `POST /api/editeur/connexion` — Connexion au panneau admin éditeur -> JWT `editeur`
- `GET /api/editeur/licences` — Liste toutes les clés et magasins associés (`editeur`)
- `POST /api/editeur/licences` — Génère une clé `vie` ou `limitee` (`duree_mois`) (`editeur`)
- `PATCH /api/editeur/licences/{id}/revoquer` — Révoque une clé (`editeur`)
- `PATCH /api/editeur/licences/{id}/prolonger` — Prolonge une clé limitée de N mois (`editeur`)

### Magasin, Employés & Référentiels
- `GET / PUT /api/magasin` — Lecture / mise à jour du magasin (`patron` pour PUT)
- `GET / POST / PATCH /api/employes` — Liste / création / activation-désactivation (`patron`)
- `GET / POST / PUT / DELETE /api/categories` — Catégories d'articles
- `GET / POST / PUT / DELETE /api/fournisseurs` — Fournisseurs (`patron`, `gerant`)
- `GET / POST / PUT /api/clients` — Portefeuille clients

### Articles, Stock, Ventes, Achats, Dépenses
- `GET / POST /api/articles` et `GET / PUT / DELETE /api/articles/{id}` (filtrage, recherche, code-barres)
- `GET /api/mouvements` et `POST /api/mouvements/ajustement` (`patron`, `gerant`)
- `GET / POST /api/ventes`, `GET /api/ventes/{id}`, `POST /api/ventes/{id}/annuler`
- `GET / POST /api/achats` (`patron`, `gerant`)
- `GET / POST / DELETE /api/depenses` (`patron`, `gerant`)

### Traçabilité, Audit, Dashboard & Exports
- `GET /api/dashboard` — Indicateurs du jour/semaine/mois, top articles, classement employés, alertes
- `GET /api/tracabilite/articles/{id}` — Ventes et mouvements de l'article avec employé (`patron`, `gerant`)
- `GET /api/tracabilite/employes/{id}` — Ventes, annulations, remises, articles vendus/jamais vendus (`patron`, `gerant`)
- `GET /api/tracabilite/ventes/{id}` — Détail complet, mouvements et audit d'une vente (`patron`, `gerant`)
- `GET /api/journal` — Journal d'audit paginé et filtrable (`patron`, `gerant`, lecture seule)
- `GET /api/rapports/export.csv` — Export CSV (`ventes`, `depenses`, `stock`, `journal`) par période
