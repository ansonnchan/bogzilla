# bogzilla

[![CI](https://github.com/ansonnchan/bogzilla/actions/workflows/ci.yml/badge.svg)](https://github.com/ansonnchan/bogzilla/actions/workflows/ci.yml)

A monster at finding words.

![bogzilla in Chrome: the side panel hinting words on Wordshake](docs/demo-browser.gif)

An unofficial hint helper for [Wordshake](https://wordshake.com) (Boggle mode and the daily
puzzles), as a Chrome extension. It reads the board and the words you've found, then shows the
path of **one** word you're missing in a side panel. Find it and the next hint appears. Filter
by word length; common words come first. It never plays for you.

Not affiliated with Hasbro or Wordshake. Boggle is a trademark of Hasbro.

## How it works

A C++ solver loads the game's word list into a trie, then runs a depth-first search from every
tile, backtracking and pruning as soon as no word starts with the letters so far. It's compiled
to WebAssembly, so everything runs locally in the extension. Details and benchmarks are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Install

Download the latest `bogzilla-*.zip` from
[Releases](https://github.com/ansonnchan/bogzilla/releases/latest) and unzip it. In Chrome, open
`chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped
folder. Then open a Wordshake game and click the bogzilla icon.

## Build from source

On a Mac with [Homebrew](https://brew.sh):

```bash
git clone https://github.com/ansonnchan/bogzilla.git && cd bogzilla && ./setup.sh
```

`setup.sh` installs CMake, Emscripten and Node if needed, builds everything, and prints where to
load the extension from (`extension/dist`). `./setup.sh --test` also runs the tests;
`./release.sh` publishes a new release zip.

## License

Code: [MIT](LICENSE). The word lists keep their own licences; see
[NOTICE](extension/data/NOTICE.md).
