# bogzilla — Technical Interview Deep Dive

Everything here comes from the source at commit `0b46979` (v0.2.2, 2026-11-29). Labels used
throughout:

- **[Verified]**: read in code, or measured by running it.
- **[Derived]**: computed from verified data.
- **[Inferred]**: a plausible rationale that needs your confirmation.
- **[Proposed]**: not implemented; an improvement idea.

---

## A. Project overview

### What it is

bogzilla is an unofficial hint assistant for **Wordshake** (Boggle mode and the daily puzzles),
shipped as a **Chrome Manifest V3 extension**. It reads the live board and the words you've
already found, then shades the path of **one** word you haven't found yet on a copy of the board
in Chrome's side panel. Find that word in the game and the next hint appears. It never types
into the game and never shows the word list.

### Problem and users

Boggle players get stuck. The usual "solver" sites dump every answer, which spoils the game.
bogzilla gives the smallest useful nudge: *where* a word is, one at a time, common words first,
with an optional length filter. The intended user is a casual Wordshake player. There's no usage
data; the extension is installed by sideloading a GitHub release zip.

### Major features [Verified]

| Feature | Where |
|---|---|
| Live board and found-word reading from Wordshake's DOM | `extension/src/content/wordshake.ts` |
| C++ solver (trie + DFS + backtracking) compiled to WASM | `core/`, `wasm/bindings.cpp` |
| Hints ordered by word frequency, stable until found or skipped, "Another word" skip | `extension/src/hint.ts` |
| Length filter chips (Any, 3, 4, 5, 6, 7+) with remaining counts | `sidepanel.ts` `drawLengths` |
| Path drawn as shaded tiles + SVG "pipe" + direction arrows | `sidepanel.ts` `drawBoard`, `drawPath` |
| Found-words columns by length | `sidepanel.ts` `drawFound` |
| Three distinct failure states (not on Wordshake / board unreadable / solver failed) | `sidepanel.ts` `NOTICES` |
| Three interchangeable trie implementations + benchmarks | `core/src/{trie,packed_trie,dawg}.cpp`, `bench/` |
| Dictionary evaluation tool | `tools/dict_eval.cpp` |
| CI, one-command setup, release script | `.github/workflows/ci.yml`, `setup.sh`, `release.sh` |

### Your contribution

Git shows a single author (you) for all 78 commits, 2026-11-26 → 2026-11-29, in small
single-purpose commits ("implement trie" → "add trie tests" → "implement dfs solver" → …). The
history itself is useful interview evidence: benchmarks were recorded **before** optimizing
(`05ef246 record baseline benchmarks`), then each optimization was benchmarked on its own.
*Confirm for yourself which parts you wrote by hand versus with AI assistance, and be ready to
explain every file listed here.*

### Why it's technically interesting

1. A real data-structures problem with measured tradeoffs: pointer-style trie vs. packed trie vs. DAWG.
2. Cross-platform C++: the same library runs natively (tests, benchmarks) and in the browser (WASM).
3. Browser-platform constraints shape the design: MV3 forbids `eval`, content scripts can't be ES modules, the side panel can't be opened by test automation.
4. Ground-truth testing: the game's own hidden answer list serves as an oracle for the solver.

### 30-second pitch

> "bogzilla is a Chrome extension that gives you hints in Wordshake, a Boggle-style game, one
> word at a time, by shading the word's path on a copy of the board. The core is a C++ solver, a
> trie-pruned depth-first search, that I compile to WebAssembly so it runs locally in the
> extension. The fun part was the data structure work: I benchmarked a baseline trie, then cut
> its memory 13.5×, from 42 MB to 3 MB, with a packed 8-byte node layout. I also built a DAWG
> that was smaller still, but measured it and kept the packed trie, because the workload
> rebuilds the trie per board. It's tested at three levels: C++ unit tests against real game
> boards, a WASM smoke test, and Playwright tests that load the built extension in Chromium."

### 2-minute walkthrough

1. **Shape.** Three pieces: a C++20 library (`core/`), a thin Emscripten binding (`wasm/`), and a TypeScript MV3 extension (`extension/`) with a content script, a side panel, and a one-line service worker.
2. **Reading the game.** The content script runs only on `wordshake.com/boggle*` and `/daily-wordshake/*`. It reads the 16 tiles, the found words, and Wordshake's *hidden* full answer list from the DOM. A `MutationObserver` on the game container, debounced 150 ms, re-reads after each change and sends the state to the extension only if its JSON differs from the last send.
3. **Solving.** The side panel loads the WASM module and calls `solve(tiles, words, 3)`. In C++, `Board` precomputes neighbours, `PackedTrie` is built from the word list, and a recursive DFS starts at every tile. It walks the trie as it extends the path, prunes the moment no word has that prefix, tracks visited tiles in a 32-bit mask, and records each word once with the first path found.
4. **Choosing a hint.** Unfound words are sorted by rank in a 46k-word subtitle frequency list (unranked words last, shortest first). The current hint sticks until it's found or skipped. The panel only re-solves when the tiles or answer list change, not on every found word.
5. **Drawing.** Tiles on the path are shaded from dark (first letter) to light (last), with an SVG pipe joining them and arrowheads that nudge themselves apart when the path crosses itself.
6. **Engineering.** Three trie variants share one API, and the solver is a template, so benchmarks compare them under identical search code. 43 GoogleTest cases include cross-checks against 21 saved real boards, plus 13 Vitest and 7 Playwright tests, all in CI. `release.sh` refuses to release a dirty tree, runs every test, and publishes a zip to GitHub Releases.

---

## B. System architecture (highest priority)

### High-level diagram

```mermaid
flowchart LR
  subgraph Page["wordshake.com tab (page DOM)"]
    DOM["#letter-board tiles<br/>.word-columns found words<br/>.all-the-words hidden answers"]
    CS["Content script<br/>wordshake.ts<br/>(IIFE bundle)"]
    DOM -- "MutationObserver<br/>(150 ms debounce)" --> CS
  end

  subgraph Ext["Extension (chrome-extension:// origin)"]
    SW["Service worker<br/>background.ts<br/>(opens panel on icon click)"]
    SP["Side panel<br/>sidepanel.ts<br/>state, hint picking, rendering"]
    HINT["hint.ts<br/>orderCandidates / pickHint"]
    WASM["bogzilla.mjs + bogzilla.wasm<br/>(40 KB)"]
    DATA["Bundled data<br/>frequency.txt (46k)<br/>enable1.txt (173k, lazy)"]
    SP --> HINT
    SP -- "solve(tiles, words, 3)" --> WASM
    SP -- "fetch(getURL)" --> DATA
  end

  subgraph Core["C++20 core (compiled into WASM)"]
    B["Board<br/>tiles + precomputed neighbours"]
    PT["PackedTrie<br/>8-byte nodes"]
    S["Search&lt;TrieT&gt;<br/>DFS + backtracking"]
    B --> S
    PT --> S
  end

  CS -- "runtime.sendMessage {type:'state'} (push)" --> SP
  SP -- "tabs.sendMessage {type:'getState'} (pull)" --> CS
  WASM --- Core
```

