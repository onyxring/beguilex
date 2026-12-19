/**
 * webPreview.ts
 * Beguile: Preview Web Page. Serves the game's web page from a local server (web/previewServer.ts)
 * and keeps it current while the author edits web/ or rebuilds the game. A status-bar item shows
 * it is running and opens its menu (open, copy address, stop).
 */

import * as vscode from 'vscode';
import * as path from 'path';
import type { PreviewServer } from './web/previewServer';

export interface WebPreviewDeps {
    output: vscode.OutputChannel;
    /** The file a menu was opened on, else the entry point / open file; undefined after telling the user why. */
    resolveSource(resource?: vscode.Uri): string | undefined;
    /** Build the game; the story file, or undefined on failure. */
    buildStory(source: string): Promise<string | undefined>;
    themeSetting(): 'auto' | 'light' | 'dark';
}

const CFG = 'Beguilex';
const SOURCE_EXTS = new Set(['.bgl', '.inf', '.h']);

let preview: PreviewServer | undefined;

const sameFile = (a: string | undefined, b: string | undefined) =>
    !!a && !!b && path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase();

/** Any build of a game: when it is the one being previewed, its open pages restart with the new story. */
export function notifyStoryBuilt(source: string, storyPath: string): void {
    if (preview && sameFile(preview.sourcePath, source)) { preview.storyChanged(storyPath); }
}

export function registerWebPreview(context: vscode.ExtensionContext, deps: WebPreviewDeps): void {
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
    status.command = 'beguile.webPreviewMenu';
    context.subscriptions.push(status, { dispose: () => stop() });

    const stop = () => {
        preview?.stop();
        preview = undefined;
        status.hide();
        vscode.commands.executeCommand('setContext', 'beguile.webPreviewRunning', false);
    };

    const showStatus = () => {
        if (!preview) { return; }
        const urls = preview.urls();
        status.text = `$(globe) Web preview :${preview.port}`;
        status.tooltip = `Previewing ${path.basename(preview.sourcePath ?? '')}\n${urls.join('\n')}\nClick for options`;
        status.show();
    };

    const open = (url: string) => vscode.env.openExternal(vscode.Uri.parse(url));

    context.subscriptions.push(vscode.commands.registerCommand('beguile.previewWeb', async (resource?: vscode.Uri) => {
        const source = deps.resolveSource(resource);
        if (!source) { return; }
        const storyPath = await deps.buildStory(source);
        if (!storyPath) { return; }
        if (preview && sameFile(preview.sourcePath, source)) { await open(preview.urls()[0]); return; }   // already current: the build restarted it

        stop();
        const { PreviewServer } = await import('./web/previewServer');
        const cfg = vscode.workspace.getConfiguration(CFG);
        const server = new PreviewServer({
            storyPath, sourcePath: source,
            nodeModules: path.join(context.extensionPath, 'node_modules'),
            theme: deps.themeSetting(),
            network: cfg.get<boolean>('webPreview.network', false),
            log: (line) => deps.output.appendLine(line),
        });
        try {
            await server.start();
        } catch (e) {
            vscode.window.showErrorMessage(`Web preview failed: ${e instanceof Error ? e.message : String(e)}`);
            return;
        }
        preview = server;
        vscode.commands.executeCommand('setContext', 'beguile.webPreviewRunning', true);
        showStatus();
        deps.output.appendLine(`Web preview of ${path.basename(source)}: ${server.urls().join('  ')}`);
        deps.output.appendLine(`  Edits in ${server.webDir ?? 'web/'} show at once; rebuilding the game restarts the page.`);
        await open(server.urls()[0]);
    }));

    context.subscriptions.push(vscode.commands.registerCommand('beguile.webPreviewMenu', async () => {
        if (!preview) { return; }
        const urls = preview.urls();
        type Action = vscode.QuickPickItem & { run: () => unknown };
        const items: Action[] = [
            { label: '$(link-external) Open in browser', description: urls[0], run: () => open(urls[0]) },
            { label: '$(preview) Open in VS Code', run: () => vscode.commands.executeCommand('simpleBrowser.show', urls[0]) },
            ...urls.slice(1).map(u => ({ label: '$(copy) Copy network address', description: u, run: () => vscode.env.clipboard.writeText(u) })),
            ...(preview.webDir ? [{ label: '$(folder-opened) Reveal web folder', run: () => vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(preview!.webDir!)) }] : []),
            { label: '$(debug-stop) Stop web preview', run: stop },
        ];
        const pick = await vscode.window.showQuickPick(items, { title: `Web preview of ${path.basename(preview.sourcePath ?? '')}` });
        await pick?.run();
    }));

    context.subscriptions.push(vscode.commands.registerCommand('beguile.stopWebPreview', stop));

    // Rebuild on save, when chosen: saving any source file of the workspace rebuilds the previewed game.
    let building = false, again = false;
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(async (doc) => {
        if (!preview?.sourcePath || !SOURCE_EXTS.has(path.extname(doc.uri.fsPath).toLowerCase())) { return; }
        if (!vscode.workspace.getConfiguration(CFG).get<boolean>('webPreview.rebuildOnSave', false)) { return; }
        if (building) { again = true; return; }
        building = true;
        try {
            do { again = false; await deps.buildStory(preview.sourcePath); } while (again && preview?.sourcePath);
        } finally { building = false; }
    }));

    // Turning network access on or off takes effect on the next start.
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
        if (preview && e.affectsConfiguration(`${CFG}.webPreview.network`)) {
            vscode.window.showInformationMessage('Restart the web preview to change its network access.', 'Restart').then(async (pick) => {
                if (pick !== 'Restart' || !preview?.sourcePath) { return; }
                const source = preview.sourcePath;
                stop();
                await vscode.commands.executeCommand('beguile.previewWeb', vscode.Uri.file(source));
            });
        }
    }));
}
