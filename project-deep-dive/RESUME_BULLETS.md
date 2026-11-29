# bogzilla — Résumé Bullet Bank

Project: **bogzilla**, a Manifest V3 Chrome extension that gives one-word-at-a-time hints for
Wordshake (a Boggle-style game), powered by a C++20 solver compiled to WebAssembly.

Suggested résumé header line:

> **bogzilla** — C++20, WebAssembly (Emscripten), TypeScript, Chrome Extensions (MV3), GoogleTest, Playwright, GitHub Actions

---

## Metric ledger

Every number used below, and how far you can trust it.

| Metric | Value | Status | Source / how to reproduce |
|---|---|---|---|
| Trie memory, baseline → packed | ~42 MB → 3.1 MB (13.5×) | **Verified** (benchmark counter) | `build/bench/bogzilla_bench`, `BM_TrieBuild` vs `BM_PackedTrieBuild` `MB` counter. Baseline MB is computed as `nodes × 108 B`, an approximation the bench code labels as such (`bench/solver_bench.cpp:268`). |
| Trie nodes (ENABLE) | 387,889 | **Verified** | same benchmark |
| DAWG nodes / memory | 113,374 nodes, 0.9 MB (3.4× smaller than packed trie) | **Verified** | `BM_DawgBuild` |
| DAWG build cost | 2.6–2.8× slower than packed trie | **Verified** (two runs) | ARCHITECTURE.md: 40.5 vs 14.5 ms; re-run 2026-11-29: 30.1 vs 11.4 ms |
| DAWG solve cost | 10–15% slower | **Verified** (two runs) | ARCHITECTURE.md: 52 vs 45 µs; re-run: 41.3 vs 37.6 µs |
| Solve time per 4×4 board, ENABLE, native | ~37–45 µs | **Verified**, varies by run | `BM_SolveBoardsPacked`, Release, Apple Silicon |
| WASM end-to-end call with ENABLE (marshal 173k strings + sort + build + solve) | ~36 ms (Node 22); docs say ~45 ms | **Verified in Node**, not measured in Chrome | `node wasm_time.mjs` (script described in the deep dive, §E) |
| WASM call with Wordshake's own answer list (avg 79 words) | ~0.055 ms | **Verified in Node** | same script |
| WASM binary size | 39.9 KB (`bogzilla.wasm`) | **Verified** | `ls -la build-wasm/wasm/bogzilla.wasm` |
| Dictionary eval | ENABLE: 97.3% recall, 26.6 extra words/board; dwyl 370k: 97.2%, 123.0 extra | **Verified** (ENABLE re-run); other rows from ARCHITECTURE.md | `build/tools/dict_eval tests/fixtures/wordshake_boards.txt <lists…>` |
| Ground-truth answers checked | 1,579 answers on 20 Boggle boards + 117 on 1 daily puzzle = 1,696 | **Derived** (counted from fixture files) | `tests/fixtures/*.txt` |
| Test counts | 43 GoogleTest, 13 Vitest, 7 Playwright e2e, 1 WASM smoke test | **Verified** (ran C++ and Vitest locally; e2e verified via CI) | `ctest`, `npx vitest run`, `gh run list` |
| CI | 2 jobs (C++ core; WASM + extension + e2e), green on last 5 pushes | **Verified** | `.github/workflows/ci.yml`, `gh run list` |
| Releases | 4 GitHub releases (v0.1.0 → v0.2.2) | **Verified** | `gh release list` |
| Users / installs | **Unknown** | No evidence | Not on the Chrome Web Store; sideloaded zip only. **Do not claim users.** |

---

## Ranked bullets

### 1. ⭐ End-to-end system: C++ solver → WASM → Chrome extension

**Résumé bullet:**
> Built a Manifest V3 Chrome extension that hints one missing word at a time in a live Boggle-style game, powered by a C++20 trie-pruned DFS solver compiled to a 40 KB WebAssembly module (~40 µs per 4×4 board against a 173k-word dictionary, native benchmark)

