"""Idempotent demo dataset seeder & live upgrader for Grand Lomé & Environs, Togo (ESSIVIVI)."""

import asyncio
from datetime import timedelta
import json
import logging
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.hashing import hash_password
from app.db.base import utc_now
from app.db.session import AsyncSessionLocal
from app.models import (
    Alert,
    AlertSeverity,
    AlertType,
    AssignmentStatus,
    AuditLog,
    ClientProfile,
    ClientType,
    DriverLocation,
    DriverProfile,
    DriverStatus,
    DriverStock,
    Model3DType,
    Order,
    OrderAssignment,
    OrderItem,
    OrderStatus,
    Payment,
    PaymentMethod,
    PaymentProviderType,
    PaymentStatus,
    Product,
    ProductCategory,
    Review,
    StockMovement,
    StockMovementType,
    SystemConfig,
    TransactionStatus,
    User,
    UserRole,
    VehicleType,
    Warehouse,
    WarehouseStock,
    Zone,
    estimate_eta_minutes,
    haversine_km,
    make_point_wkt,
    make_polygon_wkt,
)

logger = logging.getLogger(__name__)

DEMO_PASSWORD = "Essivivi2026!"

# 12 Accurate WGS84 Zones covering all 13 Communes of Grand Lomé (DAGL: Golfe & Agoè-Nyivé) + Environs
# Every polygon lies strictly on Togolese land north of the Gulf of Guinea shoreline (Boulevard du Mono)
LOME_ZONES: list[dict[str, Any]] = [
    {
        "name": "Tokoin",
        "slug": "tokoin",
        "description": "Golfe 3 — CHU Sylvanus Olympio, Tokoin-Séminaire, Tokoin-Wuiti, Doulassamé, GTA & Campus UL.",
        "center_lat": 6.1595,
        "center_lng": 1.2185,
        "color_hex": "#0B6E4F",
        "base_delivery_fee_fcfa": 500,
        "ring": [
            (1.2045, 6.1440),
            (1.2335, 6.1440),
            (1.2335, 6.1785),
            (1.2045, 6.1785),
        ],
    },
    {
        "name": "Bè",
        "slug": "be",
        "description": "Golfe 1 — Bè-Château, Bè-Kpota, Bè-Plage, Akodésséwa, Kanyikopé & Zone Portuaire.",
        "center_lat": 6.1415,
        "center_lng": 1.2565,
        "color_hex": "#059669",
        "base_delivery_fee_fcfa": 500,
        "ring": [
            (1.2335, 6.1275),
            (1.2850, 6.1365),
            (1.2850, 6.1605),
            (1.2335, 6.1585),
        ],
    },
    {
        "name": "Centre-Ville & Assivito",
        "slug": "assivito-amoutive",
        "description": "Golfe 4 Centre — Grand Marché d'Assigamé, Boulevard du 13 Janvier, Hanoukopé & Amoutivé.",
        "center_lat": 6.1295,
        "center_lng": 1.2225,
        "color_hex": "#D97706",
        "base_delivery_fee_fcfa": 500,
        "ring": [
            (1.2125, 6.1205),
            (1.2335, 6.1245),
            (1.2335, 6.1440),
            (1.2125, 6.1440),
        ],
    },
    {
        "name": "Nyékonakpoè",
        "slug": "nyekonakpoe",
        "description": "Golfe 4 Ouest — Nyékonakpoè, Rue des Flamboyants, Adjololo & Octaviano Nétimé.",
        "center_lat": 6.1368,
        "center_lng": 1.2038,
        "color_hex": "#EA580C",
        "base_delivery_fee_fcfa": 500,
        "ring": [
            (1.1985, 6.1275),
            (1.2125, 6.1275),
            (1.2125, 6.1455),
            (1.1985, 6.1455),
        ],
    },
    {
        "name": "Kodjoviakopé",
        "slug": "kodjoviakope",
        "description": "Golfe 4 Littoral Ouest — Frontière Aflao Ghana, Plage de Kodjoviakopé & Boulevard du Mono.",
        "center_lat": 6.1218,
        "center_lng": 1.2052,
        "color_hex": "#E11D48",
        "base_delivery_fee_fcfa": 500,
        "ring": [
            (1.1995, 6.1135),
            (1.2125, 6.1175),
            (1.2125, 6.1275),
            (1.1995, 6.1275),
        ],
    },
    {
        "name": "Hedzranawoé & Kégué",
        "slug": "hedzranawoe",
        "description": "Golfe 2 — Aéroport International Gnassingbé Eyadéma, Marché d'Hedzranawoé, Nukafu, Cité OUA & Kégué.",
        "center_lat": 6.1785,
        "center_lng": 1.2445,
        "color_hex": "#0284C7",
        "base_delivery_fee_fcfa": 600,
        "ring": [
            (1.2335, 6.1585),
            (1.2720, 6.1605),
            (1.2720, 6.2020),
            (1.2335, 6.2020),
        ],
    },
    {
        "name": "Djidjolé & Agbalépédogan",
        "slug": "djidjole-totsi",
        "description": "Golfe 5 (Aflao-Gakli) — Djidjolé, Totsi, Agbalépédogan, Klikamé & Adidoadin.",
        "center_lat": 6.1805,
        "center_lng": 1.1920,
        "color_hex": "#7C3AED",
        "base_delivery_fee_fcfa": 600,
        "ring": [
            (1.1740, 6.1620),
            (1.2045, 6.1620),
            (1.2045, 6.2020),
            (1.1740, 6.2020),
        ],
    },
    {
        "name": "Adidogomé & Sagbado",
        "slug": "adidogome",
        "description": "Golfe 7 & Environs Ouest — Carrefour Douane Adidogomé, Sagbado, Lankouvi, Ségbé & Aflao-Sagbado.",
        "center_lat": 6.1885,
        "center_lng": 1.1515,
        "color_hex": "#F97316",
        "base_delivery_fee_fcfa": 800,
        "ring": [
            (1.1180, 6.1640),
            (1.1740, 6.1640),
            (1.1740, 6.2100),
            (1.1180, 6.2100),
        ],
    },
    {
        "name": "Agoè-Nyivé",
        "slug": "agoe-nyive",
        "description": "Agoè-Nyivé 1 — Grand Marché d'Agoè Assiyéyé, Carrefour Deux Lions, Cacavéli & Démakpoè.",
        "center_lat": 6.2245,
        "center_lng": 1.2085,
        "color_hex": "#0D9488",
        "base_delivery_fee_fcfa": 800,
        "ring": [
            (1.1880, 6.2020),
            (1.2380, 6.2020),
            (1.2380, 6.2520),
            (1.1880, 6.2520),
        ],
    },
    {
        "name": "Légbassito & Vakpossito",
        "slug": "legbassito-vakpossito",
        "description": "Agoè-Nyivé 2 & 3 (Environs Nord-Ouest) — Vakpossito, Légbassito & Carrefour Bodjona.",
        "center_lat": 6.2410,
        "center_lng": 1.1675,
        "color_hex": "#16A34A",
        "base_delivery_fee_fcfa": 900,
        "ring": [
            (1.1450, 6.2150),
            (1.1880, 6.2150),
            (1.1880, 6.2680),
            (1.1450, 6.2680),
        ],
    },
    {
        "name": "Zanguéra (Sanguéra)",
        "slug": "zanguera",
        "description": "Agoè-Nyivé 5 (Environs Ouest RN5) — Sanguéra, Kohé & Axe Lomé–Kpalimé.",
        "center_lat": 6.2265,
        "center_lng": 1.1220,
        "color_hex": "#CA8A04",
        "base_delivery_fee_fcfa": 1000,
        "ring": [
            (1.0950, 6.2050),
            (1.1450, 6.2050),
            (1.1450, 6.2520),
            (1.0950, 6.2520),
        ],
    },
    {
        "name": "Baguida, Avépozo & Kpogan",
        "slug": "baguida",
        "description": "Golfe 6 (Environs Est Littoral RN2) — Monument de Baguida, Plage d'Avépozo, Kpogan & Dévégo.",
        "center_lat": 6.1645,
        "center_lng": 1.3240,
        "color_hex": "#0891B2",
        "base_delivery_fee_fcfa": 1000,
        "ring": [
            (1.2850, 6.1445),
            (1.3720, 6.1630),
            (1.3720, 6.1950),
            (1.2850, 6.1850),
        ],
    },
]