### Components and why each exists

| Component | Responsibility | Why it exists |
|---|---|---|
| **Content script** `wordshake.ts` (54 lines) | Read tiles, found words and answers; push on change; answer `getState` | Only content scripts can read a page's DOM. Kept tiny and site-specific (an "adapter") so a new site means a new adapter, not changes to the panel. |
| **Service worker** `background.ts` (1 line) | `setPanelBehavior({openPanelOnActionClick: true})` | MV3 needs a background context to configure the side panel. Nothing else lives there, so there's no long-lived background state to lose when the worker is suspended. |
| **Side panel** `sidepanel.ts` (367 lines) | Owns all app state: game, solutions, current hint, skipped set, length filter, problem state; loads WASM; renders | The panel is a long-lived extension page while open, a natural home for the WASM instance and state. Keeping logic out of the service worker avoids MV3's worker suspension. |
| **Hint engine** `hint.ts` (60 lines) | Pure functions: frequency parsing, ordering, length filter, sticky pick | Pure and DOM-free, so it's unit-testable in Vitest without a browser. |
| **WASM binding** `wasm/bindings.cpp` (44 lines) | `solve(tiles, words, minLength)` → plain JS `{word, path}[]` or `null` | One function, plain JS types (no embind classes leak into TS, so no `.delete()` memory management on the JS side). |
| **C++ core** `core/` | `Board`, `Trie`, `PackedTrie`, `Dawg`, `solve()` | No I/O, so the same code runs in tests, benchmarks, tools and WASM. |
| **Tools/bench** | `dict_eval`, Google Benchmark | Evidence for the dictionary and data-structure decisions. |

### Boundaries and protocols

- **Trust/privilege boundary:** page DOM ↔ content script (isolated world, same DOM) ↔ extension pages. Communication uses Chrome extension messaging (`chrome.runtime.sendMessage`, `chrome.tabs.sendMessage`), JSON-serializable messages typed in `messages.ts`:

  ```ts
  interface GameState { site: string; tiles: string[]; found: string[]; answers: string[] | null }
  type Message = { type: "state"; state: GameState } | { type: "getState" };
  ```

- **JS ↔ WASM boundary:** embind. `vecFromJSArray<std::string>` copies each JS string into a C++ `std::string`; results come back as freshly built JS objects. Both directions are copies.
- **No backend.** No server, database, auth, network calls (other than `fetch` of files bundled in the extension), or storage. All state is in memory in the side panel. [Verified: no `chrome.storage`, no external URLs except the "Open Wordshake" button.]

### Storage

None persistent. Data files are bundled read-only assets:

| File | Size | Loaded |
|---|---|---|
| `frequency.txt` | 46,277 words, 364 KB | Eagerly on panel open (`loadRanks`) |
| `enable1.txt` | 172,823 words, 1.7 MB | Lazily, only if `answers === null` (`ensureDictionary`) |
| `bogzilla.wasm` | 39.9 KB | Eagerly, via dynamic `import()` of `bogzilla.mjs` |

### Authentication / authorization

Not applicable: no accounts. The relevant "authorization" is Chrome's permission model:
`"permissions": ["sidePanel"]` only, content scripts restricted to two Wordshake URL patterns,
no `host_permissions`, no `tabs` permission. (Calling `chrome.tabs.query`/`sendMessage`/`reload`
works without the `tabs` permission; that permission only gates reading URL/title.)

### Deployment topology

Everything runs client-side in one Chrome profile. Distribution is a zip on GitHub Releases
(`release.sh` → `gh release create`), loaded via Developer mode → Load unpacked. Not on the
Chrome Web Store. [Verified]

### Key design decisions (problem → choice → alternatives → tradeoffs → at scale)

#### 1. Solver in C++/WASM instead of TypeScript

- **Problem:** Need every traceable word and its path.
- **Choice:** C++20 library compiled with Emscripten.
- **Why:** Stated in ARCHITECTURE.md: "It's the learning goal (algorithms and performance), and it supports sites that don't expose answers." Native builds also give real benchmarks and GoogleTest.
- **Alternatives:** Pure TS solver (simpler build, no marshalling cost); use Wordshake's answer list and only compute paths in TS.
- **Tradeoffs:** Requires Emscripten (~1 GB toolchain) and a CSP exception (`wasm-unsafe-eval`). For Wordshake's ~79-word answer lists, performance is irrelevant: a TS DFS would also be sub-millisecond. **Be honest in interviews: WASM is justified by the fallback-dictionary case and by the learning goal, not by Wordshake's workload.**
- **At scale:** For the 173k-word fallback, ~36 ms per call is dominated by marshalling and the rebuild, not the 40 µs search (§E). WASM pays off only if the trie is built once and kept in WASM memory.

#### 2. Use the site's answer list as the dictionary when available

- **Problem:** Which words "count"? Wordshake uses British spellings and its own word list.
- **Choice:** `const words = game.answers ?? dictionary;`. The answer list becomes the trie, and the solver only finds paths.
- **Why:** Hints are guaranteed to be words the game accepts. ENABLE alone would give 2.7% misses and ~27 invalid hints per board (dict_eval).
- **Tradeoff:** Depends on a hidden DOM element. If Wordshake removes it, the adapter returns `[]` (not `null`), so the fallback never kicks in and the panel shows a board with no hints (see §K, bug 1).

#### 3. Event-driven refresh (push) plus pull on open/tab switch

- **Problem:** Keep the panel in sync with the game without wasting work.
- **Choice:** Content script pushes on DOM mutations (debounced 150 ms, deduped by JSON). The panel pulls with `getState` when it loads, when the active tab changes, or when a tab finishes loading.
- **Alternatives:** Polling on a timer (explicitly rejected in ARCHITECTURE.md, "No timers"); long-lived `chrome.runtime.connect` port.
- **Tradeoffs:** Push alone misses state from before the panel opened, so pull covers that. Debouncing adds up to ~150 ms of latency after each word but collapses animation bursts. `sendMessage` from the content script rejects if no panel is open, which is caught and ignored.
- **At scale:** n/a (one tab, one panel). With many tabs, each content script pushes independently and the panel filters by `sender.tab.active`.

#### 4. Re-solve only when the board changes

- `solvedKey = JSON.stringify([tiles, answers])`; finding a word only re-runs `pickHint` (an O(n log n) sort over ≤ a few hundred words). New Game changes the tiles, so the panel re-solves and resets `current`/`skipped`.

#### 5. Packed trie over baseline trie and DAWG

See §H and §I. Short version: 13.5× less memory at equal speed; DAWG is 3.4× smaller again but slower to build and solve, and the trie is rebuilt per call.

#### 6. Static polymorphism over trie types

`Search<TrieT>` is a class template; `solve()` has three overloads. Each trie exposes
`kRoot`, `kNone`, `kUniqueWordNodes`, `child`, `walk`, `is_word`, `node_count`. `if constexpr`
picks the dedupe strategy at compile time. No virtual dispatch in the hot loop, and benchmarks
compare data structures under identical search code.

