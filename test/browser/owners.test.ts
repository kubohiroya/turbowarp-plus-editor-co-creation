// SPDX-License-Identifier: MPL-2.0
//
// 担当を渡す・引き受ける画面の試験（OW、docs/design.ja.md）。

import {describe, test, type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import type {Page} from 'playwright';
import {allSame, busy, pairUp, ownerPress, ownerRows, show, twoPeople, type Pair} from './co-harness.ts';
import {inPage, poll, useBrowser} from './harness.ts';

const environment = useBrowser();
async function people(t: TestContext, id: string): Promise<Pair> {
    return twoPeople(environment(), t, id, api => { api.tiles(); api.attach(); });
}
const says = (page: Page, rows: string[][]) => poll(() => ownerRows(page), now => JSON.stringify(now) === JSON.stringify(rows), 5000, `the panel says ${JSON.stringify(rows)}`);
const marks = (page: Page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-tw-plus-owner]')]
    .map(tile => [tile.textContent, tile.getAttribute('data-tw-plus-owner-label')])));
const told = (page: Page) => inPage(page, api => api.status().notices, null);
const MINE = ['あなたの担当です', '友だちに渡す'], OTHER = ['友だちの担当です。見るだけできます', '担当したいと頼む'];
const FREE = ['まだだれの担当でもありません', '引き受ける'], ASKED = ['友だちが「Sprite1」を担当したいそうです', '渡す', 'あとで'];

describe('owners', {concurrency: 2}, () => {
test('OW-01 take a free one, ask for it, hand it over right after an edit: nothing is lost, and only the new owner edits', {timeout: 60_000}, async t => {
    const pair = await people(t, 'ow1');
    const {a1, a2, b1} = pair;
    for (const page of [a1, b1]) await show(page, 'Sprite1');
    await says(b1, [FREE]);
    await ownerPress(a1, '引き受ける');
    await Promise.all([says(a1, [MINE]), says(a2, [MINE]), says(b1, [OTHER])]);
    assert.deepEqual([(await marks(a1)).Sprite1, (await marks(b1)).Sprite1, (await marks(b1)).Sprite2], [undefined, '友だち', '空き']);
    await ownerPress(b1, '担当したいと頼む');
    // どちらのタブにも出る
    await Promise.all([says(a1, [MINE, ASKED]), says(a2, [MINE, ASKED]), says(b1, [['友だちに頼んでいます…', '頼むのをやめる']])]);
    assert.equal((await marks(a1)).Sprite1, 'お願い');
    await busy(a1, 'last', 6);
    await ownerPress(a1, '渡す');
    await Promise.all([says(a1, [OTHER]), says(b1, [MINE])]);
    assert.deepEqual([await told(b1), await told(a1)], [['「Sprite1」があなたの担当になりました。'], []]);
    await busy(b1, 'then', 6);
    // 渡した後は、操作しても変わらない
    await busy(a1, 'not', 6).catch(() => {});
    const {summary} = await allSame(pair);
    const {blocks} = summary.targets.find(each => each.name === 'Sprite1')!;
    assert.ok('last0' in blocks && 'then0' in blocks && !('not0' in blocks));
    // 表示を替えた途端に押しても、替えた先のもの
    const now = await inPage(b1, api => {
        const {vm, target} = api.instance();
        vm.setEditingTarget(target('Sprite2').id);
        return document.querySelector('.tw-plus-co-creation-owner__row span')!.textContent;
    }, null);
    assert.equal(now, FREE[0]);
    // ステージの担当も渡せる
    await show(b1, 'Stage');
    await ownerPress(b1, '引き受ける');
    await says(b1, [MINE]);
    await ownerPress(b1, '友だちに渡す');
    await says(b1, [OTHER]);
    await poll(() => told(a1), list => list.includes('「ステージ」があなたの担当になりました。'), 5000, 'the stage came');
});

test('OW-02 the friend keeps it: the one who asked is told; one who no longer asks is not', {timeout: 60_000}, async t => {
    const {a1, b1} = await people(t, 'ow2');
    for (const page of [a1, b1]) await show(page, 'Sprite1');
    await ownerPress(b1, '引き受ける');
    await says(a1, [OTHER]);
    await ownerPress(a1, '担当したいと頼む');
    await says(b1, [MINE, ASKED]);
    await ownerPress(b1, 'あとで');
    await Promise.all([says(a1, [OTHER]), says(b1, [MINE])]);
    assert.deepEqual(await told(a1), ['「Sprite1」は、友だちがまだ使っています。']);
    await ownerPress(a1, '担当したいと頼む');
    await says(b1, [MINE, ASKED]);
    await ownerPress(a1, '頼むのをやめる');
    await Promise.all([says(a1, [OTHER]), says(b1, [MINE])]);
    assert.equal((await told(a1)).length, 1);
});

test('OW-03 while the line is cut nothing can be handed over; after that it can', {timeout: 60_000}, async t => {
    const pair = await people(t, 'ow3');
    const {a1, a2, b1, b2} = pair;
    for (const page of [a1, b1]) await show(page, 'Sprite1');
    await ownerPress(b1, '引き受ける');
    await Promise.all([says(a1, [OTHER]), says(b1, [MINE])]);
    for (const page of [a1, a2, b1, b2]) await inPage(page, api => api.closeLines(), null);
    await Promise.all([says(b1, [[MINE[0], '-友だちに渡す']]), says(a1, [[OTHER[0], '-担当したいと頼む']])]);
    await busy(b1, 'alone', 3);
    await pairUp(a1, b1, [a1, a2, b1, b2]);
    await ownerPress(b1, '友だちに渡す');
    await Promise.all([says(a1, [MINE]), says(b1, [OTHER])]);
    assert.ok('alone0' in (await allSame(pair)).summary.targets.find(each => each.name === 'Sprite1')!.blocks);
});

test('OW-04 the guest ends it in one tab: all four tabs are told once, and the tabs of one person go on together', {timeout: 60_000}, async t => {
    const {a1, a2, b1, b2} = await people(t, 'ow4');
    await show(b1, 'Sprite1');
    await ownerPress(b1, '引き受ける');
    await says(b1, [MINE]);
    await busy(b1, 'q', 5);
    await inPage(b1, api => api.end(), null);
    await poll(() => b1.evaluate(() => {
        const button = document.querySelector<HTMLElement>('.tw-plus-end__confirm');
        button?.click();
        return !!button;
    }), Boolean, 5000, 'confirmed');
    await Promise.all([a1, a2, b1, b2].map(page => poll(() => inPage(page, api => api.state(), null), state => !state, 5000, 'alone again')));
    const mine = '共同編集を終えました。', other = '友だちが共同編集を終えました。この作品は、あなたの作品として残っています。';
    assert.deepEqual(await Promise.all([a1, a2, b1, b2].map(told)), [[other], [other], [mine], [mine]]);
    await show(a1, 'Sprite1');
    await busy(a1, 'after', 3);
    const has = (page: Page) => inPage(page, api => Object.keys(api.summary().targets.find(each => each.name === 'Sprite1')!.blocks), null);
    await poll(() => has(a2), ids => ids.includes('q0') && ids.includes('after0'), 5000, "the host's other tab follows");
    assert.ok(!(await has(b2)).includes('after0'));
    assert.deepEqual(await marks(a1), {});
});
});
