/**
 * Precision Geolocation, Landmark Directory, Nominatim Togo Geocoding & OSRM Real Street Routing
 * Covering all 13 Communes of the District Autonome du Grand Lomé (DAGL) & Environs (Togo).
 */

export interface TogoPlace {
  id: string;
  label: string;
  sublabel: string;
  commune: string;
  lat: number;
  lng: number;
}

// Verified exact WGS84 GPS landmarks across Lomé, Golfe 1..7, Agoè-Nyivé 1..6 & Environs
export const GRAND_LOME_LANDMARKS: TogoPlace[] = [
  {
    id: "assigame",
    label: "Grand Marché d'Assigamé (Adawlato)",
    sublabel: "Centre-Ville Assivito, Boulevard du 13 Janvier, Lomé",
    commune: "Golfe 4",
    lat: 6.1268,
    lng: 1.2248,
  },
  {
    id: "deckon",
    label: "Carrefour Deckon",
    sublabel: "Amoutivé / Boulevard du 13 Janvier, Lomé",
    commune: "Golfe 4",
    lat: 6.1355,
    lng: 1.2254,
  },
  {
    id: "kodjoviakope-aflao",
    label: "Kodjoviakopé — Frontière Aflao & Plage",
    sublabel: "Boulevard du Mono Ouest, Lomé",
    commune: "Golfe 4",
    lat: 6.1194,
    lng: 1.2025,
  },
  {
    id: "nyekonakpoe",
    label: "Nyékonakpoè — Rue des Flamboyants",
    sublabel: "Quartier Nyékonakpoè, Lomé",
    commune: "Golfe 4",
    lat: 6.1369,
    lng: 1.2028,
  },
  {
    id: "chu-tokoin",
    label: "CHU Sylvanus Olympio & Tokoin-Hôpital",
    sublabel: "Tokoin, Lomé",
    commune: "Golfe 3",
    lat: 6.1489,
    lng: 1.2136,
  },
  {
    id: "tokoin-seminaire",
    label: "Tokoin-Séminaire & Tokoin-Habitat",
    sublabel: "Rue de l'OCAM, Tokoin, Lomé",
    commune: "Golfe 3",
    lat: 6.1585,
    lng: 1.2195,
  },
  {
    id: "universite-lome",
    label: "Université de Lomé (Campus Nord & Sud)",
    sublabel: "Boulevard Gnassingbé Eyadéma, Tokoin-Wuiti, Lomé",
    commune: "Golfe 3",
    lat: 6.1748,
    lng: 1.2132,
  },
  {
    id: "gta",
    label: "Rond-Point GTA & Agbalépédogan Est",
    sublabel: "Route Nationale N1, Lomé",
    commune: "Golfe 3 / Golfe 5",
    lat: 6.1852,
    lng: 1.2112,
  },
  {
    id: "colombe-paix",
    label: "Rond-Point Colombe de la Paix",
    sublabel: "Jonction Aéroport / Tokoin / Nukafu, Lomé",
    commune: "Golfe 2 / Golfe 3",
    lat: 6.1579,
    lng: 1.2339,
  },
  {
    id: "aeroport-lome",
    label: "Aéroport International Gnassingbé Eyadéma (LFW)",
    sublabel: "Tokoin-Aéroport / Hedzranawoé, Lomé",
    commune: "Golfe 2",
    lat: 6.1656,
    lng: 1.2545,
  },
  {
    id: "hedzranawoe",
    label: "Marché d'Hedzranawoé & Avenue Jean-Paul II",
    sublabel: "Hedzranawoé, Lomé",
    commune: "Golfe 2",
    lat: 6.1778,
    lng: 1.2432,
  },
  {
    id: "kegue",
    label: "Stade de Kégué & Cité OUA",
    sublabel: "Kégué / Attiégou, Lomé",
    commune: "Golfe 2",
    lat: 6.1972,
    lng: 1.2481,
  },
  {
    id: "be-chateau",
    label: "Bè-Château & Lagune de Bè",
    sublabel: "Quartier Bè, Lomé",
    commune: "Golfe 1",
    lat: 6.1368,
    lng: 1.2435,
  },
  {
    id: "be-kpota",
    label: "Bè-Kpota & Akodésséwa",
    sublabel: "Boulevard de l'Oti, Bè Est, Lomé",
    commune: "Golfe 1",
    lat: 6.1485,
    lng: 1.2618,
  },
  {
    id: "port-autonome",
    label: "Port Autonome de Lomé & Rond-Point Port",
    sublabel: "Zone Portuaire Industrielle, Lomé",
    commune: "Golfe 1",
    lat: 6.1449,
    lng: 1.2848,
  },
  {
    id: "djidjole-totsi",
    label: "Carrefour Totsi & Djidjolé",
    sublabel: "Aflao-Gakli, Lomé",
    commune: "Golfe 5",
    lat: 6.1784,
    lng: 1.1862,
  },
  {
    id: "agbalepedogan",
    label: "Agbalépédogan, Klikamé & Adidoadin",
    sublabel: "Golfe 5 Nord, Lomé",
    commune: "Golfe 5",
    lat: 6.1886,
    lng: 1.1965,
  },
  {
    id: "adidogome-douane",
    label: "Carrefour Douane d'Adidogomé",
    sublabel: "Route de Kpalimé (RN5), Adidogomé, Grand Lomé",
    commune: "Golfe 7",
    lat: 6.1898,
    lng: 1.1585,
  },
  {
    id: "sagbado",
    label: "Sagbado, Lankouvi & Ségbé",
    sublabel: "Environs Ouest du Grand Lomé",
    commune: "Golfe 7",
    lat: 6.1865,
    lng: 1.1325,
  },
  {
    id: "baguida",
    label: "Baguida — Monument & Plage de Baguida",
    sublabel: "Route Internationale Lomé–Aného (RN2), Environs Est",
    commune: "Golfe 6",
    lat: 6.1618,
    lng: 1.3185,
  },
  {
    id: "avepozo-kpogan",
    label: "Avépozo & Kpogan (Littoral Est)",
    sublabel: "Route d'Aného (RN2), Environs Est Grand Lomé",
    commune: "Golfe 6",
    lat: 6.1722,
    lng: 1.3568,
  },
  {
    id: "agoe-assiyeye",
    label: "Grand Marché d'Agoè-Assiyéyé & Deux Lions",
    sublabel: "Route Nationale N1, Agoè-Nyivé, Grand Lomé",
    commune: "Agoè-Nyivé 1",
    lat: 6.2248,
    lng: 1.2082,
  },
  {
    id: "cacaveli",
    label: "Cacavéli, Démakpoè & Agoè-Zongo",
    sublabel: "Agoè-Nyivé Centre & Nord, Grand Lomé",
    commune: "Agoè-Nyivé 1",
    lat: 6.2385,
    lng: 1.2145,
  },
  {
    id: "legbassito-vakpossito",
    label: "Vakpossito & Légbassito",
    sublabel: "Environs Nord-Ouest du Grand Lomé",
    commune: "Agoè-Nyivé 2 & 3",
    lat: 6.2415,
    lng: 1.1682,
  },
  {
    id: "zanguera",
    label: "Zanguéra (Sanguéra) & Kohé",
    sublabel: "Route de Kpalimé (RN5), Environs Ouest Grand Lomé",
    commune: "Agoè-Nyivé 5",
    lat: 6.2265,
    lng: 1.1225,
  },
  {
    id: "togblekope-adetikope",
    label: "Togblékopé & Adétikopé (PIA)",
    sublabel: "Route Nationale N1, Environs Nord Grand Lomé",
    commune: "Agoè-Nyivé 4 & 6",
    lat: 6.2845,
    lng: 1.2138,
  },
];

