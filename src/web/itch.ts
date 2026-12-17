/**
 * itch.ts
 * Publish to itch.io: build, package for the web, then push the zip with itch's butler tool.
 * Each entry point maps to its own itch page in the `Beguilex.itchTargets` setting
 * (workspace-relative path → "user/game[:channel]"), so one workspace can hold several games.
 * butler is an outside tool, like the Inform 6 compiler: it is offered only once registered
 * in `Beguilex.butlerPath`.
 */

import * as vscode from 'vscode';
import * as cp from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface ItchDeps {
    output: vscode.OutputChannel;
    /** The file a menu was opened on, else the entry point / open file; undefined after telling the user why. */
    resolveSource(resource?: vscode.Uri): string | undefined;
    /** The current entry point, if one is set. */
    entryPoint(): string | undefined;
    /** Build the game and package it for the web; the zip and the game's title, or undefined on failure. */
    buildWebPackage(source: string): Promise<{ zipPath: string; title: string } | undefined>;
}

const CFG = 'Beguilex';
const TARGETS = 'itchTargets';
const API_KEY_SECRET = 'beguilex.itchApiKey';
const PUSHED_STATE = 'beguilex.itchPushedTargets';
const DEFAULT_CHANNEL = 'html5';

// ── the entry point → page map ───────────────────────────────────────────────

interface Target { user: string; game: string; channel: string; }

function parseTarget(text: string): Target | undefined {
    const t = text.trim();
    // A pasted page URL: https://user.itch.io/game
    const url = t.match(/^(?:https?:\/\/)?([\w-]+)\.itch\.io\/([\w-]+)\/?$/i);
    if (url) { return { user: url[1], game: url[2], channel: DEFAULT_CHANNEL }; }
    const m = t.match(/^([\w-]+)\/([\w-]+)(?::([\w.-]+))?$/);
    return m ? { user: m[1], game: m[2], channel: m[3] || DEFAULT_CHANNEL } : undefined;
}

const targetText = (t: Target) => `${t.user}/${t.game}:${t.channel}`;
const pageUrl = (t: Target) => `https://${t.user}.itch.io/${t.game}`;

function mapKey(fsPath: string): string {
    const multiRoot = (vscode.workspace.workspaceFolders?.length ?? 0) > 1;
    return vscode.workspace.asRelativePath(fsPath, multiRoot).replace(/\\/g, '/');
}

function keyToPath(key: string): string | undefined {
    if (path.isAbsolute(key)) { return key; }
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length > 1) {
        const [name, ...rest] = key.split('/');
        const f = folders.find(w => w.name === name);
        return f && path.join(f.uri.fsPath, ...rest);
    }
    return folders[0] && path.join(folders[0].uri.fsPath, key);
}

function allTargets(): Record<string, string> {
    return { ...(vscode.workspace.getConfiguration(CFG).get<Record<string, string>>(TARGETS) ?? {}) };
}

function findTarget(fsPath: string): { key: string; text: string } | undefined {
    const want = mapKey(fsPath).toLowerCase();
    for (const [key, text] of Object.entries(allTargets())) {
        if (key.replace(/\\/g, '/').toLowerCase() === want) { return { key, text }; }
    }
    return undefined;
}

async function saveTarget(fsPath: string, target: Target | undefined): Promise<void> {
    const map = allTargets();
    const existing = findTarget(fsPath);
    if (existing) { delete map[existing.key]; }
    if (target) { map[mapKey(fsPath)] = targetText(target); }
    const scope = vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    await vscode.workspace.getConfiguration(CFG).update(TARGETS, Object.keys(map).length ? map : undefined, scope);
}

