#### *Built <ins>WITH</ins> AI* 

(I don't use it all the time, but I <ins>did</ins> with this project)

-----
# Beguilex — Beguile Language Extension for VS Code

![Beguile](images/beguileLogo.png)

First some context:

***Beguile*** is a clean, type-aware language inspired by C++, C#, and TypeScript.  You can use it to create Z-Machine and Glulx story files.

***Beguiler*** is the *Beguile compiler* which you can find in the [Beguiler repo](https://github.com/onyxring/beguiler).  It transpiles *Beguile* source into I6 and instruments the [Inform 6](https://github.com/DavidKinder/Inform6) compiler. Install it for this extension to make use of.

***Beguilex*** is the *Beguile extension* for VS Code.  It provides syntax highlighting, diagnostics, hover, completion, embedded interpreters, run-time debugging support, and instruments the [Inform 6](https://github.com/DavidKinder/Inform6) compiler.  Without Beguiler, this extension has limited use.

## Status: Preview

This is an experimental preview. The language and compiler are evolving rapidly and this extension will change as a result. Feedback and bug reports are welcome via [GitHub Issues](https://github.com/onyxring/beguilex/issues).

## Editor

- Syntax and semantic highlighting
- Autocomplete, hover info, signature help, and go-to-definition
- Bracket matching, auto-close, and auto-indentation

## Build & Run

Compile and play .bgl games directly in VS Code using an embedded interpreter panel. Run **Beguile: Play** or **Beguile: Debug** from the Command Palette.

## Publish to the web

Click the entry point's name in the status bar and choose **Export for Web**, or right-click the entry-point file. Beguilex rebuilds the game and writes `<name>-web.zip` next to the story file: a page that plays the game in the browser with the same interpreters as the Play panel (Quixe for Glulx, ZVM for the Z-machine). Any site that hosts HTML games can serve it; on itch.io, upload the zip as the game's file and tick **This file will be played in the browser**.

- The page title and author come from `title` and `author` in `#beguilerSettings`, read from the blorb when `generateBlorb` is on; otherwise the title is the file name.
- Set `cover` in `#beguilerSettings` to an image in the asset folder to give the blorb a cover (the only image a Z-machine blorb keeps).
- The colors follow the **Interpreter Theme** setting; `auto` follows the player's light or dark system setting.
- A plain Inform 6 game works too: set its `.inf` file as the entry point. The page title comes from its `Story` constant and the subtitle from `Headline`.
- Without VS Code: `node <extension folder>/out/web/packageWeb.js <story file> [--source <.inf>] [--theme auto|light|dark] [--out <zip>]`.

### Publish straight to itch.io

**Publish to itch.io** (in the entry point's status-bar menu or right-click menu) does the export and uploads it to the game's itch.io page. It uses [butler](https://itch.io/docs/butler/), itch.io's upload tool, which you install yourself, like the Inform 6 compiler: these commands appear once `Beguilex.butlerPath` points at it.

1. Create the game's page on itch.io first; publishing can't create it.
2. The first time, Beguilex asks you to sign in: **Log in with browser**, or paste an API key from itch.io's settings (kept in VS Code's secret storage).
3. It asks for the page: `yourname/your-game`, or paste the page's address. Each entry point remembers its own page, so one workspace can hold several games.
4. After the first upload, edit the game on itch.io once: set **Kind of project** to HTML and tick **This file will be played in the browser** on the `html5` upload.

**Beguile: itch.io Pages…** (in the same menus) lists every entry point's page, lets you change, open or remove one, and signs you in or out. The pages are kept in the `Beguilex.itchTargets` workspace setting, so they can be committed with the project.

## Inform 6 Patches

An extension can change lines inside Inform 6 library routines with `#mergeI6 "name"` and a patch file, instead of replacing whole routines. Open any Inform 6 file (`.h`, `.inf`) and click **Create Patch** in its title bar, or right-click a `.bgl` file and choose **Create I6 Patch**: a copy of the Inform 6 file opens to edit, and each save writes the patch. While a copy is open you are in patch mode: the status bar and the top of the copy say so, and **Stop editing patch** ends it. Above each `#mergeI6` line, **Edit patch** reopens the copy and **Add file to patch** adds another Inform 6 file. Any unified diff (`diff -u`, `git diff`) also works as a patch.

## Debugger

- Breakpoints in .bgl, .inf, and .h source files
- Step over, step into, and step out — at both Beguile and Inform 6 levels
- Step into included I6 library source (parser.h, verblib.h, etc.)
- Locals, globals, and self-property inspection with type-aware object expansion
- Watch expressions, call stack, and runtime variable editing

## Install

The `.vsix` ships with the compiler: each [Beguiler release](https://github.com/onyxring/beguiler/releases) archive has it in a `beguilex` folder, built from this repository at the same tag, and it is also attached to the release on its own. Then:

```sh
code --install-extension beguile-language-<version>.vsix
```

Or in VS Code: **Extensions** view → `⋯` menu → **Install from VSIX...**

## Requirements

- [beguiler](https://github.com/onyxring/beguiler) — the Beguile-to-Inform 6 transpiler. Download a binary from its [Releases](https://github.com/onyxring/beguiler/releases) and configure the path in extension settings (or ensure it's on your `PATH`).
- Inform 6 compiler [Inform 6](https://github.com/DavidKinder/Inform6) (invoked automatically by beguiler)

## Build from source

```sh
npm ci
npm run compile
npx vsce package
```

## Makes use of...

Beguilex uses the two node_modules for [quixe](https://github.com/choas/quixejs) and [ifvms](https://github.com/curiousdannii/ifvms.js).  These are javascript interpreters for Z-machine and Glulx games. 

## License

MIT — see [LICENSE](LICENSE).

## Use of AI

I've been writing code for nearly 50 years (since my TRS-80 model I), but this AI-assisted coding thing is new (as I write this) and I wanted to explore it.  Beguile - including the compiler (Beguiler) and the extension (Beguilex) - is my first exploration into what Claude Code is capable of.  I used it to different degrees with each project.
