// SPDX-License-Identifier: MPL-2.0
//
// 前面カメラ向かい合わせモードの試験（FC、docs/design.ja.md）。通してつなぐ試験は pairing.test.ts、手順だけの試験は
// test/unit/face-handshake.test.ts。偽のカメラは camera-harness.ts。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {facing, personOf} from './camera-harness.ts';
import {EXCHANGE_MS, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();
const ADDRESS = 'https://editor.example/?twPlusCoCreationAutoStart=';
const person = (t: TestContext, id: string, autoStart = 'off') => personOf(environment(), t, id, {address: ADDRESS + autoStart});
const pair = (page: Page, side: 'host' | 'guest', way: 'face' | null = 'face') => inPage(page, (api, arg) => api.pair(arg.side, arg.way), {side, way});
const at = (name: string) => `.tw-plus-pairing__${name}`;
const textOf = (page: Page, selector: string) => page.evaluate(what => document.querySelector<HTMLElement>(what)?.textContent ?? '', selector);
const title = (page: Page, text: string, ms = 10_000) => poll(() => textOf(page, '.tw-plus-pairing h2'), now => now === text, ms, `the title ${text}`);
const says = (page: Page, text: RegExp, ms = 10_000) => poll(() => textOf(page, at('status')), now => text.test(now), ms, `says ${text}`);
const gone = (page: Page) => page.waitForSelector('.tw-plus-pairing', {state: 'detached', timeout: EXCHANGE_MS});
const marks = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.tw-plus-pairing__seen li')].map(each => each.hasAttribute('data-done')));
const PLACE = '位置を合わせる', EXCHANGE = '自動でつないでいます';

describe('the face-to-face way', {concurrency: 2}, () => {
test('FC-01 set not to start by itself: both see each other and wait; the space bar on one starts both', {timeout: 90_000}, async t => {
    // 参加者の端末では1秒でも、ホストに従う
    const [a, b] = await Promise.all([person(t, 'fc1'), person(t, 'fc1b', '1')]);
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    for (const page of [a, b]) {
        await title(page, PLACE);
        assert.deepEqual([await marks(page), await page.isDisabled(at('go'))], [[false, false], true]);
    }
    await a.keyboard.press('Space');
    const cover = facing(t, a, b);
    for (const page of [a, b]) await poll(() => marks(page), now => now.every(Boolean), 8000, 'they see each other');
    await new Promise(resolve => setTimeout(resolve, 2000));
    for (const page of [a, b]) assert.match(await textOf(page, at('status')), /互いに読めています。「接続を開始」か、相手の画面の青いボタンを押してください。$/);
    cover(true);
    for (const page of [a, b]) await poll(() => marks(page), now => !now.some(Boolean), 5000, 'out of sight');
    cover(false);
    await poll(() => b.isEnabled(at('go')), Boolean, 8000, 'the button');
    await b.keyboard.press('Space');
    await Promise.all([title(a, EXCHANGE), title(b, EXCHANGE)]);
    await Promise.all([gone(a), gone(b)]);
    assert.equal(await inPage(b, api => api.status().notices.at(-1), null), '友だちの作品を開きました。');
});

test('FC-02 the seconds count down on both; out of sight on the way: placed again, and they go on', {timeout: 90_000}, async t => {
    const [a, b] = await Promise.all([person(t, 'fc2', '2'), person(t, 'fc2b')]);
    const cover = facing(t, a, b);
    // 1枚読めたところで、見えなくする
    await b.exposeFunction('coverNow', () => cover(true));
    await b.evaluate(() => {
        const watch = new MutationObserver(() => {
            if (!document.querySelector('.tw-plus-pairing__boxes:not([hidden]) .read')) return;
            watch.disconnect();
            (globalThis as any).coverNow();
        });
        watch.observe(document.body, {subtree: true, childList: true, attributes: true});
    });
    await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
    await Promise.all([says(a, /あと[12]秒/), says(b, /あと[12]秒/)]);
    await Promise.all([title(a, '位置がずれました'), title(b, '位置がずれました')]);
    await says(b, /向かい合わせに戻すと/);
    cover(false);
    await Promise.all([gone(a), gone(b)]);
});

test('FC-03 both join, or both invite: both are told', {timeout: 90_000}, async t => {
    for (const side of ['guest', 'host'] as const) {
        const [a, b] = await Promise.all([person(t, `fc3${side}`), person(t, `fc3${side}b`)]);
        facing(t, a, b);
        await Promise.all([pair(a, side), pair(b, side)]);
        await Promise.all([says(a, /どちらも「招待」か/), says(b, /どちらも「招待」か/)]);
        assert.equal(await a.evaluate(() => (globalThis as any).camera.on), 0);
    }
});

test('FC-04 the seconds in the settings: kept, a wrong number is refused, and the address decides over it', {timeout: 90_000}, async t => {
    const a = await personOf(environment(), t, 'fc4', {address: 'https://editor.example/'});
    const reopen = async (page: Page) => {
        await page.keyboard.press('Escape');
        await pair(page, 'host', null);
        await page.click(at('settings summary'));
    };
    const now = (page: Page) => page.evaluate(() => {
        const auto = document.querySelector<HTMLInputElement>('.tw-plus-pairing__auto')!, seconds = document.querySelector<HTMLInputElement>('.tw-plus-pairing__seconds')!;
        return [auto.checked, seconds.value, seconds.disabled, auto.disabled];
    });
    await reopen(a);
    assert.deepEqual(await now(a), [true, '5', false, false]);
    const enter = async (value: string) => {
        await a.fill(at('seconds'), value);
        await a.press(at('seconds'), 'Tab');
    };
    await enter('12');
    for (const wrong of ['0', '61', '2.5', '']) {
        await enter(wrong);
        assert.deepEqual(await now(a), [true, '12', false, false], wrong);
    }
    await reopen(a);
    assert.deepEqual(await now(a), [true, '12', false, false]);
    await a.click(at('auto'));
    await reopen(a);
    assert.deepEqual(await now(a), [false, '5', true, false]);
    const b = await person(t, 'fc4b', '30');
    await reopen(b);
    assert.deepEqual(await now(b), [true, '30', true, true]);
});

test('FC-05 the code is made smaller and moved by hand, and stays clear of the picture and the buttons', {timeout: 90_000}, async t => {
    const a = await person(t, 'fc5');
    await pair(a, 'host');
    await a.waitForSelector(at('code'));
    const box = async (name: string) => (await a.locator(at(name)).boundingBox())!;
    const apart = async () => {
        const code = await box('code');
        for (const other of [await box('view'), await box('size')]) {
            assert.ok(code.x + code.width <= other.x + 1 || other.x + other.width <= code.x + 1 || code.y + code.height <= other.y + 1, JSON.stringify([code, other]));
        }
        return code;
    };
    const before = await apart();
    for (let i = 0; i < 4; i++) await a.click(at('smaller'));
    assert.equal(await textOf(a, at('percent')), '60%');
    const small = await apart();
    assert.ok(Math.abs(small.width / before.width - 0.6) < 0.02);
    await a.mouse.move(small.x + 40, small.y + 40);
    await a.mouse.down();
    await a.mouse.move(small.x + 2000, small.y + 2000, {steps: 5});
    await a.mouse.up();
    const moved = await apart();
    assert.ok(moved.x > small.x + 20 || moved.y > small.y + 20);
    for (let i = 0; i < 4; i++) await a.click(at('larger'));
    assert.ok(await a.isDisabled(at('larger')));
    await apart();
});

for (const locale of ['ja', 'en']) {
    test(`FC-06 the screen fits every window, with nothing over anything else (${locale})`, {timeout: 90_000}, async t => {
        const [a, b] = await Promise.all([person(t, `fc6${locale}`), person(t, `fc6${locale}b`)]);
        for (const page of [a, b]) await page.evaluate(arg => { (globalThis as any).testLocale = arg; }, locale);
        await Promise.all([pair(a, 'host'), pair(b, 'guest')]);
        const check = async (state: string) => {
            for (const [width, height] of [[375, 553], [390, 664], [820, 1100], [1280, 640], [1920, 970]]) {
                await a.setViewportSize({width, height});
                await a.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
                assert.deepEqual(await a.evaluate(() => {
                    const found: string[] = [];
                    const dialog = document.querySelector<HTMLElement>('.tw-plus-pairing')!, body = dialog.querySelector<HTMLElement>('.tw-plus-dialog__body')!;
                    if (body.scrollHeight > body.clientHeight + 1) found.push(`scrolls ${body.scrollHeight - body.clientHeight}`);
                    if (body.scrollWidth > body.clientWidth + 1) found.push('too wide');
                    const rect = (what: string) => dialog.querySelector(`.tw-plus-pairing__${what}`)!.getBoundingClientRect();
                    const [code, view, size, panel] = ['code', 'view', 'size', 'panel'].map(rect);
                    if (code.width < 180) found.push(`code ${code.width}`);
                    if (code.top > panel.top + 1) found.push('code not at the top');
                    if (code.left < panel.left - 1 || code.right > panel.right + 1 || code.bottom > panel.bottom + 1) found.push('code cut');
                    for (const other of [view, size]) if (code.right > other.left + 1 && code.left < other.right - 1 && code.bottom > other.top + 1) found.push('code covered');
                    const [title, back, close] = ['h2', '.tw-plus-pairing__back', '.tw-plus-dialog__close'].map(what => dialog.querySelector<HTMLElement>(what)!);
                    if (title.scrollWidth > title.clientWidth + 1 || title.scrollHeight > title.clientHeight + 1) found.push('title cut');
                    if (back.getBoundingClientRect().right > title.getBoundingClientRect().left + 1 || title.getBoundingClientRect().right > close.getBoundingClientRect().left + 1) found.push('title covered');
                    for (const li of dialog.querySelectorAll<HTMLElement>('.tw-plus-pairing__seen li')) if (li.scrollWidth > li.clientWidth + 1) found.push('mark cut');
                    return found;
                }), [], `${state} at ${width}x${height}`);
            }
        };
        await a.waitForSelector(at('code'));
        await check('placing');
        facing(t, a, b);
        await poll(() => marks(a), now => now.every(Boolean), 8000, 'they see each other');
        await check('ready');
    });
}
});