// Bounding box for Greater Lomé & Environs (from Ségbé/Zanguéra West to Kpogan/Aného road East, Coastline to Adétikopé North)
export const GRAND_LOME_BOUNDS = {
  minLat: 6.108,
  maxLat: 6.345,
  minLng: 1.075,
  maxLng: 1.405,
};

export function findNearestLomeLandmark(lat: number, lng: number): TogoPlace {
  let best = GRAND_LOME_LANDMARKS[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const place of GRAND_LOME_LANDMARKS) {
    const dLat = lat - place.lat;
    const dLng = lng - place.lng;
    const dist = dLat * dLat + dLng * dLng;
    if (dist < bestDist) {
      bestDist = dist;
      best = place;
    }
  }
  return best;
}

/**
 * Search streets, neighborhoods, carrefours, and localities in Lomé & Environs
 * combining instant verified DAGL landmarks with live OpenStreetMap Nominatim Togo (`countrycodes=tg`).
 */
export async function searchGrandLomePlaces(query: string): Promise<TogoPlace[]> {
  const q = query.trim().toLowerCase();
  const localMatches = q
    ? GRAND_LOME_LANDMARKS.filter(
        (p) =>
          p.label.toLowerCase().includes(q) ||
          p.sublabel.toLowerCase().includes(q) ||
          p.commune.toLowerCase().includes(q)
      )
    : GRAND_LOME_LANDMARKS.slice(0, 8);

  if (q.length < 3) {
    return localMatches.slice(0, 8);
  }

  try {
    const params = new URLSearchParams({
      q: `${query}, Lomé, Togo`,
      format: "jsonv2",
      countrycodes: "tg",
      viewbox: `${GRAND_LOME_BOUNDS.minLng},${GRAND_LOME_BOUNDS.maxLat},${GRAND_LOME_BOUNDS.maxLng},${GRAND_LOME_BOUNDS.minLat}`,
      bounded: "0",
      addressdetails: "1",
      limit: "6",
      "accept-language": "fr",
    });
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return localMatches.slice(0, 8);

    const rows = (await res.json()) as Array<{
      place_id: number;
      display_name: string;
      lat: string;
      lon: string;
      name?: string;
      address?: Record<string, string>;
    }>;

    const remotePlaces: TogoPlace[] = rows.map((r) => {
      const lat = Number(parseFloat(r.lat).toFixed(6));
      const lng = Number(parseFloat(r.lon).toFixed(6));
      const suburb =
        r.address?.suburb ||
        r.address?.neighbourhood ||
        r.address?.quarter ||
        r.address?.city_district ||
        r.address?.town ||
        "Grand Lomé";
      const road = r.address?.road || r.name || r.display_name.split(",")[0];
      return {
        id: `osm-${r.place_id}`,
        label: `${road}${suburb && road !== suburb ? ` — ${suburb}` : ""}`,
        sublabel: r.display_name,
        commune: suburb,
        lat,
        lng,
      };
    });

    const combined = [...localMatches];
    for (const rp of remotePlaces) {
      const duplicate = combined.some(
        (c) =>
          Math.abs(c.lat - rp.lat) < 0.0015 && Math.abs(c.lng - rp.lng) < 0.0015
      );
      if (!duplicate) combined.push(rp);
    }
    return combined.slice(0, 10);
  } catch {
    return localMatches.slice(0, 8);
  }
}

