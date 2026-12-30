// SPDX-License-Identifier: MPL-2.0
//
// 背面カメラ併用モードと、つなぎ方を選ぶ画面の試験（RW、docs/design.ja.md）。偽のカメラは camera-harness.ts。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, type Pair} from './co-harness.ts';
import {facing, personOf} from './camera-harness.ts';
import {EXCHANGE_MS, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();
const person = (t: TestContext, id: string, options = {}) => personOf(environment(), t, id, options);
const pair = (page: Page, side: 'host' | 'guest', way: 'rear' | 'face' | null = 'rear') => inPage(page, (api, arg) => api.pair(arg.side, arg.way), {side, way});
const screen = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('.tw-plus-pairing')?.dataset.screen ?? null);
const on = (page: Page, name: string | null, ms = 10_000) => poll(() => screen(page), now => now === name, ms, `screen ${name}`);
const press = (page: Page, name: string) => page.click(`.tw-plus-pairing__${name}`, {timeout: 6000});
const textOf = (page: Page, name: string) => page.evaluate(what => document.querySelector<HTMLElement>(what)!.innerText, `.tw-plus-pairing__${name}`);
const shown = (page: Page, name: string) => page.isVisible(`.tw-plus-pairing__${name}`);
const camera = (page: Page) => page.evaluate(() => (globalThis as any).camera.on as number);
const rename = (page: Page, name: string) => inPage(page, (api, arg) => { api.instance().vm.renameSprite(api.instance().target('Sprite2').id, arg); }, name);
const names = (page: Page) => inPage(page, api => api.summary().targets.map(each => each.name), null);
const same = (a: Page, b: Page) => allSame({open: [a, b]} as unknown as Pair, EXCHANGE_MS);
/** Every screen a dialog shows, in order, with its banner. */
const follow = (page: Page) => page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(globalThis, {seen});
    new MutationObserver(() => {
        const dialog = document.querySelector<HTMLElement>('.tw-plus-pairing');
        const banner = dialog?.querySelector<HTMLElement>('.tw-plus-pairing__banner');
        const now = dialog ? `${dialog.dataset.screen}${banner!.hidden ? '' : ` ${banner!.textContent}`}` : '';
        if (now && seen.at(-1) !== now) seen.push(now);
    }).observe(document.body, {subtree: true, childList: true, characterData: true, attributes: true});
});
const seen = (page: Page) => page.evaluate(() => (globalThis as any).seen as string[]);

describe('the rear camera way', {concurrency: 2}, () => {
test('RW-01 the numbered screens, one after the other: the guest gets the project', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'rw1'), person(t, 'rw1b')]);
    await rename(a, 'Moon');
    for (const page of [a, b]) await page.setViewportSize({width: 390, height: 700});
    await Promise.all([follow(a), follow(b)]);
    facing(t, a, b);
    await pair(a, 'host');
    await on(a, '1');
    assert.equal(await textOf(a, 'address').catch(() => ''), '', 'folded');
    assert.equal(await a.evaluate(() => document.querySelector('.tw-plus-pairing__address')!.textContent), 'https://editor.example/editor.html?twPlusCoCreation=1&twPlusCoCreationJoin=rear&twPlusCoCreationSwap=1');
    assert.equal(await camera(a), 0);
    await pair(b, 'guest');
    await on(b, '2');
    await press(a, 'main');
    await on(b, '5');
    // 見せるだけの画面では、カメラを使わない
    assert.deepEqual([await screen(a), await camera(a), await camera(b)], ['3', 0, 0]);
    await press(a, 'main');
    await Promise.all([on(a, null, EXCHANGE_MS), on(b, null, EXCHANGE_MS)]);
    assert.ok((await names(b)).includes('Moon'));
    assert.deepEqual([await camera(a), await camera(b)], [0, 0]);
    const [host, guest] = await Promise.all([seen(a), seen(b)]);
    assert.deepEqual(host.filter(each => !each.startsWith('6')), ['1', '3', '4', '4 読み取り完了']);
    assert.ok(host.includes('6 接続できました'), String(host));
    assert.deepEqual(guest, ['2', '2 読み取り完了', '5', '7 接続できました']);
    await same(a, b);
});