LOME_WAREHOUSES: list[dict[str, Any]] = [
    {
        "name": "Dépôt Central ESSIVIVI – Tokoin & Zone Industrielle",
        "code": "WH-LOME-CENTRAL",
        "address": "Boulevard du 13 Janvier / Tokoin-Séminaire, Lomé, Togo",
        "phone": "+22822214500",
        "lat": 6.1612,
        "lng": 1.2218,
        "is_main": True,
    },
    {
        "name": "Dépôt Nord ESSIVIVI – Agoè-Assiyéyé RN1",
        "code": "WH-AGOE-NORD",
        "address": "Route Nationale N1, face Grand Marché d'Agoè Assiyéyé, Grand Lomé",
        "phone": "+22822258810",
        "lat": 6.2248,
        "lng": 1.2082,
        "is_main": False,
    },
    {
        "name": "Dépôt Littoral Est ESSIVIVI – Rond-Point Port & Baguida",
        "code": "WH-BAGUIDA-EST",
        "address": "Route Internationale Lomé–Aného (RN2), Zone Portuaire / Baguida",
        "phone": "+22822271940",
        "lat": 6.1565,
        "lng": 1.2980,
        "is_main": False,
    },
]

ESSIVIVI_PRODUCTS: list[dict[str, Any]] = [
    {
        "sku": "ESS-BIERE-FLAG-C12",
        "name": "Flag Spéciale 65cl (Casier x12)",
        "brand": "BB Lomé",
        "category": ProductCategory.BEER,
        "packaging": "Casier de 12 bouteilles verre consignées 65cl",
        "volume_ml": 650,
        "unit_price_fcfa": 7800,
        "crate_size": 12,
        "color_hex": "#DC2626",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/flag-speciale.jpg",
        "low_stock_threshold": 25,
        "description": "La bière blonde Pils de référence brassée par BB Lomé (5,2°), livrée glacée à 4°C en bouteilles verre 65cl.",
        "wh_qty": 160,
    },
    {
        "sku": "ESS-BIERE-BEAUFORT-P6",
        "name": "Beaufort Lager 50cl (Pack x6)",
        "brand": "BB Lomé",
        "category": ProductCategory.BEER,
        "packaging": "Pack de 6 bouteilles verre émeraude 50cl",
        "volume_ml": 500,
        "unit_price_fcfa": 4200,
        "crate_size": 6,
        "color_hex": "#059669",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/beaufort-lager.jpg",
        "low_stock_threshold": 20,
        "description": "Bière blonde premium fine et désaltérante (4,6°) en bouteille verte emblématique BB Lomé.",
        "wh_qty": 120,
    },
    {
        "sku": "ESS-BIERE-PILS-C12",
        "name": "Pils BB Lomé 65cl (Casier x12)",
        "brand": "BB Lomé",
        "category": ProductCategory.BEER,
        "packaging": "Casier de 12 bouteilles verre 65cl",
        "volume_ml": 650,
        "unit_price_fcfa": 6600,
        "crate_size": 12,
        "color_hex": "#D97706",
        "model_3d_type": Model3DType.CRATE,
        "model_3d_path": "/models/essivivi_crate.glb",
        "image_url": "/images/products/pils-togo.jpg",
        "low_stock_threshold": 25,
        "description": "La Pils historique du Togo par BB Lomé, incontournable des maquis et terrasses de Tokoin à Baguida.",
        "wh_qty": 145,
    },
    {
        "sku": "ESS-BIERE-CASTEL-C12",
        "name": "Castel Beer 65cl (Casier x12)",
        "brand": "BB Lomé",
        "category": ProductCategory.BEER,
        "packaging": "Casier de 12 bouteilles verre 65cl",
        "volume_ml": 650,
        "unit_price_fcfa": 7200,
        "crate_size": 12,
        "color_hex": "#B91C1C",
        "model_3d_type": Model3DType.CRATE,
        "model_3d_path": "/models/essivivi_crate.glb",
        "image_url": "/images/products/castel-beer.jpg",
        "low_stock_threshold": 20,
        "description": "Bière blonde de caractère au goût rond et houblonné, livrée fraîche en casier complet.",
        "wh_qty": 110,
    },
    {
        "sku": "ESS-BIERE-AWOOYO-P6",
        "name": "Awooyo Spéciale 65cl (Pack x6)",
        "brand": "BB Lomé",
        "category": ProductCategory.BEER,
        "packaging": "Pack de 6 bouteilles verre 65cl",
        "volume_ml": 650,
        "unit_price_fcfa": 4500,
        "crate_size": 6,
        "color_hex": "#78350F",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/awooyo-speciale.jpg",
        "low_stock_threshold": 20,
        "description": "Bière brune puissante et maltée brassée au Togo, très appréciée en soirée à Lomé.",
        "wh_qty": 14,
    },
    {
        "sku": "ESS-BIERE-DJAMA-CAN6",
        "name": "Djama Pilsner 33cl (Pack x6)",
        "brand": "SNB Togo",
        "category": ProductCategory.BEER,
        "packaging": "Pack de 6 canettes & bouteilles 33cl",
        "volume_ml": 330,
        "unit_price_fcfa": 3600,
        "crate_size": 6,
        "color_hex": "#CA8A04",
        "model_3d_type": Model3DType.CAN,
        "model_3d_path": "/models/essivivi_can.glb",
        "image_url": "/images/products/djama-pilsner.jpg",
        "low_stock_threshold": 20,
        "description": "Pilsner togolaise de tradition allemande brassée par la SNB, pure malt et ultra-rafraîchissante.",
        "wh_qty": 95,
    },
    {
        "sku": "ESS-SODA-YOUKI-COCKTAIL",
        "name": "Youki Cocktail de Fruits 50cl (Pack x12)",
        "brand": "Youki • BB Lomé",
        "category": ProductCategory.SODA,
        "packaging": "Casier/Pack de 12 bouteilles verre 50cl",
        "volume_ml": 500,
        "unit_price_fcfa": 4800,
        "crate_size": 12,
        "color_hex": "#EA580C",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/youki-cocktail.jpg",
        "low_stock_threshold": 25,
        "description": "Le soda fruité iconique du Togo aux arômes exotiques pétillants, servi glacé.",
        "wh_qty": 150,
    },
    {
        "sku": "ESS-SODA-YOUKI-POMELO",
        "name": "Youki Pomelo 33cl (Pack x12)",
        "brand": "Youki • BB Lomé",
        "category": ProductCategory.SODA,
        "packaging": "Pack de 12 canettes fraîcheur 33cl",
        "volume_ml": 330,
        "unit_price_fcfa": 4500,
        "crate_size": 12,
        "color_hex": "#F59E0B",
        "model_3d_type": Model3DType.CAN,
        "model_3d_path": "/models/essivivi_can.glb",
        "image_url": "/images/products/youki-pomelo.jpg",
        "low_stock_threshold": 20,
        "description": "Boisson gazeuse rafraîchissante au pamplemousse rose Youki, idéale sous le soleil de Lomé.",
        "wh_qty": 130,
    },
    {
        "sku": "ESS-SODA-COCA-P12",
        "name": "Coca-Cola Original Verre 50cl (Casier x12)",
        "brand": "Coca-Cola",
        "category": ProductCategory.SODA,
        "packaging": "Casier de 12 bouteilles verre contour 50cl",
        "volume_ml": 500,
        "unit_price_fcfa": 5400,
        "crate_size": 12,
        "color_hex": "#DC2626",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/coca-cola.jpg",
        "low_stock_threshold": 25,
        "description": "Vraies bouteilles en verre Coca-Cola bien glacées pour restaurants, fêtes et maquis.",
        "wh_qty": 180,
    },
    {
        "sku": "ESS-SODA-FANTA-CAN12",
        "name": "Fanta Orange 33cl (Pack x12)",
        "brand": "Coca-Cola",
        "category": ProductCategory.SODA,
        "packaging": "Pack de 12 canettes 33cl",
        "volume_ml": 330,
        "unit_price_fcfa": 4800,
        "crate_size": 12,
        "color_hex": "#F97316",
        "model_3d_type": Model3DType.CAN,
        "model_3d_path": "/models/essivivi_can.glb",
        "image_url": "/images/products/fanta-orange.jpg",
        "low_stock_threshold": 20,
        "description": "Fanta Orange pétillant livré bien frais partout dans le Grand Lomé.",
        "wh_qty": 115,
    },
    {
        "sku": "ESS-JUS-VITALO-C24",
        "name": "Vitalo Grenadine 30cl (Casier x24)",
        "brand": "BB Lomé",
        "category": ProductCategory.JUICE,
        "packaging": "Casier de 24 bouteilles verre 30cl",
        "volume_ml": 300,
        "unit_price_fcfa": 7200,
        "crate_size": 24,
        "color_hex": "#E11D48",
        "model_3d_type": Model3DType.CRATE,
        "model_3d_path": "/models/essivivi_crate.glb",
        "image_url": "/images/products/vitalo-grenadine.jpg",
        "low_stock_threshold": 15,
        "description": "Douceur fruitée à la grenadine en bouteille verre, incontournable des réceptions à Lomé.",
        "wh_qty": 85,
    },
    {
        "sku": "ESS-EAU-VOLTIC-P6",
        "name": "Eau Minérale Voltic Togo 1.5L (Fardeau x6)",
        "brand": "Voltic Togo",
        "category": ProductCategory.WATER,
        "packaging": "Fardeau scellé de 6 bouteilles 1.5L",
        "volume_ml": 1500,
        "unit_price_fcfa": 2400,
        "crate_size": 6,
        "color_hex": "#0284C7",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/eau-voltic.jpg",
        "low_stock_threshold": 35,
        "description": "Eau minérale naturelle de référence au Togo en fardeau de 6 × 1,5 L.",
        "wh_qty": 240,
    },
    {
        "sku": "ESS-EAU-POSSOTOME-P6",
        "name": "Eau Thermale Possotomé Gazeuse 1L (Pack x6)",
        "brand": "Possotomé",
        "category": ProductCategory.WATER,
        "packaging": "Pack de 6 bouteilles 1L",
        "volume_ml": 1000,
        "unit_price_fcfa": 3300,
        "crate_size": 6,
        "color_hex": "#0D9488",
        "model_3d_type": Model3DType.BOTTLE,
        "model_3d_path": "/models/essivivi_bottle.glb",
        "image_url": "/images/products/eau-possotome.jpg",
        "low_stock_threshold": 20,
        "description": "Eau minérale thermale naturellement pétillante pour tables gastronomiques et hôtels de Lomé.",
        "wh_qty": 90,
    },
    {
        "sku": "ESS-ENERGY-XXL-CAN12",
        "name": "XXL Energy 33cl (Pack x12)",
        "brand": "BB Lomé",
        "category": ProductCategory.ENERGY,
        "packaging": "Pack de 12 canettes 33cl",
        "volume_ml": 330,
        "unit_price_fcfa": 6000,
        "crate_size": 12,
        "color_hex": "#1D4ED8",
        "model_3d_type": Model3DType.CAN,
        "model_3d_path": "/models/essivivi_can.glb",
        "image_url": "/images/products/xxl-energy.jpg",
        "low_stock_threshold": 18,
        "description": "Boisson énergisante glacée XXL Energy distribuée dans tout Lomé.",
        "wh_qty": 105,
    },
]


