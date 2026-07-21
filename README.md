# Appartement — Interactive Walkthrough

A self-contained, offline 3D walkthrough viewer built around your `appartement.glb` model — orbit view, first-person walk mode, top-down floor plan, distance measuring, auto-rotate, and fullscreen, all running locally in the browser via Three.js (bundled, no internet required).

**Important note on scope:** the linked Matterport tour (`my.matterport.com/show/?m=LJFBLN3BihQ`) is a proprietary, login-walled Matterport scan — Matterport doesn't allow that captured data to be exported or rebuilt from outside their platform, so it isn't something I can pull in directly. What's here instead is a full custom viewer built from your uploaded `.glb`, designed to give you the same *category* of experience (free navigation, walk-through, floor plan, measuring) rather than a literal clone of Matterport's proprietary renderer.

## How to run it

**Easiest way — one double-click:**
- **Windows:** double-click `Start Tour (Windows).bat`
- **Mac/Linux:** double-click `Start Tour (Mac-Linux).command` (on Mac, right-click → Open the first time, since it's from an unidentified source)

That's it — it starts the server and opens your browser automatically. Requires Python to already be installed (most Windows/Mac machines have it; if not, it'll tell you to grab it from python.org).

A small second window will stay open while the server runs in the background — leave it open while you use the tour, close it when you're done.

**Why a server at all, instead of just opening `index.html` directly:** the app loads the `.glb` model as a separate file, and browsers block that when a page is opened directly from disk (the `file://` protocol disables it for security) — there's no way around this in a browser-based viewer. The launcher above handles it for you so you never have to think about it.

