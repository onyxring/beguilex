/**
 * previewServer.ts
 * Serves the web package from memory while the author works on it, and keeps open pages current:
 * a CSS change in web/ is swapped into the page in place (the game keeps running), any other change
 * in web/ or a rebuilt story reloads it. Glulx games autosave in the preview, so a reload of the
 * page resumes the game; a rebuilt story starts afresh (its saves no longer fit it).
 * The reload script is added here only: exported pages never carry it. No VS Code dependency.
 */

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { buildWebFiles, PackageOptions } from './packageWeb';

const PREVIEW_PATH = '/__bgl/';

const MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
    '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm',
};

// Runs in the page before the game starts. Glulx autosaves so a reload resumes; after a story
// rebuild the page reloads with autosave cleared once, so the new story starts from the beginning.
const CLIENT_SCRIPT = `(function () {
    var fresh = sessionStorage.getItem('bglPreviewFresh') === '1';
    sessionStorage.removeItem('bglPreviewFresh');
    window.bglGameOptions = { do_vm_autosave: true, clear_vm_autosave: fresh };
    var events = new EventSource('${PREVIEW_PATH}events');
    events.addEventListener('css', function (e) {
        var links = document.querySelectorAll('link[rel="stylesheet"]');
        for (var i = 0; i < links.length; i++) {
            var href = links[i].getAttribute('href').split('?')[0];
            if (href.replace(/^\\.?\\//, '') === e.data) { links[i].setAttribute('href', href + '?v=' + Date.now()); }
        }
    });
    events.addEventListener('reload', function () { location.reload(); });
    events.addEventListener('story', function () { sessionStorage.setItem('bglPreviewFresh', '1'); location.reload(); });
}());`;

export interface PreviewOptions extends PackageOptions {
    network?: boolean;                 // listen on every interface (phones on the local network), not just this machine
    port?: number;                     // default: the first free port from 8810
    log?: (line: string) => void;
}

export class PreviewServer {
    private files = new Map<string, Buffer>();
    private clients = new Set<http.ServerResponse>();
    private server?: http.Server;
    private watcher?: fs.FSWatcher;
    private pending = new Map<string, NodeJS.Timeout>();
    private _port = 0;
    webDir?: string;

    constructor(private o: PreviewOptions) {}

    get port(): number { return this._port; }
    get sourcePath(): string | undefined { return this.o.sourcePath; }

    /** The addresses the page is served at: this machine first, then the local network if it is open to it. */
    urls(): string[] {
        const out = [`http://localhost:${this._port}/`];
        if (this.o.network) {
            for (const list of Object.values(os.networkInterfaces())) {
                for (const a of list ?? []) {
                    if (a.family === 'IPv4' && !a.internal) { out.push(`http://${a.address}:${this._port}/`); }
                }
            }
        }
        return out;
    }

