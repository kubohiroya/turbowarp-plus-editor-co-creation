// SPDX-License-Identifier: MPL-2.0
//
// 2人の共同編集を本物の WebRTC でつなぐ試験（RT、docs/design.ja.md）。同じ機械のヘッドレスのブラウザー同士で、
// QR コードで渡す offer・answer は試験が渡す。

import {describe, test} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, busy, linesOf, own, pairUp, show, toFront, twoPeople} from './co-harness.ts';
import {inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();
const linked = (page: Page) => inPage(page, api => api.state()!.linked, null);
const bridgeOf = (page: Page) => inPage(page, api => api.state()!.bridge, null);
/** The spare line is ready at this tab. */
const spare = (page: Page) => poll(() => linesOf(page), list => list.some(line => line.alive && !line.carries), 12_000, 'the spare line');
const carries = (page: Page, timeoutMs = 8000) => poll(() => linesOf(page), list => list.some(line => line.alive && line.carries), timeoutMs, 'the tab carries the project');

describe('co-creation over WebRTC', {concurrency: 2}, () => {
test('RT-01 four tabs edit over one line, and a spare line is made between the other two', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'rt01');
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    await show(b1, 'Sprite2');
    await Promise.all([busy(a1, 'a', 20), busy(b1, 'b', 20)]);
    await inPage(b1, async api => { await api.instance().vm.addSprite(api.spriteJson('New')); }, null);
    const end = await allSame(pair);
    assert.equal(end.summary.targets.length, 4);
    await Promise.all([spare(a2), spare(b2)]);
    assert.deepEqual((await Promise.all([a1, b1].map(linesOf))).map(list => list.map(line => line.carries)), [[true], [true]]);
});

test('RT-02 the tab that carries is closed while the other tab edits: the spare line takes over, and a new spare is made', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'rt02');
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    await Promise.all([spare(a2), spare(b2)]);
    await toFront(a2, a1);
    await show(a2, 'Sprite1');
    const editing = busy(a2, 'c', 40);
    const from = Date.now();
    await a1.close();
    await Promise.all([carries(a2), carries(b2)]);
    t.diagnostic(`the spare line took over after ${Date.now() - from} ms`);
    await editing;
    pair.open = [a2, b1, b2];
    assert.ok('c0' in (await allSame(pair)).summary.targets[1].blocks);
    // 今度は相手の接続役が閉じる：残った2枚で続く
    await Promise.all([spare(a2), spare(b1)]);
    await b2.close();
    await carries(b1);
    await poll(() => linked(a2), Boolean, 5000, 'linked again');
    pair.open = [a2, b1];
    await show(b1, 'Sprite2');
    await Promise.all([busy(a2, 'd', 10), busy(b1, 'e', 10)]);
    await allSame(pair);
});

test('RT-06 the closed tab is told of late: the line that took over is not taken for the spare and closed', {timeout: 90_000}, async t => {
    // 閉じたタブの知らせ（BroadcastChannel）は、線の切り替わりより後に届くことがある
    const pair = await twoPeople(environment(), t, 'rt06', () => {
        const {set} = Object.getOwnPropertyDescriptor(BroadcastChannel.prototype, 'onmessage')!;
        Object.defineProperty(BroadcastChannel.prototype, 'onmessage', {set(listener: (event: MessageEvent) => void) {
            set!.call(this, (event: MessageEvent) => {
                if (event.data?.message?.t === 'gone') setTimeout(() => listener(event), 1000);
                else listener(event);
            });
        }});
    });
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    await Promise.all([spare(a2), spare(b2)]);
    await a1.close();
    await Promise.all([carries(a2), carries(b2)]);
    await Promise.all([spare(a2), spare(b1)]);
    const id = (await linesOf(b1))[0].id;
    await b2.close();
    await carries(b1);
    // 遅れた知らせが届いた後も、代わった線のまま
    await new Promise(resolve => setTimeout(resolve, 1500));
    for (const page of [a2, b1]) {
        assert.ok(await linked(page));
        assert.deepEqual((await linesOf(page)).filter(line => line.carries).map(line => line.id), [id]);
    }
    pair.open = [a2, b1];
    await toFront(a2);
    await show(a2, 'Sprite1');
    await show(b1, 'Sprite2');
    await Promise.all([busy(a2, 'd', 10), busy(b1, 'e', 10)]);
    await allSame(pair);
});

