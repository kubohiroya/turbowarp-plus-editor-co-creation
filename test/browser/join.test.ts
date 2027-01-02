// SPDX-License-Identifier: MPL-2.0
//
// 途中からの参加の試験（JN2、docs/design.ja.md）：ホストが先に作り始めていて、別の作品を開いている参加者が
// WebRTC でつながり、ホストの作品を受け取って編集に入る。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, busy, linesOf, own, pairUp, show, toFront, type Pair} from './co-harness.ts';
import {hubPage, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();

async function host(t: TestContext, id: string): Promise<Page[]> {
    const context = await environment().newContext(t);
    const pages = [await hubPage(environment(), context, id), await hubPage(environment(), context, id)];
    await inPage(pages[0], api => api.host(), null);
    await poll(() => inPage(pages[1], api => api.state()?.side, null), side => side === 'host', 5000, 'the other tab knows the room');
    await toFront(pages[0]);
    return pages;
}
/** A person with a project of their own, new and unedited, in `count` tabs. */
async function guest(t: TestContext, id: string, count = 1): Promise<Page[]> {
    const context = await environment().newContext(t);
    const pages: Page[] = [];
    for (let i = 0; i < count; i++) pages.push(await hubPage(environment(), context, id));
    await toFront(pages[0]);
    return pages;
}
/** The host has been working: blocks, a renamed, a new and a deleted sprite, a setting, a value. */
const work = async (page: Page) => {
    await own(page, 'Sprite1');
    await own(page, 'Sprite2');
    await busy(page, 'w', 8);
    await inPage(page, async api => {
        const {vm, target} = api.instance();
        await vm.addSprite(api.spriteJson('Third'));
        await vm.deleteSprite(target('Sprite2').id);
        vm.renameSprite(target('Third').id, 'Moon');
        vm.setFramerate(47);
        vm.setRuntimeOptions({maxClones: Infinity});
        vm.setEditingTarget(target('Sprite1').id);
        await api.settle();
    }, null);
};
const pairOf = (a: Page[], b: Page[]): Pair => ({a1: a[0], a2: a[1], b1: b[0], b2: b[1], open: [...a, ...b]} as Pair);
const has = (page: Page, name: string) => poll(() => inPage(page, api => api.summary().targets.map(each => each.name), null),
    names => names.includes(name), 15_000, `${name} is here`);

describe('late joining', {concurrency: 2}, () => {
test('JN2-01 a guest with another project gets the host\'s, in both tabs, and both edit; a tab opened later is in the room too', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([host(t, 'jn1'), guest(t, 'other1', 2)]);
    await work(a[0]);
    const from = Date.now();
    await pairUp(a[0], b[0], [...a, ...b], b);
    await has(b[0], 'Moon');
    t.diagnostic(`the guest had the project ${Date.now() - from} ms after the pairing began`);
    const pair = pairOf(a, b);
    const start = await allSame(pair);
    assert.deepEqual([start.summary.targets.map(each => each.name), start.summary.settings.framerate], [['Stage', 'Sprite1', 'Moon'], 47]);
    assert.equal(await inPage(b[1], api => api.instance().vm.runtime.runtimeOptions.maxClones === Infinity, null), true);
    // 追加したホストの担当になっている
    await inPage(a[0], api => api.give('Moon'), null);
    await poll(() => inPage(b[0], api => api.state()!.owners[api.keyOf('Moon')], null), who => who === 'guest', 5000, 'Moon is handed over');
    await show(b[0], 'Moon');
    await Promise.all([busy(a[0], 'x', 10), busy(b[0], 'y', 10)]);
    await inPage(b[0], async api => {
        const {vm, target} = api.instance();
        vm.renameSprite(target('Moon').id, 'Sun');
        await vm.addSprite(api.spriteJson('FromGuest'));
    }, null);
    // 参加者が後から開いたタブも、同じ部屋にいる
    const late = await hubPage(environment(), b[0].context(), 'other1');
    await poll(() => inPage(late, api => api.state()?.side, null), side => side === 'guest', 5000, 'the late tab knows the room');
    pair.open = [...a, ...b, late];
    const end = await allSame(pair);
    assert.deepEqual(end.summary.targets.map(each => each.name), ['Stage', 'Sprite1', 'Sun', 'FromGuest']);
    assert.ok('x0' in end.summary.targets[1].blocks && 'y0' in end.summary.targets[2].blocks);
});

test('JN2-02 the host goes on while a large project comes in; the guest cannot edit until it is there, and the line says so', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([host(t, 'jn2'), guest(t, 'other2')]);
    await inPage(a[0], async api => { await api.instance().vm.addSprite(api.bigSpriteJson('Big', 7 * 1024 * 1024)); }, null);
    await own(a[0], 'Sprite1');
    await show(a[0], 'Sprite1');
    await inPage(b[0], api => {
        const seen = {tries: 0, moved: 0, partly: 0};
        Object.assign(globalThis, {seen});
        const {vm} = api.instance();
        setInterval(() => {
            const {joining} = api.status();
            if (!joining) return;
            if (joining[0] > 0 && joining[0] < joining[1]) seen.partly++;
            const {x} = vm.editingTarget;
            vm.postSpriteInfo({x: x + 1});
            seen.tries++;
            if (vm.editingTarget.x !== x) seen.moved++;
        }, 5);
    }, null);
    const pairing = pairUp(a[0], b[0], [...a, ...b], b);
    await Promise.all([pairing, busy(a[0], 'z', 60)]);
    await has(b[0], 'Big');
    const end = await allSame(pairOf(a, b), 20_000);
    assert.ok('z0' in end.summary.targets[1].blocks && 'z59' in end.summary.targets[1].blocks);
    const seen = await inPage(b[0], () => (globalThis as any).seen as {tries: number; moved: number; partly: number}, null);
    t.diagnostic(`tried to move a sprite ${seen.tries} times, ${seen.partly} of them while the image came in`);
    assert.ok(seen.partly > 0);
    assert.equal(seen.moved, 0);
    const after = await inPage(b[0], api => api.status(), null);
    assert.deepEqual([after.cursor, after.line, after.notices], [0, '', []]);
});

test('JN2-03 the guest\'s own work is not replaced, and says why', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([host(t, 'jn3'), guest(t, 'other3')]);
    await busy(b[0], 'mine', 3);
    await inPage(b[0], api => api.idle(), null);
    const before = await inPage(b[0], api => JSON.stringify(api.summary()), null);
    await assert.rejects(pairUp(a[0], b[0], [...a, ...b], b), /did not happen/);
    assert.equal(await inPage(b[0], api => JSON.stringify(api.summary()), null), before);
    const {notices, cursor} = await inPage(b[0], api => api.status(), null);
    assert.deepEqual([notices.length, cursor], [1, 0]);
});

