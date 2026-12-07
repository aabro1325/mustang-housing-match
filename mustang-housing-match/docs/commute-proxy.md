# Commute service

Students never paste an API key. The extension asks a routing service for walk, bike, and driving routes to Kennedy Library (35.30186, -120.66407).

## What ships by default

The store build calls public Nominatim for geocoding and the FOSSGIS OSRM servers for routes:

- walk: `https://routing.openstreetmap.de/routed-foot/`
- bike: `https://routing.openstreetmap.de/routed-bike/`
- driving: `https://routing.openstreetmap.de/routed-car/`

Those are separate graphs. The old `router.project-osrm.org` demo only has a car graph, so its foot and bike answers were the drive. If walk or bike comes back with the same duration and distance as another mode, that mode is shown as **Not available**. Straight-line distance is shown separately and is not a travel time. Bus is **Not available**. A missing or failed lookup is **Not available** or a retryable error, including from a saved listing. Saving while a lookup is still running waits for that lookup and stores the result. The Fit Score uses a commute only when the preferred mode came back as a route.

FOSSGIS runs these servers for OpenStreetMap contributors and light third-party use ([usage terms](https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/)). The terms ask for OpenStreetMap attribution and a link to [report a map error](https://www.openstreetmap.org/fixthemap), at most one routing request per second, and no bulk or high-traffic use. A Chrome extension page cannot replace the browser User-Agent; an unmodified browser UA is what those terms accept. Requests are sent one at a time with about a second between them. This is a class project, not a campus-wide service. For a class-wide rollout, host the proxy below and set `VITE_COMMUTE_PROXY` to its https origin before `npm run package:store`. Nominatim has its own one-request-at-a-time rule.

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
