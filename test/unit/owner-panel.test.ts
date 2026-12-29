// SPDX-License-Identifier: MPL-2.0
//
// 担当の表示の決め方の試験（OP、docs/design.ja.md）。

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {askedOf, canPress, ownerCase, ownerNews} from '../../src/owner-panel.ts';
import type {RoomSide, RoomState, TargetKey} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const A = 'a' as TargetKey, B = 'b' as TargetKey;
const state = (owners: Record<string, RoomSide | null>, wants: Record<string, RoomSide> = {}, more: Partial<RoomState> = {}): RoomState =>
    ({id: 'r/1', side: 'host', owners, stage: 's' as TargetKey, giving: [], wants, ending: null, linked: true, bridge: null, waiting: 0, received: 0, ...more});

test('OP-01 each side sees whose it is, and what waits for it', () => {
    const now = state({[A]: 'host', [B]: 'guest'}, {[A]: 'guest', [B]: 'host'});
    const other = {...now, side: 'guest' as const};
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