test('JN2-04 the line is lost: the same guest goes on where it was; a guest who comes anew gets the project and a place of their own; the old one is out when the host says so', {timeout: 90_000}, async t => {
    const [a, b, c] = await Promise.all([host(t, 'jn4'), guest(t, 'other4'), guest(t, 'third4')]);
    await pairUp(a[0], b[0], [...a, ...b], b);
    await has(b[0], 'Sprite2');
    await own(b[0], 'Sprite2');
    await show(b[0], 'Sprite2');
    const drop = async (pages: Page[]) => {
        for (const page of pages) await inPage(page, api => api.dropLines(), null);
        for (const page of pages) await poll(() => inPage(page, api => api.state()!.linked, null), linked => !linked, 8000, 'both know');
    };
    await drop([...a, ...b]);
    await busy(b[0], 'q', 5);
    await pairUp(a[0], b[0], [...a, ...b], b);
    assert.ok('q0' in (await allSame(pairOf(a, b))).summary.targets[2].blocks);

    await drop([...a, ...b]);
    await pairUp(a[0], c[0], [...a, ...c], c);
    await has(c[0], 'Sprite2');
    // 戻っていない人の場所と担当は、ホストが外すまで残る
    const now = await inPage(c[0], api => ({state: api.state()!, sprite: api.keyOf('Sprite2')}), null);
    assert.deepEqual([now.state.me, now.state.owners[now.sprite], now.state.people.map(({id, linked}) => `${id} ${linked}`)], ['guest2', 'guest', ['host true', 'guest false']]);
    assert.equal(await inPage(a[0], api => api.remove('guest'), null), true);
    const end = await allSame(pairOf(a, c));
    assert.ok('q0' in end.summary.targets[2].blocks);
    // 前の参加者の担当は空いている
    await own(c[0], 'Sprite2');
    await drop([...a, ...c]);
    const offer = async (page: Page, guestPage: Page) => {
        for (const each of a) await inPage(each, api => api.lines(), null);
        await inPage(guestPage, api => api.lines(true), null);
        const answer = await inPage(guestPage, (api, arg) => api.line('answer', arg), await inPage(page, api => api.line('offer'), null));
        await inPage(page, (api, arg) => api.line('accept', arg), answer);
    };
    await offer(a[0], b[0]);
    await poll(() => inPage(b[0], api => api.over(), null), Boolean, 8000, 'the first guest is told');
    assert.equal(await inPage(a[0], api => api.state()!.linked, null), false);
    assert.ok((await linesOf(b[0])).some(line => line.alive));
});

