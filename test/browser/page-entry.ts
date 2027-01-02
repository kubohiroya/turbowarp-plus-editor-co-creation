// SPDX-License-Identifier: MPL-2.0
//
// 試験のページ：固定版の scratch-vm と scratch-blocks に、workspace-hub を製品と同じ公開の口だけで結び、`window.coTest` を出す。
// 前面・作品・VM の結線は、workspace-hub の試験のページと同じもの。

import {
    shareSessionOf,
    attachWorkspaceHub, coCreationRoom, editGateOf, installWorkspaceHub, withSaveArbitration, workspaceHubReady, type CoCreationRoom,
    type PreparedSave, type TargetKey
} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {attachCoCreation, createCoCreationHome, createDecoder, type CoCreation} from '../../src/index.ts';
import {createLines, type Lines} from '../../src/lines.ts';
import type {BlockSummary, CoPage, PageInstance, TargetSummary, VmSummary} from './page-api.ts';

declare const VirtualMachine: any;
declare const ScratchStorage: any;
declare const Blockly: any;
declare const vmModules: {loadCostume: unknown; loadSound: unknown};

const workerUrl = new URL('/hub-worker.js', location.href);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const settle = async () => {
    await tick();
    await tick();
};

/* --- the front of this page, imitated ---------------------------------------------------------------------------- */

// Headless pages all report themselves shown and focused. Each page starts in the back; the tests bring one forward.
let pageFront = false;
let pageShown = false;
Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => (pageShown ? 'visible' : 'hidden')});
Object.defineProperty(document, 'hidden', {configurable: true, get: () => !pageShown});
document.hasFocus = () => pageFront;

function setPageFront(front: boolean, shown = front): void {
    if (front === pageFront && shown === pageShown) return;
    pageFront = front;
    pageShown = shown;
    if (front) {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new FocusEvent('focus'));
    } else {
        window.dispatchEvent(new FocusEvent('blur'));
        document.dispatchEvent(new Event('visibilitychange'));
    }
}

/* --- assets and the small project -------------------------------------------------------------------------------- */

const svgText = (color: string, pad = 0) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${color}"/>` +
    `${pad > 0 ? `<!--${'x'.repeat(pad)}-->` : ''}</svg>`;

function svgAsset(storage: any, color: string, pad = 0): {assetId: string; md5ext: string; data: Uint8Array} {
    const data = new TextEncoder().encode(svgText(color, pad));
    const asset = storage.createAsset(storage.AssetType.ImageVector, 'svg', data, null, true);
    storage.cache(storage.AssetType.ImageVector, 'svg', data, asset.assetId);
    return {assetId: asset.assetId, md5ext: `${asset.assetId}.svg`, data};
}

const costumeOf = (a: {assetId: string; md5ext: string}, name: string) =>
    ({name, assetId: a.assetId, md5ext: a.md5ext, dataFormat: 'svg', rotationCenterX: 5, rotationCenterY: 5});

