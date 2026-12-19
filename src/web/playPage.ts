/**
 * playPage.ts
 * The play page shared by the Play panel and the web export: theme palettes, styles, markup and
 * the script that starts a story under GlkOte with Quixe (Glulx) or ZVM (Z-machine).
 * No VS Code dependency, so the export also runs from the command line (tools/package-web.js).
 */

import * as path from 'path';

export interface ThemeColors {
    bg:       string;
    fg:       string;
    inputClr: string;
    accentBg: string;
    markBg:   string;
    loadClr:  string;
}

export type ThemeSetting = 'auto' | 'light' | 'dark';

export function themeColors(isLight: boolean): ThemeColors {
    return {
        bg:       isLight ? '#f5f0e8' : '#111',
        fg:       isLight ? '#222'    : '#ddd',
        inputClr: isLight ? '#1a4a8a' : '#7db2e8',
        accentBg: isLight ? '#e8e0d0' : '#292929',
        markBg:   isLight ? '#ccc'    : '#444',
        loadClr:  isLight ? '#888'    : '#666',
    };
}

/** The palette as the CSS custom properties the page's styles read. */
export function themeVars(c: ThemeColors): string {
    return `--bgl-bg: ${c.bg}; --bgl-fg: ${c.fg}; --bgl-input: ${c.inputClr}; `
         + `--bgl-accent: ${c.accentBg}; --bgl-mark: ${c.markBg}; --bgl-load: ${c.loadClr};`;
}

const Z_MACHINE_EXTS = new Set(['.z3', '.z5', '.z6', '.z8', '.zblorb']);

export function isZMachineStory(storyPath: string): boolean {
    return Z_MACHINE_EXTS.has(path.extname(storyPath).toLowerCase());
}

/** The Z-code inside a blorb (its ZCOD chunk); any other file unchanged. GiLoad finds only Glulx in a blorb. */
export function zcodeOf(b: Buffer): Buffer {
    if (b.length < 12 || b.toString('latin1', 0, 4) !== 'FORM' || b.toString('latin1', 8, 12) !== 'IFRS') { return b; }
    for (let p = 12; p + 8 <= b.length;) {
        const len = b.readUInt32BE(p + 4);
        if (b.toString('latin1', p, p + 4) === 'ZCOD') { return b.subarray(p + 8, p + 8 + len); }
        p += 8 + len + (len & 1);
    }
    return b;
}

/** The signature a story carries when it includes <extensions/stdlib/webPage>: its pages then get
 *  media/bgl-webpage.js, the page's half of that extension. Glulx only. */
export const WEBPAGE_SIGNATURE = 'BGL-WEBPAGE/1';
export const WEBPAGE_SCRIPT = ['media', 'bgl-webpage.js'] as const;   // under the extension folder

export function usesWebPage(story: Buffer, isZMachine: boolean): boolean {
    return !isZMachine && story.includes(WEBPAGE_SIGNATURE, 0, 'latin1');
}

/** The interpreter files, as paths under node_modules. ZVM is needed only for Z-machine stories. */
export const INTERPRETER_FILES = {
    jquery:    ['quixe', 'src', 'quixe', 'lib', 'jquery-1.12.4.min.js'],
    glkote:    ['quixe', 'src', 'quixe', 'lib', 'glkote.min.js'],
    quixe:     ['quixe', 'src', 'quixe', 'lib', 'quixe.min.js'],
    glkoteCss: ['quixe', 'src', 'quixe', 'media', 'i7-glkote.css'],
    dialogCss: ['quixe', 'src', 'quixe', 'media', 'dialog.css'],
    zvm:       ['ifvms', 'dist', 'zvm.js'],
} as const;

/** Styles for the page; colors come from the --bgl-* custom properties (see themeVars). */
export const PAGE_CSS = `
  html, body {
    height: 100%; width: 100%; margin: 0; padding: 0;
    background: var(--bgl-bg);
    color: var(--bgl-fg);
  }

  /* Centered game column, max 900px, matching Parchment's gameport layout */
  #gameport {
    bottom: 0; left: 0; right: 0; top: 0;
    margin: 0 auto;
    max-width: 900px;
    position: absolute;
    overflow: clip;
  }

  #windowport { height: 100%; position: relative; width: 100%; }

  #loadingpane { color: var(--bgl-load); padding: 16px; font-family: monospace; text-align: center; top: 20%; position: absolute; width: 100%; }

  .WindowFrame { background: var(--bgl-bg); }

  .BufferWindow {
    background: var(--bgl-bg);
    color: var(--bgl-fg);
    font-family: Georgia, serif;
    font-size: 15px;
    line-height: 1.4;
    padding: 6px 10px;
    overflow: scroll;
    overflow-x: hidden;
  }

  .GridWindow {
    background: var(--bgl-fg);
    color: var(--bgl-bg);
    font-family: "Lucida Console", "DejaVu Sans Mono", monospace;
    font-size: 14px;
    line-height: 18px;
    padding: 6px 10px;
    overflow: hidden;
  }

  .GridLine { white-space: pre; }

  .Input { color: var(--bgl-input); font-weight: bold; border: none; margin: 0; padding: 0; outline: none; background: none; }
  .BufferWindow .Input { font-family: Georgia, serif; font-size: 15px; }
  .GridWindow   .Input { font-family: "Lucida Console", "DejaVu Sans Mono", monospace; font-size: 14px; }

  /* Glk styles */
  .Style_normal     { }
  .Style_emphasized { font-style: italic; }
  .Style_preformatted { font-family: "Lucida Console", "DejaVu Sans Mono", monospace; }
  .Style_header     { font-weight: bold; font-size: 17px; }
  .Style_subheader  { font-weight: bold; }
  .Style_alert      { font-weight: bold; }
  .Style_note       { font-style: italic; }
  .Style_blockquote { background: var(--bgl-accent); }
  .Style_input      { color: var(--bgl-input); font-weight: bold; }

  .Style_reverse, span[class*="reverse"] { background: var(--bgl-accent); color: var(--bgl-fg); }

  .InvisibleCursor { position: relative; padding-bottom: 14px; }
  .MorePrompt { font-weight: bold; position: absolute; background: var(--bgl-accent); color: var(--bgl-fg); opacity: 0.8; padding: 2px 6px; border-radius: 4px; }
  .PreviousMark { position: absolute; background: var(--bgl-mark); height: 2px; width: 12px; top: 0; right: 0; }
`;

