// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面の試験（PD、docs/design.ja.md）。2台を向かい合わせた様子を模す：相手の画面のコードを、少し傾け、
// 縮め、ざらつかせて、偽のカメラに映す。映像からの読み取り（zxing-wasm）、枠（windows）、WebRTC は本物。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, busy, ownerPress, ownerRows, show, toFront, type Pair} from './co-harness.ts';
import {facing, personOf} from './camera-harness.ts';
import {hubPage, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();

const person = (t: TestContext, id: string, allowed = true) => personOf(environment(), t, id, {allowed});
const pair = (page: Page, side: 'host' | 'guest') => inPage(page, (api, arg) => api.pair(arg), side);
const dialogOf = (page: Page) => page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('.tw-plus-pairing');
    return dialog && {
        title: dialog.querySelector('h2')!.textContent, status: dialog.querySelector('.tw-plus-pairing__status')!.textContent!,
        buttons: [...dialog.querySelectorAll('button')].filter(each => each.checkVisibility() && each.textContent).map(each => each.textContent!)
    };
});
const press = (page: Page, name: string) => page.evaluate(what => document.querySelector<HTMLElement>(what)!.click(), `.tw-plus-pairing__${name}`);
const says = (page: Page, text: RegExp, ms = 8000) => poll(() => dialogOf(page), dialog => !!dialog && text.test(dialog.status), ms, `the dialog says ${text}`);
const gone = (page: Page, ms = 15_000) => poll(() => dialogOf(page), dialog => !dialog, ms, 'the dialog closed');
const camera = (page: Page) => page.evaluate(() => { const {on, asked} = (globalThis as any).camera; return {on, asked}; });
const linked = (page: Page) => inPage(page, api => !!api.state()?.linked, null);
const pairOf = (a: Page, b: Page) => ({a1: a, b1: b, open: [a, b]} as unknown as Pair);
const names = (page: Page) => inPage(page, api => api.summary().targets.map(each => each.name), null);
const big = (page: Page, count: number) => inPage(page, async (api, arg) => {
    for (let i = 0; i < arg; i++) await api.instance().vm.addSprite(api.bigSpriteJson(`Big${i}`, (5 + i) * 1024 * 1024));
    await api.idle();
}, count);
const band = (page: Page) => page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.tw-plus-co-creation-reconnect')!;
    return element.hidden ? null : element.querySelector('span')!.textContent;
});

describe('pairing', {concurrency: 2}, () => {
test('PD-01 the two open the dialogs and turn the screens to each other: the guest gets the project, and both edit', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd1'), person(t, 'pd1b')]);
    await busy(a, 'w', 4);
    await inPage(a, api => { api.instance().vm.renameSprite(api.instance().target('Sprite2').id, 'Moon'); }, null);
    await b.setViewportSize({width: 390, height: 780});
    facing(t, a, b);
    await pair(a, 'host');
    await says(a, /2台を向かい合わせ/);
    // 招待しただけでは、部屋はない
    assert.equal(await inPage(a, api => api.state(), null), null);
    assert.deepEqual(await dialogOf(a).then(dialog => [dialog!.title, dialog!.buttons]), ['位置を合わせる', ['←', '−', '＋', '接続を開始（スペースを押す）']]);
    const from = Date.now();
    await pair(b, 'guest');
    const fits = await b.evaluate(() => {
        const {left, right, top, bottom} = document.querySelector('.tw-plus-pairing')!.getBoundingClientRect();
        return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight;
    });
    assert.ok(fits, 'the dialog fits a phone');
    await Promise.all([gone(a), gone(b)]);
    t.diagnostic(`${Date.now() - from} ms from the guest's press to the project`);
    assert.ok((await names(b)).includes('Moon'));
    assert.deepEqual(await Promise.all([a, b].map(page => camera(page).then(({on}) => on))), [0, 0], 'the cameras are off');
    assert.deepEqual(await Promise.all([a, b].map(page => inPage(page, api => api.status().notices.at(-1), null))), ['友だちとつながりました。', '友だちの作品を開きました。']);
    // ホストは、そのまま編集できる
    await busy(a, 'x', 4);
    // 参加者が頼み、ホストが渡す
    await show(b, 'Moon');
    await ownerPress(b, '担当したいと頼む');
    await poll(() => ownerRows(a), rows => rows.length === 2, 5000, 'the host is asked');
    await ownerPress(a, '渡す');
    await poll(() => inPage(b, api => api.state()!.owners[api.keyOf('Moon')], null), who => who === 'guest', 5000, 'handed over');
    await show(b, 'Moon');
    await busy(b, 'y', 4);
    const {summary} = await allSame(pairOf(a, b));
    assert.ok('x0' in summary.targets[1].blocks && 'y0' in summary.targets[2].blocks);
});

test('PD-02 every line is lost: a band offers to connect again, and what was done meanwhile reaches the other', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd2'), person(t, 'pd2b')]);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await Promise.all([gone(a), gone(b)]);
    assert.deepEqual([await band(a), await band(b)], [null, null]);
    for (const page of [a, b]) await inPage(page, api => api.closeLines(), null);
    await Promise.all([a, b].map(page => poll(() => band(page), text => !!text && text.includes('接続が切れました'), 5000, 'the band')));
    await busy(a, 'q', 4);
    for (const page of [a, b]) await page.evaluate(() => document.querySelector<HTMLElement>('.tw-plus-co-creation-reconnect button')!.click());
    await says(a, /2台を向かい合わせ|互いに読めています|相手/);
    assert.equal((await dialogOf(a))?.title, '位置を合わせる');
    await Promise.all([gone(a), gone(b)]);
    assert.deepEqual([await band(a), await band(b)], [null, null]);
    assert.ok('q0' in (await allSame(pairOf(a, b))).summary.targets[1].blocks);
    assert.equal(await inPage(b, api => api.status().notices.at(-1), null), 'もう一度つながりました。');
});

