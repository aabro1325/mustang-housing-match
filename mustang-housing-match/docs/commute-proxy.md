# Commute service

Students never paste an API key. The extension asks a routing service for walk, bike, and driving routes to Kennedy Library (35.30186, -120.66407).

## What ships by default

The store build calls public Nominatim for geocoding and the public OSRM demo server for routes. Those responses are real routes. Straight-line distance is shown separately and is not a travel time. Bus is **Not available**. A missing or failed lookup is **Not available** or a retryable error. The Fit Score uses a commute only when the preferred mode came back as a route.

The public OSRM demo server is not a production SLA. Its operators ask projects not to depend on it for heavy use. Nominatim asks for one request at a time and an identifying User-Agent, which a Chrome extension cannot set. For a class-wide rollout, host the proxy below and set `VITE_COMMUTE_PROXY` to its https origin before `npm run package:store`.

## Proxy contract

`GET {VITE_COMMUTE_PROXY}/commute?address=870%20Foothill%20Blvd%2C%20San%20Luis%20Obispo`

`200` JSON:

```json
{
  "origin": { "lat": 35.296, "lon": -120.67 },
  "straightLineMiles": 1.1,
  "modes": {
    "walk": { "minutes": 22, "miles": 1.4 },
    "bike": { "minutes": 8, "miles": 1.5 },
    "car": { "minutes": 5, "miles": 1.6 },
    "bus": { "minutes": 18, "miles": 1.7 }
  },
  "attribution": ["Your routing instance. Data © OpenStreetMap."]
}
```

Omit a mode, or send `null`, when that itinerary does not exist. `404` means the address was not found. `429` is shown as a rate limit and is not cached. Do not put a private key in the extension. Keep it on the server.

A transit mode needs a real itinerary from that proxy (for example a self-hosted OpenTripPlanner or GTFS feed). The extension will not estimate bus time from driving time.