const targetJson = (isStage: boolean, name: string, extra: Record<string, unknown>) => ({
    isStage, name, variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0, sounds: [], volume: 100,
    layerOrder: isStage ? 0 : 1,
    ...(isStage ? {tempo: 60, videoTransparency: 50, videoState: 'on', textToSpeechLanguage: null}
        : {visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around'}),
    ...extra
});

/**
 * Stage (backdrop, global variable `gv` with a monitor), Sprite1 (costumes c1 and c2, local variable `lv`, a script
 * "when flag clicked → switch costume to c2 → forever", and a lone `move (10) steps` with the ids `move` and
 * `move-n`) and Sprite2 (one costume, no blocks).
 */
function smallProject(storage: any): string {
    const [red, blue, green, white] = ['red', 'blue', 'green', 'white'].map(color => svgAsset(storage, color));
    const blocks: Record<string, unknown> = {
        hat: {opcode: 'event_whenflagclicked', next: 'switch', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0},
        switch: {opcode: 'looks_switchcostumeto', next: 'forever', parent: 'hat', inputs: {COSTUME: [1, 'switch-menu']}, fields: {}, shadow: false, topLevel: false},
        'switch-menu': {opcode: 'looks_costume', next: null, parent: 'switch', inputs: {}, fields: {COSTUME: ['c2', null]}, shadow: true, topLevel: false},
        forever: {opcode: 'control_forever', next: null, parent: 'switch', inputs: {}, fields: {}, shadow: false, topLevel: false},
        move: {opcode: 'motion_movesteps', next: null, parent: null, inputs: {STEPS: [1, 'move-n']}, fields: {}, shadow: false, topLevel: true, x: 300, y: 0},
        'move-n': {opcode: 'math_number', next: null, parent: 'move', inputs: {}, fields: {NUM: ['10', null]}, shadow: true, topLevel: false}
    };
    return JSON.stringify({
        targets: [
            targetJson(true, 'Stage', {costumes: [costumeOf(white, 'backdrop1')], variables: {gv: ['gv', 0]}}),
            targetJson(false, 'Sprite1', {costumes: [costumeOf(red, 'c1'), costumeOf(blue, 'c2')], variables: {lv: ['lv', 0]}, blocks, layerOrder: 1}),
            targetJson(false, 'Sprite2', {costumes: [costumeOf(green, 'g1')], layerOrder: 2, x: 50})
        ],
        monitors: [{id: 'gv', mode: 'default', opcode: 'data_variable', params: {VARIABLE: 'gv'}, spriteName: null, value: 0,
            width: 0, height: 0, x: 5, y: 5, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true}],
        extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: ''}
    });
}

/* --- the VM and its workspace, as the GUI wires them ------------------------------------------------------------- */

let main: PageInstance | null = null;
function instance(): PageInstance {
    if (!main) throw new Error('createInstance first');
    return main;
}

function originalTarget(vm: any, name: string): any {
    const target = vm.runtime.targets.find((t: any) => t.isOriginal && t.getName() === name);
    if (!target) throw new Error(`no target ${name}`);
    return target;
}

async function createInstance(toolbox?: string): Promise<void> {
    const vm = new VirtualMachine();
    const storage = new ScratchStorage();
    vm.attachStorage(storage);
    const div = document.createElement('div');
    div.id = 'blocks-main';
    div.style.cssText = 'width:800px;height:600px';
    document.body.append(div);
    const ws = Blockly.inject(div, {media: 'scratch-blocks/media/', toolbox: toolbox ?? '<xml></xml>', zoom: {startScale: 0.675}});
    const listener = vm.blockListener;
    vm.on('workspaceUpdate', (data: {xml: string}) => {
        ws.removeChangeListener(listener);
        Blockly.Xml.clearWorkspaceAndLoadFromXml(Blockly.Xml.textToDom(data.xml), ws);
        ws.addChangeListener(listener);
    });
    ws.addChangeListener(listener);
    main = {vm, ws, storage, target: (name: string) => originalTarget(vm, name)};
    vm.start();
}

async function loadProject(): Promise<void> {
    const {vm, storage} = instance();
    await vm.loadProject(smallProject(storage));
    vm.setEditingTarget(originalTarget(vm, 'Sprite1').id);
    await settle();
}

function summary(): VmSummary {
    const {vm} = instance();
    const blocksOf = (target: any): Record<string, BlockSummary> => {
        const all = target.blocks._blocks as Record<string, any>;
        return Object.fromEntries(Object.keys(all).sort().map(id => {
            const block = all[id];
            return [id, {
                opcode: block.opcode, parent: block.parent ?? null, next: block.next ?? null, topLevel: !!block.topLevel, shadow: !!block.shadow,
                fields: Object.fromEntries(Object.entries(block.fields as Record<string, {value: unknown}>).map(([k, f]) => [k, f.value])),
                inputs: Object.fromEntries(Object.entries(block.inputs as Record<string, {block: string | null; shadow: string | null}>)
                    .map(([k, input]) => [k, [input.block, input.shadow]]))
            } satisfies BlockSummary];
        }));
    };
    const targets: TargetSummary[] = vm.runtime.targets.filter((t: any) => t.isOriginal).map((t: any) => ({
        name: t.getName(), isStage: t.isStage,
        ...(t.isStage ? {} : {x: t.x, y: t.y, direction: t.direction, size: t.size, visible: t.visible, draggable: t.draggable, rotationStyle: t.rotationStyle}),
        currentCostume: t.currentCostume,
        costumes: t.getCostumes().map((c: any) => ({name: c.name, md5ext: c.md5 ?? `${c.assetId}.${c.dataFormat}`})),
        sounds: t.getSounds().map((s: any) => ({name: s.name, md5ext: s.md5 ?? `${s.assetId}.${s.dataFormat}`})),
        variables: Object.fromEntries(Object.entries(t.variables as Record<string, any>).filter(([, v]) => v.type !== 'broadcast_msg')
            .sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, v]) => [id, [v.name, v.type, v.value]])),
        blocks: blocksOf(t)
    }));
    const monitors = Object.fromEntries([...vm.runtime._monitorState.values()].map((m: any) =>
        [m.id, {visible: !!m.visible, x: m.x, y: m.y, mode: m.mode}]));
    return {
        targets, monitors,
        settings: {
            framerate: vm.runtime.frameLoop.framerate, interpolation: !!vm.runtime.interpolationEnabled,
            stageWidth: vm.runtime.stageWidth, stageHeight: vm.runtime.stageHeight, runtimeOptions: {...vm.runtime.runtimeOptions}
        }
    };
}