test('PD-03 the guest stops receiving: their own project is as before and can be edited; they can join later', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd3'), person(t, 'pd3b')]);
    await big(a, 3);
    const before = await names(b);
    // 受け取っている途中で押す
    await inPage(b, api => api.whenGot(1e6, () => {
        const button = document.querySelector<HTMLElement>('.tw-plus-pairing__cancel')!;
        Object.assign(globalThis, {pressed: button.textContent});
        button.click();
    }), null);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await gone(b);
    assert.equal(await b.evaluate(() => (globalThis as any).pressed), '受け取りをやめる');
    assert.deepEqual([await names(b), await inPage(b, api => api.state(), null), (await camera(b)).on], [before, null, 0]);
    // ホストは招待に戻る
    await says(a, /接続が切れました/);
    await pair(b, 'guest');
    await Promise.all([gone(a, 20_000), gone(b, 20_000)]);
    assert.ok((await names(b)).includes('Big2'));

    const c = await person(t, 'pd3c');
    await pair(c, 'guest');
    await says(c, /2台を向かい合わせ/);
    await c.keyboard.press('Escape');
    await gone(c);
    await busy(c, 'mine', 3);
    await inPage(c, api => api.idle(), null);
    assert.ok(await inPage(c, api => 'mine0' in api.summary().targets[1].blocks, null), 'the project here can be edited');
});

test('PD-04 the line is lost while the project comes in: both show it, and go on by themselves', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd4'), person(t, 'pd4b')]);
    await big(a, 3);
    await inPage(b, api => {
        const seen = new Set<string>();
        Object.assign(globalThis, {seen});
        new MutationObserver(() => {
            const text = document.querySelector('.tw-plus-pairing__status')?.textContent;
            if (text) seen.add(text);
        }).observe(document.body, {subtree: true, childList: true, characterData: true});
        api.whenGot(1e6, () => {
            (globalThis as any).cut = true;
            api.closeLines();
        });
    }, null);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await Promise.all([gone(a, 25_000), gone(b, 25_000)]);
    assert.ok(await b.evaluate(() => (globalThis as any).cut), 'the line was cut on the way');
    assert.ok((await b.evaluate(() => [...(globalThis as any).seen as Set<string>])).some(text => text.includes('続きから受け取ります')));
    await allSame(pairOf(a, b), 20_000);
});

test('PD-05 the host gives up while the codes are exchanged, and invites anew: the guest answers the new invitation', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd5'), person(t, 'pd5b')]);
    facing(t, a, b);
    await a.evaluate(() => {
        const watch = new MutationObserver(() => {
            if (document.querySelector('.tw-plus-pairing h2')?.textContent !== '自動でつないでいます') return;
            watch.disconnect();
            document.querySelector<HTMLElement>('.tw-plus-pairing .tw-plus-dialog__close')!.click();
        });
        watch.observe(document.body, {subtree: true, childList: true, characterData: true});
    });
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await poll(() => dialogOf(b), dialog => dialog?.title === '自動でつないでいます', 8000, 'they started');
    await gone(a);
    assert.equal(await inPage(a, api => api.state(), null), null, 'an invitation given up leaves nothing');
    await busy(a, 'alone', 2);
    await pair(a, 'host');
    await Promise.all([gone(a, 20_000), gone(b, 20_000)]);
    assert.ok(await linked(a) && await linked(b));
    assert.ok('alone0' in (await allSame(pairOf(a, b))).summary.targets[1].blocks);
});

test('PD-06 a guest with work of their own is told before the camera is used; without a camera, why', {timeout: 60_000}, async t => {
    const [own1, no] = await Promise.all([person(t, 'pd6'), person(t, 'pd6b', false)]);
    await busy(own1, 'mine', 2);
    await inPage(own1, api => api.idle(), null);
    await pair(own1, 'guest');
    const told = await says(own1, /新しい作品を開いて/);
    assert.deepEqual(told!.buttons, ['やめる']);
    assert.deepEqual(await camera(own1), {on: 0, asked: 0});
    await pair(no, 'guest');
    await says(no, /カメラを使えません/);
    await press(no, 'cancel');
    await gone(no);
});