test('RT-03 a line that carries nothing: the spare takes over; no line at all: own edits go on, and come together after', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'rt03');
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    await show(b1, 'Sprite2');
    await Promise.all([spare(a2), spare(b2)]);
    const first = await bridgeOf(a1);
    for (const page of [a1, b1]) await inPage(page, api => api.cut(true), null);
    await Promise.all([carries(a2), carries(b2)]);
    await busy(b1, 'f', 10);
    await allSame(pair);
    assert.notEqual(await bridgeOf(a1), first);

    for (const page of [a2, b2]) await inPage(page, api => api.cut(true), null);
    for (const page of [a1, b1]) await poll(() => linked(page), value => !value, 8000, 'both know');
    await Promise.all([busy(a1, 'g', 10), busy(b1, 'h', 10)]);
    const why = await inPage(b1, async api => {
        const count = api.refusals().length;
        api.instance().vm.setFramerate(77);
        await new Promise(resolve => setTimeout(resolve, 200));
        return api.refusals().slice(count);
    }, null);
    assert.deepEqual(why, ['offline']);
    for (const page of [a1, a2, b1, b2]) await inPage(page, api => api.cut(false), null);
    for (const page of [a1, b1]) await poll(() => linked(page), Boolean, 8000, 'linked again');
    const end = await allSame(pair);
    assert.ok('g0' in end.summary.targets[1].blocks && 'h0' in end.summary.targets[2].blocks);
    // 使う線は1本に落ち着く
    await poll(async () => (await Promise.all([a1, a2, b1, b2].map(linesOf))).flat().filter(line => line.carries).length, count => count === 2, 8000, 'one line');
});

test('RT-04 a sprite with a 6 MB costume: sent in parts, the other person\'s edits do not wait for it', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'rt04');
    const {a1, b1} = pair;
    await own(a1, 'Sprite1');
    await inPage(b1, api => {
        const seen: number[] = [];
        const at: number[] = [];
        Object.assign(globalThis, {seen, at, timer: setInterval(() => {
            const [sent, total] = api.status().sent;
            if (!total || seen.at(-1) === sent / total) return;
            seen.push(sent / total);
            at.push(performance.now());
        }, 5)});
    }, null);
    const from = Date.now();
    const adding = inPage(b1, async api => { await api.instance().vm.addSprite(api.bigSpriteJson('Big', 6 * 1024 * 1024)); }, null);
    // ホストの編集が、送っている間にも参加者に届く
    const editing = (async () => {
        await poll(() => inPage(b1, api => api.status().sent[0], null), sent => sent > 0, 20_000, 'sending');
        await busy(a1, 'k', 1);
        await poll(() => inPage(b1, api => 'k0' in api.summary().targets[1].blocks, null), Boolean, 20_000, 'the edit');
        return inPage(b1, api => api.status().sent, null);
    })();
    const [, [sent, total]] = await Promise.all([adding, editing]);
    t.diagnostic(`added after ${Date.now() - from} ms; ${sent} of ${total} bytes were there when the edit came`);
    assert.ok(total > 6 * 1024 * 1024);
    const at = await inPage(b1, () => (globalThis as any).at as number[], null);
    t.diagnostic(`sent in ${Math.round(at.at(-1)! - at[0])} ms`);
    const shares = await inPage(b1, () => (globalThis as any).seen as number[], null);
    assert.ok(new Set(shares.filter(share => share > 0 && share < 1)).size >= 3, 'the bar moves');
    assert.equal((await allSame(pair, 20_000)).summary.targets.length, 4);
});

test('RT-05 every line is lost: paired again by a new code, and both sides have what the other did', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'rt05');
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    await show(b1, 'Sprite2');
    await allSame(pair);
    for (const page of [a1, a2, b1, b2]) await inPage(page, api => api.dropLines(), null);
    for (const page of [a1, b1]) await poll(() => linked(page), value => !value, 8000, 'both know');
    await Promise.all([busy(a1, 'm', 10), busy(b1, 'n', 10)]);
    await pairUp(a1, b1, [a1, a2, b1, b2]);
    const end = await allSame(pair);
    assert.ok('m0' in end.summary.targets[1].blocks && 'n0' in end.summary.targets[2].blocks);
});

});