async function askTarget(fsPath: string, current?: string): Promise<Target | undefined> {
    const text = await vscode.window.showInputBox({
        title: `itch.io page for ${path.basename(fsPath)}`,
        prompt: 'Your itch.io user name and the game\'s page name, or paste the page\'s address. Create the page on itch.io first.',
        placeHolder: 'yourname/your-game   or   https://yourname.itch.io/your-game',
        value: current,
        ignoreFocusOut: true,
        validateInput: v => parseTarget(v) ? undefined : 'Expected yourname/your-game, yourname/your-game:channel, or https://yourname.itch.io/your-game',
    });
    return text === undefined ? undefined : parseTarget(text);
}

// ── butler ───────────────────────────────────────────────────────────────────

let credsCache: string | undefined;

/** Where butler keeps the credentials `butler login` saves: butler's own default, as its help states it. */
function credsPath(butler?: string): string {
    if (credsCache) { return credsCache; }
    if (butler) {
        const r = cp.spawnSync(butler, ['login', '--help'], { encoding: 'utf8' });
        const m = `${r.stdout ?? ''}${r.stderr ?? ''}`.match(/--identity="([^"]+)"/);
        if (m) { return credsCache = m[1]; }
    }
    if (process.platform === 'darwin') { return path.join(os.homedir(), 'Library', 'Application Support', 'itch', 'butler_creds'); }
    if (process.platform === 'win32') { return path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'itch', 'butler_creds'); }
    return path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'itch', 'butler_creds');
}

/** The butler registered in `Beguilex.butlerPath` (the program, or the folder holding it), if it is there. */
function registeredButler(): string | undefined {
    const p = vscode.workspace.getConfiguration(CFG).get<string>('butlerPath')?.trim();
    if (!p || !fs.existsSync(p)) { return undefined; }
    const bin = fs.statSync(p).isDirectory() ? path.join(p, process.platform === 'win32' ? 'butler.exe' : 'butler') : p;
    return fs.existsSync(bin) && fs.statSync(bin).isFile() ? bin : undefined;
}

/** Publishing is offered only while butler is registered: the `beguile.butlerRegistered` context key. */
function refreshButlerContext(): void {
    vscode.commands.executeCommand('setContext', 'beguile.butlerRegistered', !!registeredButler());
}

function butlerOrExplain(): string | undefined {
    const b = registeredButler();
    if (!b) {
        vscode.window.showErrorMessage('Publishing to itch.io needs butler, itch.io\'s upload tool. Install it, then set Beguilex: Butler Path.', 'Open Settings')
            .then(pick => { if (pick) { vscode.commands.executeCommand('workbench.action.openSettings', 'Beguilex.butlerPath'); } });
    }
    return b;
}

// ── signing in ───────────────────────────────────────────────────────────────

/** Run `butler login` in a terminal (it opens the browser); true once its credentials appear. */
async function loginInBrowser(butler: string): Promise<boolean> {
    const creds = credsPath(butler);
    const term = vscode.window.createTerminal({ name: 'itch.io login', shellPath: butler, shellArgs: ['login'] });
    term.show();
    // A terminal running a program can stay open after it exits, so watch for the credentials
    // instead; closing the terminal gives up.
    const ok = await new Promise<boolean>(resolve => {
        const started = Date.now();
        const timer = setInterval(() => {
            if (fs.existsSync(creds)) { done(true); } else if (Date.now() - started > 10 * 60_000) { done(false); }
        }, 1000);
        const sub = vscode.window.onDidCloseTerminal(t => { if (t === term) { done(fs.existsSync(creds)); } });
        function done(v: boolean) { clearInterval(timer); sub.dispose(); resolve(v); }
    });
    if (ok) { vscode.window.showInformationMessage('Signed in to itch.io.'); }
    else { vscode.window.showWarningMessage('itch.io login did not finish.'); }
    return ok;
}

async function askApiKey(context: vscode.ExtensionContext): Promise<boolean> {
    const key = await vscode.window.showInputBox({
        title: 'itch.io API key',
        prompt: 'Create one at itch.io → Settings → API keys. It is kept in VS Code\'s secret storage, never in your settings.',
        password: true,
        ignoreFocusOut: true,
        validateInput: v => v.trim() ? undefined : 'Paste the key',
    });
    if (!key) { return false; }
    await context.secrets.store(API_KEY_SECRET, key.trim());
    return true;
}