const endPress = (page: Page, name: 'cancel' | 'confirm') => poll(() => page.evaluate(what => {
    const button = document.querySelector<HTMLElement>(what);
    button?.click();
    return !!button;
}, `.tw-plus-end__${name}`), Boolean, 5000, `${name} pressed`);
const alone = (page: Page) => poll(() => inPage(page, api => api.state(), null), state => !state, 5000, 'alone again');
const lastNotice = (page: Page) => inPage(page, api => api.status().notices.at(-1), null);
const blocksOf = (page: Page, name: string) => inPage(page, (api, arg) => Object.keys(api.summary().targets.find(each => each.name === arg)!.blocks), name);

test('PD-07 the host ends it right after both edited: each keeps the whole project and edits all of it; another friend can come', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd7'), person(t, 'pd7b')]);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await Promise.all([gone(a), gone(b)]);
    await inPage(a, api => api.give('Sprite2'), null);
    await show(b, 'Sprite2');
    await poll(() => ownerRows(b), rows => rows[0]?.[0] === 'あなたの担当です', 5000, 'the guest has one');
    await Promise.all([busy(a, 'h', 8), busy(b, 'g', 8)]);
    await inPage(a, api => api.end(), null);
    await endPress(a, 'cancel');
    assert.ok(await linked(a), 'cancelled: it goes on');
    await inPage(a, api => api.end(), null);
    await endPress(a, 'confirm');
    await Promise.all([alone(a), alone(b)]);
    assert.deepEqual(await Promise.all([lastNotice(a), lastNotice(b)]), ['共同編集を終えました。', '友だちが共同編集を終えました。この作品は、あなたの作品として残っています。']);
    for (const page of [a, b]) await inPage(page, api => api.idle(), null);
    const summaries = await Promise.all([a, b].map(page => inPage(page, api => api.summary(), null)));
    assert.deepEqual(summaries[0].targets, summaries[1].targets, 'the same when it ended');
    assert.deepEqual([await ownerRows(a), await ownerRows(b)], [[], []]);
    // 相手の担当だったものも編集でき、変更は届かない
    await show(a, 'Sprite2');
    await show(b, 'Sprite1');
    await Promise.all([busy(a, 'onlyA', 3), busy(b, 'onlyB', 3)]);
    await inPage(b, api => api.instance().vm.setFramerate(47), null);
    for (const page of [a, b]) await inPage(page, api => api.idle(), null);
    await poll(() => inPage(a, api => api.lineList().length, null), count => count === 0, 5000, 'the lines are closed');
    assert.ok((await blocksOf(a, 'Sprite2')).includes('onlyA0') && !(await blocksOf(b, 'Sprite2')).includes('onlyA0'));
    assert.ok((await blocksOf(b, 'Sprite1')).includes('onlyB0') && !(await blocksOf(a, 'Sprite1')).includes('onlyB0'));
    assert.deepEqual([await band(a), await band(b)], [null, null]);

    const c = await person(t, 'pd7c');
    facing(t, a, c);
    await Promise.all([pair(a, 'host'), pair(c, 'guest')]);
    await Promise.all([gone(a), gone(c)]);
    assert.ok('onlyA0' in (await allSame(pairOf(a, c))).summary.targets.find(each => each.name === 'Sprite2')!.blocks);
});

test('PD-08 the friend does not come back: the host goes on alone with everything; the friend is told, and keeps a copy', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd8'), person(t, 'pd8b')]);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await Promise.all([gone(a), gone(b)]);
    await inPage(a, api => api.give('Sprite2'), null);
    await show(b, 'Sprite2');
    await poll(() => ownerRows(b), rows => rows[0]?.[0] === 'あなたの担当です', 5000, 'the guest has one');
    for (const page of [a, b]) await inPage(page, api => api.closeLines(), null);
    await Promise.all([a, b].map(page => poll(() => band(page), Boolean, 5000, 'the band')));
    await busy(b, 'apart', 3);
    const goAlone = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tw-plus-co-creation-reconnect button')].find(each => each.textContent === 'ひとりで続ける')!.click());
    await goAlone(a);
    await endPress(a, 'confirm');
    await alone(a);
    assert.equal(await band(a), null);
    await show(a, 'Sprite2');
    await busy(a, 'mine', 3);
    assert.ok((await blocksOf(a, 'Sprite2')).includes('mine0'));

    // 戻ってきた友だちには、終わったことを伝える
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await says(b, /この共同編集を終えたか/);
    await press(b, 'cancel');
    await gone(b);
    assert.equal(await linked(a), false, 'the host is still alone');
    await poll(() => band(b), text => !!text?.includes('終えたか'), 5000, 'the band says so');
    await goAlone(b);
    await endPress(b, 'confirm');
    await alone(b);
    await show(b, 'Sprite1');
    await busy(b, 'kept', 3);
    assert.ok((await blocksOf(b, 'Sprite1')).includes('kept0') && (await blocksOf(b, 'Sprite2')).includes('apart0'));
});
});
