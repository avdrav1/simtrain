# Carnegie on itch.io

The itch.io page shows the live game at carnegiegame.com in a frame (`index.html`), tagged `?ref=itch` so the play statistics count itch players as their own source. Every deploy to `master` reaches itch players at once; the upload itself only changes if this wrapper does.

Build the upload with `pnpm itch:zip` → `dist-itch/carnegie-itch.zip`.

Saves: browsers keep a framed site's storage apart from the same site opened directly, so a game started on itch stays on itch and doesn't appear at carnegiegame.com (and the other way round). The daily-run board is shared.

## Page settings

- **Kind of project:** HTML. Upload `carnegie-itch.zip`, tick *This file will be played in the browser*.
- **Embed options:** Embed in page, viewport 1280 × 720; tick *Mobile friendly* off, *Automatically start on page load* off (players press Run game), *Fullscreen button* on, *Enable scrollbars* off.
- **Classification:** Games. **Genre:** Simulation (also Strategy). **Release status:** In development.
- **Pricing:** No payments, or Donate (the user's call).
- **Cover image:** `cover.png` (630 × 500). **Screenshots:** from `public/trailer/` or new ones.
- **Tags:** trains, railroad, city-builder, management, economy, isometric, historical, tycoon, pixi.

## Short description

Build the railroad that builds the towns: 1830–1910, from iron rails to steel.

## Page text

Lay track, build stations and run trains between small American towns, and watch them grow along your line: houses first, then stone blocks, then steel skyscrapers.

- Connect the towns before the deadline, then keep the railroad running as a business.
- Run passenger and freight trains on your own timetables, with passing loops and signals.
- Carry timber, stone and steel to the towns that build with them.
- Iron rails wear out; steel arrives in the 1860s and changes everything.
- A campaign of eight maps, a daily run with a shared board, and endless new maps to play freely.

Runs in the browser; saves stay in your browser. Release notes: https://carnegiegame.com/notes/