/**
 * Reverse-geocode exact GPS coordinates in Togo into a precise street, neighborhood, and commune address.
 */
export async function reverseGeocodeLome(
  lat: number,
  lng: number
): Promise<string> {
  const nearest = findNearestLomeLandmark(lat, lng);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=fr`,
      { headers: { Accept: "application/json" } }
    );
    if (res.ok) {
      const data = (await res.json()) as {
        name?: string;
        display_name?: string;
        address?: Record<string, string>;
      };
      const addr = data.address || {};
      const street =
        addr.road || addr.pedestrian || data.name || "";
      const area =
        addr.suburb ||
        addr.neighbourhood ||
        addr.quarter ||
        addr.village ||
        addr.town ||
        nearest.label;
      const city = addr.city || addr.state_district || "Grand Lomé";
      const parts = [street, area, city, "Togo"].filter(Boolean);
      const deduped = parts.filter((p, idx) => parts.indexOf(p) === idx);
      if (deduped.length >= 2) {
        return deduped.join(", ");
      }
    }
  } catch {
    // Fallback to verified nearest landmark below
  }
  return `Près de ${nearest.label} (${nearest.commune}), Grand Lomé, Togo`;
}

export interface OsrmRoadRoute {
  coordinates: Array<[number, number]>; // [lat, lng] polyline following real Lomé streets
  distanceKm: number;
  durationMinutes: number;
}

/**
 * Compute real road-network driving polyline, distance, and duration along Lomé's streets via OSRM.
 */
export async function fetchRealLomeRoadRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): Promise<OsrmRoadRoute | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      code?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: Array<[number, number]> };
      }>;
    };
    const route = data.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;
    return {
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMinutes: Math.max(3, Math.round(route.duration / 60)),
    };
  } catch {
    return null;
  }
}
