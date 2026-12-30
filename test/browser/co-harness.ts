// SPDX-License-Identifier: MPL-2.0
//
// 共同編集の試験の補助。人ごとにブラウザーのコンテキストを分け（SharedWorker と IndexedDB が別になる）、
// それぞれ2枚のタブを開く。どのタブも固定版の scratch-vm と scratch-blocks の実物を持つ。

import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import type {Page} from 'playwright';
import type {CoPage} from './page-api.ts';
import {EXCHANGE_MS, hubPage, inPage, poll, type TestEnvironment} from './harness.ts';

export interface Pair {
    /** The host's tabs and the guest's; the first of each is the bridge and is in front. */
    a1: Page; a2: Page; b1: Page; b2: Page;
    /** Those still open, when some were closed. */
    open?: Page[];
}
export const gateOf = (page: Page) => inPage(page, api => api.gate(), null);
export async function toFront(page: Page, from?: Page): Promise<void> {
    if (from) await inPage(from, api => api.setPageFront(false), null);
    await inPage(page, api => api.setPageFront(true), null);
    await poll(() => gateOf(page), state => state === 'editable', 5000, 'the front tab editable');
}

/** The guest has received the host's project; nobody has any target. `prepare` runs in each tab before they connect. */
export async function twoPeople(env: TestEnvironment, t: TestContext, id: string, prepare?: (api: CoPage) => void): Promise<Pair> {
    const [[a1, a2], [b1, b2]] = await Promise.all((['host', 'guest'] as const).map(async side => {
        const context = await env.newContext(t);
        const tabs = [await hubPage(env, context, id), await hubPage(env, context, id)];
        if (side === 'host') await inPage(tabs[0], api => api.host(), null);
        if (prepare) for (const tab of tabs) await inPage(tab, prepare, null);
        await toFront(tabs[0]);
        return tabs;
    }));
    await pairUp(a1, b1, [a1, a2, b1, b2], [b1, b2]);
    for (const page of [a2, b1, b2]) await poll(() => inPage(page, api => !!api.state() && api.gate() !== undefined, null), Boolean, 8000, 'in the room');
    return {a1, a2, b1, b2};
}
/** Connects two tabs with WebRTC; the test carries the offer and the answer, as the QR codes do. */
export async function pairUp(a: Page, b: Page, all: Page[], guests: Page[] = []): Promise<void> {
    for (const page of all) await inPage(page, (api, arg) => api.lines(arg), guests.includes(page));
    const offer = await inPage(a, api => api.line('offer'), null);
    const answer = await inPage(b, (api, arg) => api.line('answer', arg), offer);
    await inPage(a, (api, arg) => api.line('accept', arg), answer);
    for (const page of [a, b]) await poll(() => inPage(page, api => api.state()!.linked, null), Boolean, EXCHANGE_MS, 'the other side answers');
}
export const linesOf = (page: Page) => inPage(page, api => api.lineList(), null);
export async function own(page: Page, targetName: string): Promise<void> {
    await inPage(page, (api, arg) => api.take(arg), targetName);
    await poll(() => inPage(page, (api, arg) => {
        const room = api.state()!;
        return room.owners[api.keyOf(arg)] === room.side;
    }, targetName), Boolean, 5000, `${targetName} taken`);
}

/** All that should be equal in every tab: the VM's summary and block positions, the drawing order. */
export const everything = (page: Page) => inPage(page, api => {
    const {vm} = api.instance();
    const originals = (list: any[]) => list.filter(t => t.isOriginal);
    return {
        summary: api.summary(),
        positions: Object.fromEntries(originals(vm.runtime.targets).map(t => [t.getName(), Object.values(t.blocks._blocks as Record<string, any>)
            .filter(b => b.topLevel).map(b => [b.id, Math.round(b.x), Math.round(b.y)]).sort()])),
        layers: originals(vm.runtime.executableTargets).map(t => t.getName())
    };
}, null);
/** The shown workspace has the blocks its VM has. */
export const shownIsVm = (page: Page) => inPage(page, api => {
    const {vm, ws} = api.instance();
    return JSON.stringify(ws.getAllBlocks().map((b: any) => b.id).sort()) === JSON.stringify(Object.keys(vm.editingTarget.blocks._blocks).sort());
}, null);

export async function allSame(pair: Pair, timeoutMs = 8000) {
    const pages = pair.open ?? [pair.a1, pair.a2, pair.b1, pair.b2];
    for (const page of pages) await inPage(page, api => api.idle(), null);
    let all: Awaited<ReturnType<typeof everything>>[] = [];
    let since = 0;
    // 一致した後も、遅れて届くものがないか少し見る
    await poll(async () => {
        const rooms = await Promise.all(pages.map(page => inPage(page, api => api.state()!.waiting, null)));
        all = await Promise.all(pages.map(everything));
        const same = rooms.every(n => n === 0) && all.every(each => isDeepStrictEqual(each, all[0]));
        since = same ? since || Date.now() : 0;
        return since > 0 && Date.now() - since > 200;
    }, Boolean, timeoutMs, 'the tabs the same').catch(error => {
        all.forEach((each, i) => assert.deepEqual(each, all[0], `tab ${i + 1} differs from the first`));
        throw error;
    });
    for (const page of pages) assert.ok(await shownIsVm(page), 'the shown blocks are the VM\'s');
    return all[0];
}

/** Types blocks and values into the shown target for a while: `count` new blocks, each changed and moved. */
export const busy = (page: Page, prefix: string, count: number) => inPage(page, async (api, arg) => {
    const {ws} = api.instance();
    const Blockly = (globalThis as any).Blockly;
    for (let i = 0; i < arg.count; i++) {
        const id = `${arg.prefix}${i}`;
        Blockly.Xml.domToWorkspace(Blockly.Xml.textToDom(`<xml><block type="motion_turnright" id="${id}" x="40" y="${200 + i * 60}">` +
            `<value name="DEGREES"><shadow type="math_number" id="${id}-n"><field name="NUM">15</field></shadow></value></block></xml>`), ws);
        await new Promise(resolve => setTimeout(resolve, 7));
        ws.getBlockById(`${id}-n`).setFieldValue(String(100 + i), 'NUM');
        if (i % 3 === 0) ws.getBlockById(id).moveBy(20, 10);
        if (i % 4 === 3) ws.getBlockById(`${arg.prefix}${i - 1}`).dispose();
        await new Promise(resolve => setTimeout(resolve, 7));
    }
}, {prefix, count});
export const show = (page: Page, name: string) => inPage(page, async (api, arg) => {
    const {vm, target} = api.instance();
    vm.setEditingTarget(target(arg).id);
    await api.settle();
}, name);

/** The owner panel: what each row says, and its buttons (`-` before one that cannot be pressed). */
export const ownerRows = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.tw-plus-co-creation-owner__row')].map(row =>
    [row.querySelector('span')!.textContent!, ...[...row.querySelectorAll('button')].map(each => (each.disabled ? '-' : '') + each.textContent)]));
/** Presses the button of the owner panel, once it can be pressed. */
export async function ownerPress(page: Page, label: string): Promise<void> {
    await poll(() => page.evaluate(text => {
        const button = [...document.querySelectorAll<HTMLButtonElement>('.tw-plus-co-creation-owner button')].find(each => each.textContent === text && !each.disabled);
        button?.click();
        return !!button;
    }, label), Boolean, 5000, `pressed ${label}`);
}