- **Strength:** End-to-end ownership across systems languages, a compilation target and a browser platform; algorithms plus shipping.
- **Evidence:** `core/src/solver.cpp` (DFS, bitmask visited set), `core/src/board.cpp` (precomputed adjacency), `wasm/bindings.cpp`, `wasm/CMakeLists.txt` (`-sDYNAMIC_EXECUTION=0`), `extension/manifest.json`, `extension/src/sidepanel/sidepanel.ts`.
- **Metrics:** 40 KB WASM (verified); ~37–45 µs native solve with ENABLE (verified benchmark).
- **Ranking rationale:** The one bullet that explains what the project *is* and shows breadth (C++, WASM, TS, browser platform constraints). Leads well into interview discussion.
- **Caveat:** "~40 µs" is the **native** benchmark (the bullet says so). In the extension on Wordshake, the solver runs against the site's own ~79-word answer list (≈0.05 ms per call in WASM), and the ENABLE path costs ~36 ms per call because of JS→WASM string marshalling and the trie rebuild. Be ready to explain this the moment the number comes up.
- **Shorter alternative wording:** "…compiled to a 40 KB WebAssembly module with Emscripten and Embind." (drops the number entirely)

### 2. ⭐ Memory optimization: packed trie

**Résumé bullet:**
> Reduced dictionary trie memory 13.5× (42 MB → 3.1 MB) at unchanged solve speed by replacing 26-slot nodes with an 8-byte packed layout (26-bit child mask + first-child index, popcount child lookup) built in one pass from sorted input

- **Strength:** Low-level performance engineering: data layout, cache footprint, bit manipulation, measurement before and after.
- **Evidence:** `core/include/bogzilla/packed_trie.hpp`, `core/src/packed_trie.cpp` (`build`, `child`), `bench/solver_bench.cpp`, commits `3b1aea8 add trie and solver benchmarks` → `05ef246 record baseline benchmarks` → `5116e4e implement packed trie` → `e26b0fc record packed trie benchmarks`.
- **Metrics:** 42 MB → 3.1 MB, 388k nodes, solve 45 µs → 45 µs (verified, Google Benchmark).
- **Ranking rationale:** Concrete before/after number, a real technique (succinct/rank-select-style child indexing), and the git history shows a disciplined baseline-first process. Strong for backend/infra roles.

### 3. ⭐ Correctness and test infrastructure

**Résumé bullet:**
> Verified solver correctness against 1,696 answers from 21 real game boards (100% traced with valid paths) backed by 64 automated tests (GoogleTest, Vitest, and Playwright e2e tests that load the built extension in Chromium) run on every push by a 2-job GitHub Actions pipeline

- **Strength:** Testing discipline at three layers (unit, WASM boundary, browser e2e) and CI/CD.
- **Evidence:** `tests/solver_test.cpp` (`FindsAllAnswersOnSavedWordshakeBoards`, `FindsAllAnswersOnSavedDailyPuzzles`, `expect_valid_path`), `tests/fixtures/`, `wasm/smoke_test.mjs`, `extension/e2e/`, `.github/workflows/ci.yml`, `release.sh` (runs `setup.sh --test` before publishing).
- **Metrics:** 43 + 13 + 7 = 63 test cases + 1 WASM smoke script = 64 (verified counts); 1,696 fixture answers (derived).
- **Ranking rationale:** Hiring managers for interns look hard for testing maturity. The "real game boards as ground truth" angle is distinctive, not boilerplate.
- **Caveat:** "64 automated tests" counts the smoke script as one test. If you prefer, say "60+ automated tests".

### 4. Data-driven design decision: DAWG rejected after benchmarking

**Résumé bullet:**
> Implemented a DAWG (hash-consed shared suffixes, 388k → 113k nodes, 3.4× smaller than the packed trie) and kept the packed trie after benchmarks showed 2.6–2.8× slower builds and 10–15% slower solves for a trie rebuilt on every board

- **Strength:** Engineering judgment: build, measure, and decline an optimization when the workload doesn't reward it.
- **Evidence:** `core/src/dawg.cpp` (`build`, `intern_block`), `core/src/solver.cpp` (`kUniqueWordNodes` / `first_time`), `tests/dawg_test.cpp` (`MatchesTrieOnEnable`), ARCHITECTURE.md § Performance.
- **Metrics:** all verified (see ledger).
- **Ranking rationale:** Great interview story, but a résumé reader skimming 6 seconds may read "built X, then didn't use it" as wasted work. Best as an alternate for performance-focused or infra roles, where tradeoffs are the point.

### 5. Event-driven browser architecture

**Résumé bullet:**
> Designed an event-driven extension architecture in TypeScript: a content script watches the game DOM with a debounced MutationObserver and pushes state to a side panel that re-solves only when the board changes, ranks hints with a 46k-word frequency list, and draws the hint path as a directional SVG overlay

- **Strength:** Frontend/full-stack systems design: component boundaries, message passing, push vs. pull, avoiding redundant work.
- **Evidence:** `extension/src/content/wordshake.ts` (observer, 150 ms debounce, `lastSent` dedupe, `getState` handler), `extension/src/sidepanel/sidepanel.ts` (`update`, `solvedKey`, `requestState`, `drawPath`), `extension/src/hint.ts`.
- **Metrics:** No load metrics apply. 46,277-word frequency list (verified line count).
- **Ranking rationale:** Best bullet for full-stack/frontend postings; weaker for backend because no server is involved.

