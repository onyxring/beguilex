# Changelog

## [Unreleased]

- **Export for Web**, from the entry point's status-bar menu or right-click menu,
  rebuilds the game and packages it as a zip that plays in the browser with the
  same interpreters as the Play panel, ready to upload to itch.io.
  The page's title and author come from `#beguilerSettings`; its colors follow the
  Interpreter Theme setting. The packager also runs from the command line.
- **Publish to itch.io** builds, packages and uploads the game to its itch.io page
  with butler, itch.io's upload tool, once `Beguilex.butlerPath` points at an
  installed copy. Each entry point has its own page (the `Beguilex.itchTargets`
  setting); **itch.io Pages…** lists, changes and removes them, and signs in or
  out of itch.io.
- Once an entry point is set, its name in the status bar opens a menu of what acts on
  it (Debug, Rebuild and Play, Export, Publish, reveal or clear it) from any file or panel.
- An Inform 6 `.inf` file can be the entry point, so plain Inform 6 games can be
  exported and published too; their page title comes from the `Story` constant.
- Play and Debug run Z-machine blorbs (`.zblorb`).
- Save, restore and transcripts work in Z-machine games (they always reported
  "Save failed").
- Changing the Interpreter Theme setting updates open Play and Debug panels.

## [0.1.0-beta] - 2026-11-27

- A **Create Patch** button on any open Inform 6 file, and **Create I6 Patch**,
  **Edit I6 Patch** and **Add I6 File to Patch** commands
  (and "Edit patch" / "Add file to patch" lenses above each `#mergeI6`) make the
  patches `#mergeI6` applies: edit copies of one or more Inform 6 files, and each
  save rewrites the patch. While a copy is open the editor is in patch mode:
  the status bar and the top of the copy say that saving writes the patch, with
  Open patch and Stop editing patch. Merge chunks that no longer match
  after a library update are shown beside the copy to redo.
- `#mergeI6` is colored as a directive and completes patch names.
- The debugger finds included Inform 6 files in the order Inform 6 searches
  them, so it shows a patched copy rather than the original.

## [0.1.0-preview] - 2026-08-16

Initial public preview release.

Editor support for the Beguile interactive fiction language: syntax
highlighting, semantic tokens, completions, hovers, go to definition, an
integrated step debugger, and an embedded Z-Machine interpreter for playing
and debugging story files without leaving the editor.

This is an experimental preview. The extension and underlying compiler are
evolving actively; expect breaking changes between preview versions.
