# MADMAX: Wasteland Rally

> **WASTELAND MOTORSPORT / LAST LIGHT**  
> No road. No rules. No turning back.

A keyboard-driven, single-player 3D desert racer. Choose a route, outdrive five rival cars, chain a drift into nitro, and survive the hazards between you and the finish.

| **Four routes** | **Three-lap races** | **Day and night** | **Keyboard controls** |
|:---:|:---:|:---:|:---:|
| Canyon, valley, highway, badlands | Race against five rivals | Switch modes on the fly | WASD or arrow keys |

## The run

- **Race four distinct tracks** with different terrain, road surfaces, jumps, and hazards.
- **Tune your line on the fly:** steer through corners, drift to build nitro, and burn it to surge ahead.
- **Take the ramps** and manage the landing as the track drops away beneath you.
- **Push through the wreckage:** roadside crates break apart on impact, while collisions and roadside raiders make the route less predictable.
- **Choose your light.** Run under the desert sun or toggle the moonlit night mode from the menu or with `N`.
- Keep an eye on the **lap timer, position, speed, gear, and nitro HUD** as the race unfolds.

## Choose your route

| Track | What’s waiting out there |
|---|---|
| **Desert Canyon** | Sandstone ramps and canyon jumps |
| **Sunken Valley** | Reflective floodwater and cliff gaps |
| **Wasteland Highway** | Fast asphalt, rough edges, and jumps |
| **Rocky Badlands** | Badlands launches and rocky drops |

## Controls

| Input | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / reverse |
| `A` / `←` | Turn left |
| `D` / `→` | Turn right |
| `Space` | Drift / handbrake |
| `Shift` | Nitro |
| `R` | Reset your car on the track |
| `C` | Change camera |
| `P` or `Esc` | Pause or resume |
| `N` | Toggle night mode |

The menu also has a **Night Mode** switch and an audio mute button.

## Fire it up

### Requirements

- Node.js **20.19+** or **22.12+**
- npm
- A modern desktop browser with WebGL enabled

### Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, select a track, and race.

### Build and preview

```bash
npm run build
npm run preview
```

The build runs the TypeScript check and creates the production site in `dist/`. Serve that directory through an HTTP server; opening `dist/index.html` directly with `file://` is not supported.

## Under the hood

- **React**, **TypeScript**, and **Vite** power the menu, HUD, and development workflow.
- **Three.js** renders the race world and handles the custom vehicle simulation, AI rivals, track hazards, and visual effects.
- **Zustand** shares race and menu state with the interface.

### Project map

```text
src/
├── App.tsx          # Loading screen, track menu, HUD, and pause/results panels
└── game/
    ├── config.ts    # Track definitions
    ├── engine.ts    # Three.js scene, vehicle physics, AI, audio, and race loop
    └── store.ts     # Shared interface and race state
```

Built for desktop keyboard play. Grab a line, hold the drift, and make the finish.