<details>
<summary>Manual setup (if the launcher doesn't work for you)</summary>

**Python:**
```bash
cd appartement-tour
python3 -m http.server 8080
```
Then open **http://localhost:8080** in your browser.

**Node:**
```bash
cd appartement-tour
npx serve .
```

**VS Code:** install the "Live Server" extension, right-click `index.html` → "Open with Live Server."
</details>

No build step, no npm install needed — everything required is already inside `assets/js`.

## Controls

| Mode | Control | Action |
|---|---|---|
| Dollhouse (default) | Drag | Rotate around the model |
| | Scroll / pinch | Zoom |
| | Right-drag | Pan |
| Walk | Drag | Look around |
| | Click anywhere | Move there — floor markers teleport exactly; clicking a wall or piece of furniture walks you toward it and stops just short, like Matterport |
| Floor Plan | Drag | Pan the top-down view |
| | Scroll | Zoom |

**About the walk-mode nav dots:** real Matterport tours store exact scanner positions ("sweeps") shown as circles you click to jump between. Your `.glb` doesn't carry that data, so instead the viewer scans the model's floor on load (a grid of downward raycasts) and drops evenly spaced white markers across every walkable surface it finds — functionally the same click-to-move experience, generated automatically rather than pre-recorded.

### Toolbar (bottom-center pill, Matterport-style)
**Play** — guided auto-tour: glides through every nav spot in a sensible order, pausing to slowly look around at each stop. Click again (or click/drag anywhere) to stop.
**Dollhouse / Floor Plan / Walk** — the three view modes.
**Measure** — click two points (in Dollhouse or Floor Plan) to drop a persistent distance label; take as many as you like, then use **Clear measurements** (appears top-center) to remove them all at once.
**Furniture** — show/hide toggle, see the note below on what this can and can't do.
**Share** — opens a share dialog with a copyable link and social share buttons.
**VR** — opens a dialog that starts a real WebXR session if your browser/device supports it, or explains what's needed if not.
**Fullscreen**.
**⋯ More** — Auto-rotate (Dollhouse mode) and Reset view.

Top-left: wordmark and a floor selector (this apartment is a single floor, so it's just informational here, but it's built to support more floors if you ever add them).
Bottom-left: compass heading for whichever camera is active.

### What's new in this version
- **Redesigned toolbar** — replaced the old top-right/bottom-right button layout with a single bottom-center pill toolbar of circular icon buttons, matching Matterport's actual layout and styling much more closely.
- **"Dollhouse" naming** — the free-orbit 3D view is now labeled Dollhouse (Matterport's term for it) instead of "Orbit."
- **Floor selector** — added the floor-badge UI element in the top bar (functionally a placeholder for this single-floor apartment, but wired to support more floors).
- **Guided tour (Play)** — new autoplay button that walks through every nav spot automatically, pausing and slowly panning at each stop, then moving to the next — similar to Matterport's autoplay walkthrough video.
- **Click-anywhere movement in Walk mode** — you're no longer limited to clicking exact floor markers. Click any surface — wall, furniture, ceiling — and the camera walks toward it, stopping just short instead of clipping into it.
- **Free-roaming cursor hotspot** — a white ring now follows your mouse across *any* surface in Walk mode (not just the nav dots), oriented to whatever it's resting on, the way Matterport's hover indicator behaves.
- **White hotspots** — nav dots and the cursor hotspot are now white/neutral to match Matterport's actual marker color, with scale/opacity (not color) used for hover feedback.
- **Persistent, multi-point measurements** — Measure now supports taking several measurements in a row, each with a floating on-screen distance label that stays until you clear it, instead of a single measurement that auto-vanished after a few seconds. It also now works in Floor Plan mode, not just Dollhouse.
- **Share dialog** — new Share button opens a dialog with a copyable link and social-share buttons (Facebook, X, LinkedIn, email).
- **Smooth walk movement, hover feedback, VR modal, furniture fade** — carried over and refined from the previous version.

### Important distinction: this viewer's furniture toggle vs. Matterport's "AI Enhanced" furniture removal
Matterport's "Show Furniture" button uses generative AI image inpainting to erase furniture from the *captured photographs* and reconstruct the empty floor/walls behind it — a fundamentally different, much heavier pipeline than a 3D viewer toggling object visibility, running on Matterport's own scan data through their own AI service.

This viewer instead toggles the *visibility* of whichever 3D objects the model tags as furniture — for your `appartement.glb`, that's only the bedroom bed group (the sofa, dining table, and kitchen counters are fused into the same mesh as the walls/floor in this particular export, so they can't be separated out). A true "empty apartment" render would need either a model with every furniture piece kept as a separate object, or a live AI image-inpainting service run against real photos — not something a static offline zip can do on its own.

### Honest note on "Share"
The Share dialog is fully functional UI, but the link it copies only works while the local server on your machine is running — there's no public URL because this is a local file, not a hosted site. If you want a link that works for other people, you'd need to upload this `appartement-tour` folder to a real web host (Netlify, GitHub Pages, a personal server, etc.) — I don't have a way to do that hosting step for you from here.

## Files

```
appartement-tour/
├── Start Tour (Windows).bat   → double-click this to run everything
├── Start Tour (Mac-Linux).command
├── index.html              → entry point, open via local server
├── README.md
└── assets/
    ├── css/style.css        → viewer UI styling
    ├── js/
    │   ├── app.js            → scene setup, camera modes, measuring, UI wiring
    │   ├── three.module.min.js
    │   ├── GLTFLoader.js
    │   ├── controls/OrbitControls.js
    │   └── environments/RoomEnvironment.js
    └── appartement.glb       → your model
```

## Customizing

- **Swap the model:** replace `assets/appartement.glb` with another file of the same name (or update the path in `app.js`, search for `assets/appartement.glb`).
- **Starting camera position:** edit `frameOrbitCamera()` and `positionWalkStart()` in `app.js`.
- **Colors/branding:** all design tokens (colors, fonts) are declared at the top of `assets/css/style.css` under `:root`.
- **Eye height / nav dot spacing / look sensitivity:** the `1.65` eye-height value, `minSpacing` (distance between floor markers), and `LOOK_SENS` (drag sensitivity) constants in `app.js`.

## Known limitations vs. Matterport

- No Mattertags (embedded info-pins) or measurement-schematic export — these rely on Matterport's proprietary capture pipeline and SDK.
- Lighting is approximated with a synthetic studio environment map rather than the original photographed lighting.
- Furniture show/hide only affects objects the model tags separately — see the note above.
- VR mode depends on your browser/device actually supporting WebXR; it can't add hardware VR capability that isn't there.
- Nav spots are auto-generated from a floor scan, not real recorded scanner positions, so spacing/placement is an approximation rather than an exact match to a real Matterport sweep grid.