### 6. Dictionary evaluation tooling

**Résumé bullet:**
> Wrote a C++ evaluation harness that scored 4 candidate word lists (112k–425k words) against 1,579 real game answers, choosing ENABLE for 97.3% recall with 4.6× fewer invalid hints than a 370k-word list of equal recall

- **Strength:** Offline evaluation, precision/recall thinking, choosing data with evidence.
- **Evidence:** `tools/dict_eval.cpp`, ARCHITECTURE.md § Decisions table, commits `9d0c474`, `93db39d`, `16274e0`.
- **Metrics:** 97.3% recall and 26.6 extra/board verified by re-running; 4.6× = 123.0 / 26.6 (derived from ARCHITECTURE.md).
- **Ranking rationale:** Shows data and evaluation skill (nice for ML-adjacent teams), but the fallback dictionary isn't reachable on Wordshake today (see weaknesses), so this has the weakest product impact.

---

## Recommended top 3

Use **#1, #2, #3** together:

1. Built a Manifest V3 Chrome extension that hints one missing word at a time in a live Boggle-style game, powered by a C++20 trie-pruned DFS solver compiled to a 40 KB WebAssembly module (~40 µs per 4×4 board against a 173k-word dictionary, native benchmark)
2. Reduced dictionary trie memory 13.5× (42 MB → 3.1 MB) at unchanged solve speed by replacing 26-slot nodes with an 8-byte packed layout (26-bit child mask + first-child index, popcount child lookup) built in one pass from sorted input
3. Verified solver correctness against 1,696 answers from 21 real game boards (100% traced with valid paths) backed by 64 automated tests (GoogleTest, Vitest, and Playwright e2e tests that load the built extension in Chromium) run on every push by a 2-job GitHub Actions pipeline

**Why these three together:** #1 = scope and ownership (what you built, across which layers). #2 = depth (a measured low-level optimization). #3 = rigor (correctness and delivery). No two repeat the same accomplishment, and every number is backed by the repo.

**Two-bullet version** (if space is tight): merge #1 and #3's test count, keep #2.

## Alternative combinations

| Target role | Bullets | Why |
|---|---|---|
| **Backend / systems / performance** | #2, #4, #1 | Data layout, benchmarking and tradeoffs lead; #1 gives the context. |
| **Infrastructure / developer productivity** | #3, #2, #1 (mention `release.sh` + one-command `setup.sh` in an interview, not the résumé) | Testing pyramid, CI, release automation. |
| **Full-stack / frontend** | #1, #5, #3 | Browser architecture and the e2e testing story. |
| **ML-adjacent / data** | #1, #6, #2 | Evaluation harness, precision/recall framing. |

## Potential weaknesses (read before using any bullet)

1. **No users or production metrics.** The extension is sideloaded from a GitHub release zip, not on the Chrome Web Store. Never say "used by N people" or "in production".
2. **"173k-word dictionary in ~40 µs" is a native benchmark.** On Wordshake the extension solves against the page's own answer list (~40–135 words), not ENABLE. Be ready to say so straight away.
3. **The ENABLE fallback is effectively unreachable today.** The only adapter (`wordshake.ts`) always returns an array for `answers` (empty `[]` if the hidden list disappears), and the panel only loads ENABLE when `answers === null`. Bullet #6 is about the *evaluation*, which is real, but don't imply the fallback runs in practice.
4. **Not distributed, not backend.** No server, database or network calls. Don't let a bullet suggest otherwise. For backend roles, sell the algorithms and data-structure work instead.
5. **"13.5×" relies on an approximate baseline.** The baseline trie's MB is computed as `nodes × 108 bytes` (node struct size), not measured RSS. It's a fair node-array comparison; say "node storage" if pressed.
6. **Benchmark variance.** Build and solve times moved ~15–25% between the recorded run and a re-run on 2026-11-29 (same machine class). Ratios held; absolute numbers didn't. Quote ranges or ratios.
7. **Small codebase, short timeline.** ~750 lines of C++ core and ~500 lines of extension TypeScript (excluding tests), built 2026-11-26 → 11-29 (78 commits). That's fine for a personal project; just don't inflate it as a "platform".
8. **Ownership.** All commits are authored by you. If any parts were AI-assisted, make sure you can explain every line you list (see the deep dive's verification checklist).
