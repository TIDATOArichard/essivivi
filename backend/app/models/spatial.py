"""PostGIS WKT helpers and spherical distance calculations for Lomé."""

import math
from geoalchemy2 import WKTElement

EARTH_RADIUS_KM = 6371.0088


def make_point_wkt(lat: float, lng: float) -> WKTElement:
    """Build a WGS84 PostGIS POINT WKTElement (note: WKT order is longitude latitude)."""
    if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
        raise ValueError(f"Invalid GPS coordinates: lat={lat}, lng={lng}")
    return WKTElement(f"POINT({lng:.6f} {lat:.6f})", srid=4326)


def make_polygon_wkt(ring_lng_lat: list[tuple[float, float]]) -> WKTElement:
    """Build a closed WGS84 PostGIS POLYGON WKTElement from (lng, lat) vertices."""
    if len(ring_lng_lat) < 3:
        raise ValueError("A polygon requires at least 3 vertices.")
    coords = list(ring_lng_lat)
    if coords[0] != coords[-1]:
        coords.append(coords[0])
    formatted = ", ".join(f"{lng:.6f} {lat:.6f}" for lng, lat in coords)
    return WKTElement(f"POLYGON(({formatted}))", srid=4326)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calculate great-circle distance in kilometers between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(EARTH_RADIUS_KM * c, 4)


def estimate_eta_minutes(distance_km: float, avg_urban_speed_kmh: float = 24.0) -> int:
    """Estimate urban Lomé delivery ETA in minutes with handling buffer."""
    if distance_km <= 0:
        return 3
    travel_minutes = (distance_km / max(avg_urban_speed_kmh, 5.0)) * 60.0
    return max(4, round(travel_minutes + 3.0))