#### 7. Hints are paths, never text; read-only

Product decision from CLAUDE.md / ARCHITECTURE.md. Technical consequence: nothing ever writes
into the page; the content script only reads and the panel only renders.

---

## C. End-to-end workflows

### Workflow 1: Opening the panel on a Wordshake game

```mermaid
sequenceDiagram
  participant U as User
  participant SW as Service worker
  participant SP as Side panel
  participant W as WASM module
  participant CS as Content script
  U->>SW: click toolbar icon
  SW-->>SP: Chrome opens sidepanel.html (openPanelOnActionClick)
  par
    SP->>SP: loadRanks(): fetch frequency.txt → Map(word→rank)
  and
    SP->>W: import(getURL("bogzilla.mjs")) → createBogzilla()
  end
  W-->>SP: module ready
  SP->>SP: requestState(): tabs.query({active, currentWindow})
  SP->>CS: tabs.sendMessage({type:"getState"})
  alt content script present
    CS-->>SP: GameState or null
    SP->>SP: update(state, "unreadable")
  else no content script (other site)
    CS--xSP: sendMessage rejects
    SP->>SP: update(null, "elsewhere")
  end
  SP->>W: solve(tiles, answers, 3)
  W-->>SP: [{word, path}, ...]
  SP->>SP: pickHint → render board, pipe, arrows, chips, found columns
```

- **Entry:** `loadSolver().then(requestState)` at the bottom of `sidepanel.ts`.
- **Validation:** `Board::from_tiles` rejects tile counts other than 9/16/25 and non-a-z tiles → binding returns `null` → `solutions = []`. Tries skip non-a-z words (`normalize`).
- **Failure handling:** WASM load failure → `update(null, "broken")` ("bogzilla tripped over its tail"). Frequency list failure → logged; hints still work, shortest first. No content script → "Nothing to munch here" + "Open Wordshake Boggle" button. Content script present but no `#letter-board` → `readState()` returns `null` → "This board tastes funny" + "Reload page".
- **Concurrency:** `loadRanks` and `loadSolver` race; `render()` is called after each, so whichever finishes last re-renders with full data.

### Workflow 2: Finding a word in the game → next hint

```mermaid
sequenceDiagram
  participant G as Wordshake page
  participant CS as Content script
  participant SP as Side panel
  G->>G: player swipes a valid word; .found-word appended (+ animations)
  G-->>CS: MutationObserver callbacks (burst)
  CS->>CS: clearTimeout; setTimeout(sendIfChanged, 150ms)
  CS->>CS: readState(); JSON.stringify; compare with lastSent
  CS->>SP: runtime.sendMessage({type:"state", state})
  SP->>SP: ignore unless sender.tab.active (or pinned test tab)
  SP->>SP: update(): key unchanged → no re-solve
  SP->>SP: render(): pickHint(solutions, found, current, skipped, ranks, filter)
  Note over SP: current hint kept unless it was the word just found
```

- **Logic:** `pickHint` (`hint.ts:46`) filters found words, sorts by `(frequency rank, length, alphabetical)`, applies the length filter, keeps `current` if still a candidate and not skipped, else takes the first unskipped candidate, else `candidates[0]` (so skipping everything wraps around).
- **Cost:** No WASM call. Re-render rebuilds the 16 tiles and the SVG paths (cheap DOM work).
- **E2E coverage:** `"finding the hinted word moves to the next hint"` simulates exactly this DOM append.

### Workflow 3: New Game / navigating to a daily puzzle

- New Game rebuilds the board markup in place → observer fires → tiles differ → `solvedKey` changes → `wasm.solve` → `current = null`, `skipped.clear()`.
- Navigating to `/daily-wordshake/911` → the content script is injected (manifest match) → `tabs.onUpdated` with `status === "complete"` → `requestState()`.
- The daily **archive** (`/daily-wordshake` or `/daily-wordshake/`) is excluded via `exclude_matches` because Chrome's `/*` pattern also matches the bare path, so the panel shows "Nothing to munch here". Covered by e2e test.

### Workflow 4: Solving inside C++ (the core algorithm)

```
solve(board, trie):
  for tile in 0..N-1: visit(tile, root, visited=0)
  sort found by word

visit(tile, node, visited):
  node = trie.walk(node, board.tile(tile))   # 1 letter, or 2 for "qu"
  if node == kNone: return                    # prune: no word has this prefix
  visited |= 1 << tile
  word += letters; path.push(tile)
  if trie.is_word(node) and len(word) >= min_length and first_time(node):
      found.push({word, path})
  for next in board.neighbors(tile):          # precomputed, ≤ 8
      if not visited & (1 << next): visit(next, node, visited)
  path.pop(); word.resize(len - letters.len) # backtrack
```

- `visited` is passed **by value** as a `uint32_t`, so backtracking it is free (no undo needed). `word_` and `path_` are shared buffers undone on return.
- Dedupe: for `Trie`/`PackedTrie`, every word ends at its own node, so a `vector<bool>` indexed by node id works. For `Dawg`, end nodes are shared, so it uses `unordered_set<string>`.
- Output: sorted alphabetically; the first path found per word is kept (DFS order: lowest starting tile, then neighbour order).

### Workflow 5: Release

`release.sh`: refuse a dirty tree → read version from `manifest.json` → refuse if the tag exists → `setup.sh --test` (WASM build, extension build, C++ tests, WASM smoke test, Vitest) → zip `extension/dist` → `gh release create vX.Y.Z` pinned to `HEAD`. Note: e2e tests run in CI, not in `release.sh`.

---

## D. Data model and persistence

There is **no database**. The meaningful "data model" is (1) the in-memory trie layouts, (2) the
message schema, and (3) the side-panel state.

### Trie layouts [Verified]

| | `Trie` (baseline) | `PackedTrie` (shipped) | `Dawg` |
|---|---|---|---|
| Node | `array<uint32_t,26> children` + `bool is_word` (108 B) | `uint32 bits` (26-bit child mask + bit 31 word flag) + `uint32 first_child` (8 B, `static_assert`) | same 8-byte node |
| Child lookup | `children[c - 'a']` | `first_child + popcount(bits & mask & (bit-1))` | same |
| Build | incremental `insert` | sort + dedupe, then recursive build reserving each node's sibling block contiguously | sort + dedupe, bottom-up build, sibling blocks interned in `unordered_map<string, NodeId>` keyed by raw bytes |
| ENABLE nodes | 387,889 | 387,889 | 113,374 |
| ENABLE memory | ~42 MB | 3.1 MB | 0.9 MB |
| Unique end node per word | yes | yes | **no** |
| Mutable | yes | no (read-only) | no |

