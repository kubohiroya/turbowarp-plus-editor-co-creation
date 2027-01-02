// SPDX-License-Identifier: MPL-2.0
//
// 担当の表示の決め方の試験（OP、docs/design.ja.md）。

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {askedOf, canPress, ownerButtons, ownerCase, ownerNews} from '../../src/owner-panel.ts';
import {ownerWords} from '../../src/messages-owners.ts';
import {nameOf, peopleNews} from '../../src/people.ts';
import type {RoomPerson, RoomState, TargetKey} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const A = 'a' as TargetKey, B = 'b' as TargetKey;
const state = (owners: Record<string, RoomPerson | null>, wants: Record<string, RoomPerson> = {}, more: Partial<RoomState> = {}): RoomState =>
    ({id: 'r/1', side: 'host', me: 'host', people: [{id: 'guest', linked: true}], owners, stage: 's' as TargetKey, giving: [], wants, ending: null, linked: true, bridge: null, waiting: 0, received: 0, ...more});

test('OP-01 each side sees whose it is, and what waits for it', () => {
    const now = state({[A]: 'host', [B]: 'guest'}, {[A]: 'guest', [B]: 'host'});
    const other = {...now, side: 'guest' as const, me: 'guest' as const, people: [{id: 'host' as const, linked: true}]};
    assert.deepEqual([ownerCase(now, A, false), ownerCase(now, A, true), ownerCase(now, B, false), ownerCase(other, B, false)], ['mine', 'giving', 'asking', 'mine']);
    assert.deepEqual([ownerCase(state({[A]: null}), A, false), ownerCase(now, 'new' as TargetKey, false)], ['free', null]);
    assert.deepEqual([askedOf(now), askedOf(other)], [[A], [B]]);
    const alone = state({}, {}, {linked: false});
    assert.deepEqual([canPress(alone, 'take'), canPress(alone, 'give'), canPress({...alone, side: 'guest'}, 'take')], [true, false, false]);
});

test('OP-02 news: what came, and what the friend keeps; not what this person ended or did, nor a new room', () => {
    const asking = state({[A]: 'guest'}, {[A]: 'host'});
    const none = new Set<TargetKey>();
    assert.deepEqual(ownerNews(asking, state({[A]: 'host'}), none), [{what: 'came', key: A}]);
    assert.deepEqual(ownerNews(asking, state({[A]: 'guest'}), none), [{what: 'kept', key: A}]);
    assert.deepEqual(ownerNews(asking, state({[A]: 'guest'}), new Set([A])), []);
    assert.deepEqual(ownerNews(asking, state({}), none), [], 'deleted');
    assert.deepEqual(ownerNews(state({[A]: null}), state({[A]: 'host', [B]: 'host'}), none), []);
    assert.deepEqual(ownerNews(asking, state({[A]: 'host'}, {}, {id: 'r/2'}), none), []);
});

const three: Partial<RoomState> = {people: [{id: 'guest', linked: true}, {id: 'guest2', linked: true}]};
test('OP-03 with several others: a button for each to give it to, one asking at a time, and everybody is called by the same number', () => {
    const words = ownerWords('ja');
    const now = state({[A]: 'host', [B]: 'guest'}, {[B]: 'guest2'}, three);
    const labels = (each: RoomState, key: TargetKey, which: 'mine' | 'other') => ownerButtons(each, key, which, words).map(({label, off}) => [label, off]);
    assert.deepEqual(labels(now, A, 'mine'), [['2番に渡す', false], ['3番に渡す', false]]);
    assert.deepEqual(labels(now, B, 'other'), [['担当したいと頼む', words.taken]]);
    assert.deepEqual(labels(state({[A]: 'host'}), A, 'mine'), [['友だちに渡す', false]]);
    assert.deepEqual((['host', 'guest', 'guest2', 'guest4'] as const).map(id => nameOf(id, 'ja')), ['1番の人', '2番の人', '3番の人', '5番の人']);
});

test('OP-04 who came and went: told to the others, not for two people, and not when it ends', () => {
    const two = state({}), all = state({}, {}, three);
    assert.deepEqual(peopleNews(two, all), [], 'the host invited them');
    assert.deepEqual(peopleNews(all, two), [{what: 'left', id: 'guest2'}]);
    const guest = {...two, side: 'guest' as const, me: 'guest' as const, people: [{id: 'host' as const, linked: true}]};
    const withAnother = {...guest, people: [...guest.people, {id: 'guest2' as const, linked: true}]};
    assert.deepEqual(peopleNews(guest, withAnother), [{what: 'came', id: 'guest2'}]);
    assert.deepEqual(peopleNews(all, {...two, ending: 'asked'}), []);
});
