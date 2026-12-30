// SPDX-License-Identifier: MPL-2.0
//
// パネルの試験（HM、docs/design.ja.md）。つなぐところから、パネルのボタンで行う。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {facing, personOf} from './camera-harness.ts';
import {allSame, busy, own, ownerRows, show, toFront, twoPeople, type Pair} from './co-harness.ts';
import {EXCHANGE_MS, inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();
const person = (t: TestContext, id: string) => personOf(environment(), t, id, {home: true});
const text = (page: Page) => page.evaluate(() => document.querySelector<HTMLElement>('#panel')!.innerText);
const told = (page: Page) => inPage(page, api => api.status().notices, null);
/** The list: the name, whose it is, and the buttons (`-` before one that cannot be pressed). */
const list = (page: Page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#panel li')].map(row => {
    const [name, ...rest] = [...row.children].map(each => (each instanceof HTMLButtonElement && each.disabled ? '-' : '') + each.textContent);
    return [name, rest.join('/')];
})));
const lists = (page: Page, name: string, value: string) => poll(() => list(page), now => now[name] === value, 6000, `${name} is ${value}`);
const press = (page: Page, label: string) => page.click(`#panel button:is([aria-label="${label}"], :not([aria-label]):text-is("${label}"))`, {timeout: 6000});
async function together(t: TestContext, id: string): Promise<[Page, Page]> {
    const [a, b] = await Promise.all([person(t, `${id}-a`), person(t, `${id}-b`)]);
    facing(t, a, b);
    await press(a, '友だちを招待');
    await press(b, '友だちの作品に参加');
    for (const page of [a, b]) await page.click('.tw-plus-pairing [data-way="face"]');
    for (const page of [a, b]) await poll(() => text(page), now => now.includes('友だちとつながっています'), EXCHANGE_MS, 'together');
    return [a, b];
}

