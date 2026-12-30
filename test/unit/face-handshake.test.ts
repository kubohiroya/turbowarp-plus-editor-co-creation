// SPDX-License-Identifier: MPL-2.0
//
// 向かい合わせた2台が、コードを見せ合う手順の試験（FH、docs/design.ja.md）。
// turbowarp-webrtc-qrcode-pairing の face-handshake.test.ts を元にした（MPL-2.0）。

import {describe, test} from 'node:test';
import assert from 'node:assert/strict';
import type {StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import {createFaceHandshake, type FaceHandshake, type FaceOptions} from '../../src/face-handshake.ts';
import {formatFaceStatus, isOtherFaceStatus, readFaceStatus, SIGHT} from '../../src/face-status.ts';
import {makeCodes, type CodeRead} from '../../src/pair-codes.ts';
import type {AutoStart} from '../../src/settings.ts';

const readOf = ({bytes, index, count, parity}: StructuredAppendSymbol): CodeRead => count > 1 ?
    {bytes, sequenceIndex: index, sequenceSize: count, sequenceId: String(parity)} : {bytes, sequenceIndex: -1, sequenceSize: -1, sequenceId: ''};
const textRead = (text: string): CodeRead => ({bytes: new TextEncoder().encode(text), sequenceIndex: -1, sequenceSize: -1, sequenceId: ''});

/** One device: a handshake, what is on its screen, and what happened. */
interface Device {screen: CodeRead | null; events: string[]; hands: FaceHandshake}
type Time = {now: number};
function device(id: string, side: 'host' | 'guest', time: Time, more: Partial<FaceOptions> & {autoStart?: AutoStart} = {}): Device {
    const made = {screen: null, events: [] as string[]} as unknown as Device;
    const {events} = made;
    made.hands = createFaceHandshake({
        side, id, autoStart: 5, now: () => time.now,
        createOffer: async () => `offer ${id.repeat(90)}`,
        acceptOffer: async offer => {
            events.push(`took ${offer.slice(0, 14)}`);
            return `answer ${id.repeat(90)}`;
        },
        acceptAnswer: async answer => { events.push(`took ${answer.slice(0, 15)}`); },
        show: symbol => { made.screen = readOf(symbol); },
        onChange: () => {},
        onRead: ({received, required, whole}) => { events.push(`${received}/${required}${whole ? ' whole' : ''}`); },
        onRestart: () => { events.push('restart'); },
        onSameSide: () => { events.push('same side'); },
        onError: error => { events.push(`error ${String(error)}`); },
        ...more
    });
    made.hands.begin();
    return made;
}
/** Lets the devices look at each other every 100 ms. `sight` tells who can see at that moment. */
async function run(a: Device, b: Device, time: Time, ms: number, sight: (step: number) => [boolean, boolean] = () => [true, true]): Promise<void> {
    for (let step = 0; step < ms / 100; step++) {
        time.now += 100;
        const [onA, onB] = [a.screen, b.screen], [aSees, bSees] = sight(step);
        if (aSees && onB) a.hands.see(onB);
        if (bSees && onA) b.hands.see(onA);
        await new Promise(resolve => setImmediate(resolve));
        a.hands.tick();
        b.hands.tick();
    }
}
const pair = (more: Parameters<typeof device>[3] = {}, others = more) => {
    const time = {now: 0};
    return {time, a: device('AAAAAAAA', 'guest', time, others), b: device('BBBBBBBB', 'host', time, more)};
};
const phases = (...all: Device[]) => all.map(({hands}) => hands.state().phase);
const sights = (...all: Device[]) => all.map(({hands}) => [hands.state().sees, hands.state().isSeen]);

test('FH-01 the status reads back as it was; anything else is left out, and another version is told apart', () => {
    for (const status of [
        {from: 'AAAAAAAA', to: '', got: 0, sight: SIGHT.none, side: 'host', autoStart: 'off'},
        {from: 'AAAAAAAA', to: 'BBBBBBBB', got: 0b1011, sight: SIGHT.ready, side: 'guest', autoStart: 60}
    ] as const) assert.deepEqual(readFaceStatus(textRead(formatFaceStatus(status))), status);
    for (const text of ['', 'https://example.org/#AAAAAAAA', 'TWCOFACE1:AAAAAAAA', 'TWCOFACE1:AAAAAAAA:-:0:4:H:5', 'TWCOFACE1:AAAAAAAA:-:0:0:H:61', 'TWCOFACE1:AAAAAAAA:-:0:0:X:5']) {
        assert.equal(readFaceStatus(textRead(text)), null, text);
        assert.equal(isOtherFaceStatus(textRead(text)), false, text);
    }
    assert.equal(isOtherFaceStatus(textRead('TWCOFACE2:whatever')), true);
});

describe('two devices facing each other', () => {
    test('FH-02 the host shows first, and all is exchanged by itself', async () => {
        const {time, a, b} = pair();
        await run(a, b, time, 15_000);
        assert.deepEqual([a.events.at(-1), b.events.at(-1)], ['took offer BBBBBBBB', 'took answer AAAAAAAA']);
        assert.deepEqual(phases(a, b), ['connecting', 'connecting']);
        assert.ok(b.events.length > 2, 'more than one code');
    });

    test('FH-03 they do not start before both see each other, nor after a glance in passing', async () => {
        const {time, a, b} = pair();
        await run(a, b, time, 8000, () => [false, true]);
        assert.deepEqual([phases(a, b), b.hands.met()], [['aligning', 'aligning'], true]);
        await run(a, b, time, 1000);
        assert.deepEqual(sights(a, b), [[true, true], [true, true]]);
        await run(a, b, time, 2000, () => [false, false]);
        assert.deepEqual([sights(a, b), phases(a, b)], [[[false, false], [false, false]], ['aligning', 'aligning']]);
    });

    for (const index of [0, 1]) {
        test(`FH-04 they start together when device ${index} is told to, but not before both see each other`, async () => {
            const {time, a, b} = pair();
            const told = [a, b][index].hands;
            told.request();
            await run(a, b, time, 1000, () => [index === 0, index === 1]);
            told.request();
            assert.equal(told.state().ready, false);
            await run(a, b, time, 1000);
            assert.deepEqual(phases(a, b), ['aligning', 'aligning']);
            told.request();
            await run(a, b, time, 500);
            assert.deepEqual(phases(a, b), ['exchanging', 'exchanging']);
        });
    }

    test('FH-05 the seconds of the host count for both', async () => {
        // 参加者は1秒で始めるつもりでも、ホストの9秒を待つ
        const slow = pair({autoStart: 9}, {autoStart: 1});
        await run(slow.a, slow.b, slow.time, 8000);
        assert.deepEqual(phases(slow.a, slow.b), ['aligning', 'aligning']);
        assert.ok([slow.a, slow.b].every(({hands}) => [1, 2].includes(hands.state().seconds!)));
        await run(slow.a, slow.b, slow.time, 2000);
        assert.deepEqual(phases(slow.a, slow.b), ['exchanging', 'exchanging']);
        const quick = pair({autoStart: 1}, {autoStart: 'off'});
        await run(quick.a, quick.b, quick.time, 2000);
        assert.deepEqual(phases(quick.a, quick.b), ['exchanging', 'exchanging']);
        const never = pair({autoStart: 'off'}, {autoStart: 1});
        await run(never.a, never.b, never.time, 70_000);
        assert.deepEqual([phases(never.a, never.b), never.a.hands.state().seconds], [['aligning', 'aligning'], null]);
        never.a.hands.request();
        await run(never.a, never.b, never.time, 500);
        assert.deepEqual(phases(never.a, never.b), ['exchanging', 'exchanging']);
    });

    test('FH-06 both go back to placing when only one of them has lost the other, and go on from where they were', async () => {
        const {time, a, b} = pair();
        for (let turn = 0; turn < 200 && !a.events.length; turn++) await run(a, b, time, 100);
        const before = [...a.events];
        assert.ok(before.length > 0);
        await run(a, b, time, 3500, () => [false, true]);
        assert.deepEqual([a.hands.state().lost, b.hands.state().lost], [true, true]);
        await run(a, b, time, 20_000);
        assert.deepEqual(a.events.slice(0, before.length), before);
        assert.equal(a.events.filter(event => event.startsWith('1/')).length, 1);
        assert.deepEqual(phases(a, b), ['connecting', 'connecting']);
    });

    test('FH-07 they finish although most looks fail', async () => {
        const {time, a, b} = pair();
        await run(a, b, time, 90_000, step => [step % 3 === 0, step % 5 === 0]);
        assert.deepEqual(phases(a, b), ['connecting', 'connecting']);
    });

    test('FH-08 a mirror and the pair beside them do not mislead them', async () => {
        const {time, a, b} = pair();
        const c = device('CCCCCCCC', 'guest', time), d = device('DDDDDDDD', 'host', time);
        a.hands.see(a.screen!);
        assert.equal(a.hands.met(), false);
        await run(a, b, time, 300);
        for (let turn = 0; turn < 200; turn++) {
            await run(c, d, time, 100);
            if (turn % 4 === 0) a.hands.see(d.screen!);
            await run(a, b, time, 100);
        }
        assert.deepEqual([a, b].map(({events}) => events.filter(event => event.startsWith('took'))), [['took offer BBBBBBBB'], ['took answer AAAAAAAA']]);
    });

    test('FH-09 one of them starts anew: the other one does so too', async () => {
        const {time, a, b} = pair();
        await run(a, b, time, 6000);
        assert.equal(phases(b)[0], 'exchanging');
        const again = device('EEEEEEEE', 'guest', time);
        await run(again, b, time, 2000);
        assert.ok(!b.events.includes('restart'));
        await run(again, b, time, 3000);
        assert.ok(b.events.includes('restart'));
    });

    test('FH-10 both invite: both are told; an offer that could not be made is told as well', async () => {
        const time = {now: 0};
        const b = device('BBBBBBBB', 'host', time), d = device('DDDDDDDD', 'host', time);
        await run(b, d, time, 2000);
        assert.deepEqual([b, d].map(({events}) => events[0]), ['same side', 'same side']);
        const broken = pair({createOffer: () => Promise.reject(new Error('no'))});
        await run(broken.a, broken.b, broken.time, 7000);
        assert.ok(broken.b.events.includes('error Error: no'));
    });

    test('FH-11 codes of the other way of connecting are not taken for theirs', async () => {
        const {time, a, b} = pair();
        await run(a, b, time, 5600);
        for (const code of makeCodes({kind: 'offer', side: 'host', id: 'x', to: '', data: 'z'.repeat(900)})) a.hands.see(readOf(code));
        assert.ok(!a.events.some(event => event.startsWith('took offer') || event.startsWith('took z')), String(a.events));
    });
});