/** butler's environment once signed in (an API key, or the credentials `butler login` saved); undefined if the user backs out. */
async function signedInEnv(context: vscode.ExtensionContext, butler: string): Promise<NodeJS.ProcessEnv | undefined> {
    const withKey = async () => {
        const key = await context.secrets.get(API_KEY_SECRET);
        return key ? { ...process.env, BUTLER_API_KEY: key } : undefined;
    };
    const env = await withKey();
    if (env) { return env; }
    if (fs.existsSync(credsPath(butler))) { return { ...process.env }; }
    const pick = await vscode.window.showWarningMessage(
        'Sign in to itch.io to publish.', 'Log in with browser', 'Use an API key');
    if (pick === 'Log in with browser') { return await loginInBrowser(butler) ? { ...process.env } : undefined; }
    if (pick === 'Use an API key') { return await askApiKey(context) ? withKey() : undefined; }
    return undefined;
}

// ── publishing ───────────────────────────────────────────────────────────────

function runButler(butler: string, args: string[], env: NodeJS.ProcessEnv, output: vscode.OutputChannel): Promise<number> {
    output.appendLine(`> butler ${args.map(a => /\s/.test(a) ? `"${a}"` : a).join(' ')}`);
    return new Promise(resolve => {
        const child = cp.spawn(butler, args, { env });
        child.stdout.on('data', (b: Buffer) => output.append(b.toString()));
        child.stderr.on('data', (b: Buffer) => output.append(b.toString()));
        child.on('close', code => resolve(code ?? 1));
        child.on('error', e => { output.appendLine(String(e)); resolve(1); });
    });
}

