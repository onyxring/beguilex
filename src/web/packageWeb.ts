/**
 * packageWeb.ts
 * Packages a built story as a web page for itch.io ("This file will be played in the browser"):
 * a zip with the page (index.html, from the project's web/ folder) at its root, the stock Quixe/ZVM
 * interpreter files Beguilex plays with, and the story. No VS Code dependency: also run from the command line.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import {
    INTERPRETER_FILES, PAGE_BODY, PAGE_CSS, START_SCRIPT, WEBPAGE_SCRIPT, usesWebPage, ThemeSetting,
    isZMachineStory, themeColors, themeVars,
} from './playPage';

export interface StoryInfo {
    title: string;
    author: string;
    headline: string;
}

export interface PackageOptions {
    storyPath: string;
    sourcePath?: string;           // the game's source; a plain .inf supplies the title when there is no blorb record
    nodeModules: string;           // where the quixe and ifvms packages are installed
    theme?: ThemeSetting;          // auto (the player's light/dark setting), light or dark
    outPath?: string;              // default: <story folder>/<stem>-web.zip
    webDir?: string;               // the page template folder; default: <source folder>/web, or the built-in page without a source
}

export interface PackageResult extends StoryInfo {
    zipPath: string;
    webDir?: string;               // the template folder used, if any
    templateCreated: boolean;      // this export wrote web/index.html
}

export interface WebFiles extends StoryInfo {
    files: [string, Buffer][];     // the package, by path
    webDir?: string;               // the template folder used, if any
    templateCreated: boolean;      // this build wrote web/index.html
}

/** The page, its assets, the interpreter files and the story: what the zip holds, and what the preview serves. */
export function buildWebFiles(o: PackageOptions): WebFiles {
    const story = fs.readFileSync(o.storyPath);
    const stem = path.basename(o.storyPath, path.extname(o.storyPath));
    const info = storyInfo(story, stem, o.sourcePath);
    const isZ = isZMachineStory(o.storyPath);
    const nm = (file: readonly string[]) => fs.readFileSync(path.join(o.nodeModules, ...file));
    const f = INTERPRETER_FILES;
    const webDir = o.webDir ?? (o.sourcePath ? path.join(path.dirname(o.sourcePath), 'web') : undefined);
    const tpl = webDir ? loadWebTemplate(webDir) : builtInTemplate();
    const bridge = usesWebPage(story, isZ);

    const files: [string, Buffer][] = [
        ['index.html', Buffer.from(fillPage(tpl.page, info, isZ, o.theme ?? 'auto', bridge))],
        ['story.js', Buffer.from(`window.bglStory = "${story.toString('base64')}";\n`)],
        ['lib/jquery.min.js', nm(f.jquery)],
        ['lib/glkote.min.js', nm(f.glkote)],
        ['lib/quixe.min.js', nm(f.quixe)],
        ['lib/glkote.css', nm(f.glkoteCss)],
        ['lib/dialog.css', nm(f.dialogCss)],
        ...(isZ ? [['lib/zvm.js', nm(f.zvm)] as [string, Buffer]] : []),
        ...(bridge ? [['lib/bgl-webpage.js', fs.readFileSync(path.join(o.nodeModules, '..', ...WEBPAGE_SCRIPT))] as [string, Buffer]] : []),
        ['LICENSE.txt', Buffer.from(licenses(o.nodeModules, isZ))],
        ...tpl.assets,
    ];
    return { files, webDir, templateCreated: tpl.created, ...info };
}

export function packageWeb(o: PackageOptions): PackageResult {
    const { files, ...rest } = buildWebFiles(o);
    const stem = path.basename(o.storyPath, path.extname(o.storyPath));
    const zipPath = o.outPath ?? path.join(path.dirname(o.storyPath), `${stem}-web.zip`);
    fs.writeFileSync(zipPath, zip(files));
    return { zipPath, ...rest };
}

// ── metadata ─────────────────────────────────────────────────────────────────

/** Title, author and headline from a blorb's iFiction record (#beguilerSettings), else an I6
 *  source's `Story` and `Headline` constants, else the file stem. */
export function storyInfo(story: Buffer, stem: string, sourcePath?: string): StoryInfo {
    const xml = ifmdChunk(story) ?? (sourcePath?.toLowerCase().endsWith('.inf') ? i6Record(sourcePath) : undefined);
    const tag = (t: string) => {
        const m = xml?.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`));
        return m ? unescapeXml(m[1].trim()) : '';
    };
    // A headline written for the game's own banner may carry I6 line breaks (^).
    return { title: tag('title') || stem, author: tag('author'), headline: tag('headline').replace(/\s*\^\s*/g, ' ').trim() };
}

/** `Constant Story "…"` and `Constant Headline "…"` from an I6 source, as iFiction-style tags. */
function i6Record(sourcePath: string): string | undefined {
    let src: string;
    try { src = fs.readFileSync(sourcePath, 'latin1'); } catch { return undefined; }
    const constant = (name: string) =>
        src.match(new RegExp(`^\\s*Constant\\s+${name}\\s+"([^"]*)"`, 'im'))?.[1].replace(/~/g, '"').replace(/\s*\^\s*/g, ' ').trim();
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const story = constant('Story'), headline = constant('Headline');
    return `<title>${esc(story ?? '')}</title><headline>${esc(headline ?? '')}</headline>`;
}

