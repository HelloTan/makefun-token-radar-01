# makefun-token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/HelloTan/makefun-token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/HelloTan/makefun-token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Pre-token protocols, ranked by what a launch would be worth. Reads a sealed
DefiLlama snapshot, finds the protocols that record no token, prices each one
against what live tokens in its category actually trade at, and hands in a web
dashboard: the board, a detail view for every protocol, and the steps to farm it.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22.18 or later, standard library only, no network. The program reads the
snapshot, writes the ranked board to `out/board.json`, the dashboard's data to
`out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes
`out/dossier.json`. Run it twice: both runs write the same bytes.

## The model (radar-2)

```
implied = TVL × comp_ratio(category) × growth × maturity × chains
```

- `comp_ratio` — the median market-cap-to-TVL ratio of the live tokens in the
  same category, shrunk toward the global median when a category has few live
  peers. The anchor is what tokens actually trade at, not a flat multiple.
- `growth` — the seven-day TVL change, clamped to −50%…+100%.
- `maturity` — rises with the days a protocol has run with no token.
- `chains` — a small bonus per chain beyond the first.

No protocol name is special-cased. The dashboard states the constants, shows
the peer table behind every ratio, and ships a sandbox that re-ranks the board
under constants you change, in the browser only.

## Layout

- `main.ts` — the entrypoint the grader runs.
- `lib/model.ts` — the snapshot parser, the model, the board builder and the
  farm plans.
- `dashboard/` — the static page (index.html, app.css, app.js). No network.
- `screenshots/` — the board, a protocol's detail view and a filtered view.
- `vendor/makefun-board.ts` — make.fun's dossier library, as the kit ships it.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
