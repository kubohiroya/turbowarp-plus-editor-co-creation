// SPDX-License-Identifier: MPL-2.0
//
// つなぐための QR コードの組の試験（PC、docs/design.ja.md）。

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CodeCollector, makeCodes, type CodeRead, type PairMessage} from '../../src/pair-codes.ts';

const reads = (message: PairMessage): CodeRead[] => makeCodes(message).map(({bytes, index, count, parity}) =>
    ({bytes, sequenceIndex: index, sequenceSize: count, sequenceId: String(parity)}));
const offer = (id: string, data = `{"type":"offer","sdp":"v=0\\r\\n${id.repeat(500)}"}`): PairMessage => ({kind: 'offer', id, to: '', data});

test('PC-01 the codes are read in any order and more than once; the text comes back as it was', () => {
    const codes = reads(offer('ab'));
    assert.ok(codes.length > 2, `${codes.length} codes`);
    const collector = new CodeCollector(() => true);
    assert.equal(collector.add(codes.at(-1)!), null);
    assert.equal(collector.add(codes.at(-1)!), null);
    assert.deepEqual([collector.received, collector.required], [1, codes.length]);
    const found = codes.map(code => collector.add(code)).find(Boolean);
    assert.deepEqual(found, offer('ab'));
});

test('PC-02 codes of another message do not mix in: the newer one is collected', () => {
    const old = reads(offer('old')), now = reads(offer('new'));
    const collector = new CodeCollector(() => true);
    collector.add(old[0]);
    assert.equal(now.map(code => collector.add(code)).find(Boolean)?.id, 'new');
});

test('PC-03 a message of the other kind, an answer to an older offer, a damaged one and any other code are left out', () => {
    const collector = new CodeCollector(message => message.kind === 'answer' && message.to === 'now');
    const all = (message: PairMessage) => reads(message).map(code => collector.add(code)).find(Boolean) ?? null;
    assert.equal(all(offer('now')), null);
    assert.equal(all({kind: 'answer', id: 'x', to: 'before', data: 'sdp'}), null);
    const bytes = new TextEncoder().encode('https://example.com/');
    assert.equal(collector.add({bytes, sequenceIndex: -1, sequenceSize: -1, sequenceId: ''}), null);
    const [code] = reads({kind: 'answer', id: 'y', to: 'now', data: 'sdp'});
    const damaged = code.bytes.slice();
    damaged[damaged.length - 1] ^= 1;
    assert.equal(collector.add({...code, bytes: damaged}), null);
    assert.equal(all({kind: 'answer', id: 'z', to: 'now', data: 'sdp'})?.id, 'z');
});
