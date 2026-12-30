// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面の設定と、アドレスの引数の試験（PS、docs/design.ja.md）。

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSettings, joinAddress, readAddress, withoutJoin} from '../../src/settings.ts';

const PAGE = 'https://editor.example/editor.html';
function storage(first?: string) {
    const values = new Map<string, string>(first === undefined ? [] : [['tw-plus-co-creation:pairing', first]]);
    return () => ({getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }});
}

test('PS-01 the address comes before the saved setting, which comes before the first value; the address is not saved', () => {
    const kept = storage();
    assert.equal(createSettings(kept).swap(), true);
    createSettings(kept).save({swap: false});
    assert.equal(createSettings(kept).swap(), false);
    const asked = createSettings(kept, readAddress(`${PAGE}?twPlusCoCreationSwap=1`));
    assert.deepEqual([asked.swap(), asked.fixed('swap')], [true, true]);
    asked.save({way: 'rear'});
    const later = createSettings(kept);
    assert.deepEqual([later.swap(), later.fixed('swap'), later.way()], [false, false, 'rear']);
});

test('PS-02 values that cannot be read, saved or asked for, count as not given', () => {
    for (const value of ['', 'true', '2', '01']) assert.deepEqual(readAddress(`${PAGE}?twPlusCoCreationSwap=${value}&twPlusCoCreationJoin=${value}`), {});
    for (const text of ['{', 'null', '3', '{"way":"up","swap":"no"}']) {
        const settings = createSettings(storage(text));
        assert.deepEqual([settings.way(), settings.swap()], [null, true], text);
    }
    const none = createSettings(() => { throw new Error('no storage'); });
    none.save({swap: false, way: 'face'});
    assert.deepEqual([none.swap(), none.way()], [false, 'face']);
});

test('PS-04 the seconds until two devices start by themselves: a whole number from 1 to 60, or off', () => {
    for (const [value, wanted] of [['1', 1], ['60', 60], ['off', 'off']] as const) {
        const settings = createSettings(storage('{"autoStart":9}'), readAddress(`${PAGE}?twPlusCoCreationAutoStart=${value}`));
        assert.deepEqual([settings.autoStart(), settings.fixed('autoStart'), settings.fixed('swap')], [wanted, true, false]);
    }
    for (const value of ['0', '61', '05', '-1', '2.5', '1e1', 'OFF', '', ' 5']) {
        const settings = createSettings(storage(), readAddress(`${PAGE}?twPlusCoCreationAutoStart=${encodeURIComponent(value)}`));
        assert.deepEqual([settings.autoStart(), settings.fixed('autoStart')], [5, false], value);
    }
    const kept = storage();
    createSettings(kept).save({autoStart: 'off'});
    assert.equal(createSettings(kept).autoStart(), 'off');
    createSettings(kept).save({autoStart: 12, swap: false});
    assert.deepEqual([createSettings(kept).autoStart(), createSettings(kept).swap()], [12, false]);
    for (const value of ['0', '61', '"5"', '2.5', 'null']) assert.equal(createSettings(storage(`{"autoStart":${value}}`)).autoStart(), 5);
});

test('PS-03 the address for a friend keeps the others, says how to join, and loses only that once opened', () => {
    const address = joinAddress(`${PAGE}?twPlusCoCreation=1#`, {swap: false});
    assert.deepEqual(readAddress(address), {join: 'rear', swap: false});
    assert.equal(withoutJoin(address), `${PAGE}?twPlusCoCreation=1&twPlusCoCreationSwap=0#`);
    assert.equal(withoutJoin(`${PAGE}#123`), `${PAGE}#123`);
});
