# ESSIVIVI – La livraison de boissons à Lomé

Plateforme complète et temps réel de distribution et livraison de boissons à **Lomé (Togo)**, reliant **trois espaces synchronisés instantanément** (Gestionnaire, Livreur PWA, Client PWA) dans une seule base de code, propulsée par **Next.js + React Three Fiber (3D `.glb`)**, **FastAPI**, **PostgreSQL + PostGIS**, **Redis** et **Socket.IO**.

---

## Lancement rapide en une seule commande

Prérequis : **Docker** et **Docker Compose v2**.

```bash
docker compose up --build
```

Au premier démarrage, le conteneur backend :
1. attend la disponibilité de **PostgreSQL + PostGIS** et **Redis** ;
2. exécute automatiquement les migrations **Alembic** (`alembic upgrade head`) ;
3. charge automatiquement les **données de démonstration de Lomé** (8 quartiers : *Bè, Tokoin, Adidogomé, Agoè-Nyivé, Nyékonakpoè, Kodjoviakopé, Hedzranawoé, Baguida*, 2 dépôts, 14 boissons locales et internationales, stocks magasin et véhicules, comptes de démonstration et historique de commandes).

### Accès aux services

- **Application Web & PWA (Accueil 3D + 3 Espaces)** : http://localhost:3000
- **API REST FastAPI & Documentation OpenAPI** : http://localhost:8000/docs
- **Serveur Temps Réel Socket.IO** : `ws://localhost:8000/socket.io`

---

## Comptes de démonstration pré-chargés

| Rôle | Identifiant (E-mail) | Téléphone | Mot de passe | Particularité |
| :--- | :--- | :--- | :--- | :--- |
| **Gestionnaire** | `admin@essivivi.tg` | `+22890000100` | `Essivivi2026!` | Pilotage global, stocks, carte live & Lomé 3D |
| **Livreur 1 (Tokoin)** | `koffi.mensah@essivivi.tg` | `+22890110001` | `Essivivi2026!` | Tricycle disponible avec stock complet |
| **Livreur 2 (Bè)** | `komi.agbeko@essivivi.tg` | `+22890110002` | `Essivivi2026!` | Tricycle disponible avec stock partiel |
| **Livreur 3 (Adidogomé)** | `yawovi.tetteh@essivivi.tg` | `+22890110003` | `Essivivi2026!` | Fourgonnette haute capacité |
| **Client Favori (Maquis)** | `maquis.palmier@client.tg` | `+22891220001` | `Essivivi2026!` | Client le plus régulier (Tokoin) |
| **Client Bar (Bè)** | `bar.lagune@client.tg` | `+22891220002` | `Essivivi2026!` | Client haute fréquence (Bè-Plage) |

*(L'inscription libre avec choix du rôle est également disponible directement depuis la page d'accueil.)*

---

## Architecture & Pile Technique

- **Frontend (`frontend/`)** : Next.js 15 (App Router), TypeScript, Tailwind CSS, **React Three Fiber / Three.js** (vrais modèles `.glb` interactifs de bouteilles, canettes et casiers + vue 3D temps réel de Lomé), Framer Motion, Leaflet / OpenStreetMap, Socket.IO Client, mode sombre/clair, PWA & file hors-ligne Livreur.
- **Backend (`backend/`)** : Python 3.12, FastAPI, SQLAlchemy 2.0 Async (`psycopg` v3), **GeoAlchemy2 / PostGIS**, Alembic, `python-socketio` avec `AsyncRedisManager`, authentification **JWT + Argon2id + RBAC**, journal d'audit et limitation de débit Redis.
- **Infrastructure** : PostgreSQL 16 + PostGIS 3.4, Redis 7, Docker & Docker Compose.

---

## Algorithme d'attribution multicritère & spatial

Lorsqu'un client valide une commande :
1. **Localisation PostGIS** : rattachement du point GPS à sa zone de Lomé (`ST_Covers`) et calcul des distances réelles sur sphéroïde (`ST_Distance`) vers les livreurs et le magasin principal.
2. **Disponibilité** : filtrage des livreurs en ligne non surchargés (`active_orders_count < max_active_orders`) n'ayant pas refusé la mission.
3. **Vérification du stock embarqué & détour magasin** :
   - **Stock embarqué suffisant** chez le livreur le plus proche : mission directe (`requires_restock = false`).
   - **Stock embarqué insuffisant** : vérification de la disponibilité au magasin et du détour $\Delta d = d(L, M) + d(M, C) - d(L, C) \le d_{\max}$ (`6.0 km` par défaut) pour autoriser un passage de réapprovisionnement avant livraison.
   - **Arbitrage global** : calcul d'un score configurable $S \in [0, 100]$ pondérant distance effective ($w_d = 0.35$), couverture de stock ($w_s = 0.30$), charge actuelle ($w_c = 0.20$) et note client ($w_n = 0.15$).
   - **File de secours** : si aucun livreur n'est éligible, passage en file d'attente (`QUEUED`) et émission instantanée d'une alerte critique au gestionnaire.
4. **Refus, Timeouts & Forçage** : expiration automatique de l'offre (`45 s` par défaut) avec réattribution au candidat suivant, et attribution manuelle forcée disponible à tout instant chez le gestionnaire.

---

## Structure du dépôt

```text
essivivi/
├── docker-compose.yml       # PostgreSQL/PostGIS + Redis + Backend FastAPI + Frontend Next.js
├── .env.example             # Variables d'environnement documentées
├── backend/                 # API FastAPI, modèles PostGIS, Socket.IO, algorithme, migrations & seed Lomé
└── frontend/                # Application Next.js unifiée (Accueil 3D .glb + Gestionnaire + Livreur + Client)
```
