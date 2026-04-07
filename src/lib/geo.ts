export interface GeoLocation {
	locationName: string;   // e.g. "146 Victoria Avenue, Hokowhitu"
	address: string | null; // street address
	city: string | null;    // city / locality
	state: string | null;   // region / state
}

interface MapboxFeature {
	place_name?: string;
	text?: string;
	address?: string;
	place_type?: string[];
	context?: { id?: string; text?: string }[];
}

function fallbackLocation(lat: number, lng: number): GeoLocation {
	return {
		locationName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
		address: null,
		city: null,
		state: null
	};
}

/**
 * Server-side reverse geocode via Mapbox. Returns structured location fields.
 */
export async function reverseGeocode(lat: number, lng: number, token: string | undefined): Promise<GeoLocation> {
	if (!token?.trim()) {
		console.warn(`[geo] Missing MAPBOX_TOKEN for reverse geocode at ${lat},${lng}`);
		return fallbackLocation(lat, lng);
	}

	try {
		const res = await fetch(
			`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${token}`
		);
		if (!res.ok) {
			console.warn(`[geo] Mapbox reverse geocode failed (${res.status}) at ${lat},${lng}`);
			return fallbackLocation(lat, lng);
		}

		const json = await res.json() as { features?: MapboxFeature[] };
		const features = json.features ?? [];
		if (features.length === 0) {
			console.warn(`[geo] Mapbox returned no reverse geocode result at ${lat},${lng}`);
			return fallbackLocation(lat, lng);
		}

		const preferredTypes = ['address', 'neighborhood', 'locality', 'place', 'district', 'postcode', 'region', 'country'];
		const feature =
			preferredTypes
				.map((type) => features.find((candidate) => candidate.place_type?.includes(type)))
				.find(Boolean) ?? features[0];

		const context = (feature.context ?? []).filter(
			(item): item is { id: string; text: string } => Boolean(item.id && item.text)
		);

		const get = (type: string) => context.find((c) => c.id.startsWith(type))?.text ?? null;
		const compactPlaceName = feature.place_name
			?.split(',')
			.map((part) => part.trim())
			.filter(Boolean)
			.slice(0, 3)
			.join(', ');
		const addressName = feature.address && feature.text ? `${feature.address} ${feature.text}` : feature.text ?? null;
		const city = get('place') ?? get('locality') ?? (feature.place_type?.includes('place') ? feature.text ?? null : null);
		const state = get('region');

		return {
			locationName: compactPlaceName ?? addressName ?? fallbackLocation(lat, lng).locationName,
			address: feature.place_type?.includes('address')
				? addressName
				: feature.place_name?.split(',')[0]?.trim() ?? null,
			city,
			state
		};
	} catch (err) {
		console.warn(`[geo] Reverse geocode threw at ${lat},${lng}`, err);
		return fallbackLocation(lat, lng);
	}
}

/**
 * Haversine formula — returns distance in kilometres between two GPS coordinates.
 */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
	const R = 6371;
	const dLat = ((lat2 - lat1) * Math.PI) / 180;
	const dLng = ((lng2 - lng1) * Math.PI) / 180;
	const a =
		Math.sin(dLat / 2) * Math.sin(dLat / 2) +
		Math.cos((lat1 * Math.PI) / 180) *
			Math.cos((lat2 * Math.PI) / 180) *
			Math.sin(dLng / 2) *
			Math.sin(dLng / 2);
	const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
	return R * c;
}
