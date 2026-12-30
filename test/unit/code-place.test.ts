// SPDX-License-Identifier: MPL-2.0
//
// 見せるコードの置き場所の試験（CP）。turbowarp-webrtc-qrcode-pairing から写した（MPL-2.0）。

import {describe, test} from 'node:test';
import assert from 'node:assert/strict';
import {follow, keepInside, largestSide, type Panel} from '../../src/code-place.ts';

/** A laptop, two phones, a tall tablet, and a tiny panel. */
const panels: Panel[] = [
    {width: 1120, height: 480, buttons: {x: 140, y: 440}, picture: {x: 846, y: 320}},
    {width: 358, height: 430, buttons: {x: 140, y: 390}, picture: {x: 268, y: 280}},
    {width: 343, height: 288, buttons: {x: 140, y: 248}, picture: {x: 282, y: 186}},
    {width: 788, height: 740, buttons: {x: 140, y: 700}, picture: {x: 440, y: 480}},
    // Without the picture.
    {width: 788, height: 900, buttons: {x: 140, y: 860}, picture: {x: 788, y: 900}},
    {width: 200, height: 160, buttons: {x: 60, y: 120}, picture: {x: 150, y: 110}}
];

describe('where the code stands in its panel', () => {
    test('CP-01 keeps all of it in the panel and out of both corners, wherever it is dragged and however large it is', () => {
        for (const panel of panels) {
            const most = largestSide(panel);
            assert.ok(most > 100);
            for (const share of [0.3, 0.5, 0.75, 1]) {
                for (let x = -1000; x <= 1000; x += 50) {
                    for (let y = -1000; y <= 1000; y += 50) {
                        const {side, ...place} = keepInside({x, y, side: most * share}, panel);
                        assert.equal(side, most * share);
                        assert.ok(place.x >= 0);
                        assert.ok(place.y >= 0);
                        assert.ok(place.x + side <= panel.width + 1e-6);
                        assert.ok(place.y + side <= panel.height + 1e-6);
                        assert.equal(place.x >= panel.buttons.x || place.y + side <= panel.buttons.y + 1e-6, true);
                        assert.equal(place.x + side <= panel.picture.x + 1e-6 || place.y + side <= panel.picture.y + 1e-6, true);
                    }
                }
            }
        }
    });

    test('CP-02 leaves it alone where nothing is in the way', () => {
        assert.deepEqual(keepInside({x: 20, y: 30, side: 200}, panels[0]!), {x: 20, y: 30, side: 200});
        assert.deepEqual(keepInside({x: 300, y: 280, side: 200}, panels[0]!), {x: 300, y: 280, side: 200});
    });

    test('CP-03 follows one finger without changing the size', () => {
        const moved = follow({x: 10, y: 10, side: 100}, [{x: 50, y: 50}], [{x: 80, y: 40}], {least: 30, most: 200});
        assert.deepEqual(moved, {x: 40, y: 0, side: 100});
    });

    test('CP-04 grows and shrinks around the middle of two fingers, within its limits', () => {
        const start = {x: 100, y: 100, side: 100};
        const from = [{x: 140, y: 150}, {x: 160, y: 150}];
        const limits = {least: 60, most: 200};
        assert.deepEqual(follow(start, from, [{x: 135, y: 150}, {x: 165, y: 150}], limits), {x: 75, y: 75, side: 150});
        assert.deepEqual(follow(start, from, [{x: 50, y: 150}, {x: 250, y: 150}], limits), {x: 50, y: 50, side: 200});
        assert.deepEqual(follow(start, from, [{x: 149, y: 150}, {x: 151, y: 150}], limits), {x: 120, y: 120, side: 60});
    });
});
