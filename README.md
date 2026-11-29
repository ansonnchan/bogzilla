# bogzilla

[![CI](https://github.com/ansonnchan/bogzilla/actions/workflows/ci.yml/badge.svg)](https://github.com/ansonnchan/bogzilla/actions/workflows/ci.yml)

A monster at finding words.

![bogzilla in Chrome: the side panel hinting words on Wordshake](docs/demo-browser.gif)

An unofficial Chrome extension that helps you play [Wordshake](https://wordshake.com) (Boggle mode and the daily puzzles).

**Not affiliated with Hasbro or Wordshake. Boggle is a trademark of Hasbro.**

## Features

- Reads the board and the words you've already found
- Shows the path of a word you're missing in a side panel
- Shows the next hint as soon as you find one
- Filters by word length
- Lists common words first

## How it works

The solver is written in C++ and compiled to WebAssembly, so everything runs locally in the extension. Nothing is sent to a server.

1. Load the game's word list into a trie.
2. Run a depth-first search from every tile.
3. Backtrack as soon as no word starts with the letters so far.
4. Return every complete word found.

Details and benchmarks are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Install

1. Download the latest `bogzilla-*.zip` from [Releases](https://github.com/ansonnchan/bogzilla/releases/latest).
2. Unzip it.
3. In Chrome, open `chrome://extensions`.
4. Turn on **Developer mode**.
5. Click **Load unpacked** and pick the unzipped folder.
6. Open a Wordshake game and click the bogzilla icon.

## Build from source

Requires a Mac with [Homebrew](https://brew.sh).

1. Clone the repo and run the setup script:

   ```bash
   git clone https://github.com/ansonnchan/bogzilla.git && cd bogzilla && ./setup.sh
   ```

2. Load the extension from `extension/dist` (same steps as Install, from step 3).

What the scripts do:

- `./setup.sh` installs CMake, Emscripten and Node if needed, then builds everything
- `./setup.sh --test` does the same and also runs the tests
- `./release.sh` publishes a new release zip

## License

- Code: [MIT](LICENSE)
- Word lists: keep their own licences, see [NOTICE](extension/data/NOTICE.md)
