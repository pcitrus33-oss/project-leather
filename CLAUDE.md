# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

"Project Leather" (a placeholder name; the user will choose the real one later): a **single-user, local-only** photo portfolio organised by country instead of time. It is deliberately *not* a social platform, so there are no accounts, feeds or sharing. The site opens on a **front page** (title, travel totals, flags, hand-picked photos) that scrolls down into a cartoon 3D globe: gray = locked country, white = unlocked, with photo "bubbles" on unlocked countries. Each country has its own page that shows its photos in that country's chosen **theme**, plus a drag-to-rearrange edit mode. **The USA, Canada and China are split into provinces/states** (visible when zoomed in), each unlocked separately with its own photo page; those countries' pages are a catalogue of their unlocked provinces. **Two styles (since v2.4):** the globe stays cute and cartoonish (never realistic); every other page (photo pages, lists, upload window, settings, the dock and the countries list) is **minimal**, modelled on travel-photography portfolios: off-white page, thin lines, Josefin Sans titles in spaced capitals, Mulish body text, no emoji.

## Commands

npm workspaces monorepo (`client/`, `server/`). Run these from the repo root:

```
npm run dev      # BOTH sites via concurrently:
                 #   real:      client :5173 → API :3001 → data/      (the user's portfolio)
                 #   developer: client :5174 → API :3002 → data-dev/  (sandbox; `vite --mode developer`, `tsx … --dev`)
npm run build    # type-check + build client to client/dist
npm start        # server only; also serves client/dist if it exists → http://localhost:3001
```

Type-checking (there is no linter or test suite):

```
npx tsc -p client
npx tsc -p server
```

On this Windows machine, Node may be missing from the Bash tool's PATH. Prefix commands with `export PATH="/c/Program Files/nodejs:$PATH";` if `node`/`npm` aren't found.

## Architecture

**Data flow.** The Vite dev server proxies `/api` and `/uploads` to the Express server (`client/vite.config.ts`), so the client always uses relative URLs. The server binds to `127.0.0.1` only.