    async start(): Promise<void> {
        this.rebuild();
        this.server = http.createServer((req, res) => this.handle(req, res));
        const host = this.o.network ? '0.0.0.0' : '127.0.0.1';
        let port = this.o.port ?? 8810;
        for (;;) {
            try {
                await new Promise<void>((resolve, reject) => {
                    this.server!.once('error', reject);
                    this.server!.listen(port, host, () => { this.server!.off('error', reject); resolve(); });
                });
                break;
            } catch (e) {
                if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || this.o.port || port > 8899) { throw e; }
                port++;
            }
        }
        this._port = port;
        this.watch();
    }

    /** The story was rebuilt: serve the new one and restart open pages. */
    storyChanged(storyPath?: string): void {
        if (storyPath) { this.o.storyPath = storyPath; }
        if (this.tryRebuild()) { this.send('story', ''); }
    }

    stop(): void {
        this.watcher?.close();
        for (const t of this.pending.values()) { clearTimeout(t); }
        for (const c of this.clients) { c.end(); }
        this.clients.clear();
        this.server?.close();
    }

    private rebuild(): void {
        const r = buildWebFiles(this.o);
        this.webDir = r.webDir;
        if (r.templateCreated && r.webDir) { this.o.log?.(`Created the web page ${path.join(r.webDir, 'index.html')}: edit it to change the page.`); }
        this.files = new Map(r.files);
    }

    private tryRebuild(): boolean {
        try { this.rebuild(); return true; }
        catch (e) { this.o.log?.(`Web preview: ${e instanceof Error ? e.message : String(e)}`); return false; }
    }

    // Editors save in bursts (write, rename, touch): one update per file per quiet moment.
    private watch(): void {
        if (!this.webDir) { return; }
        const dir = this.webDir;
        this.watcher = fs.watch(dir, { recursive: true }, (_event, name) => {
            if (!name) { return; }
            const rel = name.toString().split(path.sep).join('/');
            if (rel.split('/').some(part => part.startsWith('.'))) { return; }
            clearTimeout(this.pending.get(rel));
            this.pending.set(rel, setTimeout(() => {
                this.pending.delete(rel);
                if (!this.tryRebuild()) { return; }
                if (rel.toLowerCase().endsWith('.css') && this.files.has(rel)) { this.send('css', rel); }
                else { this.send('reload', rel); }
            }, 120));
        });
    }

    private send(event: string, data: string): void {
        for (const c of this.clients) { c.write(`event: ${event}\ndata: ${data}\n\n`); }
    }

    private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
        const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
        if (url === `${PREVIEW_PATH}events`) {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
            res.write(': connected\n\n');
            this.clients.add(res);
            req.on('close', () => this.clients.delete(res));
            return;
        }
        if (url === `${PREVIEW_PATH}client.js`) { return this.reply(res, 200, MIME['.js'], Buffer.from(CLIENT_SCRIPT)); }

        const rel = url === '/' || url.endsWith('/') ? `${url.slice(1)}index.html` : url.slice(1);
        let body = this.files.get(rel);
        if (!body) { return this.reply(res, 404, MIME['.txt'], Buffer.from(`Not found: ${url}\n`)); }
        if (rel === 'index.html') { body = withClient(body); }
        this.reply(res, 200, MIME[path.extname(rel).toLowerCase()] ?? 'application/octet-stream', body);
    }

    private reply(res: http.ServerResponse, status: number, type: string, body: Buffer): void {
        res.writeHead(status, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
        res.end(body);
    }
}

/** The page with the preview's script first in its head, so it runs before the game starts. */
function withClient(page: Buffer): Buffer {
    const html = page.toString('utf8');
    const tag = `<script src="${PREVIEW_PATH}client.js"></script>`;
    const head = html.match(/<head[^>]*>/i);
    return Buffer.from(head ? html.replace(head[0], `${head[0]}\n${tag}`) : tag + html);
}

// ── command line ─────────────────────────────────────────────────────────────
//   node out/web/previewServer.js <story file> [--source <file>] [--web <folder>] [--network] [--port <n>]

if (require.main === module) {
    const args = process.argv.slice(2);
    const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
    const opt = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
    const network = flag('--network'), source = opt('--source'), web = opt('--web'), port = opt('--port');
    const storyPath = args[0];
    if (!storyPath) {
        console.error('usage: node previewServer.js <story file> [--source <file>] [--web <folder>] [--network] [--port <n>]');
        process.exit(2);
    }
    const server = new PreviewServer({
        storyPath: path.resolve(storyPath),
        sourcePath: source && path.resolve(source),
        webDir: web && path.resolve(web),
        nodeModules: path.join(__dirname, '..', '..', 'node_modules'),
        network, port: port ? Number(port) : undefined,
        log: (l) => console.log(l),
    });
    server.start().then(() => {
        console.log(server.urls().join('\n'));
        // A story file rebuilt outside the preview (beguiler from a terminal) restarts the page too.
        fs.watchFile(path.resolve(storyPath), { interval: 500 }, () => server.storyChanged());
    }, (e) => { console.error(String(e)); process.exit(1); });
}