test('RW-02 the roles are switched: the guest shows first, and it is still the project of the host', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'rw2'), person(t, 'rw2b')]);
    await rename(a, 'Moon');
    await Promise.all([follow(a), follow(b)]);
    facing(t, a, b);
    await pair(a, 'host');
    await pair(b, 'guest');
    await on(b, '2');
    await press(b, 'swap');
    await on(b, '3');
    await poll(() => textOf(b, 'status'), text => text.includes('画面②を開く'), 5000, 'what the friend presses');
    await press(a, 'swap');
    await on(a, '5');
    await press(b, 'main');
    await Promise.all([on(a, null, EXCHANGE_MS), on(b, null, EXCHANGE_MS)]);
    assert.ok((await names(b)).includes('Moon') && (await names(a)).includes('Moon'));
    assert.ok((await seen(a)).includes('6 接続できました') && (await seen(b)).includes('7 接続できました'));
    await same(a, b);
});

test('RW-03 the choice remembers the way; the setting takes the button away, here and for the friend; the address decides over it', {timeout: 90_000}, async t => {
    const a = await person(t, 'rw3');
    const ways = () => a.evaluate(() => [...document.querySelectorAll<HTMLElement>('.tw-plus-pairing__way')].map(each => each.dataset.way));
    await pair(a, 'host', null);
    await on(a, 'ways');
    assert.deepEqual(await ways(), ['rear', 'face']);
    await a.click('[data-way="rear"]');
    await on(a, '1');
    assert.ok(await shown(a, 'swap'));
    await press(a, 'back');
    await on(a, 'ways');
    await a.click('.tw-plus-pairing__settings summary');
    await a.click('.tw-plus-pairing__settings input');
    await a.click('[data-way="rear"]');
    assert.equal(await shown(a, 'swap'), false);
    assert.match(await a.evaluate(() => document.querySelector('.tw-plus-pairing__address')!.textContent!), /twPlusCoCreationSwap=0$/);
    await press(a, 'back');
    await a.click('[data-way="face"]');
    await on(a, 'face');
    await poll(() => camera(a), count => count === 1, 5000, 'the camera is on');
    await press(a, 'back');
    await on(a, 'ways');
    await poll(() => camera(a), count => count === 0, 5000, 'the camera is off');
    await a.keyboard.press('Escape');
    await on(a, null);
    await pair(a, 'host', null);
    await on(a, 'ways');
    assert.deepEqual(await ways(), ['face', 'rear']);
    assert.equal(await a.isChecked('.tw-plus-pairing__settings input'), false);

    const b = await person(t, 'rw3b', {address: 'https://editor.example/?twPlusCoCreationSwap=0'});
    await pair(b, 'host', null);
    await on(b, 'ways');
    assert.deepEqual([await b.isDisabled('.tw-plus-pairing__settings input'), await b.isChecked('.tw-plus-pairing__settings input')], [true, false]);
});

test('RW-04 the two chose different ways: whoever reads the other one first goes over to its way', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'rw4'), person(t, 'rw4b')]);
    facing(t, a, b);
    await pair(a, 'host');
    await pair(b, 'guest', 'face');
    await on(b, 'face');
    await press(a, 'main');
    await on(b, '5');
    await press(a, 'main');
    await Promise.all([on(a, null, EXCHANGE_MS), on(b, null, EXCHANGE_MS)]);
    await same(a, b);

    const [c, d] = await Promise.all([person(t, 'rw4c'), person(t, 'rw4d')]);
    facing(t, c, d);
    await pair(d, 'guest');
    await on(d, '2');
    await pair(c, 'host', 'face');
    await on(d, 'face');
    await Promise.all([on(c, null, EXCHANGE_MS), on(d, null, EXCHANGE_MS)]);
    await same(c, d);
});