async function publish(context: vscode.ExtensionContext, deps: ItchDeps, resource?: vscode.Uri): Promise<void> {
    const source = deps.resolveSource(resource);
    if (!source) { return; }

    let target = findTarget(source) && parseTarget(findTarget(source)!.text);
    if (!target) {
        target = await askTarget(source);
        if (!target) { return; }
        await saveTarget(source, target);
    }

    const butler = butlerOrExplain();
    if (!butler) { return; }
    const env = await signedInEnv(context, butler);
    if (!env) { return; }

    const pkg = await deps.buildWebPackage(source);
    if (!pkg) { return; }

    deps.output.show(true);
    const code = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Publishing to ${target.user}/${target.game}…` },
        () => runButler(butler, ['push', pkg.zipPath, targetText(target!)], env, deps.output));
    if (code !== 0) {
        vscode.window.showErrorMessage('Publishing to itch.io failed.', { modal: true, detail: 'butler\'s messages are in the Beguile output panel.' });
        return;
    }

    const pushed = context.globalState.get<string[]>(PUSHED_STATE) ?? [];
    const firstTime = !pushed.includes(targetText(target).toLowerCase());
    if (firstTime) { await context.globalState.update(PUSHED_STATE, [...pushed, targetText(target).toLowerCase()]); }
    const pick = firstTime
        ? await vscode.window.showInformationMessage(
            `Published "${pkg.title}". One step left, once per page: on itch.io, edit the game, set "Kind of project" to HTML, tick "This file will be played in the browser" on the ${target.channel} upload, and save.`,
            'Open itch.io dashboard', 'Open page')
        : await vscode.window.showInformationMessage(`Published "${pkg.title}" to itch.io.`, 'Open page');
    if (pick === 'Open page') { vscode.env.openExternal(vscode.Uri.parse(pageUrl(target))); }
    if (pick === 'Open itch.io dashboard') { vscode.env.openExternal(vscode.Uri.parse('https://itch.io/dashboard')); }
}

// ── managing pages and sign-in ───────────────────────────────────────────────

type Item = vscode.QuickPickItem & { run?: () => Promise<void> | Thenable<unknown> | void };

async function editMapping(fsPath: string, current: string | undefined): Promise<void> {
    const t = await askTarget(fsPath, current);
    if (t) { await saveTarget(fsPath, t); }
}

async function mappingActions(key: string, text: string): Promise<void> {
    const fsPath = keyToPath(key) ?? key;
    const t = parseTarget(text);
    const items: Item[] = [
        { label: '$(edit) Change page…', run: () => editMapping(fsPath, text) },
        ...(t ? [{ label: '$(link-external) Open on itch.io', description: pageUrl(t), run: () => vscode.env.openExternal(vscode.Uri.parse(pageUrl(t))) }] : []),
        { label: '$(trash) Remove', run: () => saveTarget(fsPath, undefined) },
    ];
    const pick = await vscode.window.showQuickPick(items, { title: `${key} → ${text}` });
    await pick?.run?.();
}

async function manage(context: vscode.ExtensionContext, deps: ItchDeps): Promise<void> {
    const items: Item[] = [];
    const entry = deps.entryPoint();
    if (entry && !findTarget(entry)) {
        items.push({ label: `$(add) Set the page for ${path.basename(entry)}…`, description: 'the entry point', run: () => editMapping(entry, undefined) });
    }

    const map = allTargets();
    items.push({ label: 'Pages', kind: vscode.QuickPickItemKind.Separator });
    for (const [key, text] of Object.entries(map).sort(([a], [b]) => a.localeCompare(b))) {
        const p = keyToPath(key);
        items.push({
            label: `$(${p && entry && path.normalize(p).toLowerCase() === path.normalize(entry).toLowerCase() ? 'rocket' : 'file'}) ${key}`,
            description: `→ ${text}`,
            detail: p && fs.existsSync(p) ? undefined : '$(warning) This file no longer exists',
            run: () => mappingActions(key, text),
        });
    }
    if (!Object.keys(map).length) { items.push({ label: 'No pages yet', description: 'Publish to itch.io asks for one the first time' }); }
    items.push({ label: '$(json) Edit in settings.json', run: () => vscode.commands.executeCommand('workbench.action.openWorkspaceSettingsFile') });

    items.push({ label: 'itch.io account', kind: vscode.QuickPickItemKind.Separator });
    const hasKey = !!(await context.secrets.get(API_KEY_SECRET));
    const hasCreds = fs.existsSync(credsPath());
    items.push({
        label: '$(sign-in) Log in with browser',
        description: hasCreds ? 'signed in' : undefined,
        run: async () => { const b = butlerOrExplain(); if (b) { await loginInBrowser(b); } },
    });
    if (hasCreds) {
        items.push({
            label: '$(sign-out) Log out',
            run: async () => {
                const b = butlerOrExplain();
                if (b) { await runButler(b, ['logout', '--assume-yes'], { ...process.env }, deps.output); }
            },
        });
    }
    items.push(hasKey
        ? { label: '$(key) Forget the API key', description: 'an API key is stored', run: () => context.secrets.delete(API_KEY_SECRET) }
        : { label: '$(key) Use an API key…', run: () => askApiKey(context) });

    const pick = await vscode.window.showQuickPick(items, { title: 'itch.io pages', placeHolder: 'Each entry point publishes to its own itch.io page' });
    await pick?.run?.();
}

export function registerItch(context: vscode.ExtensionContext, deps: ItchDeps): void {
    refreshButlerContext();
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration(`${CFG}.butlerPath`)) { refreshButlerContext(); }
    }));
    context.subscriptions.push(
        vscode.commands.registerCommand('beguile.publishItch', (resource?: vscode.Uri) => publish(context, deps, resource)),
        vscode.commands.registerCommand('beguile.manageItchPages', () => manage(context, deps)),
    );
}