**Sentinel trick:** the root is never anyone's child, so id `0` doubles as "no child" (`kRoot ==
kNone == 0`). Comments in `trie.hpp` warn that callers must check for `kNone` before stepping
again. Saves a separate "null" encoding and keeps zero-initialized nodes valid.

**Packed build** (`packed_trie.cpp:39`): words are sorted, so the words under each child letter
form a contiguous run `[i, j)`. Pass 1 ORs first letters into a mask; then it reserves
`popcount(mask)` adjacent slots and recurses into each run. Two passes instead of collecting runs
avoid an allocation per node. The big pointer trie never exists in memory.

**DAWG build** (`dawg.cpp:40`): returns a node *record* rather than writing into a slot. Children
are built first, so two subtrees are identical exactly when their records (word bit, mask,
first-child index) are equal. Each block of sibling records is hashed as raw bytes and stored
once (`intern_block`). The root gets slot 0 up front so no block can start at 0. This is
hash-consing / minimization of an acyclic automaton.

### Message schema

`GameState` (above). No versioning; content script and panel ship together in one bundle, so they
can't drift apart.

### Side-panel state (all module-level `let`s in `sidepanel.ts`)

`wasm`, `ranks`, `game`, `solutions`, `solvedKey`, `current`, `skipped`, `lengthFilter`,
`problem`, `tabId`, `dictionary`, `dictionaryLoading`. Lost when the panel closes; that's
intentional (no persistence needed).

### Consistency, concurrency, idempotency

- Single-threaded JS event loop in the panel; `wasm.solve` is synchronous. No data races.
- Message handling is **idempotent**: a duplicate `state` message produces the same render. The content script also dedupes by JSON before sending.
- **Ordering is not guaranteed** between an in-flight `getState` response and push messages. Last writer wins. Usually harmless (same tab, same state), but there's no request sequencing (§F).
- `ensureDictionary` uses `??=` on a promise to make the lazy load single-flight.

---

## E. Performance, scalability and reliability

### Measured numbers [Verified unless noted]

Google Benchmark, Release, Apple Silicon, ENABLE (172,823 words), 20 saved 4×4 boards:

| Version | Build | Nodes | Memory | Solve/board | Source |
|---|---|---|---|---|---|
| `Trie` | 12.4 ms / 9.7 ms | 388k | ~42 MB | 45 µs / 37 µs | ARCHITECTURE.md / re-run 2026-11-29 |
| `PackedTrie` | 14.5 ms / 11.4 ms | 388k | 3.1 MB | 45 µs / 38 µs | same |
| `Dawg` | 40.5 ms / 30.1 ms | 113k | 0.9 MB | 52 µs / 41 µs | same |

~2,070 words found across the 20 boards with ENABLE (~103/board).

WASM from Node 22 (script below), same boards:

| Call | Mean |
|---|---|
| Module init (`createBogzilla()`) | 2.3 ms |
| `solve(tiles, ENABLE, 3)`: marshal 173k strings, sort, build PackedTrie, DFS | **~36 ms** (docs say ~45 ms) |
| `solve(tiles, answers, 3)` with Wordshake's own list (40–135 words, avg 79) | **~0.055 ms** |

Reproduce:

```js
// node wasm_time.mjs build-wasm/wasm/bogzilla.mjs extension/data/enable1.txt tests/fixtures/wordshake_boards.txt
// Loads the module, then averages m.solve(...) over the fixture boards with the full
// dictionary (5 runs each) and with each board's own answers (50 runs each).
```

**Not measured:** timings inside Chrome's side panel, frame/render time, memory of the panel
process. [Proposed: `performance.now()` around `wasm.solve` and `render` in the panel, or a
DevTools performance trace.]

### Complexity

- **Board:** neighbours precomputed once: O(N·8), N ≤ 25.
- **Trie build:** O(W log W) sort (string comparisons) + O(total characters).
- **Child lookup:** O(1): one AND + one `popcount`.
- **Search:** bounded by the number of *board paths whose letters are a dictionary prefix*. Unpruned, a 4×4 king's graph has millions of simple paths; prefix pruning cuts the search to a tiny fraction of that, which is why a whole board takes ~40 µs. (Visit counts aren't instrumented; [Proposed]: count `visit()` calls in the benchmark to quantify pruning.) Recursion depth ≤ N (≤ 25 frames).
- **Dedupe:** O(1) per hit (`vector<bool>` for unique-end tries); `Search` allocates `node_count` bits per solve (~48 KB for ENABLE).
- **Hint picking:** O(S log S) per render, S = solutions (~40–135 on Wordshake).

### Where the time actually goes (ENABLE path)

The DFS is ~0.1% of the ~36 ms call. The rest is (a) embind copying 173k JS strings into
`std::vector<std::string>`, (b) `std::sort` + `unique`, and (c) the trie build (~11 ms natively).
The binding builds a fresh trie on every call (`bindings.cpp:26`).

**Improvement [Proposed]:** a stateful binding (`loadDictionary(words)` once, then
`solve(tiles)`), or ship a prebuilt serialized PackedTrie/DAWG (0.9–3.1 MB) and load it
straight into WASM memory. That's where the DAWG's smaller size starts paying off, which is
exactly the condition ARCHITECTURE.md names: "A `Dawg` would pay off if the dictionary trie were
built once and kept."

### Bottlenecks and failure modes

| Risk | When it bites | Current handling | Improvement [Proposed] |
|---|---|---|---|
| Wordshake changes its markup | Any site redesign | `readState()` → `null` → "board can't be read" notice with Reload | Selector health check in CI against a live page (would need network); multiple fallback selectors |
| Hidden answer list removed | Site change | Adapter returns `[]` → empty solutions, **no notice** | Return `null` when the element is absent so the ENABLE fallback runs; show a notice when solutions are empty |
| Solve blocks the panel's main thread | ENABLE path (~36–45 ms) | Accepted (only when the board changes) | Move to a Web Worker, cache the trie |
| Burst of DOM mutations | Animations on each word | 150 ms debounce + JSON dedupe | n/a |
| Service worker suspended | Always (MV3) | Worker holds no state | n/a |
| Panel open on a non-game tab | Common | "elsewhere" notice | n/a |
| WASM fails to load | CSP/packaging error | "broken" notice | n/a |
| Larger boards (5×5) | Not used by Wordshake | `Board` supports 3×3–5×5; visited mask fits 25 bits in `uint32_t` | 6×6+ needs a `uint64_t` mask (`kMaxSize` comment hints at this) |
| Pathological boards (all "e"s, "s"s) | Unlikely | Trie pruning; first-path dedupe | Memoization isn't applicable (path-dependent visited set) |

### Scaling (honest framing)

"100× more users" doesn't apply: each user runs their own copy locally, with no shared backend.
The scaling axes are **dictionary size**, **board size**, and **number of sites (adapters)**.
Dictionary size scales build cost linearly (after sort); board size grows the search
exponentially in the worst case but is pruned by the dictionary.

---

## F. Security and correctness

### What it does well [Verified]

- **Least privilege:** only the `sidePanel` permission; content scripts limited to two URL patterns on `wordshake.com`; no `host_permissions`, no storage, no remote code.
- **MV3 CSP compliance:** WASM built with `-sDYNAMIC_EXECUTION=0` (no `eval`/`new Function` in the Emscripten glue); CSP adds only `'wasm-unsafe-eval'` (needed to compile WASM), not `'unsafe-eval'`.
- **No HTML injection:** page-derived strings (tiles, words) are rendered with `textContent` everywhere (`drawBoard`, `drawFound`), never `innerHTML`. A malicious page can't inject markup into the extension page.
- **Input validation at the WASM boundary:** `Board::from_tiles` rejects non-a-z and wrong tile counts; tries drop non-a-z words. The solver can't index out of bounds from page input.
- **Read-only:** never writes to the game page.
- **Message sources:** without `externally_connectable`, only the extension's own contexts can reach `chrome.runtime.onMessage`, so web pages can't send `state` messages directly.

### Weaknesses to know

1. **A page fully controls what the content script reads.** A page matching the URL patterns could feed huge arrays (e.g. millions of "answers"). Impact is limited to slowing your own panel. No validation of sizes. [Proposed: cap tiles/answers lengths.]
2. **`sender.tab.active` is per-window.** The panel accepts pushes from *any* window's active tab. With two windows both on Wordshake, a background window's tab can overwrite the panel's state. [Verified in code at `sidepanel.ts:339`; not reproduced.] Fix: compare `sender.tab.id === tabId`.
3. **No request sequencing.** A slow `getState` response from a previously active tab could land after a newer state. Fix: tag requests with the tab id/sequence and drop stale ones.
4. **`?tab=` test hook ships in production.** It only changes which tab the panel follows and is only reachable by opening the extension's own page; low risk, but it's test code in prod.
5. **Correctness gaps:** the binding returns `null` for an invalid board and the panel turns that into `[]` silently; any game answer that isn't traceable is silently dropped from the solution count (the cross-check tests prove this doesn't happen on saved boards, but there's no runtime warning).
6. **Reading a hidden answer list** is a product/ethics question more than a security one: the extension uses data the site ships to the client. Mitigated by the "one path at a time, never the list" design.

---

## G. Testing, deployment and observability

### Test pyramid [Verified]

| Layer | Count | What it covers | Files |
|---|---|---|---|
| C++ unit (GoogleTest) | 43 | Board parsing, sizes, `Qu`, neighbour counts and no row wrap; Trie insert/prefix/case/dedupe; PackedTrie and Dawg equivalence with Trie on all of ENABLE (+ longer/shorter variants); solver traceability, min length, dedupe, `Qu` counting; **cross-check against 20 Boggle boards + 1 daily puzzle (1,696 answers)** with `expect_valid_path` (spells the word, no reused tile, adjacent steps) | `tests/*.cpp` |
| WASM smoke | 1 script | Real built module from Node: solve returns correct words and paths; invalid board → `null` | `wasm/smoke_test.mjs` |
| TS unit (Vitest) | 13 | Ordering, frequency parsing, sticky hint, skip wrap-around, length filter incl. "7+" | `extension/src/hint.test.ts` |
| E2E (Playwright) | 7 | Loads built `dist/` into Chromium; fake Wordshake pages via `page.route`; board + arrow count; next hint after a find; length filter; three failure states; daily puzzle; archive exclusion | `extension/e2e/` |

**Clever bits worth mentioning:**
- Playwright can't open Chrome's real side panel, so the panel accepts `?tab=<id>` and follows that tab; tests open `sidepanel.html?tab=…` in a normal tab. The tab id comes from evaluating `chrome.tabs.query` inside the extension's service worker.
- E2E pages are generated from the same fixture files as the C++ tests (`savedBoards()`), so all layers share one ground truth.
- The arrow-count assertion handles `Qu` (`word.replace("qu","q").length - 1`).

### CI/CD [Verified]

`.github/workflows/ci.yml`, on push to `main` and PRs:
1. **C++ core:** CMake Release build → `ctest`.
2. **WASM + extension:** setup-emsdk → WASM build → smoke test → `npm ci` → `tsc --noEmit` → Vitest → esbuild bundle → Playwright Chromium → e2e (1 retry in CI) → upload `test-results` on failure.

Last 5 runs green, ~50–66 s each. Compiler warnings: `-Wall -Wextra -Wpedantic -Wshadow -Wconversion` on every owned target (not `-Werror`).

Deployment: `release.sh` (see §C, workflow 5). Four releases: v0.1.0 → v0.2.2.

### Observability

Minimal by design: `console.error` on load failures, user-facing notices for the three failure
classes. No telemetry or error reporting (reasonable for a privacy-sensitive extension with no
backend). Diagnosis is via DevTools on the side panel and the content script.

### Gaps

- No sanitizers (ASan/UBSan) or fuzzing of `Board::parse` / trie builders. [Proposed: a CI job with `-fsanitize=address,undefined`.]
- No coverage reporting.
- No benchmark regression tracking in CI (benchmarks run manually).
- No test for the ENABLE fallback path in the panel (and as noted, it's unreachable from the Wordshake adapter).
- No test that the live Wordshake selectors still work (e2e uses a synthetic page).
- e2e doesn't run in `release.sh`.

---

## H. Technical decisions and tradeoffs

| Decision | Why it was made | Alternatives | Tradeoffs | Evidence |
|---|---|---|---|---|
| C++ solver compiled to WASM | Learning goal (algorithms/performance) and support for sites without answer lists | TypeScript solver | Heavy toolchain, CSP exception, marshalling cost; real perf need only exists on the fallback path | ARCHITECTURE.md "Keep the C++ solver"; `wasm/` |
| `PackedTrie` in production | 13.5× less memory, same solve speed | Baseline `Trie`, `Dawg`, `std::unordered_set` of prefixes | Read-only; needs a sorted input pass | Bench table; `packed_trie.cpp` |
| Keep `Dawg` out of production | 2.6–2.8× slower build, 10–15% slower solve; trie rebuilt per call; 3 MB already small | Use the DAWG for smaller memory | Smaller memory unused | ARCHITECTURE.md § Performance; `dawg.cpp` |
| Template `Search<TrieT>` + `kUniqueWordNodes` | Same search code for fair benchmarks; zero-cost abstraction | Virtual interface; duplicated solvers | Three explicit overloads in the header | `solver.cpp:12–43` |
| Bitmask visited set (`uint32_t`, by value) | ≤ 25 tiles; O(1) test/set; free backtracking | `vector<bool>` / `bool[25]` with explicit undo | Caps board at 32 tiles | `solver.cpp:45–60` |
| Precomputed neighbour lists | No bounds checks in the hot loop | Compute neighbours on the fly | ~200 bytes per board | `board.cpp:25–38` |
| Multi-letter tiles via `walk()` | `Qu` is one tile, two letters; `min_length` counts letters | Special-case `q` | Generic, supports any multi-letter tile | `trie.hpp:34`, `Solver.QuTileCountsAsTwoLetters` |
| Site answer list as dictionary | Hints are exactly the words the game accepts | ENABLE always | Depends on a hidden DOM element | `sidepanel.ts:92` |
| ENABLE as fallback dictionary | Best recall/precision balance (97.3% recall, 26.6 extra/board) | dwyl (370k), SCOWL 70/95, intersections | 2.7% misses; US spellings | `tools/dict_eval.cpp`; ARCHITECTURE.md table |
| Lazy load of ENABLE | 1.7 MB, unused on Wordshake | Eager load | First fallback hint waits for fetch | `ensureDictionary` |
| Push via MutationObserver + pull on open/tab change | Event-driven, no timers; covers state before panel opened | Polling; long-lived port | 150 ms debounce latency; no ordering guarantees | `wordshake.ts:37–48`; `sidepanel.ts:308–348` |
| Re-solve keyed on `[tiles, answers]` | Finding words doesn't change solutions | Re-solve every update | JSON stringify of ~100 words per update (cheap) | `sidepanel.ts:98–105` |
| Sticky hint until found/skipped | Hint mustn't jump while the user hunts for it | Always show top-ranked | Extra state (`current`, `skipped`) | `hint.ts:44–60`, tests |
| Frequency ranking (subtitles, CC BY-SA) | Common words are better hints | Length-only ordering; Zipf from other corpora | Attribution obligations; US/UK spelling mismatch possible | `hint.ts`, `data/NOTICE.md` |
| Side panel instead of popup/overlay | Stays open while playing; doesn't touch the page | Popup (closes on blur); injected overlay (writes to the page) | Needs Chrome's side panel API (`setPanelBehavior` is Chrome 116+) | `manifest.json` |
| Plain JS objects across embind | No embind wrapper types or manual `.delete()` in TS | Expose C++ classes | Copy overhead | `bindings.cpp:16–38` |
| Content scripts as IIFE, panel imports WASM glue at runtime | Content scripts can't be ES modules; Emscripten must find `.wasm` next to its `.mjs` | Bundle the glue | Two loading styles | `build.mjs:23–26`, `sidepanel.ts:61–65` |
| No persistence | Nothing worth keeping between sessions | `chrome.storage` for skipped words / filter | Panel state resets on close | absence of storage APIs |

---

## I. Difficult engineering problems (STAR-ready)

> These describe problems visible in the code and history. Don't claim incidents or debugging
> sessions that didn't happen; fill in your own memories where marked.

### 1. Cutting trie memory without slowing the search

- **Situation:** The first trie used 26 child slots per node: 388k nodes × 108 B ≈ 42 MB for ENABLE, too much for an extension that rebuilds the trie per board.
- **Task:** Shrink it without touching the solver or slowing lookups.
- **Action:** Recorded a baseline with Google Benchmark first (`05ef246`). Designed an 8-byte node: a 26-bit "which children exist" mask, a word flag in bit 31, and the index of the first child. Children are stored contiguously in letter order, so child *k* is `first_child + popcount(mask & below(k))`. Built it in one recursive pass over the *sorted* word list, reserving each sibling block before recursing, so the large trie never exists. Kept the same API, so the templated solver ran unchanged. Verified equivalence against the baseline over all 173k ENABLE words (`PackedTrie.MatchesTrieOnEnable`).
- **Result:** 42 MB → 3.1 MB (13.5×), solve time unchanged (45 µs/board in the recorded run).
- **Edge cases:** root id 0 doubling as "none"; duplicates and non-letters dropped in `normalize`; empty word list.
- **Lesson:** Lookup cost was dominated by memory layout, not instruction count; a popcount is essentially free compared with a cache miss. *(Add your own: what surprised you?)*

### 2. Building a DAWG, and deciding not to ship it

- **S/T:** Could suffix sharing (`-ing`, `-ed`, `-s`) shrink the trie further?
- **A:** Bottom-up build returning node records; since children are merged first, equal records ⇒ equal subtrees; sibling blocks are interned by raw bytes in a hash map. This breaks an invariant the solver relied on: each word ends at a unique node, which allowed dedupe by node id. Added a compile-time trait, `kUniqueWordNodes`, and an `if constexpr` branch that dedupes by string for the DAWG. Wrote a regression test for exactly this (`Dawg.SolverKeepsWordsThatShareAnEndNode`).
- **R:** 113k nodes / 0.9 MB (3.4× smaller), but 2.6–2.8× slower build and 10–15% slower solve. Since the extension rebuilds per board and 3 MB is already small, kept the packed trie and documented when the DAWG would win (build once, keep).
- **Lesson:** An optimization is only one if it helps the workload you actually have.

### 3. Fitting a C++/WASM module inside Manifest V3

- **Problem:** MV3 extension pages forbid `eval`/`new Function`; Emscripten glue can use dynamic code; content scripts can't be ES modules; Emscripten locates `.wasm` relative to its JS file, which breaks if the glue is bundled.
- **Approach:** `-sDYNAMIC_EXECUTION=0`; CSP `script-src 'self' 'wasm-unsafe-eval'`; `-sMODULARIZE -sEXPORT_ES6`; the panel does `import(chrome.runtime.getURL("bogzilla.mjs"))` at runtime instead of bundling; esbuild emits IIFE for content scripts. Kept the binding to one function with plain JS types.
- **Result:** A 40 KB module that loads in ~2 ms (Node measurement); verified by a Node smoke test in CI and by the e2e tests in real Chromium.
- *(Add your own: was there a specific error you hit? Only mention it if you remember it.)*

### 4. Testing a side panel that automation can't open

- **Problem:** Playwright can't open Chrome's side panel, and the real Wordshake site is a network dependency.
- **Approach:** A `?tab=<id>` query param makes the panel follow a specific tab; the test fixture finds the tab id through the extension's service worker; `page.route("https://wordshake.com/**")` serves a minimal synthetic page built from the same saved boards the C++ tests use.
- **Result:** 7 e2e tests covering the happy path, refresh after a find, filtering, all three failure states, daily puzzles and the archive exclusion.
- **Tradeoff:** Synthetic pages can't catch real-site selector drift.

### 5. Using the game as an oracle

- **Problem:** How do you know the solver is right? Hand-written cases miss real-world quirks (`Qu`, 16-letter words like *internalizations*).
- **Approach:** Saved 20 real boards and a daily puzzle with the answers the game listed. Tests assert the solver finds **every** listed answer and each path is valid. The same fixtures drive `dict_eval` and the benchmarks.
- **Result:** 1,696 real answers cross-checked on every CI run.

---

## J. Interview questions and model answers

### Architecture and system design

**Q1. Walk me through the architecture.**
A content script on Wordshake reads the board, found words and the hidden answer list from the DOM, and pushes them to the side panel on each change. The side panel owns all state, calls a C++ solver compiled to WASM to get every word and its path, picks one hint, and draws it. A one-line service worker just makes the toolbar icon open the panel. No backend.
*Evidence:* `wordshake.ts`, `sidepanel.ts`, `bindings.cpp`, `background.ts`.
*Follow-ups:* Why is state in the panel and not the service worker? (MV3 workers get suspended; the panel lives exactly as long as it's needed.) Why a side panel and not a popup? (A popup closes when you click the game.)

**Q2. Why WebAssembly instead of a TypeScript solver?**
Honest answer: on Wordshake, a TS solver would be equally fast since the dictionary is ~79 words. The C++ was a deliberate learning goal, gives native benchmarks and GoogleTest, and matters for the fallback case with a 173k-word dictionary. Even there, the current binding spends most of its ~36 ms marshalling strings and rebuilding, so the WASM advantage is only realized with a cached trie.
*Follow-up:* "So was it worth it?" → It was worth it as engineering practice and gives a clean path to sites without answer lists; I'd make the binding stateful before claiming a performance win.
*Verify:* Run the timing script in Chrome itself if you want an in-browser number.

**Q3. Why push from the content script instead of polling?**
Polling wastes work and adds up to one interval of latency; the DOM already tells us when it changes. MutationObserver fires in bursts during animations, so a 150 ms debounce plus JSON dedupe sends one message per real change. Push misses state from before the panel opened, so the panel also pulls with `getState` on load and on tab activation/completion.
*Follow-up:* Why not a long-lived port? Would also work; one-off messages are simpler and the sender doesn't need to know if a panel exists (failure is caught).

**Q4. How would you add another site?**
Write a new content script that produces a `GameState` (with `answers: null` if the site doesn't expose answers), add its URL patterns to the manifest, and the panel works unchanged; ENABLE kicks in for `null`. Board validation already supports 3×3–5×5 and multi-letter tiles.
*Follow-up:* Different rules (e.g. min length 4)? `minLength` is already a parameter; it's hard-coded to 3 in the panel and would move into `GameState`.

**Q5. Where is the system's state, and what happens when the panel closes?**
All in module-level variables in `sidepanel.ts`. Closing the panel discards it; reopening re-pulls from the page and re-solves. Skipped words and the length filter aren't persisted. That's intentional, since the page is the source of truth.

### Technical implementation

**Q6. Explain the packed trie's child lookup.**
Each node has a 26-bit mask of which letters have children and the index of its first child. Children are stored contiguously in letter order, so the child for letter *c* is at `first_child + popcount(mask & ((1<<c) - 1))`. Popcount is one instruction. 8 bytes per node instead of 108.
*Evidence:* `packed_trie.cpp:67–73`.
*Follow-ups:* Why sort first? (So each child's words are a contiguous run, enabling a one-pass build with contiguous sibling blocks.) Can you insert later? (No, it's read-only; rebuild.)

**Q7. How does the solver avoid reusing a tile, and how does backtracking work?**
A `uint32_t` bitmask of visited tiles is passed by value into each recursive call, so the caller's copy is untouched; no undo needed. The current word string and path vector are shared and undone on the way out (`pop_back`, `resize`).
*Follow-up:* Why is 32 bits enough? Max board is 5×5 = 25 tiles.

**Q8. How do you handle `Qu`?**
Tiles are strings, not chars. The solver steps through the trie with `walk(node, "qu")`, which follows both letters. `min_length` compares `word_.size()`, so `Qu` counts as 2 letters (the classic Boggle rule). `Board::parse("quit…")` turns `q` (+ optional `u`) into one `"qu"` tile.
*Evidence:* `Solver.QuTileCountsAsTwoLetters`, `BoardParse.QBecomesQuTile`.

**Q9. Why does the DAWG need a different dedupe strategy?**
In a trie each word ends at its own node, so "have I recorded this word?" is a bit per node. A DAWG merges identical subtrees, so many words share end nodes (e.g. the node after "-ing"). A per-node flag would drop words. `kUniqueWordNodes` is a compile-time constant on each type; `if constexpr` uses a `vector<bool>` for tries and an `unordered_set<string>` for the DAWG.
*Evidence:* `solver.cpp:35–43`, `Dawg.SolverKeepsWordsThatShareAnEndNode`.

**Q10. How is the DAWG built?**
Bottom-up recursion over the sorted words returns each node's 8-byte record. Because children are merged before parents, two subtrees are identical iff their records match. Each block of sibling records is turned into a byte string key and interned in a hash map: first occurrence appends it to `nodes_`, later ones reuse the index.
*Follow-up:* Why not minimize with the classic incremental algorithm (Daciuk et al.)? That works on sorted input too and avoids holding the recursion; this version was simpler given the packed layout. *[Inferred: confirm your reasoning.]*

**Q11. How does the hint picker work?**
Filter out found words → sort by frequency rank (missing = ∞), then length, then alphabetically → apply length filter → if the current hint is still a candidate and not skipped, keep it → else first unskipped → else wrap to the first candidate.
*Evidence:* `hint.ts`, 13 Vitest cases.

**Q12. How are arrows placed when the path crosses itself?**
Each arrow goes at the segment midpoint; if that's within ~2.2 arm-lengths of an existing arrow (two crossing diagonals share a midpoint), it tries 30% and 70% along its own segment. Shading also encodes direction (dark → light).
*Evidence:* `sidepanel.ts:227–235`.

### Performance and scalability

**Q13. What's the solver's complexity?**
Worst case exponential in the number of tiles (simple paths on a king's graph), but the search only continues while the letters so far are a dictionary prefix, so actual work is bounded by board paths that are also prefixes. Per step: O(1) child lookup, ≤ 8 neighbours. Measured ~40 µs per 4×4 board with 173k words natively.
*Follow-up:* What makes it slow? Boards with very common prefix letters, and bigger dictionaries/boards.

**Q14. How would it behave with 100× more users?**
Nothing changes: it's entirely client-side; each user runs their own copy. The meaningful scale questions are a 100× larger dictionary (build cost grows roughly linearly after the sort; memory ~3 MB per 173k words with the packed trie) or larger boards (search grows quickly; the visited mask would need 64 bits past 32 tiles).

**Q15. Where does the ~36 ms go in the fallback path, and how would you fix it?**
Mostly in embind copying 173k strings, then sorting and building. The DFS is ~40 µs. Fix: build the trie once in WASM (`loadDictionary` + `solve(tiles)`), or ship a serialized trie/DAWG and load it straight into WASM memory. Then the DAWG's 0.9 MB becomes attractive.

**Q16. Why does the panel re-solve only when the key changes?**
Finding a word doesn't change which words exist, only which are found. `solvedKey = JSON.stringify([tiles, answers])`; otherwise only `pickHint` runs.

### Concurrency and reliability

**Q17. What happens if two state messages arrive close together, or a `getState` response is stale?**
JS is single-threaded, so there are no data races, but there's no ordering guarantee between a pull response and push messages; the last one processed wins. Usually they describe the same tab and state. A real gap: the panel checks `sender.tab.active`, which is per-window, so another window's active Wordshake tab could overwrite state. Fix: compare against the tracked `tabId` and tag requests with a sequence number.
*Verify:* Reproduce with two windows before claiming it in an interview.

**Q18. What happens if Wordshake changes its layout?**
If the board selector fails: "This board tastes funny" with a Reload button. If only the hidden answer list disappears: the adapter returns `[]`, the solver gets no words, and the panel shows the board with no hints and no explanation; the ENABLE fallback doesn't trigger because the panel checks for `null`. That's the most important bug I'd fix (one-line change in the adapter plus an empty-solutions notice).

**Q19. What happens if WASM fails to load, or the service worker is killed?**
WASM failure: caught → "broken" notice. The service worker holds no state; it only sets panel behaviour, so suspension doesn't matter.

### Security and testing

**Q20. What are the security considerations of a content script reading a page?**
The page controls the DOM, so treat it as untrusted: the panel renders page strings with `textContent` only; the C++ side validates tiles (a-z, valid sizes) and drops non-a-z words. Permissions are minimal (`sidePanel` + two URL patterns). No remote code; CSP allows only `wasm-unsafe-eval`. Remaining gap: no size caps on arrays from the page.

**Q21. How do you know the solver is correct?**
Unit tests for each rule (adjacency, no reuse, min length, `Qu`, dedupe), an equivalence test of all three trie types over all of ENABLE, and cross-checks against 21 real boards: every one of 1,696 game-listed answers must be found with a valid path (spells the word, no reused tile, every step adjacent).

**Q22. How do you test the extension end to end if you can't open the side panel?**
`?tab=<id>` test hook; Playwright loads the built extension, gets the tab id from the service worker, serves a synthetic Wordshake page with `page.route`, and opens the panel page in a normal tab.
*Follow-up:* Weakness? Synthetic markup can't catch real-site drift.

### Tradeoffs and improvements

**Q23. What would you redesign starting over?**
(1) A stateful WASM API with a cached, possibly prebuilt, trie. (2) An explicit adapter contract that distinguishes "no answers on this site" from "answers expected but missing". (3) Move solving to a Web Worker if the fallback dictionary is ever used heavily. (4) Possibly write the solver in TS first and port it to WASM only when a benchmark justified it. *(Pick the one you believe.)*

**Q24. What was the hardest problem?**
Recommended answer: the trie memory work and the DAWG decision (§I.1–2), because you can show the baseline, the technique, the measurement, and a decision *against* an optimization.

**Q25. What guarantees does the system actually provide?**
Every word returned is traceable with the returned path (tested). On Wordshake, every hint is a word the game accepts (it comes from the game's own list). Hints are stable until found or skipped. It never writes to the page. **No** guarantees about latency in Chrome (not measured there), multi-window correctness, or behaviour if Wordshake changes its markup.

---

## K. Limitations and future improvements

### Actual bugs / latent defects

| # | Issue | Evidence | Impact | Effort | Urgency |
|---|---|---|---|---|---|
| 1 | Missing hidden answer list yields `[]`, so ENABLE fallback never runs and the panel shows no hints and no message | `wordshake.ts:20` (`texts()` returns `[]`), `sidepanel.ts:92` (`??` checks only null) | High if Wordshake changes; silent failure | Low (return `null` when `.all-the-words` is absent; add an empty-state notice) | High |
| 2 | `sender.tab.active` is per-window; another window's active Wordshake tab can overwrite panel state | `sidepanel.ts:339` | Low (multi-window edge case) | Low (compare with `tabId`) | Medium |
| 3 | No sequencing between `getState` responses and pushes | `sidepanel.ts:308–324` | Low | Low | Low |
| 4 | Invalid board from WASM (`null`) becomes `[]` and is cached under `solvedKey`, so it isn't retried until the key changes | `sidepanel.ts:100–102` | Low (Wordshake always has 16 tiles) | Low | Low |

### Performance / scaling improvements [Proposed]

| Improvement | Impact | Effort |
|---|---|---|
| Stateful binding: build the dictionary trie once, `solve(tiles)` per board | ~36 ms → sub-ms for the fallback path | Medium |
| Ship a prebuilt serialized PackedTrie/DAWG | Removes sort/build at runtime; DAWG becomes worthwhile | Medium |
| Run the solver in a Web Worker | Keeps panel responsive for large dictionaries | Low–Medium |
| Size caps on page-supplied arrays | Defensive | Low |
| `uint64_t` visited mask for boards > 32 tiles | Enables 6×6 | Low |

### Engineering hygiene [Proposed]

- ASan/UBSan CI job and a small fuzzer for `Board::parse` and `PackedTrie::from_words`.
- Benchmark tracking in CI (e.g. store JSON output and compare).
- Run e2e in `release.sh`, or release from CI.
- Test for the dictionary fallback path in the panel.
- Move `minLength` into `GameState` for sites with different rules.
- Chrome Web Store listing (would also give real install metrics).

---

## L. Knowledge gaps and verification checklist

Before the interview:

- [ ] **Re-run benchmarks** on your machine and memorize the ratios (13.5×, 3.4×, ~2.7×, ~10–15%) rather than absolute times. Absolute numbers moved 15–25% between runs.
- [ ] **Measure in Chrome**, not just Node, if you quote any WASM latency: wrap `wasm.solve` in `performance.now()` in the panel. The "~45 ms" in ARCHITECTURE.md and the 36 ms Node measurement are both for the *fallback* path only.
- [ ] **Be ready to say** that on Wordshake the solver runs against the site's own ~79-word list, not ENABLE.
- [ ] **Confirm bug 1** (missing answer list → no fallback) by removing `.all-the-words` in a test page; decide whether to fix it before interviewing, since it's a great "what would you change" answer either way.
- [ ] **Reproduce bug 2** (two windows) before mentioning it as a confirmed bug; otherwise call it "a gap I spotted in review".
- [ ] **Know the baseline-memory caveat:** 42 MB is `nodes × sizeof(Node)` (108 B), computed in the benchmark, not measured process memory.
- [ ] **Know why WASM**: the honest answer is the learning goal + fallback dictionary, not Wordshake performance.
- [ ] **Ownership:** confirm which parts you wrote and which were AI-assisted; be able to whiteboard `PackedTrie::build`, `Dawg::build`/`intern_block`, `Search::visit`, and `pickHint` from memory.
- [ ] **Unknowns to avoid claiming:** number of users/installs (none tracked), Chrome Web Store presence (not listed), production uptime (n/a), in-browser latency (not measured).
- [ ] **DAWG algorithm choice:** be ready to explain why you didn't use the incremental minimization algorithm (Daciuk et al.); your reasoning isn't recorded in the repo.
- [ ] **Frequency list:** know it's from OpenSubtitles 2018 (CC BY-SA 4.0), top 50k filtered to 46,277 a-z words of 3+ letters, and that Wordshake uses British spellings while subtitles skew American (some valid words will be "unranked").
- [ ] **Know the e2e limitation:** e2e uses synthetic Wordshake markup, so live selector drift isn't covered. Selectors were last verified 2026-11-27 / 11-28 (ARCHITECTURE.md).
- [ ] **Know the commands:** `./setup.sh --test`, `ctest --test-dir build`, `./build/bench/bogzilla_bench`, `./build/tools/dict_eval tests/fixtures/wordshake_boards.txt extension/data/enable1.txt`, `cd extension && npm test && npm run e2e`.