def _ring_to_geojson(ring: list[tuple[float, float]]) -> str:
    closed = list(ring)
    if closed[0] != closed[-1]:
        closed.append(closed[0])
    return json.dumps(
        {
            "type": "Polygon",
            "coordinates": [[[lng, lat] for lng, lat in closed]],
        }
    )


async def _sync_existing_catalog_and_greater_lome(session: AsyncSession) -> None:
    """Upsert product photographs, descriptions, and Greater Lomé environs zones on existing DBs."""
    existing_zones = {
        z.slug: z for z in (await session.scalars(select(Zone))).all()
    }
    for z_spec in LOME_ZONES:
        slug = z_spec["slug"]
        if slug in existing_zones:
            z = existing_zones[slug]
            z.name = z_spec["name"]
            z.description = z_spec["description"]
            z.center_lat = z_spec["center_lat"]
            z.center_lng = z_spec["center_lng"]
            z.boundary = make_polygon_wkt(z_spec["ring"])
            z.polygon_geojson = _ring_to_geojson(z_spec["ring"])
            z.color_hex = z_spec["color_hex"]
            z.base_delivery_fee_fcfa = z_spec["base_delivery_fee_fcfa"]
        else:
            session.add(
                Zone(
                    name=z_spec["name"],
                    slug=slug,
                    description=z_spec["description"],
                    center_lat=z_spec["center_lat"],
                    center_lng=z_spec["center_lng"],
                    boundary=make_polygon_wkt(z_spec["ring"]),
                    polygon_geojson=_ring_to_geojson(z_spec["ring"]),
                    color_hex=z_spec["color_hex"],
                    base_delivery_fee_fcfa=z_spec["base_delivery_fee_fcfa"],
                )
            )

    existing_wh = {
        w.code: w for w in (await session.scalars(select(Warehouse))).all()
    }
    newly_added_warehouses: list[Warehouse] = []
    for w_spec in LOME_WAREHOUSES:
        if w_spec["code"] in existing_wh:
            w = existing_wh[w_spec["code"]]
            w.name = w_spec["name"]
            w.address = w_spec["address"]
            w.lat = w_spec["lat"]
            w.lng = w_spec["lng"]
            w.location = make_point_wkt(w_spec["lat"], w_spec["lng"])
        else:
            new_wh = Warehouse(
                name=w_spec["name"],
                code=w_spec["code"],
                address=w_spec["address"],
                phone=w_spec["phone"],
                lat=w_spec["lat"],
                lng=w_spec["lng"],
                location=make_point_wkt(w_spec["lat"], w_spec["lng"]),
                is_main=w_spec["is_main"],
            )
            session.add(new_wh)
            newly_added_warehouses.append(new_wh)
    await session.flush()

    existing_prods = {
        p.sku: p for p in (await session.scalars(select(Product))).all()
    }
    for p_spec in ESSIVIVI_PRODUCTS:
        p = existing_prods.get(p_spec["sku"])
        if p is not None:
            p.name = p_spec["name"]
            p.brand = p_spec["brand"]
            p.packaging = p_spec["packaging"]
            p.image_url = p_spec["image_url"]
            p.color_hex = p_spec["color_hex"]
            p.model_3d_type = p_spec["model_3d_type"]
            p.model_3d_path = p_spec["model_3d_path"]
            p.description = p_spec["description"]
            for nw in newly_added_warehouses:
                session.add(
                    WarehouseStock(
                        warehouse_id=nw.id,
                        product_id=p.id,
                        quantity=max(20, p_spec["wh_qty"] // 2),
                        reserved_quantity=0,
                        low_stock_threshold=p_spec["low_stock_threshold"],
                    )
                )

    await session.commit()


async def seed_demo_data(session: AsyncSession) -> dict[str, int]:
    """Populate Greater Lomé demo data if empty, or sync photos & environs zones if existing."""
    existing_users = await session.scalar(select(func.count()).select_from(User))
    if existing_users and existing_users > 0:
        await _sync_existing_catalog_and_greater_lome(session)
        logger.info(
            "ESSIVIVI existing DB synced with Greater Lomé zones & real beverage photos (%s users).",
            existing_users,
        )
        return {"seeded": 0, "synced": 1, "existing_users": int(existing_users)}

    now = utc_now()
    pwd_hash = hash_password(DEMO_PASSWORD)

    # 1. System Config
    session.add(
        SystemConfig(
            key="assignment_algorithm",
            value_json={
                "weight_distance": settings.assignment_weight_distance,
                "weight_stock": settings.assignment_weight_stock,
                "weight_load": settings.assignment_weight_load,
                "weight_rating": settings.assignment_weight_rating,
                "max_detour_km": settings.assignment_max_detour_km,
                "reference_distance_km": 15.0,
                "offer_timeout_seconds": settings.assignment_offer_timeout_seconds,
                "max_active_orders_per_driver": settings.assignment_max_active_orders,
            },
            description="Pondérations et seuils de l'algorithme d'attribution spatial des commandes",
        )
    )

    # 2. Zones of Greater Lomé & Environs
    zones_by_slug: dict[str, Zone] = {}
    for z_spec in LOME_ZONES:
        zone = Zone(
            name=z_spec["name"],
            slug=z_spec["slug"],
            description=z_spec["description"],
            center_lat=z_spec["center_lat"],
            center_lng=z_spec["center_lng"],
            boundary=make_polygon_wkt(z_spec["ring"]),
            polygon_geojson=_ring_to_geojson(z_spec["ring"]),
            color_hex=z_spec["color_hex"],
            base_delivery_fee_fcfa=z_spec["base_delivery_fee_fcfa"],
        )
        session.add(zone)
        zones_by_slug[z_spec["slug"]] = zone

    # 3. Warehouses
    warehouses: list[Warehouse] = []
    for w_spec in LOME_WAREHOUSES:
        wh = Warehouse(
            name=w_spec["name"],
            code=w_spec["code"],
            address=w_spec["address"],
            phone=w_spec["phone"],
            lat=w_spec["lat"],
            lng=w_spec["lng"],
            location=make_point_wkt(w_spec["lat"], w_spec["lng"]),
            is_main=w_spec["is_main"],
        )
        session.add(wh)
        warehouses.append(wh)

    await session.flush()
    main_wh = warehouses[0]

    # 4. Products & Warehouse Stocks
    products_by_sku: dict[str, Product] = {}
    for p_spec in ESSIVIVI_PRODUCTS:
        product = Product(
            sku=p_spec["sku"],
            name=p_spec["name"],
            brand=p_spec["brand"],
            category=p_spec["category"],
            packaging=p_spec["packaging"],
            volume_ml=p_spec["volume_ml"],
            unit_price_fcfa=p_spec["unit_price_fcfa"],
            crate_size=p_spec["crate_size"],
            color_hex=p_spec["color_hex"],
            model_3d_type=p_spec["model_3d_type"],
            model_3d_path=p_spec["model_3d_path"],
            image_url=p_spec["image_url"],
            low_stock_threshold=p_spec["low_stock_threshold"],
            description=p_spec["description"],
            is_active=True,
        )
        session.add(product)
        products_by_sku[p_spec["sku"]] = product

    await session.flush()

    manager = User(
        full_name="Ama Kpegba (Gestionnaire Grand Lomé)",
        email="admin@essivivi.tg",
        phone="+22890000100",
        password_hash=pwd_hash,
        role=UserRole.MANAGER,
        is_active=True,
    )
    session.add(manager)
    await session.flush()

    for p_spec in ESSIVIVI_PRODUCTS:
        prod = products_by_sku[p_spec["sku"]]
        qty_main = p_spec["wh_qty"]
        for wh in warehouses:
            qty_wh = qty_main if wh.is_main else max(20, qty_main // 2)
            session.add(
                WarehouseStock(
                    warehouse_id=wh.id,
                    product_id=prod.id,
                    quantity=qty_wh,
                    reserved_quantity=0,
                    low_stock_threshold=(
                        p_spec["low_stock_threshold"]
                        if wh.is_main
                        else max(10, p_spec["low_stock_threshold"] // 2)
                    ),
                )
            )
        session.add(
            StockMovement(
                product_id=prod.id,
                movement_type=StockMovementType.WAREHOUSE_IN,
                warehouse_id=main_wh.id,
                actor_user_id=manager.id,
                quantity_delta=qty_main,
                reason="Dotation initiale Dépôt Central Tokoin",
            )
        )
        if qty_main < p_spec["low_stock_threshold"]:
            session.add(
                Alert(
                    alert_type=AlertType.LOW_STOCK,
                    severity=AlertSeverity.WARNING,
                    title=f"Stock bas : {prod.name}",
                    message=(
                        f"Le stock au Dépôt Central Tokoin est de {qty_main} unités "
                        f"(seuil d'alerte : {p_spec['low_stock_threshold']})."
                    ),
                    product_id=prod.id,
                    is_resolved=False,
                )
            )

    # 5. Drivers & Embedded Vehicle Stocks
    drivers_spec = [
        {
            "name": "Koffi Mensah",
            "email": "koffi.mensah@essivivi.tg",
            "phone": "+22890110001",
            "vehicle_type": VehicleType.TRICYCLE,
            "plate": "TG-4821-AZ",
            "capacity": 36,
            "status": DriverStatus.AVAILABLE,
            "lat": 6.1578,
            "lng": 1.2205,
            "rating": 4.9,
            "rating_count": 38,
            "deliveries": 64,
            "earnings": 54800,
            "active_orders": 0,
            "stock_level": "FULL",
        },
        {
            "name": "Komi Agbeko",
            "email": "komi.agbeko@essivivi.tg",
            "phone": "+22890110002",
            "vehicle_type": VehicleType.TRICYCLE,
            "plate": "TG-5190-BA",
            "capacity": 32,
            "status": DriverStatus.AVAILABLE,
            "lat": 6.1388,
            "lng": 1.2442,
            "rating": 4.7,
            "rating_count": 29,
            "deliveries": 49,
            "earnings": 41200,
            "active_orders": 0,
            "stock_level": "PARTIAL",
        },
        {
            "name": "Yawovi Tetteh",
            "email": "yawovi.tetteh@essivivi.tg",
            "phone": "+22890110003",
            "vehicle_type": VehicleType.VAN,
            "plate": "TG-8812-BL",
            "capacity": 70,
            "status": DriverStatus.AVAILABLE,
            "lat": 6.1830,
            "lng": 1.1645,
            "rating": 4.8,
            "rating_count": 44,
            "deliveries": 78,
            "earnings": 71500,
            "active_orders": 0,
            "stock_level": "HIGH",
        },
        {
            "name": "Edem Lawson",
            "email": "edem.lawson@essivivi.tg",
            "phone": "+22890110004",
            "vehicle_type": VehicleType.MOTO,
            "plate": "TG-2304-AT",
            "capacity": 14,
            "status": DriverStatus.EN_ROUTE,
            "lat": 6.1415,
            "lng": 1.2090,
            "rating": 4.6,
            "rating_count": 21,
            "deliveries": 33,
            "earnings": 27400,
            "active_orders": 1,
            "stock_level": "MEDIUM",
        },
        {
            "name": "Kodjo Amegan",
            "email": "kodjo.amegan@essivivi.tg",
            "phone": "+22890110005",
            "vehicle_type": VehicleType.TRICYCLE,
            "plate": "TG-6043-BM",
            "capacity": 32,
            "status": DriverStatus.PAUSED,
            "lat": 6.2210,
            "lng": 1.2115,
            "rating": 4.5,
            "rating_count": 17,
            "deliveries": 25,
            "earnings": 21000,
            "active_orders": 0,
            "stock_level": "MEDIUM",
        },
    ]

    driver_profiles: list[DriverProfile] = []
    for d_spec in drivers_spec:
        d_user = User(
            full_name=d_spec["name"],
            email=d_spec["email"],
            phone=d_spec["phone"],
            password_hash=pwd_hash,
            role=UserRole.DRIVER,
            is_active=True,
        )
        session.add(d_user)
        await session.flush()

        d_prof = DriverProfile(
            user_id=d_user.id,
            vehicle_type=d_spec["vehicle_type"],
            vehicle_plate=d_spec["plate"],
            max_capacity_crates=d_spec["capacity"],
            status=d_spec["status"],
            current_lat=d_spec["lat"],
            current_lng=d_spec["lng"],
            current_location=make_point_wkt(d_spec["lat"], d_spec["lng"]),
            heading_deg=115.0,
            speed_kmh=22.0 if d_spec["status"] == DriverStatus.EN_ROUTE else 0.0,
            last_location_at=now,
            rating_avg=d_spec["rating"],
            rating_count=d_spec["rating_count"],
            total_deliveries=d_spec["deliveries"],
            total_earnings_fcfa=d_spec["earnings"],
            active_orders_count=d_spec["active_orders"],
        )
        session.add(d_prof)
        await session.flush()
        driver_profiles.append(d_prof)

        session.add(
            DriverLocation(
                driver_id=d_prof.id,
                lat=d_spec["lat"],
                lng=d_spec["lng"],
                location=make_point_wkt(d_spec["lat"], d_spec["lng"]),
                speed_kmh=d_prof.speed_kmh,
                heading_deg=115.0,
                is_offline_synced=False,
                recorded_at=now,
            )
        )

        for idx, prod in enumerate(products_by_sku.values()):
            level = d_spec["stock_level"]
            if level == "HIGH":
                qty = 14 if idx < 8 else 8
            elif level == "FULL":
                qty = 8 if idx < 10 else 5
            elif level == "PARTIAL":
                qty = 2 if prod.category == ProductCategory.BEER else 5
            else:
                qty = 4
            session.add(
                DriverStock(
                    driver_id=d_prof.id,
                    product_id=prod.id,
                    quantity=qty,
                    reserved_quantity=0,
                )
            )

    # 6. Clients across Greater Lomé & Environs
    clients_spec = [
        {
            "name": "Mensavi Lawson",
            "business": "Maquis Le Palmier d'Or",
            "type": ClientType.MAQUIS,
            "email": "maquis.palmier@client.tg",
            "phone": "+22891220001",
            "zone": "tokoin",
            "address": "Rue de l'OCAM, Tokoin-Habitat, Lomé",
            "lat": 6.1552,
            "lng": 1.2168,
            "regularity": 98.5,
            "points": 520,
        },
        {
            "name": "Akouvi Gbadamassi",
            "business": "Bar Terrasse La Lagune",
            "type": ClientType.BAR,
            "email": "bar.lagune@client.tg",
            "phone": "+22891220002",
            "zone": "be",
            "address": "Boulevard du Mono, Bè-Plage, Lomé",
            "lat": 6.1342,
            "lng": 1.2485,
            "regularity": 91.0,
            "points": 410,
        },
        {
            "name": "Sénamé Broda",
            "business": "Restaurant Chez Broda",
            "type": ClientType.RESTAURANT,
            "email": "chez.broda@client.tg",
            "phone": "+22891220003",
            "zone": "hedzranawoe",
            "address": "Avenue Jean-Paul II, Hedzranawoé, Lomé",
            "lat": 6.1764,
            "lng": 1.2368,
            "regularity": 84.0,
            "points": 295,
        },
        {
            "name": "Dzidzor Koudjo",
            "business": "Maquis Étoile du Golfe",
            "type": ClientType.MAQUIS,
            "email": "etoile.golfe@client.tg",
            "phone": "+22891220004",
            "zone": "nyekonakpoe",
            "address": "Rue des Flamboyants, Nyékonakpoè, Lomé",
            "lat": 6.1369,
            "lng": 1.2022,
            "regularity": 79.5,
            "points": 240,
        },
        {
            "name": "Essowè Tchalla",
            "business": "Cave & Boutique Fraîcheur Agoè",
            "type": ClientType.BOUTIQUE,
            "email": "boutique.agoe@client.tg",
            "phone": "+22891220005",
            "zone": "agoe-nyive",
            "address": "Carrefour Deux Lions, Agoè-Assiyéyé, Grand Lomé",
            "lat": 6.2205,
            "lng": 1.2148,
            "regularity": 72.0,
            "points": 180,
        },
        {
            "name": "Afiwa Dogbé",
            "business": None,
            "type": ClientType.PARTICULIER,
            "email": "afiwa.dogbe@client.tg",
            "phone": "+22891220006",
            "zone": "adidogome",
            "address": "Carrefour Douane, Adidogomé – Sagbado, Grand Lomé",
            "lat": 6.1862,
            "lng": 1.1628,
            "regularity": 64.0,
            "points": 115,
        },
    ]

    client_users: list[tuple[User, ClientProfile]] = []
    for c_spec in clients_spec:
        c_user = User(
            full_name=c_spec["name"],
            email=c_spec["email"],
            phone=c_spec["phone"],
            password_hash=pwd_hash,
            role=UserRole.CLIENT,
            is_active=True,
        )
        session.add(c_user)
        await session.flush()

        zone_obj = zones_by_slug[c_spec["zone"]]
        c_prof = ClientProfile(
            user_id=c_user.id,
            business_name=c_spec["business"],
            client_type=c_spec["type"],
            default_address=c_spec["address"],
            zone_id=zone_obj.id,
            default_lat=c_spec["lat"],
            default_lng=c_spec["lng"],
            default_location=make_point_wkt(c_spec["lat"], c_spec["lng"]),
            total_orders=0,
            total_spent_fcfa=0,
            regularity_score=c_spec["regularity"],
            loyalty_points=c_spec["points"],
        )
        session.add(c_prof)
        await session.flush()
        client_users.append((c_user, c_prof))

    # 7. Historical Delivered Orders
    historical_blueprints = [
        (0, 0, [("ESS-BIERE-FLAG-C12", 4), ("ESS-SODA-YOUKI-COCKTAIL", 3)], PaymentMethod.TMONEY, 18, 5, "Livraison impeccable et ultra rapide !"),
        (0, 0, [("ESS-BIERE-FLAG-C12", 5), ("ESS-BIERE-BEAUFORT-P6", 4)], PaymentMethod.TMONEY, 14, 5, "Toujours bien frais, merci Koffi."),
        (0, 2, [("ESS-BIERE-PILS-C12", 4), ("ESS-EAU-VOLTIC-P6", 5)], PaymentMethod.FLOOZ, 10, 5, "Parfait pour le week-end."),
        (0, 0, [("ESS-BIERE-FLAG-C12", 6), ("ESS-SODA-COCA-P12", 2)], PaymentMethod.TMONEY, 5, 5, "Service numéro 1 à Tokoin."),
        (0, 0, [("ESS-BIERE-FLAG-C12", 3), ("ESS-JUS-VITALO-C24", 2)], PaymentMethod.CASH, 1, 5, "Rien à redire."),
        (1, 1, [("ESS-BIERE-PILS-C12", 4), ("ESS-BIERE-DJAMA-CAN6", 4)], PaymentMethod.FLOOZ, 16, 5, "Super service à Bè-Plage."),
        (1, 1, [("ESS-BIERE-CASTEL-C12", 3), ("ESS-SODA-YOUKI-POMELO", 3)], PaymentMethod.CASH, 11, 4, "Bon suivi sur la carte."),
        (1, 0, [("ESS-BIERE-PILS-C12", 5), ("ESS-ENERGY-XXL-CAN12", 2)], PaymentMethod.TMONEY, 6, 5, "Très ponctuel !"),
        (1, 1, [("ESS-BIERE-DJAMA-CAN6", 5), ("ESS-EAU-VOLTIC-P6", 3)], PaymentMethod.FLOOZ, 2, 5, "Top !"),
        (2, 0, [("ESS-SODA-COCA-P12", 4), ("ESS-EAU-POSSOTOME-P6", 4)], PaymentMethod.TMONEY, 9, 5, "Bouteilles intactes et bien fraîches."),
        (2, 2, [("ESS-SODA-YOUKI-COCKTAIL", 3), ("ESS-BIERE-BEAUFORT-P6", 3)], PaymentMethod.CASH, 3, 5, "Excellent."),
        (4, 2, [("ESS-EAU-VOLTIC-P6", 10), ("ESS-SODA-FANTA-CAN12", 4)], PaymentMethod.TMONEY, 4, 5, "Fourgonnette bien équipée."),
    ]

    seq = 1
    for c_idx, d_idx, items_list, pay_method, days_ago, stars, review_text in historical_blueprints:
        c_user, c_prof = client_users[c_idx]
        d_prof = driver_profiles[d_idx]
        zone_obj = next(z for z in zones_by_slug.values() if z.id == c_prof.zone_id)
        created_ts = now - timedelta(days=days_ago, hours=3)
        delivered_ts = created_ts + timedelta(minutes=24)

        subtotal = 0
        built_items: list[OrderItem] = []
        for sku, qty in items_list:
            prod = products_by_sku[sku]
            line_total = prod.unit_price_fcfa * qty
            subtotal += line_total
            built_items.append(
                OrderItem(
                    product_id=prod.id,
                    quantity=qty,
                    unit_price_fcfa=prod.unit_price_fcfa,
                    line_total_fcfa=line_total,
                    created_at=created_ts,
                    updated_at=delivered_ts,
                )
            )

        fee = zone_obj.base_delivery_fee_fcfa
        dist_km = haversine_km(main_wh.lat, main_wh.lng, c_prof.default_lat, c_prof.default_lng)
        order = Order(
            order_number=f"ESS-202612-{seq:04d}",
            client_id=c_user.id,
            assigned_driver_id=d_prof.id,
            zone_id=zone_obj.id,
            warehouse_id=main_wh.id,
            status=OrderStatus.DELIVERED,
            requires_restock=False,
            delivery_address=c_prof.default_address,
            delivery_lat=c_prof.default_lat,
            delivery_lng=c_prof.default_lng,
            delivery_location=make_point_wkt(c_prof.default_lat, c_prof.default_lng),
            subtotal_fcfa=subtotal,
            delivery_fee_fcfa=fee,
            driver_commission_fcfa=max(600, int(subtotal * 0.04)),
            total_fcfa=subtotal + fee,
            payment_method=pay_method,
            payment_status=PaymentStatus.PAID,
            confirmation_code=f"{4100 + seq}",
            distance_km=dist_km,
            estimated_eta_minutes=estimate_eta_minutes(dist_km),
            assignment_score=91.4,
            assignment_breakdown={
                "distance_score": 0.92,
                "stock_score": 1.0,
                "load_score": 1.0,
                "rating_score": round(d_prof.rating_avg / 5.0, 2),
                "mode": "DIRECT_STOCK",
            },
            created_at=created_ts,
            updated_at=delivered_ts,
            assigned_at=created_ts + timedelta(seconds=12),
            accepted_at=created_ts + timedelta(seconds=38),
            en_route_at=created_ts + timedelta(minutes=4),
            arrived_at=created_ts + timedelta(minutes=21),
            delivered_at=delivered_ts,
        )
        order.items.extend(built_items)
        session.add(order)
        await session.flush()

        session.add(
            Payment(
                order_id=order.id,
                method=pay_method,
                provider=PaymentProviderType.INTERNAL_SIM,
                phone_number=c_user.phone,
                amount_fcfa=order.total_fcfa,
                status=TransactionStatus.SUCCESS,
                external_ref=f"TX-TG-{seq:06d}",
                idempotency_key=f"seed-pay-{seq:04d}",
                confirmed_at=delivered_ts,
                created_at=created_ts,
                updated_at=delivered_ts,
            )
        )
        session.add(
            Review(
                order_id=order.id,
                client_id=c_user.id,
                driver_id=d_prof.id,
                rating=stars,
                comment=review_text,
                created_at=delivered_ts,
                updated_at=delivered_ts,
            )
        )

        c_prof.total_orders += 1
        c_prof.total_spent_fcfa += order.total_fcfa
        c_prof.last_order_at = delivered_ts
        seq += 1

    # 8. Live Active Order
    live_client_user, live_client_prof = client_users[3]
    live_driver = driver_profiles[3]
    live_zone = zones_by_slug["nyekonakpoe"]
    p_flag = products_by_sku["ESS-BIERE-FLAG-C12"]
    p_youki = products_by_sku["ESS-SODA-YOUKI-COCKTAIL"]
    live_sub = p_flag.unit_price_fcfa * 2 + p_youki.unit_price_fcfa * 2
    live_dist = haversine_km(
        live_driver.current_lat,
        live_driver.current_lng,
        live_client_prof.default_lat,
        live_client_prof.default_lng,
    )
    live_order = Order(
        order_number=f"ESS-202612-{seq:04d}",
        client_id=live_client_user.id,
        assigned_driver_id=live_driver.id,
        zone_id=live_zone.id,
        warehouse_id=main_wh.id,
        status=OrderStatus.EN_ROUTE,
        requires_restock=False,
        delivery_address=live_client_prof.default_address,
        delivery_lat=live_client_prof.default_lat,
        delivery_lng=live_client_prof.default_lng,
        delivery_location=make_point_wkt(
            live_client_prof.default_lat,
            live_client_prof.default_lng,
        ),
        subtotal_fcfa=live_sub,
        delivery_fee_fcfa=live_zone.base_delivery_fee_fcfa,
        driver_commission_fcfa=1100,
        total_fcfa=live_sub + live_zone.base_delivery_fee_fcfa,
        payment_method=PaymentMethod.TMONEY,
        payment_status=PaymentStatus.PAID,
        confirmation_code="7392",
        delivery_notes="Entrée principale terrasse côté boulevard.",
        distance_km=live_dist,
        estimated_eta_minutes=estimate_eta_minutes(live_dist),
        assignment_score=88.6,
        assignment_breakdown={
            "distance_score": 0.94,
            "stock_score": 1.0,
            "load_score": 0.67,
            "rating_score": 0.92,
            "mode": "DIRECT_STOCK",
        },
        assigned_at=now - timedelta(minutes=9),
        accepted_at=now - timedelta(minutes=8),
        en_route_at=now - timedelta(minutes=6),
    )
    live_order.items.extend(
        [
            OrderItem(
                product_id=p_flag.id,
                quantity=2,
                unit_price_fcfa=p_flag.unit_price_fcfa,
                line_total_fcfa=p_flag.unit_price_fcfa * 2,
            ),
            OrderItem(
                product_id=p_youki.id,
                quantity=2,
                unit_price_fcfa=p_youki.unit_price_fcfa,
                line_total_fcfa=p_youki.unit_price_fcfa * 2,
            ),
        ]
    )
    session.add(live_order)
    await session.flush()

    session.add(
        OrderAssignment(
            order_id=live_order.id,
            driver_id=live_driver.id,
            attempt_no=1,
            score=88.6,
            score_breakdown=live_order.assignment_breakdown or {},
            requires_restock=False,
            detour_km=0.0,
            status=AssignmentStatus.ACCEPTED,
            is_manual=False,
            offered_at=now - timedelta(minutes=9),
            responded_at=now - timedelta(minutes=8),
        )
    )

    session.add(
        AuditLog(
            actor_user_id=manager.id,
            actor_role=UserRole.MANAGER.value,
            action="SYSTEM_SEED_INITIALIZED",
            entity_type="system",
            entity_id="grand-lome-v2",
            details={
                "zones": len(LOME_ZONES),
                "warehouses": len(LOME_WAREHOUSES),
                "products": len(ESSIVIVI_PRODUCTS),
                "drivers": len(drivers_spec),
                "clients": len(clients_spec),
            },
            ip_address="127.0.0.1",
        )
    )

    await session.commit()
    logger.info("ESSIVIVI Grand Lomé seed completed successfully.")
    return {
        "seeded": 1,
        "zones": len(LOME_ZONES),
        "warehouses": len(LOME_WAREHOUSES),
        "products": len(ESSIVIVI_PRODUCTS),
        "drivers": len(drivers_spec),
        "clients": len(clients_spec),
        "orders": seq,
    }


async def _main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")
    async with AsyncSessionLocal() as session:
        summary = await seed_demo_data(session)
        logger.info("Seed summary: %s", summary)


if __name__ == "__main__":
    asyncio.run(_main())
