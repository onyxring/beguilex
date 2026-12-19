/**
 * gamePanel.ts
 * VS Code WebView panel that plays an interactive fiction story file.
 *
 * Architecture: the interpreter runs INSIDE the WebView (a real Chromium
 * browser context), not in the extension host.  The extension host only
 * reads the compiled story file and passes it to the WebView as base64.
 *
 * Libraries loaded in the WebView (served as local resources from node_modules):
 *   quixe/src/quixe/lib/jquery-1.12.4.min.js  — required by GiLoad
 *   quixe/src/quixe/lib/glkote.min.js          — GlkOte display layer + Glk API
 *   quixe/src/quixe/lib/quixe.min.js           — Quixe (Glulx) engine + GiLoad
 *   ifvms/dist/zvm.js                           — ZVM (Z-machine) engine
 *
 * Message protocol  (extension host → WebView):
 *   { type: 'startGame', storyBase64: string, isZMachine: boolean }
 *   { type: 'error',     msg: string }
 *
 * For future debugging (Phase 2):
 *   Wrap window.GlkOte.update in the WebView script to intercept VM updates,
 *   then postMessage breakpoint events back to the extension host.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { resolveIsLight, themeColors } from './themeUtils';
import { INTERPRETER_FILES, PAGE_BODY, PAGE_CSS, START_SCRIPT, WEBPAGE_SCRIPT, isZMachineStory, themeVars, usesWebPage } from './web/playPage';

export class GamePanel {
    static readonly viewType = 'beguile.gamePanel';

    /** The panel from the previous Play, so a re-run replaces it instead of stacking. */
    private static current: GamePanel | undefined;

    private panel: vscode.WebviewPanel;
    private context: vscode.ExtensionContext;
    private disposables: vscode.Disposable[] = [];

    static create(context: vscode.ExtensionContext, storyPath: string): GamePanel {
        const isZMachine = isZMachineStory(storyPath);
        const nmRoot = path.join(context.extensionPath, 'node_modules');
        const title = `Play: ${path.basename(storyPath)}`;

        // Take over the previous panel where it stands. Only reuse preserves a placement
        // the user chose by dragging — a ViewColumn cannot name a detached window, and
        // there is no API that can open one there.
        const reuse = GamePanel.current?.release();
        const panel = reuse ?? vscode.window.createWebviewPanel(
            GamePanel.viewType,
            title,
            context.globalState.get<vscode.ViewColumn>('gamePanelColumn', vscode.ViewColumn.Beside),
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    vscode.Uri.file(path.join(nmRoot, 'quixe')),
                    vscode.Uri.file(path.join(nmRoot, 'ifvms')),
                ]
            }
        );
        if (reuse) {
            reuse.title = title;
            reuse.reveal(undefined, false); // undefined column = stay put; take focus
        }

        GamePanel.current = new GamePanel(panel, context, storyPath, isZMachine);
        return GamePanel.current;
    }

    private constructor(
        panel: vscode.WebviewPanel,
        context: vscode.ExtensionContext,
        storyPath: string,
        isZMachine: boolean
    ) {
        this.panel = panel;
        this.context = context;
        this.panel.webview.html = this.buildHtml(context, isZMachine, storyPath);
        this.panel.onDidDispose(() => {
            if (GamePanel.current === this) { GamePanel.current = undefined; }
            this.dispose();
        }, null, this.disposables);

        // Track the column as it moves, so a Play that has to create a fresh panel opens
        // it where the last one was left.
        this.panel.onDidChangeViewState(e => {
            if (e.webviewPanel.viewColumn !== undefined) {
                this.context.globalState.update('gamePanelColumn', e.webviewPanel.viewColumn);
            }
        }, null, this.disposables);

        const sendTheme = () => this.panel.webview.postMessage(
            { type: 'setTheme', ...themeColors(resolveIsLight()) }
        );
        vscode.window.onDidChangeActiveColorTheme(() => sendTheme(), null, this.disposables);
        vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('Beguilex.interpreterTheme')) sendTheme();
        }, null, this.disposables);

        // Wait for the document to announce itself rather than guessing at a delay — a reused
        // panel reloads asynchronously, and anything sent before the listener exists is lost.
        // Returning to the panel puts the keyboard back in the game's input.
        this.panel.onDidChangeViewState(e => {
            if (e.webviewPanel.active) { this.panel.webview.postMessage({ type: 'focusInput' }); }
        }, null, this.disposables);

        this.panel.webview.onDidReceiveMessage((msg: { type?: string }) => {
            if (msg?.type !== 'ready') { return; }
            try {
                const buffer = fs.readFileSync(storyPath);
                this.panel.webview.postMessage({
                    type: 'startGame',
                    storyBase64: buffer.toString('base64'),
                    isZMachine
                });
                // Launching should leave the keyboard in the game, even if the output view took focus meanwhile.
                this.panel.reveal(undefined, false);
            } catch (e) {
                this.panel.webview.postMessage({ type: 'error', msg: String(e) });
            }
        }, null, this.disposables);
    }

    private buildHtml(context: vscode.ExtensionContext, isZMachine: boolean, storyPath: string): string {
        const w = this.panel.webview;
        const nm = (file: readonly string[]): vscode.Uri =>
            w.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, 'node_modules', ...file)));
        const f = INTERPRETER_FILES;

        return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<!-- Unique per load. Setting webview.html to an IDENTICAL string is a no-op in VS Code, so a
     reused panel would keep its old document — and Quixe refuses to initialise twice in one page. -->
