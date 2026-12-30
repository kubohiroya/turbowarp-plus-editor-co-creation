// SPDX-License-Identifier: MPL-2.0
//
// 配る形を作る：`dist/`（ESM と型）と、読み取り器の `dist/zxing_reader.wasm`。`--test-page` で、ブラウザーの試験のページ
// `dist/test-page/`（固定版の scratch-vm と scratch-blocks、workspace-hub の本物の Worker）も作る。
//   node scripts/build.ts [--test-page]

import {build, type PluginBuild} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const require = createRequire(import.meta.url);

function buildPackage(): void {
    rmSync(at('dist'), {recursive: true, force: true});
    execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', at('tsconfig.build.json')], {stdio: 'inherit'});
    cpSync(at('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'), at('dist/zxing_reader.wasm'));
}

const SCRATCH_BLOCKS_FILES = ['blockly_compressed_vertical.js', 'blocks_compressed.js', 'blocks_compressed_vertical.js', 'msg/messages.js'];
async function buildTestPage(): Promise<void> {
    const out = at('dist/test-page/');
    mkdirSync(out, {recursive: true});
    // Loader requests of webpack (fonts and the like) and Node built-ins are not needed to edit blocks.
    const stubs = {
        name: 'stubs',
        setup(b: PluginBuild) {
            b.onResolve({filter: /!/}, args => ({path: args.path, namespace: 'stub'}));
            b.onResolve({filter: /^(stream|fs|path|crypto|module)$/}, args => ({path: args.path, namespace: 'stub'}));
            b.onLoad({filter: /.*/, namespace: 'stub'}, () => ({contents: 'module.exports = "";', loader: 'js'}));
        }
    };
    await build({
        entryPoints: [at('test/browser/vendor-entry.cjs')], bundle: true, platform: 'browser', format: 'iife',
        outfile: out + 'vendor.js', define: {global: 'globalThis', 'process.env.NODE_ENV': '"production"'},
        loader: {'.png': 'dataurl', '.svg': 'text', '.wav': 'binary', '.mp3': 'binary'}, plugins: [stubs], logLevel: 'error'
    });
    await build({
        entryPoints: [at('test/browser/page-entry.ts')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022',
        // workspace-hub が、workbench のあるページでだけ読むもの
        external: ['@kubohiroya/turbowarp-plus-editor-workbench/*'], outfile: out + 'page.js', logLevel: 'warning'
    });
    const blocks = require.resolve('scratch-blocks/package.json').replace(/package\.json$/, '');
    for (const file of [...SCRATCH_BLOCKS_FILES, 'media']) cpSync(blocks + file, out + 'scratch-blocks/' + file, {recursive: true});
    cpSync(require.resolve('@kubohiroya/turbowarp-plus-editor-workspace-hub/hub-worker.js'), out + 'hub-worker.js');
    cpSync(at('dist/zxing_reader.wasm'), out + 'zxing_reader.wasm');
    // 枠の見た目は、製品ではエディターが読み込む
    cpSync(require.resolve('@kubohiroya/turbowarp-plus-editor-windows/styles.css'), out + 'windows.css');
    writeFileSync(out + 'index.html', [
        '<!doctype html><meta charset="utf-8"><title>co-creation test tab</title>',
        '<link rel="stylesheet" href="windows.css">',
        ...SCRATCH_BLOCKS_FILES.map(file => `<script src="scratch-blocks/${file}"></script>`),
        '<script src="vendor.js"></script>',
        '<script type="module" src="page.js"></script>', ''
    ].join('\n'));
}

buildPackage();
if (process.argv.includes('--test-page')) await buildTestPage();