/* --- co-creation ------------------------------------------------------------------------------------------------- */

function holdSends() {
    const original = RTCDataChannel.prototype.send as (this: RTCDataChannel, data: unknown) => void;
    let waiting: (() => void)[] | null = null;
    RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: unknown) {
        if (waiting) waiting.push(() => { if (this.readyState === 'open') original.call(this, data); });
        else original.call(this, data);
    } as typeof RTCDataChannel.prototype.send;
    return {cut(cut: boolean) {
        const go = waiting;
        waiting = cut ? waiting ?? [] : null;
        if (!cut) go?.forEach(each => each());
    }};
}

let urlId: string | null = null;
let fileHandle: FileSystemFileHandle | null = null;
let guiChanged: (() => void) | null = null;
let coCreation: CoCreation | null = null;
let lines: Lines | null = null;
let held: ReturnType<typeof holdSends> | null = null;
let known: CoCreationRoom | null = null;
const refusals: string[] = [];
const notices: string[] = [];
let waitCursors = 0;
let progress: [number, number] = [0, 0];
const log = (message: string, detail?: unknown) => console.warn(message, detail);
const peer = {pingMs: 200, silenceMs: 1200};

function room(): CoCreationRoom {
    const now = coCreationRoom(instance().vm);
    if (!now) throw new Error('the project is not shared');
    if (now !== known) {
        known = now;
        now.onResult((_work, end) => { if ('refused' in end) refusals.push(end.refused); });
        now.onWork(() => { for (const {sent = 0, total = 0} of now.works()) if (total && sent >= progress[0]) progress = [sent, total]; });
    }
    return now;
}
function keyOf(name: string): TargetKey {
    const found = room().targets().find(target => target.name === name);
    if (!found) throw new Error(`no key for ${name}`);
    return found.key;
}
const joining = () => coCreationRoom(instance().vm)?.works().find(({what}) => what === 'join');