test('RW-05 the line is lost while the project comes in: from the codes again, and only the rest', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'rw5'), person(t, 'rw5b')]);
    await inPage(a, async api => {
        for (let i = 0; i < 3; i++) await api.instance().vm.addSprite(api.bigSpriteJson(`Big${i}`, (5 + i) * 1024 * 1024));
        await api.idle();
    }, null);
    await inPage(b, api => { api.whenGot(1e6, () => { api.closeLines(); }); }, null);
    facing(t, a, b);
    await pair(a, 'host');
    await pair(b, 'guest');
    await press(a, 'main');
    await on(b, '5');
    await press(a, 'main');
    await on(a, '3', EXCHANGE_MS);
    await poll(() => textOf(a, 'status'), text => text.includes('接続が切れました'), 5000, 'told');
    assert.equal(await shown(a, 'back'), false);
    await on(b, '5');
    await press(a, 'main');
    await Promise.all([on(a, null, EXCHANGE_MS), on(b, null, EXCHANGE_MS)]);
    await same(a, b);
});

test('RW-06 both invite, both show first, or no camera: each is told what to do', {timeout: 90_000}, async t => {
    const [a, b, c, no] = await Promise.all([person(t, 'rw6'), person(t, 'rw6b'), person(t, 'rw6c'), person(t, 'rw6d', {allowed: false})]);
    facing(t, a, b);
    await Promise.all([pair(a, 'host'), pair(b, 'host')]);
    await press(a, 'main');
    await press(b, 'swap');
    await on(b, 'failed');
    assert.match(await textOf(b, 'status'), /どちらも「招待」/);
    await press(b, 'cancel');
    await on(b, null);
    // 参加者だけが役割を交代した
    await pair(b, 'guest');
    await press(b, 'swap');
    await on(b, '3');
    await press(a, 'main');
    await poll(() => textOf(a, 'status'), text => text.includes('相手も QRコード(A)'), 8000, 'told');
    await press(a, 'back');
    await on(a, '3');
    await press(a, 'swap');
    await on(a, '5');
    await press(b, 'main');
    await Promise.all([on(a, null, EXCHANGE_MS), on(b, null, EXCHANGE_MS)]);

    await pair(no, 'guest');
    await on(no, 'failed');
    assert.match(await textOf(no, 'status'), /カメラを使えません/);
    await press(no, 'back');
    await on(no, 'ways');
    // 途中でやめても、何も残らない
    await pair(c, 'host');
    await press(c, 'main');
    await c.keyboard.press('Escape');
    await on(c, null);
    await poll(() => camera(c), count => count === 0, 5000, 'the camera is off');
    assert.deepEqual([await inPage(c, api => api.lineList().length, null), await inPage(c, api => api.state(), null)], [0, null]);
});