function ifmdChunk(b: Buffer): string | undefined {
    if (b.length < 12 || b.toString('latin1', 0, 4) !== 'FORM' || b.toString('latin1', 8, 12) !== 'IFRS') { return undefined; }
    for (let p = 12; p + 8 <= b.length;) {
        const id = b.toString('latin1', p, p + 4), len = b.readUInt32BE(p + 4);
        if (id === 'IFmd') { return b.toString('utf8', p + 8, p + 8 + len); }
        p += 8 + len + (len & 1);
    }
    return undefined;
}

function unescapeXml(s: string): string {
    return s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, e: string) =>
        e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'" : e === 'amp' ? '&'
        : String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ── the page ─────────────────────────────────────────────────────────────────

// The page is a template the author owns: <source folder>/web/index.html, written from DEFAULT_PAGE on the first web
// export and never replaced after that (delete it to get a newer default). Everything else in web/ is copied as-is.

/** The markers Beguilex fills in; the head marker is optional, the other two are required. */
const MARK_HEAD = '<!-- beguile:head -->', MARK_GAME = '<!-- beguile:game -->', MARK_SCRIPTS = '<!-- beguile:scripts -->';

/** Files the package itself writes, which a web/ folder cannot also supply. */
const RESERVED = new Set(['index.html', 'story.js', 'LICENSE.txt', 'lib']);

const DEFAULT_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, user-scalable=no">
<title>{{title}}</title>
<meta name="author" content="{{author}}">
<meta name="description" content="{{headline}}">
${MARK_HEAD}
<link rel="stylesheet" href="style.css">
</head>
<body>
${MARK_GAME}
${MARK_SCRIPTS}
</body>
</html>
`;

export interface WebTemplate {
    page: string;                    // index.html, still holding its markers
    assets: [string, Buffer][];      // every other file in web/, by its path in the package
    created: boolean;                // written by this export
}

/** The project's web/ folder, created with the default page when it has no index.html. */
export function loadWebTemplate(webDir: string): WebTemplate {
    const index = path.join(webDir, 'index.html');
    let created = false;
    if (!fs.existsSync(index)) {
        fs.mkdirSync(webDir, { recursive: true });
        fs.writeFileSync(index, DEFAULT_PAGE);
        const css = path.join(webDir, 'style.css');
        if (!fs.existsSync(css)) { fs.writeFileSync(css, defaultCss()); }
        created = true;
    }
    const assets: [string, Buffer][] = [];
    const walk = (dir: string, rel: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (e.name.startsWith('.')) { continue; }
            const r = rel ? `${rel}/${e.name}` : e.name;
            if (!rel && e.name === 'index.html') { continue; }
            if (!rel && RESERVED.has(e.name)) { throw new Error(`web/${e.name} clashes with a file the package writes; rename it`); }
            if (e.isDirectory()) { walk(path.join(dir, e.name), r); }
            else if (e.isFile()) { assets.push([r, fs.readFileSync(path.join(dir, e.name))]); }
        }
    };
    walk(webDir, '');
    return { page: fs.readFileSync(index, 'utf8'), assets, created };
}

/** The built-in template, for a story packaged with no source folder. */
function builtInTemplate(): WebTemplate {
    return { page: DEFAULT_PAGE, assets: [['style.css', Buffer.from(defaultCss())]], created: false };
}

function defaultCss(): string {
    return `/* The page's styles. Colors come from the --bgl-* custom properties Beguilex sets from the theme;
   set them here on :root to choose your own. */
${PAGE_CSS.replace(/^\n/, '').replace(/^  /gm, '')}`;
}

function fillPage(page: string, info: StoryInfo, isZ: boolean, theme: ThemeSetting, bridge: boolean): string {
    for (const m of [MARK_GAME, MARK_SCRIPTS]) {
        if (!page.includes(m)) { throw new Error(`web/index.html has no ${m} marker`); }
    }
    const light = themeVars(themeColors(true)), dark = themeVars(themeColors(false));
    const colors = theme === 'light' ? `:root { ${light} }`
        : theme === 'dark' ? `:root { ${dark} }`
        : `:root { ${light} }\n  @media (prefers-color-scheme: dark) { :root { ${dark} } }`;
    const head = `<meta name="generator" content="Beguilex">
