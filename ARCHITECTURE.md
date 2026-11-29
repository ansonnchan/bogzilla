# Architecture

bogzilla is an unofficial hint assistant for Boggle-style word games, delivered as a
**Chrome extension**. It reads the live game board, works out which words you haven't found
yet, and shows the path of the next one on a copy of the board, one hint at a time.

## Decisions

- **Chrome extension only** (Manifest V3). No terminal UI, no macOS app, no manual board entry.
- **Wordshake only:** Boggle mode (https://wordshake.com/boggle, untimed) and the daily
  puzzles (https://wordshake.com/daily-wordshake/<n>). Other sites aren't worth the effort for
  now; the adapter split keeps the door open. Timed mode isn't a goal.
- **Friendly failure states:** the side panel distinguishes "not on a Wordshake board", "on it
  but the board can't be read" (layout changed) and "solver failed to load", each with a
  short message and, where useful, a button (open Wordshake / reload).
- **One panel per window:** each window's side panel follows only the active tab of its own
  window, so a Wordshake game in another window can't overwrite it.
- **Hints:** never "a 6-letter word starting with R" style clues. A hint is the word's path shaded
  on the extension's own copy of the board (in Chrome's side panel), with a line through the
  tiles to show the order. One word at a time, never the whole list.
- **Refresh:** event-driven, not polled. Recompute the hint whenever a correct word is accepted
  (a `MutationObserver` on the found-words list). No timers.
- **Hint ordering:** common words first, ranked by a subtitle-based frequency list
  (`extension/data/frequency.txt`, CC BY-SA 4.0, see `data/NOTICE.md`). Words not in the list
  are the obscure ones and go last, shortest first.
- **Hint stability:** a hint stays until it's found or skipped. Finding a different word
  doesn't swap it out.
- **Read only:** never auto-enter words into the game.
- **Keep the C++ solver** even though Wordshake exposes its own answer list. It's the learning
  goal (algorithms and performance), and it supports sites that don't expose answers. On
  Wordshake, the page's answer list decides *which* words count; our solver finds the paths.
  Cross-checking the two doubles as a correctness test.
- **Fallback dictionary: ENABLE** (public domain, `extension/data/enable1.txt`), for sites
  without an answer list. Loaded only when needed. Chosen with `tools/dict_eval` against 20
  saved Wordshake boards (`tests/fixtures/wordshake_boards.txt`):

  | List | Words | Finds game's answers | Extra words / board |
  |---|---|---|---|
  | **ENABLE** | 173k | **97.3%** | **26.6** |
  | dwyl words_alpha | 370k | 97.2% | 123.0 |
  | SCOWL British size 70 | 112k | 88.8% | 10.9 |
  | SCOWL British size 95 | 425k | 94.6% | 119.7 |

  Intersecting ENABLE with the others cut extras by under 10% but lost recall. The Oxford
  definitions dump was ruled out (no plurals or verb forms, copyrighted).

## Components

| Directory | What | Tech |
|---|---|---|
| `core/` | Solver library: `Trie` (baseline), `PackedTrie` (used) and `Dawg`, DFS + backtracking, bitmask visited set, precomputed adjacency, `Qu` tiles, path coordinates. No I/O. | C++20, CMake |
| `wasm/` | Bindings that compile `core/` to WebAssembly: `solve(tiles, words, minLength)` returns plain JS objects. Built with `-sDYNAMIC_EXECUTION=0` because MV3 forbids `eval`; the manifest allows `wasm-unsafe-eval`. | Emscripten, embind |
| `extension/` | Site adapters (content scripts) read the page and push state on DOM changes; the side panel runs the WASM solver, picks the hint and draws the board. | TypeScript, esbuild, Vitest, Chrome MV3 |
| `tests/`, `bench/` | Unit tests and benchmarks for `core/`; `tests/fixtures/` holds real Wordshake boards. | GoogleTest, Google Benchmark |
| `tools/` | `dict_eval`: scores word lists against the saved boards. | C++ |

## Data flow

1. A site adapter reads the board and found words from the page.
2. On each new found word, it sends the state to the extension.
3. The solver finds every word and its path; the adapter's answer list (if the site has one)
   filters it.
4. The hint engine picks the next unfound word (most common first).
5. The side panel draws the board and the word's path.

## Site adapters

### Wordshake (verified 2026-11-27; daily puzzles 2026-11-28)

Boggle mode and the daily puzzles share the same board markup and connect rules, so one
adapter covers both. The manifest runs it on `/boggle*` and `/daily-wordshake/*`, but excludes
the daily archive (`/daily-wordshake` and `/daily-wordshake/`) explicitly: Chrome's `/*` pattern
also matches the bare path, and the archive has no board. Daily answers can be very long (up
to all 16 tiles, e.g. *internalizations*).

| Data | Selector | Notes |
|---|---|---|
| Board tiles | `#letter-board .letter span[data-square]` | Squares 0–15, row by row. Lowercase letters. |
| Score | `#score span` | Updates immediately on a correct word. Not classic Boggle scoring (3 letters = 4 pts). |
| Found words | `.word-columns .found-word .word-text` | Appended on each correct word. Observe this for refresh. |
| Per-length counts | `.word-ticker .w-c` (found) / `.total` (all) | |
| All valid answers | `.all-the-words .game-word` | Hidden in the DOM. Words only, no paths. British spellings. If it's missing or empty, the adapter sends `null` and the panel uses the ENABLE fallback. |

New Game rebuilds all of the above in place. Words are entered by swiping; keyboard typing
does not register.

## Performance

Measured with `build/bench/bogzilla_bench` (Release, Apple Silicon), ENABLE dictionary,
20 saved Wordshake boards. Each optimization from the README should be benchmarked against
this baseline on its own.

| Version | Trie build | Trie nodes | Trie memory | Solve per board |
|---|---|---|---|---|
| Baseline `Trie` (flat nodes, 26 child slots each, bitmask DFS) | 12.4 ms | 388k | ~42 MB | 45 µs |
| `PackedTrie` (8-byte nodes: child bitmask + first-child index) | 14.5 ms | 388k | 3.1 MB | 45 µs |
| `Dawg` (PackedTrie layout + identical subtrees merged) | 40.5 ms | 113k | 0.9 MB | 52 µs |

`PackedTrie` cut trie memory 13.5x at the same solve speed, so the extension uses it. Its build
includes sorting the word list. In WASM, a full ENABLE solve (passing 173k words from JS,
building, solving) takes ~45 ms. `Trie` stays as the baseline for comparison.

`Dawg` is another 3.4x smaller, but builds 2.8x slower, and solves ~15% slower because many
words share an end node, so the solver dedupes by word instead of by node. The extension
rebuilds the trie whenever the board changes and 3 MB is already small, so it stays on
`PackedTrie`. A `Dawg` would pay off if the dictionary trie were built once and kept.
