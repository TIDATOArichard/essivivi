# ESSIVIVI – La livraison de boissons à Lomé

Plateforme complète et temps réel de distribution et livraison de boissons à **Lomé (Togo)**, reliant **trois espaces synchronisés instantanément** (**Espace Gestionnaire**, **Espace Livreur PWA**, **Espace Client PWA**) au sein d'une seule base de code.

---

## 1. Lancement rapide en une seule commande (Docker)

### Prérequis
- **Docker** (23.0+) et **Docker Compose v2**

### Démarrage immédiat

```bash
git clone https://github.com/TIDATOArichard/essivivi.git
cd essivivi
docker compose up --build
```

*(Optionnel : vous pouvez copier `.env.example` vers `.env` pour personnaliser les ports, les secrets JWT ou activer le connecteur Mobile Money externe DrimPay. Sans fichier `.env`, des valeurs de développement sûres permettent un démarrage immédiat en une commande.)*

Au premier lancement, le service `backend` exécute automatiquement (`entrypoint.py`) :
1. L'attente active de **PostgreSQL 16 + PostGIS 3.4** et **Redis 7** ;
2. Les migrations **Alembic** (`alembic upgrade head` — création de l'extension `postgis`, des **19 tables** et des index spatiaux `GiST`) ;
3. Le chargement automatique des **données réalistes du Grand Lomé & environs (Togo)** :
   - **12 zones couvrant les 13 communes du District Autonome du Grand Lomé (Golfe 1–7 & Agoè-Nyivé 1–6) et environs** avec polygones GPS vérifiés : *Tokoin, Bè & Akodésséwa, Centre-Ville & Assivito, Nyékonakpoè, Kodjoviakopé, Hedzranawoé & Kégué, Djidjolé & Agbalépédogan, Adidogomé & Sagbado, Agoè-Nyivé, Légbassito & Vakpossito, Zanguéra, Baguida / Avépozo / Kpogan* ;
   - **3 dépôts ESSIVIVI** (*Dépôt Central Tokoin & Zone Industrielle*, *Dépôt Nord Agoè-Assiyéyé RN1*, *Dépôt Littoral Est Port & Baguida RN2*) ;
   - **14 boissons authentiques du Togo** (*Flag Spéciale 65cl, Beaufort Lager 50cl, Pils BB Lomé 65cl, Castel Beer 65cl, Awooyo Spéciale 65cl, Djama Pilsner 33cl, Youki Cocktail 50cl, Youki Pomelo 33cl, Coca-Cola Verre 50cl, Fanta Orange 33cl, Vitalo Grenadine 30cl, Eau Voltic 1,5L, Eau Minérale Possotomé 1,5L, XXL Energy 33cl*) accompagnées de leurs **vraies photographies commerciales haute définition** (`/images/products/*.jpg`) et de **6 vidéos officielles `.mp4`** (`/videos/*.mp4`) ;
   - **Stocks dépôts & stocks embarqués** dans les véhicules des livreurs, comptes préconfigurés et historique de livraisons.

### Accès aux interfaces

| Service | URL locale | Description |
| :--- | :--- | :--- |
| **Portail de Connexion & Inscription** | `http://localhost:3000` | Portail animé avec logo officiel **ESSIVIVI**, création de compte par rôle et redirection directe vers l'espace concerné |
| **Administration (Gestionnaire)** | `http://localhost:3000/manager` | Dashboard global, Stocks, Flotte Live, Commandes, Analyse Clients, Satellite Live |
| **Espace Livreur (PWA)** | `http://localhost:3000/driver` | GPS continu, Missions, Stock embarqué, Preuve (code/signature), Hors-ligne, Gains |
| **Espace Client (PWA)** | `http://localhost:3000/client` | Catalogue photos & vidéos réelles, Carte Lomé, T-Money/Flooz/Espèces, Suivi Live, Avis |
| **Documentation OpenAPI** | `http://localhost:8000/docs` | Swagger interactif de tous les endpoints `/api/v1` |
| **Santé Backend** | `http://localhost:8000/health` | Vérification de disponibilité API & WebSocket |

---

## 2. Comptes de démonstration pré-chargés (tiroir d'accès rapide sur le portail)

| Espace / Rôle | E-mail | Téléphone | Mot de passe | Quartier & Profil |
| :--- | :--- | :--- | :--- | :--- |
| **Gestionnaire** | `admin@essivivi.tg` | `+22890000100` | `Essivivi2026!` | Pilotage complet Lomé & configuration du score |
| **Livreur 1** | `koffi.mensah@essivivi.tg` | `+22890110001` | `Essivivi2026!` | Tokoin — Tricycle en ligne avec stock complet |
| **Livreur 2** | `komi.agbeko@essivivi.tg` | `+22890110002` | `Essivivi2026!` | Bè — Stock partiel (démontre le détour dépôt) |
| **Livreur 3** | `yawovi.tetteh@essivivi.tg` | `+22890110003` | `Essivivi2026!` | Adidogomé — Fourgonnette haute capacité |
| **Client Favori #1** | `maquis.palmier@client.tg` | `+22891220001` | `Essivivi2026!` | Tokoin Habitat — *Maquis Le Palmier d'Or* |
| **Client Fréquent** | `bar.lagune@client.tg` | `+22891220002` | `Essivivi2026!` | Bè-Plage — *Bar Terrasse La Lagune* |

*(Vous pouvez créer un compte **Client**, **Livreur** ou **Gestionnaire** directement depuis l'onglet **Créer un compte** du portail `http://localhost:3000` : dès validation, vous êtes immédiatement redirigé vers `/client`, `/driver` ou `/manager` sans passer par une page d'accueil intermédiaire.)*

---

## 3. Architecture & Pile Technique

- **Frontend unifié (`frontend/`)** :
  - **Next.js 14 (App Router) + TypeScript + Tailwind CSS**, mode sombre/clair et manifest **PWA** installable sur mobile.
  - **Vidéos & Photographies Réelles du Togo** : 6 vraies vidéos officielles `.mp4` (`pils-bblome.mp4`, `flag-togo.mp4`, `beaufort-lager.mp4`, `youki-bblome.mp4`, `djama-pilsner.mp4`, `casiers-usine-bblome.mp4`) et 15 vraies photographies haute définition des bouteilles et casiers BB Lomé, SNB Togo et Voltic Togo.
  - **Cartographie Routière, Vue Satellite Réelle & Géolocalisation Précise Togo** : **Leaflet + OpenStreetMap + Imagerie Satellite Esri**, recherche d'adresses & géocodage inverse **Nominatim Togo (`countrycodes=tg`)** sur les 26 carrefours/communes du Grand Lomé, et calcul d'**itinéraires routiers réels OSRM** rue par rue.
  - **Mode hors-ligne partiel Livreur** : mise en file locale (`localStorage`) des points GPS et passages d'étapes en cas de coupure réseau mobile, avec synchronisation automatique dès la reconnexion (`/api/v1/drivers/me/offline-sync`).
- **Backend API & Temps Réel (`backend/`)** :
  - **FastAPI (Python 3.12) + Pydantic v2 + SQLAlchemy 2.0 Async (`psycopg` v3) + GeoAlchemy2 + Alembic**.
  - **Temps réel distribué** : **Socket.IO (`python-socketio`) + Redis Pub/Sub (`AsyncRedisManager`)** avec salles isolées par RBAC (`role:MANAGER`, `driver:{id}`, `client:{id}`, `order:{id}`).
  - **Sécurité** : **JWT (Access + Refresh)**, hachage **Argon2id (`pwdlib`)**, contrôle d'accès **RBAC**, protection anti-force brute **Redis** (`HTTP 429` après 5 échecs), signature **HMAC-SHA256** sur webhooks Mobile Money et journal d'audit immuable (`audit_logs`).

---

## 4. Algorithme d'attribution des commandes (configurable en direct)

À chaque commande créée par un client :
1. **Zone & Proximité PostGIS** : identification du quartier de Lomé (`ST_Covers`) et calcul des distances sphériques (`ST_Distance`) vers tous les livreurs actifs.
2. **Filtrage de disponibilité** : sélection des livreurs en ligne dont la charge `active_orders_count < max_active_orders_per_driver` et n'ayant ni refusé ni laissé expirer la mission.
3. **Contrôle du stock embarqué du livreur le plus proche** :
   - **Stock suffisant dans le véhicule** : attribution directe (`requires_restock = false`).
   - **Stock insuffisant dans le véhicule** : recherche du dépôt ESSIVIVI disposant du reliquat et calcul du détour $\Delta d = d(L, D) + d(D, C) - d(L, C)$. Si $\Delta d \le d_{\max}$ (`6.0 km` par défaut), le livreur repasse se réapprovisionner au magasin puis livre (`requires_restock = true`).
   - **Détour excessif ou indisponibilité** : réattribution automatique au **meilleur autre livreur** selon le score multicritère $S \in [0, 100]$ :
     $$S(L) = 100 \times \frac{w_d \cdot S_{\text{dist}} + w_s \cdot S_{\text{stock}} + w_c \cdot S_{\text{charge}} + w_n \cdot S_{\text{note}}}{w_d + w_s + w_c + w_n}$$
   - **Aucun candidat éligible** : passage en file d'attente (`QUEUED`) et émission instantanée d'une alerte critique au Gestionnaire.
4. **Refus, Timeouts & Forçage manuel** : réattribution automatique en cas de refus ou d'expiration du délai (`45 s` par défaut), et bouton de forçage manuel disponible à tout moment dans l'espace Gestionnaire (`PUT /api/v1/assignment/config` pour modifier les poids en direct).

---

## 5. Développement local & Exécution des tests

### Tests automatisés Backend (`pytest`)
```bash
cd backend
python -m venv .venv
# Windows : .venv\Scripts\activate | Linux/macOS : source .venv/bin/activate
pip install -r requirements.txt
pytest -v
```

### Vérification & Compilation Frontend (`Next.js / TypeScript`)
```bash
cd frontend
npm install
npm run build
```

---

## 6. Arborescence du dépôt

```text
essivivi/
├── docker-compose.yml              # PostgreSQL/PostGIS + Redis + Backend FastAPI + Frontend Next.js
├── .env.example                    # Variables d'environnement documentées sans secret
├── README.md                       # Documentation complète
├── backend/
│   ├── Dockerfile                  # Build multi-stage Python 3.12 non-root
│   ├── entrypoint.py               # Attente PostGIS -> Alembic -> Seed Lomé -> Uvicorn ASGI
│   ├── alembic/                    # Migrations PostGIS (19 tables + index spatiaux GiST)
│   ├── app/
│   │   ├── api/v1/                 # Endpoints Auth, Catalogue, Stocks, Commandes, Livreurs, Paiements, Analytics
│   │   ├── core/                   # Config Pydantic, JWT/RBAC, Argon2id, Rate-Limiter Redis
│   │   ├── db/                     # Engine async psycopg v3 & Seed automatique Lomé
│   │   ├── models/                 # Modèles ORM SQLAlchemy 2.0 + GeoAlchemy2
│   │   ├── realtime/               # Serveur Socket.IO + bus Redis Pub/Sub
│   │   └── services/               # Algorithme d'attribution spatial, Géométrie, Paiement, Audit
│   └── tests/                      # Suite complète de tests d'intégration Pytest (19 tests)
└── frontend/
    ├── Dockerfile                  # Build multi-stage Node 22 Alpine standalone non-root
    ├── public/
    │   ├── manifest.json           # Manifest PWA mobile avec logo officiel ESSIVIVI
    │   ├── images/                 # Logo officiel ESSIVIVI & vraies photographies des 14 boissons togolaises
    │   └── videos/                 # Vraies vidéos MP4 officielles BB Lomé & SNB Togo
    └── src/
        ├── app/                    # Portail Connexion/Inscription (/), Administration (/manager), Livreur (/driver), Client (/client)
        ├── components/             # Carte Live OSM & Satellite Grand Lomé, Signature tactile, TopBar logo officiel
        ├── hooks/                  # Auth RBAC & redirection directe, Thème clair/sombre, File hors-ligne Livreur
        └── lib/                    # Client API avec refresh JWT auto, Géolocalisation Togo (DAGL/OSRM), Socket.IO
```
