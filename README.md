<div align="center">

<img src="assets/wasteland-rally-banner.svg" alt="MADMAX: Wasteland Rally — a desert racer charging through a canyon at last light" width="100%" />

# 🏁 MADMAX: Wasteland Rally

### THE ROAD ENDS. THE RACE DOESN'T.

An arcade-style, single-player 3D racer built for speed, dust, and one more lap.
Pick your wasteland. Outrun five rivals. Make the finish.

[![GitHub stars](https://img.shields.io/github/stars/SPS404/MADMAX?style=for-the-badge&logo=github&color=ff6b35)](https://github.com/SPS404/MADMAX/stargazers)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111827)
![Three.js](https://img.shields.io/badge/Three.js-3D-ffffff?style=for-the-badge&logo=threedotjs&logoColor=111827)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=ffffff)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=ffffff)

**Four tracks** &nbsp;•&nbsp; **Three laps** &nbsp;•&nbsp; **Five rivals** &nbsp;•&nbsp; **Day or night**

</div>

---

## 🔥 The race

This is a keyboard-first desert brawl where the road is only a suggestion. Hold your line through the corners, throw the car into a drift to charge nitro, then use the boost to claw back a place.

| 🏜️ Pick your battlefield | 🏎️ Fight for position | ⚡ Make your move |
|---|---|---|
| Four distinct routes with different surfaces, jumps, and hazards. | Race a six-car grid across three laps. | Drift for nitro, hit the ramps, and break through roadside crates. |

### What’s out there

- **A custom 3D race world** with canyon walls, desert terrain, road details, and changing elevation.
- **Four routes** ranging from sandstone jumps to fast highway stretches and reflective floodwater.
- **Arcade handling** with speed-sensitive steering, drift control, collisions, and nitro.
- **Track chaos:** ramps, breakable crates, roadside raiders, thrown cans, and fire hazards.
- **Day and moonlit night modes**—switch from the menu or tap `N` during a race.
- **Race-ready HUD** for your lap, position, speed, gear, and nitro reserve.
- **Three camera angles**, sound effects, and quick pause/restart controls.

### Racecraft

- **Perfect launch:** press the throttle in the last part of the countdown (too early gets no boost).
- **Slipstream:** tuck in behind a rival for extra speed and nitro.
- **Takedown:** hit a rival hard while boosting to spin them out.

## 🗺️ Choose your route

| Route | Race briefing |
|---|---|
| **Desert Canyon** | Sandstone ramps and canyon jumps |
| **Sunken Valley** | Reflective floodwater and cliff gaps |
| **Wasteland Highway** | Fast asphalt, rough edges, and jumps |
| **Rocky Badlands** | Badlands launches and rocky drops |

## 🎮 Controls

| Key | Action | Key | Action |
|---|---|---|---|
| `W` / `↑` | Accelerate | `S` / `↓` | Brake / reverse |
| `A` / `←` | Turn left | `D` / `→` | Turn right |
| `Space` | Drift / handbrake | `Shift` | Nitro |
| `R` | Reset car on track | `C` | Change camera |
| `P` or `Esc` | Pause / resume | `N` | Toggle night mode |

Use the menu’s **Night Mode** switch and mute button any time before the start.

## 🚦 Start your engine

### Requirements

- **Node.js 20.19+** or **22.12+**
- **npm**
- A modern desktop browser with WebGL enabled

### Run the game locally

```bash
git clone https://github.com/SPS404/MADMAX.git
cd MADMAX
npm ci
npm run dev
```

Open the local address Vite prints in the terminal, choose a track, and race.

### Build a production version

```bash
npm run build
npm run preview
```

The build runs the TypeScript check and writes the site to `dist/`. Use an HTTP server to preview or host it; opening the built page directly with `file://` is not supported.

## 🧰 Built with

| Tool | What it does |
|---|---|
| **React** + **TypeScript** | Menu, HUD, loading screen, and application structure |
| **Three.js** | 3D world, rendering, vehicle simulation, AI, and effects |
| **Zustand** | Shared race and interface state |
| **Vite** | Local development server and production build |

## 📁 Project map

```text
src/
├── App.tsx          # Loading screen, track menu, HUD, pause, and results
└── game/
    ├── config.ts    # Track definitions and tuning
    ├── engine.ts    # Three.js scene, physics, AI, audio, and race loop
    └── store.ts     # Shared game and interface state
assets/
└── wasteland-rally-banner.svg
```

---

<div align="center">

**Built for desktop keyboard play.**<br />
Grab a line. Hold the drift. Own the wasteland. 🏁

</div>


### Optional scanned boulder

Put a GLB at `public/models/boulder.glb` to replace the procedural rock. Without it the game uses the built-in one. Add `?csm=0` to the address to turn off cascaded shadows.