<meta name="bgl-run" content="${Date.now()}-${Math.random().toString(36).slice(2)}">
<meta name="viewport" content="width=device-width, user-scalable=no">
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none';
           img-src ${w.cspSource} data:;
           style-src ${w.cspSource} 'unsafe-inline';
           script-src ${w.cspSource} 'unsafe-inline' 'unsafe-eval';">
<link rel="stylesheet" href="${nm(f.glkoteCss)}">
<link rel="stylesheet" href="${nm(f.dialogCss)}">
<style>
  :root { ${themeVars(themeColors(resolveIsLight()))} }
${PAGE_CSS}
</style>
<title>Beguile Game</title>
</head>
<body>
${PAGE_BODY}

<script src="${nm(f.jquery)}"></script>
<script src="${nm(f.glkote)}"></script>
<script src="${nm(f.quixe)}"></script>
${isZMachine ? `<script src="${nm(f.zvm)}"></script>` : ''}
${usesWebPage(fs.readFileSync(storyPath), isZMachine) ? `<script src="${w.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath, ...WEBPAGE_SCRIPT)))}"></script>` : ''}
<script>${START_SCRIPT}</script>

<script>
(function () {
    var vscode = acquireVsCodeApi();

    vscode.postMessage({ type: 'ready' });
    window.addEventListener('message', function (event) {
        var msg = event.data;

        if (msg.type === 'startGame') {
            bglStartGame(msg.storyBase64, msg.isZMachine);
        } else if (msg.type === 'focusInput') {
            bglFocusGameInput(2000);
        } else if (msg.type === 'setTheme') {
            var r = document.documentElement.style;
            r.setProperty('--bgl-bg',     msg.bg);
            r.setProperty('--bgl-fg',     msg.fg);
            r.setProperty('--bgl-input',  msg.inputClr);
            r.setProperty('--bgl-accent', msg.accentBg);
            r.setProperty('--bgl-mark',   msg.markBg);
            r.setProperty('--bgl-load',   msg.loadClr);
        } else if (msg.type === 'error') {
            document.getElementById('errorcontent').textContent = msg.msg;
            document.getElementById('errorpane').style.display = '';
            document.getElementById('loadingpane').style.display = 'none';
        }
    });
}());
</script>
</body>
</html>`;
    }

    /** Tear this instance down but leave the panel open, for the next Play to adopt. */
    private release(): vscode.WebviewPanel {
        if (GamePanel.current === this) { GamePanel.current = undefined; }
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
        return this.panel;
    }

    dispose(): void {
        this.disposables.forEach(d => d.dispose());
        this.disposables = [];
    }
}
