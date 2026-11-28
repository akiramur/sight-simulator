# sight-simulator

[日本語版 README](README-ja.md)

A browser-based simulator that recreates the view from a window on a selected floor at an address or point on the map. Choose a location on a Mapbox map, then seamlessly switch to a horizontal eye-level view in CesiumJS 3D city data (Sight Mode).

## Setup

```bash
npm install
cp .env.example .env.local   # first time only; fill in the values
npm run dev
```

Open the URL shown in the terminal (usually http://localhost:5173) in your browser.

### Get a Mapbox access token

Sign in to Mapbox and open [Access Tokens](https://console.mapbox.com/account/access-tokens/). Choose the option that fits how you will run the app.

- **Try the app locally.** Copy your **Default public token**. Use this token if your trial account cannot create additional tokens.
- **Create a dedicated token.** Select **Create a token**, give it a name, and use public scopes such as `styles:read` and `fonts:read`. If you use **URL restrictions**, allow the URL you open in your browser, such as `http://localhost:5173` for local development or your site's URL for deployment. [Mapbox token management guide](https://docs.mapbox.com/accounts/guides/tokens/)

Set your public token (starts with `pk.`) as `VITE_MAPBOX_ACCESS_TOKEN` in the project's `.env.local`. Restart the development server if it is already running.

### Open Tokyo Station with PLATEAU

1. In Cesium ion, add **Japan 3D Buildings (`2602291`)** to **My Assets** and check that **Cesium World Terrain (`1`)** and **Bing Maps Aerial (`2`)** are also available. To display PLATEAU buildings, terrain, and aerial imagery, set `VITE_CESIUM_ION_TOKEN` in `.env.local` to a token with `assets:read` access to all three assets. If the token has URL restrictions, allow the app URL (by default, `http://localhost:5173`). [Japan 3D Buildings](https://cesium.com/platform/cesium-ion/content/japan-3d-buildings/)
2. Set `VITE_SIGHT_DEFAULT_TILES=plateau` in `.env.local` and run `npm run dev`. Restart the development server if it is already running.
3. Choose **Tokyo Station area** from **Preset location** and click **Open in Sight Mode**. Confirm that **3D data** shows **PLATEAU (buildings and terrain)**.

### Environment variables (`.env.local`)

| Variable | Purpose |
|---|---|
| `VITE_MAPBOX_ACCESS_TOKEN` | Map, search, and minimap |
| `VITE_GOOGLE_MAPS_API_KEY` | Google Photorealistic 3D Tiles |
| `VITE_CESIUM_ION_TOKEN` | Cesium ion (PLATEAU, terrain, and aerial imagery) |
| `VITE_SIGHT_DEFAULT_TILES` | Default Sight Mode data (`google` or `plateau`) |
| `VITE_ENABLE_MINIMAP` | Show the minimap in Sight Mode (`true` or `false`) |

Use API keys and tokens that you obtained yourself. Do not commit `.env.local`.

## Usage

1. **Find a location (Explore)**
   - Search for an address, station, or place, or choose a **Preset location**. The map moves to it and places a pin.
   - Click the map to select a location. Selecting a building or a preset tilts the map. When a building is highlighted, clicking it keeps the selection visible.
2. **View the sightline (Sight Mode)**
   - Click **Open in Sight Mode** in the popup.
   - Cesium is loaded the first time you enter Sight Mode, and loading progress is shown.
3. **Adjust the view** in the panel at the upper left
   - **Location:** a preset or the location selected on the map
   - **Data:** Google 3D Tiles (photorealistic) or PLATEAU (white models and terrain)
   - **Floor:** 1–150F. Eye height is `(floor - 1) × 3m + 1.5m` above ground.
   - **Heading:** 0–360°
   - **FOV:** field of view
   - **Move outside buildings automatically:** moves the camera beyond the exterior wall using the displayed 3D tiles
   - **Real-time shadows, date and time (JST), season presets, and time slider:** for checking sunlight and shadows
4. **Minimap**
   - The view marker follows the heading. Click or drag to move the viewpoint.
5. **Return to Explore**
   - The map returns to a top-down view centered on the last viewpoint location.

### Shareable links

While in Sight Mode, the URL updates automatically to `#sight=<latitude>,<longitude>,<floor>,<heading>`. Opening that URL restores the location, floor, and heading.

### Standalone mode

Open `/sight.html` to use Sight Mode without the map.

## Commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Check the Cesium boundary, type-check, and create a production build |
| `npm run preview` | Preview the production build |
| `npm test` | Run tests (Vitest) |
| `npm run check:boundary` | Check that Cesium is excluded from the initial chunk |
| `npm run usage` | Summarize API usage (usage recording is disabled in production builds) |

## Project structure

```
src/
  main.ts                 Entry point; starts Mapbox Explore
  sight-entry.ts          Standalone entry point (sight.html)
  components/
    AppShell.ts           App shell and mode transitions
    Mapbox/               Explore map, search, pins, popups, and minimap
    Cesium/SightView.ts   Sight Mode (Cesium is loaded on demand)
  core/                   Viewpoint, sunlight, shadows, building avoidance, and ground height logic
  services/               Cesium loader, Geospatial Information Authority of Japan DEM, and Mapbox search
  state/                  Zustand (vanilla) store and URL synchronization
  ui/                     Settings panel and usage display
  utils/                  Elevation, geoid, building detection, and other pure functions
```

Design notes:

- Cesium is not loaded on the initial page. It is loaded when entering Sight Mode.
- Shared Mapbox and Cesium state is kept in a single store at `src/state/store.ts`.
- Ground height is treated as ellipsoidal height, calculated by adding geoid height to the Geospatial Information Authority of Japan DEM elevation.

## License

[MIT License](LICENSE)

When using Google 3D Tiles, Cesium ion, Mapbox, PLATEAU, or Geospatial Information Authority of Japan data, follow the applicable terms of use and attribution requirements.
