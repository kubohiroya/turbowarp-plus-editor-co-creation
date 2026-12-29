// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面の試験（PD、docs/design.ja.md）。2台を向かい合わせた様子を模す：相手の画面のコードを、少し傾け、
// 縮め、ざらつかせて、偽のカメラに映す。映像からの読み取り（zxing-wasm）、枠（windows）、WebRTC は本物。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, busy, ownerPress, ownerRows, show, toFront, type Pair} from './co-harness.ts';
import {hubPage, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();

function fakeCamera(allowed: boolean): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d')!;
    const camera = {
        on: 0, asked: 0,
        async see(url: string | null) {
            // 絵の用意を待ってから、一度に描く：途中の、何も映らないコマを撮らせない
            const image = new Image();
            if (url) {
                image.src = url;
                await image.decode();
            }
            context.fillStyle = '#665';
            context.fillRect(0, 0, 1280, 720);
            if (url) {
                context.save();
                context.translate(660, 350);
                context.rotate(0.06);
                context.filter = 'blur(0.8px) contrast(0.75)';
                context.drawImage(image, -270, -270, 540, 540);
                context.restore();
                context.fillStyle = 'rgba(120,110,90,0.35)';
                for (let i = 0; i < 1500; i++) context.fillRect(Math.random() * 1280, Math.random() * 720, 2, 2);
            }
        }
    };
    Object.assign(globalThis, {camera});
    navigator.mediaDevices.getUserMedia = async () => {
        camera.asked++;
        if (!allowed) throw new DOMException('no', 'NotAllowedError');
        const stream = canvas.captureStream(20);
        camera.on++;
        // 描いた時だけコマが出る。本物のように、変わらなくても流し続ける
        const flow = setInterval(() => {
            context.fillStyle = '#665';
            context.fillRect(0, 0, 1, 1);
        }, 50);
        const [track] = stream.getTracks();
        const stop = track.stop.bind(track);
        track.stop = () => {
            camera.on--;
            clearInterval(flow);
            stop();
        };
        return stream;
    };
}
async function person(t: TestContext, id: string, allowed = true): Promise<Page> {
    const context = await environment().newContext(t);
    await context.addInitScript(fakeCamera, allowed);
    const page = await hubPage(environment(), context, id);
    await toFront(page);
    await inPage(page, api => api.attach(), null);
    return page;
}
/** Each camera sees the other's screen, until the test ends. */
function facing(t: TestContext, a: Page, b: Page): void {
    let on = true;
    t.after(() => { on = false; });
    const watch = async (from: Page, to: Page) => {
        while (on) {
            const url = await from.evaluate(() => {
                const canvas = document.querySelector<HTMLCanvasElement>('.tw-plus-pairing__code');
                return canvas && canvas.style.display !== 'none' ? canvas.toDataURL() : null;
            });
            await to.evaluate(seen => (globalThis as any).camera.see(seen), url);
            await new Promise(resolve => setTimeout(resolve, 60));
        }
    };
    for (const [from, to] of [[a, b], [b, a]]) void watch(from, to).catch(() => {});
}
const pair = (page: Page, side: 'host' | 'guest') => inPage(page, (api, arg) => api.pair(arg), side);
const dialogOf = (page: Page) => page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>('.tw-plus-pairing');
    return dialog && {
        title: dialog.querySelector('h2')!.textContent, status: dialog.querySelector('.tw-plus-pairing__status')!.textContent!,
        buttons: [...dialog.querySelectorAll('button')].filter(each => !each.hidden && each.textContent).map(each => each.textContent!)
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
    await says(a, /友だちの作品に参加/);
    // 招待しただけでは、部屋はない
    assert.equal(await inPage(a, api => api.state(), null), null);
    assert.deepEqual(await dialogOf(a).then(dialog => [dialog!.title, dialog!.buttons]), ['友だちを招待', ['やめる']]);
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
    await says(a, /./);
    assert.equal((await dialogOf(a))?.title, 'つなぎ直す');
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
    await says(c, /読み取っています/);
    await press(c, 'cancel');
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

test('PD-05 the host starts anew while the guest shows the answer: the guest answers the new invitation', {timeout: 60_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'pd5'), person(t, 'pd5b')]);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    // 参加者だけが相手の画面を見ている
    const relay = async () => b.evaluate(url => (globalThis as any).camera.see(url), await a.evaluate(() => document.querySelector<HTMLCanvasElement>('.tw-plus-pairing__code')?.toDataURL() ?? null));
    const until = async (done: () => Promise<boolean>) => { for (let i = 0; i < 150 && !await done(); i++) { await relay(); await new Promise(resolve => setTimeout(resolve, 60)); } };
    await until(async () => /読み取りました/.test((await dialogOf(b))!.status));
    await says(b, /読み取りました/);
    await press(a, 'cancel');
    await gone(a);
    assert.equal(await inPage(a, api => api.state(), null), null, 'an invitation given up leaves nothing');
    await busy(a, 'alone', 2);
    await pair(a, 'host');
    facing(t, a, b);
    await Promise.all([gone(a), gone(b)]);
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
