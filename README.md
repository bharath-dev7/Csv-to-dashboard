# Event Horizon — Gravity Sandbox & Physics Game

A browser-based **real Newtonian gravity simulator** that doubles as a game.
Create planets, stars, black holes and debris; slingshot them into orbit; trigger
supernovae, gamma-ray bursts and asteroid showers; then try the eight physics
missions — from your *First Orbit* to growing a black hole to twice its mass.

![genre](https://img.shields.io/badge/genre-physics%20sandbox%20%2F%20arcade-blueviolet) ![stack](https://img.shields.io/badge/stack-vanilla%20JS%20%2B%20Canvas-2ea44f)

## Run it

No build step, no dependencies. Just serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

(or open `index.html` directly — everything is client-side.)

## What's simulated

- **True N-body gravity** — every body attracts every other with
  `F = G·m₁m₂/r²` (softened to avoid singularities), integrated in substeps.
- **Momentum-conserving collisions** — planets merge and grow; stars vaporise
  planets; star–star collisions go **supernova**.
- **Stellar evolution** — a supernova leaves a **neutron star**, or a **black
  hole** if the pair was massive enough. Overfeed a neutron star past its limit
  and it collapses into a black hole too.
- **Black holes** — event horizons that devour anything crossing them, spin up
  an accretion disk from your debris, grow as they feed, and fire relativistic
  jets when fed.
- **Events** — solar flares that perturb orbits, gamma-ray bursts (beams that
  push bodies), asteroid showers, rogue stars, shockwaves from explosions.
- **Physics Lab** — live kinetic / potential / total energy readout. In a stable
  system, total energy stays constant; if it drifts, your universe is unstable.
- **Orbit inspector** — click any body to see its mass, speed, what it orbits,
  and whether its **orbital energy is bound or escaping**.

## How to play

| Action | How |
|---|---|
| Place a body | Pick a tool (or keys `1`–`5`), drag on space, release to launch — the cyan line **live-simulates the future orbit** |
| Perfect orbit | Hold `Shift` while dragging (or enable *Auto-orbit*) |
| Grab & throw | **Move** tool + drag any body |
| Pan / zoom | Drag empty space (Move tool or `Space`+drag), scroll or pinch; double-click to fit |
| Touch | One finger = mouse; two fingers pan & pinch-zoom |
| Pause / speed | `Space`, `+` / `−`, bottom HUD |
| Follow | `F` cycles selected body → centre of mass |
| Inspect | Click a body (Move tool) or press `Tab` to cycle |

## Challenge mode

Eight missions with score (saved between visits):

1. **First Orbit** — complete one revolution
2. **Keeper of Worlds** — three planets, three full orbits
3. **Feeding Time** — feed a black hole 6 bodies (spares required)
4. **Demolition Derby** — cause 3 mergers
5. **Binary Dance** — two stars, two full revolutions
6. **Supernova** — collide two stars on purpose
7. **Grand Architect** — 8 planets in stable orbit simultaneously
8. **Event Horizon** — double a black hole's mass

Sandbox mode scores points for orbits, mergers, devourings and supernovae just
for experimenting.

## Universes included

Solar System · Sun & the Void · Binary Sunset · Triple Chaos · Accretion Disk ·
Galactic Collision · Nebula Birth · Big Bang

## Tech notes

- Vanilla JavaScript + Canvas 2D, zero dependencies, no assets — every sound is
  synthesised with WebAudio and every body sprite is procedurally painted.
- Semi-implicit Euler integration with 3 physics substeps per tick, softened
  gravity, O(n²) pair solves capped at 260 bodies.
- Structure: `index.html` (UI) · `style.css` · `game.js` (engine)

## MIT License