<link rel="stylesheet" href="lib/glkote.css">
<link rel="stylesheet" href="lib/dialog.css">
<style>
  ${colors}
</style>`;
    const scripts = `<script src="lib/jquery.min.js"></script>
<script src="lib/glkote.min.js"></script>
<script src="lib/quixe.min.js"></script>
${isZ ? '<script src="lib/zvm.js"></script>\n' : ''}${bridge ? '<script src="lib/bgl-webpage.js"></script>\n' : ''}<script src="story.js"></script>
<script>${stripComments(START_SCRIPT)}</script>
<script>bglStartGame(window.bglStory, ${isZ});</script>`;
    const fields: Record<string, string> = { title: info.title, author: info.author, headline: info.headline };
    return page
        .replace(/\{\{\s*(title|author|headline)\s*\}\}/g, (_, k: string) => escapeHtml(fields[k]))
        .split(MARK_HEAD).join(head)
        .split(MARK_GAME).join(PAGE_BODY.trim())
        .split(MARK_SCRIPTS).join(scripts);
}

/** CSS or script without its comments (and the blank lines they leave): the player gets no
 *  Beguilex notes. Strings are kept whole; the shared page code has no regex literals. */
export function stripComments(code: string): string {
    let out = '';
    for (let i = 0; i < code.length;) {
        const c = code[i], next = code[i + 1];
        if (c === '"' || c === "'" || c === '`') {
            let j = i + 1;
            while (j < code.length && code[j] !== c) { j += code[j] === '\\' ? 2 : 1; }
            out += code.slice(i, j + 1);
            i = j + 1;
        } else if (c === '/' && next === '*') {
            const end = code.indexOf('*/', i + 2);
            i = end < 0 ? code.length : end + 2;
        } else if (c === '/' && next === '/') {
            while (i < code.length && code[i] !== '\n') { i++; }
        } else {
            out += c;
            i++;
        }
    }
    return out.split('\n').map(l => l.trimEnd()).filter(l => l.trim() !== '').join('\n');
}

function licenses(nodeModules: string, isZ: boolean): string {
    const read = (...p: string[]) => fs.readFileSync(path.join(nodeModules, ...p), 'utf8').trim();
    const parts = [
        'This game is played by open-source interpreters, included here under their licenses.',
        `== Quixe and GlkOte (https://github.com/erkyrath/quixe) ==\n\n${read('quixe', 'LICENSE')}`,
    ];
    if (isZ) { parts.push(`== ZVM, from ifvms.js (https://github.com/curiousdannii/ifvms.js) ==\n\n${read('ifvms', 'LICENSE')}`); }
    parts.push('== jQuery 1.12.4 ==\n\nCopyright jQuery Foundation and other contributors. Released under the MIT license: https://jquery.org/license');
    return parts.join('\n\n\n') + '\n';
}

// ── zip ──────────────────────────────────────────────────────────────────────
// A minimal writer (deflate, no zip64): enough for a page, a few scripts and a story.

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) { c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(b: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) { c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); }
    return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [string, Buffer][]): Buffer {
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const locals: Buffer[] = [], centrals: Buffer[] = [];
    let offset = 0;
    for (const [name, data] of files) {
        const nameBuf = Buffer.from(name, 'utf8');
        const packed = zlib.deflateRawSync(data, { level: 9 });
        const crc = crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(8, 8); local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(time, 12);
        central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20);
        central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        locals.push(local, nameBuf, packed);
        centrals.push(central, nameBuf);
        offset += 30 + nameBuf.length + packed.length;
    }
    const dir = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, dir, end]);
}

// ── command line ─────────────────────────────────────────────────────────────
//   node out/web/packageWeb.js <story file> [--source <file>] [--web <folder>] [--theme auto|light|dark] [--out <zip>]

if (require.main === module) {
    const args = process.argv.slice(2);
    const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
    const theme = opt('--theme'), out = opt('--out'), source = opt('--source'), web = opt('--web');
    const storyPath = args[0];
    if (!storyPath || (theme && !['auto', 'light', 'dark'].includes(theme))) {
        console.error('usage: node packageWeb.js <story file> [--source <file>] [--web <folder>] [--theme auto|light|dark] [--out <zip>]');
        process.exit(2);
    }
    const r = packageWeb({
        storyPath: path.resolve(storyPath),
        sourcePath: source && path.resolve(source),
        nodeModules: path.join(__dirname, '..', '..', 'node_modules'),
        theme: theme as ThemeSetting | undefined,
        outPath: out && path.resolve(out),
        webDir: web && path.resolve(web),
    });
    if (r.templateCreated) { console.log(`Created ${path.join(r.webDir!, 'index.html')}: edit it to change the page`); }
    console.log(`${r.zipPath}\n  "${r.title}"${r.author ? ` by ${r.author}` : ''}`);
}