for (const locale of ['ja', 'en']) {
    test(`RW-07 every screen fits the window, and nothing covers anything else (${locale})`, {timeout: 90_000}, async t => {
        const [a, b] = await Promise.all([person(t, `rw7${locale}`), person(t, `rw7${locale}b`)]);
        for (const page of [a, b]) await page.evaluate(arg => { (globalThis as any).testLocale = arg; }, locale);
        const check = async (page: Page, name: string) => {
            await on(page, name);
            for (const [width, height] of [[375, 553], [390, 664], [820, 1100], [1280, 640], [1920, 970]]) {
                await page.setViewportSize({width, height});
                await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
                const wrong = await page.evaluate(ways => {
                    const body = document.querySelector<HTMLElement>('.tw-plus-pairing .tw-plus-dialog__body')!;
                    const found: string[] = [];
                    if (!ways && body.scrollHeight > body.clientHeight + 1) found.push(`scrolls ${body.scrollHeight - body.clientHeight}`);
                    if (body.scrollWidth > body.clientWidth + 1) found.push('too wide');
                    const boxes = [...body.children].filter(each => each.checkVisibility()).map(each => ({name: each.className, box: each.getBoundingClientRect()}));
                    boxes.slice(1).forEach(({name, box}, i) => { if (box.top < boxes[i].box.bottom - 1) found.push(`${name} over ${boxes[i].name}`); });
                    const code = document.querySelector<HTMLCanvasElement>('.tw-plus-pairing__code')!;
                    if (code.checkVisibility()) {
                        const box = code.getBoundingClientRect(), row = code.parentElement!.getBoundingClientRect();
                        if (box.width < 180) found.push(`code ${box.width}`);
                        if (box.top < row.top - 1 || box.bottom > row.bottom + 1 || box.left < row.left - 1 || box.right > row.right + 1) found.push('code cut');
                    }
                    const title = document.querySelector<HTMLElement>('.tw-plus-pairing h2')!;
                    if (title.scrollWidth > title.clientWidth + 1 || title.scrollHeight > title.clientHeight + 1 || title.clientHeight > title.parentElement!.clientHeight) found.push('title cut');
                    return found;
                }, name === 'ways');
                assert.deepEqual(wrong, [], `screen ${name} at ${width}x${height}`);
            }
        };
        await Promise.all([pair(a, 'host', null), pair(b, 'guest')]);
        await Promise.all([check(a, 'ways'), check(b, '2')]);
        await a.click('[data-way="rear"]');
        await check(a, '1');
        await press(a, 'main');
        await poll(() => a.isEnabled('.tw-plus-pairing__main'), Boolean, 5000, 'the code is there');
        await check(a, '3');
        await press(a, 'main');
        await check(a, '4');
        await press(a, 'back');
        facing(t, a, b);
        await check(b, '5');
    });
}

// Plus Editor のページは、1024px より狭くならない
for (const [name, width, height] of [['a phone', 390, 664], ['a phone on its side', 750, 340], ['a tablet', 810, 1080]] as const) {
    test(`RW-08 ${name} shows a part of the wide page: the screens are on that part`, {timeout: 40_000}, async t => {
        const page = await person(t, `rw8-${width}`, {device: {viewport: {width, height}, deviceScaleFactor: 1, isMobile: true, hasTouch: true}});
        await page.evaluate(() => {
            const meta = document.createElement('meta');
            meta.name = 'viewport';
            meta.content = 'width=device-width,initial-scale=1';
            document.head.append(meta);
            const wide = document.createElement('div');
            wide.style.cssText = 'width:1024px;height:10px';
            document.body.append(wide);
        });
        await poll(() => page.evaluate(() => innerWidth), now => now >= 1024, 5000, 'the page is wider than the screen');
        const fits = () => page.evaluate(() => {
            const box = document.querySelector('.tw-plus-pairing')!.getBoundingClientRect(), seen = visualViewport!;
            return [box.left - seen.offsetLeft, box.top - seen.offsetTop, box.width - seen.width, box.height - seen.height].map(Math.round);
        });
        const isSeen = (what: string) => poll(fits, off => off.every(each => Math.abs(each) <= 1), 5000, what);
        // 指は、見えている範囲の左上から数えた所に触れる
        const tap = async (what: string) => {
            const [x, y] = await page.evaluate(selector => {
                const box = document.querySelector(selector)!.getBoundingClientRect(), seen = visualViewport!;
                return [box.left + box.width / 2 - seen.offsetLeft, box.top + box.height / 2 - seen.offsetTop];
            }, what);
            await page.touchscreen.tap(x, y);
        };
        await pair(page, 'guest', null);
        await on(page, 'ways');
        await isSeen('the choice');
        await tap('[data-way="rear"]');
        await on(page, '2');
        await isSeen('screen 2');
        await tap('.tw-plus-pairing__swap');
        await on(page, '3');
        await isSeen('screen 3');
        assert.ok(await page.evaluate(() => {
            const box = document.querySelector('.tw-plus-pairing__main')!.getBoundingClientRect(), seen = visualViewport!;
            return box.left >= seen.offsetLeft && box.right <= seen.offsetLeft + seen.width;
        }), 'the main button is seen');
        await page.keyboard.press('Escape');
        await on(page, null);
    });
}
});