describe('the panel', {concurrency: 2}, () => {
test('HM-01 invite, join, hand over and end with the buttons of the panel; the code area says the same', {timeout: 90_000}, async t => {
    const [a, b] = await together(t, 'hm1');
    await show(a, 'Sprite1');
    await show(b, 'Sprite1');
    await lists(a, 'Sprite1', 'あなた/友だちに渡す');
    await lists(b, 'Sprite1', '友だち/担当したいと頼む');
    // 頼むのをやめても、断られたとは言わない。コードエリアで頼み、パネルでやめる
    await press(b, '「Sprite1」：担当したいと頼む');
    await lists(a, 'Sprite1', 'あなた/友だちが「Sprite1」を担当したいそうです/渡す/あとで');
    await lists(b, 'Sprite1', '友だちに頼んでいます/頼むのをやめる');
    assert.deepEqual(await ownerRows(b), [['友だちに頼んでいます…', '頼むのをやめる']]);
    await press(b, '「Sprite1」：頼むのをやめる');
    await lists(a, 'Sprite1', 'あなた/友だちに渡す');
    await press(b, '「Sprite1」：担当したいと頼む');
    await busy(a, 'x', 4);
    await press(a, '「Sprite1」：渡す');
    await lists(b, 'Sprite1', 'あなた/友だちに渡す');
    assert.deepEqual((await told(b)).slice(1), ['「Sprite1」があなたの担当になりました。']);
    await busy(b, 'y', 4);
    const {summary} = await allSame({open: [a, b]} as Pair);
    const {blocks} = summary.targets.find(each => each.name === 'Sprite1')!;
    assert.ok('x0' in blocks && 'y0' in blocks);
    // 押したボタンが描き直されても、キーボードの位置を失わない
    await a.focus('#panel button[data-id="end"]');
    await press(b, '「Sprite1」：友だちに渡す');
    await lists(a, 'Sprite1', 'あなた/友だちに渡す');
    assert.equal(await a.evaluate(() => (document.activeElement as HTMLElement).dataset.id), 'end');
    await press(a, '共同編集を終える');
    await a.click('.tw-plus-end__confirm');
    for (const page of [a, b]) await poll(() => text(page), now => now.includes('友だちを招待'), 5000, 'alone again');
});

test('HM-02 another project is opened: this person leaves and is told, the friend can go on; a code area made anew has its rows again', {timeout: 90_000}, async t => {
    const [a, b] = await together(t, 'hm2');
    await show(a, 'Sprite1');
    await poll(() => ownerRows(a), rows => rows.length === 1, 5000, 'the row');
    await inPage(a, api => api.renewCodeArea(), null);
    assert.equal((await ownerRows(a)).length, 0);
    await show(a, 'Sprite2');
    await poll(() => ownerRows(a), rows => rows.length === 1, 5000, 'the row in the new code area');
    await inPage(b, api => api.openOther(), null);
    await poll(() => text(b), now => now.includes('友だちを招待'), 8000, 'the start again');
    assert.deepEqual((await told(b)).slice(1), ['作品が変わったので、友だちとの共同編集から離れました。']);
    await poll(() => text(a), now => now.includes('接続が切れています'), 8000, 'the friend knows');
    assert.ok(await a.isVisible('#panel button:text-is("つなぎ直す")'));
    await press(a, 'ひとりで続ける');
    await a.click('.tw-plus-end__confirm');
    await poll(() => text(a), now => now.includes('友だちを招待'), 5000, 'alone');
    // 同じ2人が、新しい作品でまた始められる
    await press(b, '友だちを招待');
    await b.waitForSelector('.tw-plus-pairing');
});

test('HM-03 the first save to a file: they stay together', {timeout: 90_000}, async t => {
    const [a, b] = await together(t, 'hm3');
    const key = await inPage(a, api => api.key(), null);
    await inPage(a, api => api.saveFile('first.sb3'), null);
    await new Promise(resolve => setTimeout(resolve, 800));
    assert.equal(await inPage(a, api => api.key(), null), key);
    await show(a, 'Sprite1');
    await busy(a, 'saved', 3);
    assert.ok('saved0' in (await allSame({open: [a, b]} as Pair)).summary.targets[1].blocks);
});

test('HM-05 the first save to a file with two tabs each: every tab of both people goes on together', {timeout: 90_000}, async t => {
    const pair = await twoPeople(environment(), t, 'hm5');
    const {a1, a2, b1, b2} = pair;
    await own(a1, 'Sprite1');
    await own(b1, 'Sprite2');
    const key = await inPage(a1, api => api.key(), null);
    await inPage(a1, api => api.saveFile('two-tabs.sb3'), null);
    await show(a1, 'Sprite1');
    await busy(a1, 'saver', 3);
    await show(b1, 'Sprite2');
    await busy(b1, 'friend', 3);
    await toFront(a2, a1);
    await show(a2, 'Sprite1');
    await busy(a2, 'other', 3);
    const {summary} = await allSame(pair);
    for (const id of ['saver0', 'other0']) assert.ok(id in summary.targets[1].blocks, id);
    assert.ok('friend0' in summary.targets[2].blocks);
    for (const page of [a1, a2]) assert.equal(await inPage(page, api => api.key(), null), key);
    for (const page of [a1, a2, b1, b2]) assert.equal(await inPage(page, api => api.state()?.linked, null), true);
});

test('HM-04 the page was opened from a friend\'s code: the screen that reads is there at once, and only once', {timeout: 90_000}, async t => {
    const page = await personOf(environment(), t, 'hm4', {home: true, address: 'https://editor.example/?twPlusCoCreationJoin=rear&twPlusCoCreationSwap=0'});
    await page.waitForSelector('.tw-plus-pairing[data-screen="2"]');
    assert.equal(await page.isVisible('.tw-plus-pairing__swap'), false);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.tw-plus-pairing', {state: 'detached'});
    await inPage(page, api => api.openOther(), null);
    await poll(() => text(page), now => now.includes('友だちを招待'), 8000, 'the start again');
    assert.equal(await page.$('.tw-plus-pairing'), null);
});
});
