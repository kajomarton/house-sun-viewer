# House Kanaš – 3D viewer with sun simulation

## Purpose
Web-based 3D visualization of a family house in Veľký Šariš (Kanaš), Slovakia. Main feature: show how sunlight falls on the house and the plot over the year. This is a portfolio demo (for a Productboard interview), so it must be clean, visually convincing, and free of personal data.

## Source materials
- The full permit documentation lives in `src/assets/final/` (**gitignored**, never commit). Architectural drawings: `src/assets/final/D.dokumentacia stavebnych objektov/1.ARS - architektonicka cast/pdf/` (01 foundations, 02 ground floor, 03 first floor, 04 roof, 05–06 sections, 07–08 elevations); site plans in `src/assets/final/C. situ cie/`.
- Loose working copies of the same drawings (`src/assets/*.pdf`, incl. `SITUACIA01.pdf`) are also gitignored: their title blocks carry the same personal data.
- These PDFs are the source of truth. Extracted values live in `data/house.json`; uncertain ones carry `"todo": true`.
- Plot boundary and terrain come from the geodetic survey (`src/assets/final/Podklady/zameranie/*.dxf` + `.txt`, S-JTSK/Bpv). `tools/survey_to_house.py <dxf> <txt> --report --write data/terrain.json` regenerates `data/terrain.json` in the house frame. Never write absolute S-JTSK coordinates into the repo.
- Local check: `python3 -m http.server` in the repo root, open `http://localhost:8000/`. `?now=YYYY-MM-DDTHH:MM` pins the clock (site local time) for checking shadows.
- For GitHub: no address, parcel number, company ID (IČO), names, or other personal data. Dimensions and shape are fine.

## Technology
- Three.js (ES modules, no build step if possible) + `OrbitControls`
- Sun position: `suncalc` (JavaScript, runs in the browser)
- Model: MVP generated from `data/house.json` (walls, openings, roof, plot) directly in three.js
- Blender (Python script → glTF/GLB) is an optional path for a more detailed model; decide after the first version

## Location and time
- Veľký Šariš, approx. 49.03° N, 21.22° E (to verify)
- Time zone: Europe/Bratislava
- When sun simulation is on, default date and time = now (local time)

## Layout
- Main area: 3D scene
- Right side panel with toggles and sun controls
- Responsive: the panel collapses on narrow screens

## Features

### 1. Display
- Toggle **House only** / **House + plot**
- In "House + plot" mode, the house and plot rotate together as one model
- Plot: a surface with the parcel boundary and a north arrow (required for correct sun direction)

### 2. Camera controls
- Orbit (left mouse button / one finger) – no angle limit, so the underside is visible too
- Zoom (mouse wheel / pinch)
- Pan: right mouse button or arrow keys / WASD
- No walking through the interior

### 3. Sun
- **Sun** toggle turns the simulation on and off
- **Off:** even, regular lighting, no shadows
- **On:**
  - scene darkens (low ambient light, lower exposure)
  - directional light follows the real sun position, shadows enabled
  - visible sun disc and a clear direction for the rays
  - while darkened, the house stays readable (shadows, edges, highlighted lit surfaces)
- **Month** slider (January – December), shown when sun is on
  - default: current month
  - changes the date; time of day stays at the current time

### 4. Out of scope (later)
- Time-of-day slider (sunrise to sunset)
- Interior, partition walls, Loxone, solar panels
- Walking through the house

## Data (`data/house.json`)
```json
{
  "site": { "lat": 49.03, "lon": 21.22, "northAngleDeg": 0 },
  "house": { "footprint": [], "floors": [], "roof": {}, "openings": [] }
}
```
- All dimensions in meters, origin at a corner of the house
- `northAngleDeg`: angle of the house relative to north (TODO from cadastral map)
- Roof, windows, and doors are added from floor plans and sketches

## Acceptance criteria
- [ ] The house can be rotated, zoomed, panned, and viewed from every direction, including from below
- [ ] The "House + plot" toggle changes the scene, and the model rotates as one unit
- [ ] Turning on the sun darkens the scene, enables shadows, and shows the sun's position
- [ ] The month slider changes the sun's direction and height, and can return to the current month
- [ ] Sun position matches real time and location (verified for at least one winter and one summer date)
- [ ] Works on mobile and desktop
- [ ] README (English or Slovak): what it is, how to run it, key decisions, and next steps

## Working rules
- First a working skeleton with a simplified house, then details
- Nothing is hardcoded to this specific house outside `data/house.json`
- Code comments in English, UI text in English
- Before committing, run a local server and check that the scene renders without console errors