const api: CoPage = {
    createInstance, instance, loadProject, summary, settle, setPageFront, keyOf,
    spriteJson(spriteName) {
        const a = svgAsset(instance().storage, 'purple');
        return JSON.stringify(targetJson(false, spriteName, {costumes: [costumeOf(a, 'p1')], variables: {[`${spriteName}-v`]: ['nv', 0]}}));
    },
    bigSpriteJson(spriteName, bytes) {
        const {storage} = instance();
        let state = 7;
        const noise = Array.from({length: bytes}, () => {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            return String.fromCharCode(97 + (state >> 16) % 26);
        }).join('');
        const data = new TextEncoder().encode(svgText('teal').replace('</svg>', `<!--${noise}--></svg>`));
        const asset = storage.createAsset(storage.AssetType.ImageVector, 'svg', data, null, true);
        storage.cache(storage.AssetType.ImageVector, 'svg', data, asset.assetId);
        const big = {assetId: asset.assetId as string, md5ext: `${asset.assetId}.svg`, data};
        return JSON.stringify(targetJson(false, spriteName, {costumes: [costumeOf(big, 'big')]}));
    },
    async start(urlProjectId) {
        urlId = urlProjectId;
        const {vm} = instance();
        const replaceProject = async (json: string) => {
            vm.quit();
            await vm.loadProject(json);
        };
        installWorkspaceHub(vm, {
            document, workerUrl, readFileHandle: () => fileHandle, readFolderHandle: () => null, readUrlProjectId: () => urlId,
            readTitle: () => 'Project', subscribe: listener => {
                guiChanged = listener;
                return () => {};
            }, getLocale: () => 'en', vmModules, replaceProject, setProjectChanged: () => {}
        });
        await workspaceHubReady(document);
        attachWorkspaceHub({
            vm, document, getBlockly: async () => Blockly,
            // 待ちの表示は workbench のもの。ここでは数えるだけ
            internals: {commandStatus: {
                waitCursor(until: Promise<void>) {
                    waitCursors++;
                    void until.then(() => { waitCursors--; });
                },
                notice: (text: string) => { notices.push(text); }
            }}
        } as Parameters<typeof attachWorkspaceHub>[0]);
    },
    ready: () => !!coCreationRoom(instance().vm)?.targets().length,
    gate: () => editGateOf(instance().vm)?.state(),
    idle: () => room().idle(),
    state: () => room().state(),
    async host() {
        await room().host();
        // 試験では、だれの担当でもないところから始める
        for (const {key} of room().targets()) await room().give(key, null);
    },
    async take(name) {
        const answer = await room().take(keyOf(name));
        if (!answer.ok) throw new Error(answer.error.message);
    },
    remove: person => room().remove(person),
    give: name => room().give(keyOf(name), room().state()!.people[0].id),
    refusals: () => [...refusals],
    status() {
        const join = joining();
        return {
            cursor: waitCursors, notices: [...notices], sent: progress, joining: join ? [join.sent ?? 0, join.total ?? 0] : null,
            line: [...document.querySelectorAll<HTMLElement>('.tw-plus-workspace-hub-command')].filter(each => !each.hidden).map(each => each.textContent).join()
        };
    },
    tiles() {
        for (const target of instance().vm.runtime.targets) {
            const tile = document.createElement('div');
            tile.className = 'sprite-selector-item_sprite-selector-item_x1';
            tile.innerHTML = '<div class="sprite-selector-item_sprite-name_x2"></div>';
            tile.firstElementChild!.textContent = target.getName();
            document.body.append(tile);
        }
    },
    attach(address) {
        coCreation = attachCoCreation({
            document, container: document.body, room: room(), locale: () => (globalThis as any).testLocale ?? 'ja', decode: createDecoder('/zxing_reader.wasm'),
            notice: text => { notices.push(text); }, peer, bandMs: 800, connectMs: 6000, readMs: 300, log, address, editorAddress: 'https://editor.example/editor.html?twPlusCoCreation=1'
        });
        lines = coCreation.lines;
    },
    renewCodeArea() {
        document.querySelector('#code-area')?.remove();
        const area = document.createElement('div');
        area.id = 'code-area';
        area.style.cssText = 'position:relative;height:200px';
        document.body.append(area);
    },
    home(address) {
        api.renewCodeArea();
        const panel = document.createElement('div');
        panel.id = 'panel';
        document.body.append(panel);
        const home = createCoCreationHome({
            vm: instance().vm, hub: {coCreationRoom, shareSessionOf}, document, container: () => document.querySelector('#code-area'),
            locale: () => (globalThis as any).testLocale ?? 'ja', decode: createDecoder('/zxing_reader.wasm'), notice: text => { notices.push(text); }, peer, bandMs: 800, connectMs: 6000, readMs: 300, log, address, editorAddress: 'https://editor.example/editor.html?twPlusCoCreation=1'
        });
        home.mount(panel);
    },
    async openOther() {
        urlId = null;
        await loadProject();
    },
    async saveFile(name) {
        const folder = await navigator.storage.getDirectory();
        const handle = await folder.getFileHandle(name, {create: true});
        const {vm} = instance();
        const inner = async (): Promise<PreparedSave> => ({assertCurrent() {}, serialize: run => run(), commit() {}});
        const prepared = await withSaveArbitration(inner)(vm, run => run(), () => true, {kind: 'handle', handle});
        prepared!.assertCurrent();
        const writable = await handle.createWritable();
        await writable.write(prepared!.serialize(() => JSON.stringify(vm.toJSON())));
        await writable.close();
        prepared!.commit();
        // The GUI sets the handle after the write
        fileHandle = handle;
        guiChanged?.();
    },
    key: () => coCreationRoom(instance().vm)?.key,
    end() { void coCreation!.end(); },
    async pair(side, way = 'face') { await coCreation!.pair(side, way ?? undefined); },
    lines(guest) {
        if (!lines) lines = createLines({room: room(), window, guest, peer, log});
        else if (guest) lines.receive();
    },
    async line(step, text = '') {
        if (step === 'accept') await lines!.accept(text);
        return step === 'offer' ? lines!.offer() : step === 'answer' ? lines!.answer(text) : '';
    },
    lineList: () => lines?.list() ?? [],
    over: () => lines!.over(),
    closeLines() { lines!.closeAll(); },
    dropLines() {
        lines?.dispose();
        lines = null;
    },
    cut(cut) {
        held ??= holdSends();
        held.cut(cut);
    },
    whenGot(bytes, what) {
        const off = room().onWork(() => {
            if ((joining()?.sent ?? 0) < bytes) return;
            off();
            what();
        });
    }
};
(globalThis as unknown as {coTest: CoPage}).coTest = api;
