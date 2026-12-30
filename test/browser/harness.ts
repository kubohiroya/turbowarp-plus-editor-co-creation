// SPDX-License-Identifier: MPL-2.0
//
// ブラウザーの試験の補助：`node scripts/build.ts --test-page` が作った dist/test-page/ を小さな HTTP サーバーで配り、Playwright の
// ヘッドレスの Chromium で開く。前面はページの中で模し、実際のマウスや画面は使わない。

import {after, before, type TestContext} from 'node:test';
import {createReadStream, existsSync, statSync} from 'node:fs';
import {createServer, type Server} from 'node:http';
import {extname, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page} from 'playwright';
import type {CoPage} from './page-api.ts';


const root = fileURLToPath(new URL('../../dist/test-page/', import.meta.url));
const types: Record<string, string> = {'.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png',
    '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.cur': 'image/x-icon', '.json': 'application/json', '.wasm': 'application/wasm'};

function fileOf(path: string): string | undefined {
    const relative = normalize(decodeURIComponent(path === '/' ? '/index.html' : path)).replace(/^[/\\]+/, '');
    if (relative.startsWith('..')) return undefined;
    const file = root + relative;
    return existsSync(file) && statSync(file).isFile() ? file : undefined;
}

export interface TestEnvironment {
    base: string;
    browser: Browser;
    newContext(t: TestContext, options?: BrowserContextOptions): Promise<BrowserContext>;
    tab(browserContext: BrowserContext): Promise<Page>;
}

export function useBrowser(): () => TestEnvironment {
    let server: Server | undefined;
    let environment: TestEnvironment | undefined;
    before(async () => {
        if (!existsSync(root + 'page.js')) {
            throw new Error('dist/test-page is missing: run `node scripts/build.ts --test-page` first');
        }
        server = createServer((request, response) => {
            const file = fileOf((request.url ?? '/').split('?')[0]);
            if (!file) {
                response.writeHead(404).end();
                return;
            }
            response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store'});
            createReadStream(file).pipe(response);
        });
        await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
        const browser = await chromium.launch();
        environment = {
            base, browser,
            async newContext(t, options) {
                const created = await browser.newContext(options);
                t.after(() => created.close());
                return created;
            },
            async tab(browserContext) {
                const page = await browserContext.newPage();
                await page.goto(base);
                await page.waitForFunction(() => 'coTest' in globalThis);
                return page;
            }
        };
    });
    after(async () => {
        await environment?.browser.close();
        await new Promise(resolve => server ? server.close(resolve) : resolve(undefined));
    });
    return () => {
        if (!environment) throw new Error('the browser environment is not ready');
        return environment;
    };
}

/**
 * Runs `body(api, arg)` in the page, with `api` the page's `window.coTest`. `body` is sent as its source, so it may
 * use only `api`, `arg` and the page's globals (`Blockly`), not anything of the test file. Errors thrown in the page
 * reject with their name and message.
 */
export async function inPage<A, R>(page: Page, body: (api: CoPage, arg: A) => R | Promise<R>, arg: A): Promise<Awaited<R>> {
    return await page.evaluate(async ([source, value]) => {
        const run = new Function('api', 'arg', `return (${source})(api, arg);`) as (api: unknown, arg: unknown) => unknown;
        return await run((globalThis as unknown as {coTest: unknown}).coTest, value);
    }, [body.toString(), arg] as [string, unknown]) as Awaited<R>;
}

/** The most to wait for codes to be exchanged, or a project to come in: how long that takes depends on the machine (docs/design.ja.md). */
export const EXCHANGE_MS = 50_000;

/** Polls `read` (in real time) until `done` holds; returns the last value. */
export async function poll<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs: number, what: string): Promise<T> {
    const end = Date.now() + timeoutMs;
    for (;;) {
        const value = await read();
        if (done(value)) return value;
        if (Date.now() > end) throw new Error(`poll: ${what} did not happen within ${timeoutMs}ms (last: ${JSON.stringify(value)})`);
        await new Promise(resolve => setTimeout(resolve, 25));
    }
}

/** A page with the small project, shared through the real worker under this url id. */
export async function hubPage(env: TestEnvironment, browserContext: BrowserContext, urlProjectId: string, toolbox?: string): Promise<Page> {
    const page = await env.tab(browserContext);
    await inPage(page, async (api, arg) => {
        await api.createInstance(arg.toolbox);
        await api.start(arg.urlProjectId);
        await api.loadProject();
    }, {urlProjectId, toolbox});
    await poll(() => inPage(page, api => api.ready(), null), Boolean, 10_000, 'the project shared');
    return page;
}
