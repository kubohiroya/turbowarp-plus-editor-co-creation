// SPDX-License-Identifier: MPL-2.0
//
// 2人をつなぐ手順（docs/design.ja.md）。画面（pairing-dialog.ts）は、この状態を表示する。
//
//   ホスト：招待のコードを見せながら、相手の返事のコードを読む → つながる → 作品を送る
//   参加者：招待のコードを読む → 返事のコードを見せる → つながる → 作品を受け取る
//
// - 2台を向かい合わせれば、どちらも見せながら読むので、途中の操作は要らない。
// - 参加者は、返事を見せている間も読み続ける。ホストが招待を作り直したら、新しい招待に答え直す。
// - 切れた後のつなぎ直しも同じ手順。部屋に残っている参加者は、離れていた間の分だけを受け取る。

import type {StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import type {CoCreationRoom, CommandRefusal, RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import type {Lines} from './lines.ts';
import {CodeCollector, makeCodes, type CodeRead, type PairMessage} from './pair-codes.ts';

/** `not-connected`: the codes were read, but no line came up. `over`: the host works with another person now. */
export type PairProblem = CommandRefusal | 'not-connected' | 'over' | 'error';
export interface PairingState {
    phase: 'starting' | 'show' | 'read' | 'answer' | 'connecting' | 'sending' | 'receiving' | 'done' | 'failed';
    /** What to show the other device, one after another. */
    codes: StructuredAppendSymbol[];
    /** Codes read of the message under way; `required` is 0 before the first. */
    received: number;
    required: number;
    /** The line was lost on the way: reading again goes on from there. */
    lost: boolean;
    /** Of the images and sounds, 0 to 1; null when unknown. */
    share: number | null;
    problem: PairProblem | null;
    /** Whether this was a new connection of a room there was before. */
    again: boolean;
}
export interface Pairing {
    readonly side: RoomSide;
    state(): PairingState;
    onChange(listener: () => void): () => void;
    /** A code the camera saw. */
    read(code: CodeRead): void;
    /** After `failed`: from the beginning. */
    retry(): void;
    /** Stops. False when the project is being loaded already, which cannot be undone. */
    cancel(): boolean;
    dispose(): void;
}
export interface PairingOptions {
    side: RoomSide;
    room: CoCreationRoom;
    lines: Lines;
    connectMs?: number;
    log?(message: string, detail?: unknown): void;
}

export function createPairing(options: PairingOptions): Pairing {
    const {side, room, lines} = options;
    const log = options.log ?? (() => {});
    const listeners = new Set<() => void>();
    const again = !!room.state()?.id;
    const blank = (): PairingState => ({phase: 'starting', codes: [], received: 0, required: 0, lost: false, share: null, problem: null, again});
    let state = blank();
    /** The offer this side made, or answered. */
    let exchange = '';
    let collector: CodeCollector;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let turn = 0;
    let stopped = false;

    const set = (next: Partial<PairingState>) => {
        if (stopped) return;
        state = {...state, ...next};
        for (const listener of [...listeners]) listener();
    };
    const finished = () => stopped || state.phase === 'done' || state.phase === 'failed';
    const fail = (problem: PairProblem) => {
        if (finished()) return;
        clearTimeout(timer);
        set({phase: 'failed', problem, codes: []});
    };
    const newId = () => crypto.randomUUID().slice(0, 8);

    const collect = () => new CodeCollector(message => side === 'host' ? message.kind === 'answer' && message.to === exchange :
        message.kind === 'offer' && message.id !== exchange);

    async function start(lost = false): Promise<void> {
        const mine = ++turn;
        clearTimeout(timer);
        exchange = '';
        collector = collect();
        set({...blank(), lost});
        try {
            if (side === 'guest') {
                if (!room.state()) {
                    const replaceable = await room.replaceable();
                    if (mine !== turn) return;
                    // 読み取った後で断らずに、先に伝える
                    if (!replaceable) return fail('unsaved');
                }
                lines.receive();
                return set({phase: 'read'});
            }
            const data = await lines.offer();
            if (mine !== turn) return;
            exchange = newId();
            set({phase: 'show', codes: makeCodes({kind: 'offer', id: exchange, to: '', data})});
        } catch (error) {
            log('pairing: it did not start', error);
            if (mine === turn) fail('error');
        }
    }

    async function take(message: PairMessage): Promise<void> {
        const mine = ++turn;
        try {
            if (side === 'host') {
                set({phase: 'connecting', codes: []});
                timer = setTimeout(() => fail('not-connected'), options.connectMs ?? 20_000);
                await lines.accept(message.data);
                return;
            }
            exchange = message.id;
            const data = await lines.answer(message.data);
            if (mine !== turn) return;
            set({phase: 'answer', codes: makeCodes({kind: 'answer', id: newId(), to: exchange, data}), received: 0, required: 0});
        } catch (error) {
            log('pairing: the code could not be used', error);
            if (mine === turn) fail('error');
        }
    }

    const check = () => {
        if (finished()) return;
        if (lines.over()) return fail('over');
        const alive = lines.first();
        if (alive && room.state()?.linked && !room.works().some(work => work.what === 'join')) {
            clearTimeout(timer);
            return set({phase: 'done', codes: [], share: null});
        }
        if (side === 'host') {
            if (alive && state.phase === 'connecting') {
                clearTimeout(timer);
                set({phase: 'sending', lost: false});
            } else if (!alive && state.phase === 'sending') {
                // 新しい招待を見せる。相手は、残りだけを受け取る
                void start(true);
            }
            return;
        }
        if (room.state()) return;
        if (alive && state.phase !== 'receiving') {
            set({phase: 'receiving', codes: [], lost: false});
        } else if (!alive && state.phase === 'receiving') {
            // 受け取った分は残っている：次の線で続きから
            exchange = '';
            collector = collect();
            set({phase: 'read', lost: true, received: 0, required: 0});
        }
    };
    const offs = [
        lines.onChange(check), room.onChange(check),
        room.onWork(() => {
            const join = room.works().find(work => work.what === 'join');
            if (join?.total && state.phase === 'receiving') set({share: (join.sent ?? 0) / join.total});
        }),
        room.onResult((work, end) => { if (work.what === 'join' && 'refused' in end) fail(end.refused); })
    ];
    const handle: Pairing = {
        side,
        state: () => state,
        onChange(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        read(code) {
            if (state.phase !== 'show' && state.phase !== 'read' && state.phase !== 'answer') return;
            const message = collector.add(code);
            if (message) void take(message);
            // 返事を見せている間も同じ招待が映り続ける：読めた枚数は出さない
            else if (state.phase !== 'answer' && (collector.received !== state.received || collector.required !== state.required)) {
                set({received: collector.received, required: collector.required});
            }
        },
        retry() { void start(); },
        cancel() {
            if (state.phase !== 'done' && !lines.cancel()) return false;
            handle.dispose();
            return true;
        },
        dispose() {
            stopped = true;
            turn++;
            clearTimeout(timer);
            for (const off of offs) off();
            listeners.clear();
        }
    };
    void start();
    return handle;
}
