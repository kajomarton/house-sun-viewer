# House Kanaš: 3D viewer with sun simulation

A browser-based 3D model of a family house on a sloping plot in eastern Slovakia. Pick a month and a time of day to see where the sun is and where the shadows fall on the house, the terrace and the plot.

![House and plot on a June evening: low sun from the west-northwest, shadows of the house and pergola running down the slope](docs/screenshots/plot-summer-evening.png)

| Summer noon: pergola shadow on the terrace | Back of the house with the roof-terrace railing | Mobile layout |
|---|---|---|
| ![Terrace side at noon on 21 June, sun 64° above the horizon](docs/screenshots/terrace-summer-noon.png) | ![North-west side of the house without sun simulation](docs/screenshots/back-view.png) | ![Phone layout: the house in March afternoon sun, settings collapsed behind a button](docs/screenshots/mobile.png) |

**How it's built**

- **Data, not hand modelling.** The house geometry (walls, windows, doors, flat roofs, terrace, pergola) was extracted from the building permit drawings into [`data/house.json`](data/house.json). The plot and terrain come from the geodetic survey via [`tools/survey_to_house.py`](tools/survey_to_house.py). The scene code only reads these two files.
- **Real orientation and sun.** The north angle comes from the survey, corrected for the national grid's 2.7° rotation from true north. Sun positions come from suncalc, cross-checked against the NOAA algorithm to within 0.1°.
- **No build step.** Plain ES modules with three.js; GLB/glTF export for Blender or 3D printing.
- **Privacy by design.** The source drawings and survey stay out of the repository. The data files hold only house-relative coordinates.

## Run it

No build step is needed. Serve the repository root with any static server:

```sh
python3 -m http.server
# open http://localhost:8000/
```

three.js and suncalc load from a CDN (jsDelivr), so you need an internet connection.