test('JN2-05 the line is lost while the project comes in: on the next line only the rest is sent', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([host(t, 'jn5'), guest(t, 'other5')]);
    for (const name of ['Big1', 'Big2', 'Big3']) await inPage(a[0], async (api, arg) => { await api.instance().vm.addSprite(api.bigSpriteJson(arg.name, arg.bytes)); }, {name, bytes: (3 + Number(name.slice(3))) * 1024 * 1024});
    // 半分を過ぎたところで切る
    await inPage(b[0], api => {
        const timer = setInterval(() => {
            const {joining} = api.status();
            if (!joining || joining[0] < joining[1] / 2 || !joining[1]) return;
            clearInterval(timer);
            Object.assign(globalThis, {cutAt: joining});
            api.dropLines();
        }, 2);
    }, null);
    await pairUp(a[0], b[0], [...a, ...b], b).catch(() => {});
    const [got, total] = await inPage(b[0], () => (globalThis as any).cutAt as [number, number], null);
    assert.ok(got < total);
    assert.equal(await inPage(b[0], api => api.state(), null), null);
    for (const page of a) await inPage(page, api => api.dropLines(), null);
    await inPage(b[0], api => {
        setInterval(() => { const total = api.status().joining?.[1]; if (total) Object.assign(globalThis, {rest: total}); }, 2);
    }, null);
    await pairUp(a[0], b[0], [...a, ...b], b);
    await has(b[0], 'Big3');
    await allSame(pairOf(a, b), 20_000);
    const rest = await inPage(b[0], () => (globalThis as any).rest as number, null);
    t.diagnostic(`cut after ${got} of ${total} bytes; then ${rest} were sent`);
    assert.ok(rest < total);
});

test('JN2-06 no limit of clones goes over the line as it is', {timeout: 60_000}, async t => {
    const settings = (page: Page) => inPage(page, api => {
        const {runtime} = api.instance().vm;
        return [runtime.frameLoop.framerate, runtime.runtimeOptions.maxClones === Infinity];
    }, null);
    const [a, b] = await Promise.all([host(t, 'jn6'), guest(t, 'other6')]);
    await pairUp(a[0], b[0], [...a, ...b], b);
    await has(b[0], 'Sprite2');
    await inPage(a[0], api => { api.instance().vm.setRuntimeOptions({maxClones: Infinity}); }, null);
    await poll(() => settings(b[0]), ([, infinite]) => infinite === true, 5000, 'the guest has no limit either');
});
});