export const PAGE_BODY = `
<div id="gameport">
  <div id="windowport"></div>
  <div id="loadingpane">Loading…</div>
  <div id="errorpane" style="display:none;"><div id="errorcontent"></div></div>
</div>`;

/** Defines bglStartGame(storyBase64, isZMachine) and bglFocusGameInput(waitMs) on window. */
export const START_SCRIPT = `
(function () {
    // GlkOte creates its input element only when the story first asks for input, so focus waits for it.
    window.bglFocusGameInput = function (waitMs) {
        var deadline = Date.now() + waitMs;
        (function attempt() {
            var el = document.querySelector('#windowport input');
            if (el) { el.focus(); return; }
            if (Date.now() < deadline) { setTimeout(attempt, 100); }
        })();
    };

    function zcodeOf(b) {
        var id = function (p) { return String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]); };
        if (b.length < 12 || id(0) !== 'FORM' || id(8) !== 'IFRS') { return b; }
        for (var p = 12; p + 8 <= b.length;) {
            var len = ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
            if (id(p) === 'ZCOD') { return b.subarray(p + 8, p + 8 + len); }
            p += 8 + len + (len & 1);
        }
        return b;
    }

    /* Save, restore and transcript files under ZVM. When the file dialog closes, Quixe's Glk
       resumes the VM without an argument (Quixe gets the file through GiDispa, which ZVM must
       not have), but ZVM expects the new file as its resume argument, so it saw none and
       reported "Save failed". The file the dialog created is the one not there before. */
    function passPromptedFile(zvm, Glk) {
        var before = null;
        var filerefs = function () {
            var out = [], f = null;
            while ((f = Glk.glk_fileref_iterate(f, null))) { out.push(f); }
            return out;
        };
        var prompt = Glk.glk_fileref_create_by_prompt;
        Glk.glk_fileref_create_by_prompt = function (usage, mode, rock) {
            before = filerefs();
            return prompt.call(Glk, usage, mode, rock);
        };
        var resume = zvm.resume;
        zvm.resume = function (arg) {
            if (arg === undefined && before) {
                var made = filerefs().filter(function (f) { return before.indexOf(f) < 0; });
                arg = made.length ? made[0] : null;      // none: the player cancelled
                before = null;
            }
            return resume.call(this, arg);
        };
    }

    window.bglStartGame = function (storyBase64, isZMachine) {
        // ZVM needs a Uint8Array; a plain Array is fine for Quixe.
        var binary = atob(storyBase64);
        var storyArray = isZMachine ? new Uint8Array(binary.length) : new Array(binary.length);
        for (var i = 0; i < binary.length; i++) {
            storyArray[i] = binary.charCodeAt(i);
        }

        /* ZVM is a class constructor; GiLoad expects a singleton with prepare()/resume()
           on it directly, so instantiate first. ZVM.prepare() also requires options.Glk
           (GiLoad only sets options.io, not options.Glk).
           GiDispa is the Quixe/Glulx dispatch layer; ZVM has its own Glk bindings and
           must not have GiDispa attached (it causes retain_array errors on line input). */
        // GiLoad unwraps a blorb itself but only finds Glulx in one, so a Z-code blorb's story
        // (its ZCOD chunk) is taken out here first.
        if (isZMachine) { storyArray = zcodeOf(storyArray); }
        if (isZMachine) { window.ZVM = new ZVM(); window.GiDispa = null; passPromptedFile(window.ZVM, window.Glk); }
        var vm = isZMachine ? ZVM : Quixe;
        var glkOpt = isZMachine ? { Glk: window.Glk } : {};

        // window.bglGameOptions: extra GiLoad options a host page sets (the web preview turns on autosave).
        GiLoad.load_run(Object.assign({ vm: vm, use_query_story: false, set_page_title: false }, glkOpt, window.bglGameOptions || {}), storyArray, 'array');
        window.focus();
        window.bglFocusGameInput(10000);
    };
}());`;