**Server (`server/src`)**
- `db.ts` uses Node's **built-in `node:sqlite`** (`DatabaseSync`), not better-sqlite3, so there is no native build. It has four tables:
  - `countries(iso, cover_photo_id, unlocked_at, theme)`
  - `provinces(id, iso, cover_photo_id, theme, unlocked_at)`: unlocked provinces of USA/CAN/CHN, ids like `CA-ON`.
  - `photos(id, iso, province, original_ext, width, height, caption, story, sort_order, created_at, lat, lng, place, place_kind, gallery_order)`: `gallery_order` is the photo's position in the front page's gallery (null = not picked; `GET /api/gallery`, `PUT /api/gallery/order`, `PATCH /photos/:id {inGallery}`, and the upload's `gallery` field of file positions); `caption` is the photo's title and `story` its longer text, both shown only in the close-up view. `province` is required for USA/CAN/CHN uploads; the place fields are null until tagged.
  - `settings(key, value)`: `default_theme`, `site_title` and `globe_view` (`day` | `daynight`; `GLOBE_VIEWS` must match `GlobeView` in client/src/lib/api.ts). `PUT /api/settings` saves any subset.
- **Developer sandbox:** `paths.ts` switches to `data-dev/` and port 3002 when started with `--dev`. `dev.ts` (`/api/dev/seed`, `/api/dev/reset`) is mounted only then.
- **Schema changes** must be additive in-place migrations in `db.ts` (see how the `theme` column is added via `PRAGMA table_info`). The user's real database already exists, so never recreate it.
- Use the `transaction()` helper for multi-statement writes.
- A country (or province) is "unlocked" exactly when it has a row, **with or without photos**. Rows are created on first upload or by "Unlock without photos" (`POST /countries/:iso/unlock`). Deleting the last photo keeps it unlocked (the user's choice); only the Lock button in edit mode removes the row (`POST /countries/:iso/lock`, refused while it has photos; a country goes with its last province). Without photos: `coverUrl` is null, there's no globe bubble, and the page says "Too shy to post~".
- If `cover_photo_id` is null, the cover falls back to the first photo by `sort_order`. Both the server (`/api/countries`) and the client (`CountryPage` `effectiveCover`) apply this rule.
- `images.ts`: sharp writes three variants under `data/uploads/{original,web,thumb}/`:
  - `original` is the untouched file with its original extension.
  - `web` (2048px) and `thumb` (640px) are EXIF-rotated JPEGs named `<uuid>.jpg`.
- `routes.ts` holds every `/api` endpoint. Country codes are validated by `ISO_RE`.
- **Scopes:** photo, order, cover and theme endpoints work on a country or, with `province` (query or body), one province. See `scopeOf`/`photosFor`/`scopeRow`.
  - `unlock()` creates country and province rows; `lock()` deletes them. `PATCH /photos/:id` with `province` moves a photo.
  - Valid province ids come from `client/src/data/provinces.json` (read by `provinces.ts`).
- **Places:** `/api/countries` returns, per country, `pins` (photos grouped by place, with rounded lat/lng, `kind` and `province`), `unplacedCount` and its unlocked `provinces`. `/api/geocode` proxies OpenStreetMap Nominatim and classifies each result's `kind` (`places.ts`; keep `PLACE_KINDS` in sync with `PlaceKind` in client/src/lib/api.ts).
  - **Nominatim usage policy:** at most ~1 request/second (enforced server-side), an identifying User-Agent, search on submit rather than per keystroke, and an OSM credit shown in `LocationSearch`. Keep all four.
- **Themes:** each country stores its own theme, set to `defaultTheme()` when it is first unlocked. Changing the default never touches existing countries. Theme ids live in `THEME_IDS` (server/src/db.ts) and `THEMES` (client/src/lib/themes.ts). **Keep the two lists in sync.** Only `classic` exists now (airplane was removed in v2.4; a startup migration moves rows with a removed theme back to classic). The user wants the picker and default-theme setting kept because more themes will come.
- `paths.ts` resolves `data/` relative to the repo root. `data/` holds the user's real photos and DB. It is git-ignored and must never be committed or wiped.

**Client (`client/src`)**
- `lib/countries.ts` builds the country list at load time from `src/data/countries.json`.
  - **Borders:** the file is the 1:50m Natural Earth borders simplified by `scripts/build-borders.mjs` to 70% of their points, with small countries (< 30,000 km²) kept whole, written as plain `{id, name, polygons}` (no topojson at runtime). That loads and builds in ~1 s in the browser, which is the user's target. 1:110m isn't an option because it drops 64 small countries.
  - Countries are keyed by **ISO alpha-3** (via `i18n-iso-countries` numeric→alpha3). The `SPECIAL` map fixes shapes with missing or duplicate codes, e.g. Kosovo, and Ashmore & Cartier sharing Australia's id. Other code-less shapes get an `X-…` key.
  - **Overseas territories** (French Guiana, Réunion, Svalbard, the Canaries, Azores, Galápagos…) are split out of their country's shape at build time by `scripts/territories.mjs` (used by `build-borders.mjs` and `build-cities.mjs`) and behave as countries of their own (own key, page, bubble, unlock). They carry `parent` (`Country.parent`, `territoriesOf`): the tooltip, page header and countries list name the parent, and the parent's page links to its unlocked territories. Place search uses `searchCodes` (own + parent alpha-2).
  - **Page outline** (`CountrySilhouette` `homeland`): only the landmass with the capital, land chained within 300 km of it, and any piece with ≥ ¼ of the country (Malaysian Borneo), so e.g. Hawaii doesn't shrink the USA outline.
  - Bubble position = centroid of the country's largest polygon.
- `components/Globe.tsx` wraps `react-globe.gl` (three.js). Non-obvious points:
  - **Countries are NOT a globe.gl polygon layer.** `lib/landMesh.ts` merges regions into one mesh plus one `LineSegments` of borders, added via `globe.scene()`. As separate polygons the 1,616 country pieces were ~4,800 draw calls and ~10 fps on the user's Intel Iris Xe; merged it's ~140 fps.
    - **Two meshes:** countries and provinces (USA/CAN/CHN). The province mesh is shown only below `PROVINCE_ALTITUDE` (toggled in `handleZoom`).
    - **Heights via `lift`:** every vertex has a `lift` attribute that a shader patch (`withLift`) applies on the GPU. `setLift` raises or sinks a region instantly, with no rebuild. `applyLifts` sets:
      - locked land at ~0.006
      - unlocked land raised by `UNLOCKED_LIFT` to ~0.014
      - USA/CAN/CHN's own country shape sunk (`SUNK_LIFT`; any negative lift flattens a region to just above the sea) while their provinces show
    - **Depth precision:** globe.gl's camera near plane (0.05) left ~0.02-unit depth resolution, so layers 0.04 apart z-fought (white speckles through gray provinces, unshaded patches under the night shell). `handleReady` sets `near = 1` (the camera never gets closer than 25 units). Keep stacked layers at least ~0.002 apart.
    - **Hover:** a `pointermove` listener on the canvas, using `targetOnScreen`, then `targetAt` (country, plus province when zoomed in). The tooltip is our own `.globe-tip-floating` div.
    - **Tooltip refresh:** `refreshHoverRef` re-reads the target at the last pointer position when the data loads or the province zoom threshold is crossed, so the tooltip is never stale.
    - **Clicks:** `onGlobeClick` → `targetOnScreen`.
    - **Colours:** `setColor` repaints a country's vertex range.
    - **Picking:** globe.gl only raycasts its own layers, so the merged mesh doesn't block picking.
  - **`lib/sphere.ts`** holds the shared geometry helpers. Use them instead of three-conic-polygon-geometry and d3 `geoContains`, both measured as far too slow here:
    - `toVector`/`toLatLng` match three-globe's coordinates.
    - `polygonTest`/`featureTest` is a fast flat point-in-polygon test, with a `geoContains` fallback for date-line rings.
    - `polygonSurface` builds flat polygon tops and sides with earcut, plus longest-edge subdivision so big triangles follow the curve.
  - **HTML bubbles:** globe.gl positions each element with its own CSS `transform`. Animations and hover sizing must go on the **inner** `.photo-bubble` button, never on the anchor element it returns.
  - **Callbacks:** bubble DOM is built by hand, so callbacks reach it through refs (`openRef`, `flyRef`).
  - **Clicking a country:** clicking an unlocked country or a bubble flies the camera there (`FLY_MS`), then navigates.
  - **Newly unlocked place:** `HomePage` sets `show` after an unlock (gliding down first when on the front page); `Globe` turns to it and zooms in by its size (`altitudeFor`), then calls `onShown`, which clears it.
  - **Graphics memory:** leaving the globe must release its WebGL context (`forceContextLoss` in the leaving effect); without it every visit leaked one, the browser's graphics crashed and it blocked WebGL for the site. `GlobeBoundary` shows a message if the globe can't start, so the rest of the site keeps working.
  - **Remembered view:** the camera position is kept in a module variable plus `sessionStorage` (`savePov`), so returning to `/` restores the same view. Always save `currentPov()` (the un-tilted view), never the raw `pointOfView()`.
  - **Camera tilt** (`lib/cameraTilt.ts`): straight down when zoomed out, tilting to ~55° from the surface at the closest zoom (`MAX_TILT` 35°, the user's choice).
    - It wraps `controls.update`: undo the tilt, let OrbitControls update, then re-apply it. The controls keep their own un-tilted maths, while rendering, CSS2D markers and picking (`toGlobeCoords`) all see the tilted camera.
    - If something else moved the camera in between (a `pointOfView` fly-to), it isn't undone.
  - **Stars** (`lib/stars.ts`): the ~9,000 naked-eye stars of the Yale Bright Star Catalogue (`data/stars.json`, from `scripts/build-stars.mjs`) at their real positions for the current time, as one `Points` drawn infinitely far away. They share `siderealAngle` with the sun in `dayNight.ts`, so sky and night side agree.
  - **Clouds:** a plain three.js group added via `globe.scene()`, faded out by `cloudOpacity` as the camera comes down to their height. The user tried two redraws (sculpted cartoon clouds facing the camera, then solid 3D ones) and went back to these simple puffs.
  - **Day/Night view** (`lib/dayNight.ts`, `view` prop):
    - `buildNightShade` is a transparent shader shell (radius 1.0165 R, above raised land) that darkens the night side from the real subsolar point. It is lighter when zoomed in (`setZoom`) and refreshed every minute.
    - Markers carry `data-lat`/`data-lng`; `markNight` toggles `.is-night` on them, which makes them glow.
  - **Tooltip:** `.globe-tip-floating` is rendered outside `.globe-wrapper` (a fragment sibling). Inside it, globe.gl's huge marker z-indexes would cover it.
  - **Unlocked countries are white, or in soft map colours** while the Map Color filter is on (the default); locked land is always gray. `lib/landTexture.ts` patches the land material to multiply in `assets/map-colors.webp` (~5 km squares, lightly blurred; 10 km looked too blurry zoomed in, and 2.5 km froze the page for 2-4 s and used ~700 MB of graphics memory) by a per-vertex `mapped` strength (0 locked, 1 unlocked, 0.5 hovered); a shared uniform makes the switch instant, and the image loads only once it's on. The image comes from Natural Earth I (public domain; not Google Maps, whose terms forbid it) via `scripts/build-map-colors.mjs`: change `BLUR`, `DEPTH` or `SATURATION` there and rerun it. 
  - **Topography** (filter, on by default): unlocked land has real mountains; locked land stays flat.
    - **Raised surface:** `buildLandMeshGently` builds second, finer meshes of only the unlocked regions (`reliefRef`, ~30 km triangles, coarser for `farOnly` countries that turn into provinces up close). It works a few ms at a time, because building in one go froze the page for 1.5 s. The flat versions sink (`SUNK_LIFT`) while relief stands in for them.
    - **Heights:** `lib/relief.ts` reads `assets/elevation.webp`. `EXAGGERATION` is 30 times real life, picked by comparing renders: under 25 the Alps hardly rise, at 60 the Himalayas turn into spikes.
    - **Slope shading:** `assets/relief-shade.webp` (~5.5 km, light baked in from the north-west, which matches the globe's sun because north is always up) supplies the fine detail in `landTexture.ts`.
    - **Source:** both images come from NOAA ETOPO 2022 via `scripts/build-relief.mjs`.
    - **Consequences:** markers and stems add `heightAt` to their altitude; hover and clicks use `targetOnScreen`, which follows the line of sight onto the raised land; the night shell draws without a depth test, since mountains stick out of it, and clouds draw after it.
  - **Large lakes** are holes in the land: `scripts/cut-lakes.mjs` (polygon-clipping) cuts them out of `countries.json` and `provinces.json` at build time, so the ocean shows through and raising land never covers or tears them. Clipped rings are flipped back to clockwise for d3; after regenerating, run `node scripts/check-winding.mjs` (an inside-out shape breaks silhouettes and bubble positions). There is no lake layer at runtime. (A per-vertex lake layer made every province-zoom crossing freeze for ~4 s.)
    - **Lake data:** `scripts/lakes.json` comes from `scripts/build-lakes.mjs`: Natural Earth 1:50m lakes of at least `MIN_KM2` (3,000 km²), plus any names in `ALWAYS_KEEP`. The user will name small but important lakes (e.g. the Dead Sea) to add there; rerun `build-borders.mjs` and `build-provinces.mjs` afterwards.
    - **History:** v1.2 tried coarse, faceted NASA-elevation relief, then painted terrain (fields, rivers, mountains, shadows), and the user rejected both. They asked for relief again after v2.4, which became Topography above; painted terrain is still rejected.
    - **Lighting:** a "sun" directional light follows the camera from the upper left. The default globe.gl light was fixed over the North Pole.
  - **Map symbols** are SVG strings in `components/mapIcons.ts`.
    - **Cities:** CSS dots centred on the spot (`.city-dot`): small white = city, medium gold = province capital, larger with a ring and pink centre = national capital. They replaced cartoon towers and flags, which the user found cluttered.
    - **Visibility:** `ALL_CITIES` merges cities.json with province capitals; when one is the same place as the other, the national capital wins. In USA/CAN/CHN a city shows when *its province* is unlocked.
    - **Place symbols:** a tagged pin not near a visible city gets its kind's symbol.
    - **Anchors:** `.city-marker` and `.photo-bubble-anchor` are zero-size anchors on the point.
    - **Bubbles and stems:** bubbles are anchored at `STEM_ALT`, on top of a real 3D stem (`buildStems`, one InstancedMesh) rising radially from their spot. That keeps them attached as the globe turns, and the HTML photo stays upright.
    - **Bubble limit:** `pickBubbles` caps bubbles at 20: the 10 newest by `latestAt`, then 10 at random.
    - **Stacking:** `.globe-wrapper { isolation: isolate }` keeps globe.gl's huge marker z-indexes below the page header.
  - **Cities and bubbles** (cities only for unlocked countries; bubbles one per place pin plus one centre bubble for unplaced photos) share globe.gl's single HTML-element layer (`markers`, a `kind` union). `buildMarker` must stay a stable `useCallback`; otherwise every hover re-render rebuilds ~450 DOM elements.
  - **City names by zoom:** `handleZoom` toggles `show-capital-names` / `show-city-names` classes on the wrapper div directly, with no React state, so the globe doesn't re-render.
  - **City data:** `src/data/cities.json` is generated. Edit `scripts/build-cities.mjs` (size thresholds, `CAPITAL_OVERRIDE`, `MIN_GAP_KM`) and rerun `node scripts/build-cities.mjs` from the repo root rather than hand-editing the JSON.
  - **Type cast:** `polygonGeoJsonGeometry` needs an `as never` cast because the library's own GeoJSON types are too narrow.
- **Flags:** Windows can't render flag emoji. Use `<Flag>`, or `flagHtml()` for raw-HTML contexts like globe tooltips. They show small pictures in `client/public/flags`, made from `flag-icons` by `scripts/build-flags.mjs`. **Never show the SVGs themselves:** drawing ~250 of them in the country picker crashed the browser's graphics on the user's laptop, which then blocked WebGL (white screen).
- **Front page and globe** (`pages/HomePage`): one long scroll. `FrontPage` scrolls normally, then an empty stretch (`.home-descent`) whose scroll position is `progress` (0–1). It darkens the page, fades in the stars and raises the globe, all on `GlobePage`'s fixed layer behind.
  - **Addresses:** `/` is the front page and `/globe` the bottom of the scroll. They share one element, and the address follows the scroll with `replace`. Links to the globe must use `/globe`. Links from the front page pass `state: { from: 'front' }` so CountryPage's back button leads there.
  - **Rise:** `Globe` shifts the camera's picture (`setViewOffset`) rather than moving the canvas, so stars always fill the screen; rendering is paused while hidden. The globe mounts shortly after the front page has loaded, because building it blocks the page for about a second.
  - **Wheel:** on or just around the globe it zooms; in space it scrolls the page. Which one is settled when a turn of the wheel starts, so arriving doesn't run on into zooming. Zoomed in close there's no space left, so the logo and the dock's Front page button also go up.
  - **Title:** the `site_title` setting, renamed by clicking it on the front page (`SiteTitle`). Everything that shows the site's name (front page, globe page, browser tab) uses `lib/siteTitle.ts`; never write the name out.
  - **Tuck:** the title and dashboard (`.front-tuck`) hang back and fade as the gallery slides over them: a CSS scroll-driven animation tied to the gallery (`view-timeline`), no JS. Animate the wrappers, not the motion elements inside, whose entrance it would override.
  - **Picking photos:** ★ on upload previews, or "Add to front page" in the close-up's menu. Edit gallery reuses `EditablePhotoGrid` without its optional handlers.
- **Routes:** `/country/:iso` and `/country/:iso/:province`, both handled by `pages/CountryPage.tsx`. For USA/CAN/CHN, `/country/:iso` renders `ProvinceCatalogue` (rows are the shared `components/PlaceRow`); a province page has buttons back to the globe and to the country.
- **Right-edge menus:** `components/SideDock` is a slide-out with a tab: hover or click to open, and it closes 700 ms after the pointer leaves; `pinned` keeps it out. The globe page pins it while nothing is unlocked; CountryPage puts Theme / Edit / Add photos / Settings in it and pins it while editing (Save / Cancel); `PhotoDetail` has its own for the photo. Inside it, the ThemePicker menu opens to the left.
- **Globe filters:** the globe dock's Filter button opens switches under it (photo bubbles, cities & capitals, place symbols, locked borders, city names, clouds, Map Color, Topography, plus the Night side view, which saves to settings). Map Color, Topography and Night side are looks, so they don't count for the reminder dot or Show all. Filters live in `lib/globeFilters.ts` (localStorage, per device) and reach `Globe` as the `filters` prop. Bubbles and place symbols are filtered in a second memo after `allMarkers`, so a switch doesn't re-pick the random bubbles; Cities & capitals only hides their symbols (`hide-city-icons` class), so their names still follow the City names switch. Hidden borders use `LandMesh.setBorderShown` (a `shown` line attribute); "locked borders" hides each locked region's own lines, so unlocked land keeps its full outline. The dock tab shows a dot (`SideDock` `dot`) while anything is hidden.
- **Countries list:** `components/CountriesSheet` is a bottom tab on the globe page that pulls up a single-column list of visited countries (search, `PlaceRow`s); its handle drags or clicks back down. Open state is the `?countries` search param, set with `replace`, so Back from a country opened from the list returns to the open list.
- **Developer site:** `lib/devMode.ts` sets `DEV` (`import.meta.env.MODE === 'developer'`) and the "Show everything" switch (`useRevealAll`, localStorage). The tools live in SettingsPage's `DeveloperTools`. Reveal is display-only; clicks still follow real data.
- **Page header:** the place's name is centred, with "← Globe" on the left and, on province pages, "← Country" on the right.
- **Photo grid** (`PhotoGrid`, the classic theme): photos are never cropped. Justified rows: each cell's flex grow and basis come from its aspect ratio (`--r`), and `::after` soaks up the last row. This keeps the saved order left to right (CSS columns would read top to bottom). Captions are never shown on the grid.
- **Close-up** (`components/PhotoDetail`, replaced yet-another-react-lightbox in v2.4): the photo enlarged on the left; the caption as a title and the story on the right. The photo it opens on grows out of the grid through a shared motion `layoutId` (`photo-<id>`). ←/→ step through photos and Esc closes. Its SideDock edits text (`api.setText`), place, cover and delete, saving straight away rather than through the page's draft.
- `pages/CountryPage.tsx` picks the view component by theme (only `PhotoGrid` for now). Edit mode always uses the shared `EditablePhotoGrid` (square crops are fine while editing), whatever the theme.
  - **Edit mode** works on a local `draft` (order, captions, locations, cover). Save sends only the diffs: `PUT order`, `PATCH` captions and locations, `PUT cover`. Deletes happen immediately.
  - **Adding a theme:** add its id to both lists, write a gallery component, add a branch in `CountryPage` and a preview in `ThemePreview`.
- **Back button:** it uses `navigate(-1)` when `history.state.idx > 0`, so browser Back/Forward stay consistent.
- Uploads use XHR (`api.upload`) for progress events.
- Styling: plain CSS per component plus design tokens in `styles/theme.css` (`--ink`, `--line`, `--accent`, `--font-display`, `.btn`, `.btn-quiet`, `.card`, `.chip`, `.title`, `.eyebrow`, …). The `:root` tokens are minimal. `.globe-wrapper`, `.globe-tip-floating` and anything marked `.cartoon` (the globe page's locked popup, hint and alert) redefine them to the old cartoon values, so the globe keeps its look. `.btn-pink/-mint/-yellow` all mean "primary" outside `.cartoon`. Fonts come from `@fontsource-variable/josefin-sans` and `mulish` (local, no CDN).

## Verifying UI changes

There are no automated tests. To check visuals, drive the installed Microsoft Edge headlessly with `playwright-core` (`channel: 'msedge'`, args `--use-angle=swiftshader --enable-unsafe-swiftshader` for WebGL). Install it in a scratch directory, not in this repo.
- **Moving bubbles:** bubbles move (auto-spin and float), so trigger clicks via `element.click()` in `page.evaluate`.
- **Test on the Developer sandbox, not the real site.** Use localhost:5174 / API 3002: `POST /api/dev/reset`, then `POST /api/dev/seed` for sample data.
  - **Real data:** `data/` holds the user's real photos. Only change it when the user asks (e.g. moving their photos), and back it up first.
  - **Spare port:** if 5174 is taken, `npx vite --mode developer --port 5175` from client/ works too.
- **Stale processes:** dev servers can survive or run twice (the user may also have a window open), keeping ports 3001/3002/5173/5174 busy. Before testing, check `Get-NetTCPConnection -LocalPort 3001,3002,5173,5174`. Stop only processes you started, plus leftover headless `msedge`.
  - **Mid-edit crashes:** `tsx watch` servers can crash while a file is half-edited, and stay down until the next change.
  - **Installing packages:** `npm install`/`npm uninstall` stops the user's `npm run dev` (`concurrently -k` shuts all four servers when one exits). Restart it for them afterwards in a new window.
- **Git Bash paths:** Git Bash rewrites arguments like `/country/JPN` into Windows paths. Pass URL paths without the leading slash.
- **Auto-spin:** the globe auto-rotates, so screenshots drift from the requested view. Set `sessionStorage['globe-pov']` before load (addInitScript) to aim the camera. For hover/click tests, hover a point, read the tooltip, then click immediately (hovering a country pauses the spin).
- **Real performance numbers:** headless Edge can use the real GPU (`--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`), which gives the user's Intel Iris Xe frame rates. SwiftShader numbers (~0.5 fps) are meaningless. A bare WebGL canvas reaches ~144 fps there, so compare against that.
- **Starting the dev server for the user:** this session's PATH may predate the Node install. To open a terminal window for the user, rebuild `$env:Path` from the Machine and User values first, otherwise `npm` isn't found.
- **Shell quoting:** the Bash tool can choke on heredocs that mix apostrophes and backticks. Put multi-line edit scripts in a scratch file and run that.

## Workflow

- **Memory:** update your memory after every interaction with the user (each completed request): new decisions, preferences and open follow-ups. Don't wait for the end of the session.
- **Git:** the user wants every completed change committed with a clean, descriptive message and **pushed to GitHub**, so they can always revert. The remote is `origin` → `https://github.com/pcitrus33-oss/project-leather` (private), branch `main`. Keep commits small and logical. Never create GitHub releases or release tags on push (the user finds them redundant). To bump the version, edit the root `package.json` and run `npm install --package-lock-only`; never find-and-replace version strings in `package-lock.json` (other packages share them).
- **Image formats:** HEIC uploads aren't supported, because the prebuilt sharp can't decode them.
- **Deferred features:** EXIF GPS auto-country detection and a password-protected online deploy are planned for later. Don't build them unless asked.
  - **Pins:** clicking a pin currently opens the country/province page; the user said this will change later.
  - **Accounts:** the user considered developer/user accounts for v2.0 but chose the separate Developer site instead.