To pin the clock, for example to compare shadows on fixed dates, add `?now=YYYY-MM-DDTHH:MM` (the site's local time):

```
http://localhost:8000/?now=2026-12-21T12:00
```

## What it does

- **Display:** *House only* or *House + plot*. The house and plot are one model and move together.
- **Camera:** full orbit (including from below) with the left mouse button or one finger, zoom with the wheel or a pinch, pan with the right mouse button, the arrow keys or WASD. *Original view* returns to the starting view, framed on the house.
- **Sun:** the *Sun simulation* toggle darkens the scene, turns on real-time shadows from the actual sun position (suncalc), and shows the sun disc and a ray towards the house. A month slider and a time-of-day slider (0:00–24:00, 1-minute steps) start at the current local time and follow the clock until you move one. *Current time* resets both to now.
- **Plot:** survey-based terrain clipped to the parcel, the parcel boundary (dashed red), the retaining walls behind the house and a north arrow (*N*, true north).
- **Terrace toggle:** hides the terrace slab, the pergola and the steel railings (one group); the house and terrain stay.
- **Export 3D model:** GLB or glTF, with or without the terrace and the plot. The export uses the same meshes as the viewer (edge lines, the north arrow and helpers are left out) and downloads e.g. `dom-kanas_no-terrace.glb`. Units are metres (the glTF convention), so it opens at true size in Blender via *File → Import → glTF 2.0*. In a slicer, set the print scale there (e.g. 1:100).
- **Responsive:** on narrow screens the side panel becomes a bottom sheet.

> **3D printing:** the exported model is **not guaranteed to be a closed, printable (manifold) mesh**. Walls, slabs, frames and railings are separate overlapping solids, the glass panes are thin, and the terrain is a surface with a skirt. Check and repair it in a slicer or in Blender (e.g. *3D-Print Toolbox*, a Boolean union or remesh) before printing.

## Project layout

```
index.html              page, side panel
src/main.js             scene, lights, controls, UI state
src/house.js            house model from data/house.json (walls with openings, roofs, terrace, pergola, chimney)
src/terrain.js          plot from data/terrain.json (terrain mesh, skirt, retaining walls, boundary, north arrow)
src/sun.js              sun position and time-zone handling (Europe/Bratislava, DST-safe)
src/geometry.js         plan-geometry helpers
src/export.js           GLB/glTF export (temporary scene, baked transforms, metres)
data/house.json         house geometry extracted from the drawings
data/terrain.json       generated terrain, plot boundary, spot heights, contours
tools/survey_to_house.py   survey (DXF + point list) -> data/terrain.json
tools/krovak.py            inverse Křovák projection (meridian convergence only)
```

The source drawings and the survey are **not** in the repository (`src/assets/` is gitignored). They contain personal data.

## Coordinates and data

- **House frame:** metres. The origin is the outer west corner of the ground floor. +x runs along the 19.0 m façade (towards NE), +y runs across the house towards the terrace (towards SE), and z is relative to the ground-floor level ±0.000 = 279.0 m a.s.l. In three.js, plan (x, y, z) maps to (X, Z, Y).
- **Orientation:** `site.northAngleDeg` = 47.65° is the true azimuth of the plan +x axis. It is derived from the survey: a grid azimuth of 50.34° plus a meridian convergence of −2.69° for S-JTSK at this location.
- **Privacy:** both data files contain only house-relative coordinates. Latitude and longitude are rounded to 0.01°, which has a negligible effect on the sun position. No absolute national-grid coordinates are stored anywhere in the repository.

## How the data was checked

- **Plot area:** 999.52 m² computed from the survey boundary, against 999.51 m² stated on the site plan.
- **Height reference:** the survey heights at five house and terrace corners match the site plan's original-terrain labels within 0.06 m. This confirms ±0.000 = 279.0 m a.s.l. against the survey.
- **Terrain:** natural ground on the plot runs from 275.92 to 281.24 m a.s.l. The slope around the house is about 13%, falling towards about 141° (SE). Every part of the plot is within 6 m of a survey point.
- **Sun:** suncalc agrees with an independent NOAA implementation within 0.1° at both solstices. For example, on 21 December at 12:00 local time the sun is 17.3° above the horizon at an azimuth of 186°. On 21 June at 12:00 it is 63.4° above the horizon at an azimuth of 161°. Changing the month keeps the local time of day across DST.

## Known TODOs (assumptions to verify)

- **Grading plan not confirmed.** There is no grading plan in the documentation. The finished ground around the house and terrace is assumed level at −0.05 and is blended back to the natural slope over 3 m below the terrace. The driveway and parking along the SW edge use natural terrain.
- **Cut into the slope.** The ground floor sits about **0.7 m** below the average original ground under the footprint (279.74 m against 279.0 m a.s.l.). The extent and shape of this cut (the levelled platform up to the retaining walls) are assumed from the site plan.
- **Retaining walls:** assumed to stand on the plot boundary, 0.3 m thick. Their tops (+1.95 at the back, falling to +0.55 at the side ends over 9.5 m and 7.75 m) come from the site plan. The thickness and exact position are not dimensioned.
- **Registration:** the house is placed on the survey using plot corners traced on the site plan. The residuals are 0.4–0.7 m.
- **Parapet width** on both flat roofs is not dimensioned; it is assumed equal to the 0.5 m exterior wall.
- **Roof surface levels** are read from the sections (+6.75 main roof, +3.35 wing roof terrace).
- **Upper-floor 1.8 m opening** towards the wing roof terrace: modelled as a window with a 0.5 m sill (label "1900 (500)"). It may be a door.
- **Door heights:** the entrance, storage and rear doors use 2.2 m from the door labels. The elevations suggest about 2.25 m.
- **Pergola** post positions are scaled from the plan, not dimensioned.
- **Chimney** size and position are approximate.
- **Wing roof railing:** assumed on the SE and SW edges.
- **Contour heights** in `terrain.json` are derived from the survey points; the DXF has no contour labels.

## Next steps

- Whole-day shadow animation (play button over the time-of-day slider).
- Confirm the grading plan and the retaining-wall details, then regenerate `data/terrain.json`.
- Optional: show contour lines on the terrain, and context terrain outside the plot.
- Optional: a detailed model via Blender → glTF.

## Regenerating the terrain (needs the private survey files)

```sh
python3 -I tools/survey_to_house.py <survey.dxf> <survey_points.txt> --report --write data/terrain.json
```

`--report` prints the registration, the elevation check and the statistics to the console only.
