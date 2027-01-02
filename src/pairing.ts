// SPDX-License-Identifier: MPL-2.0
//
// 2台をつなぐ手順（docs/design.ja.md）。画面（pairing-dialog.ts）は、この状態を表示する。
//
//   先に見せる側：(A) を見せる → 相手の (B) を読む → つながる
//   後に見せる側：相手の (A) を読む → (B) を見せる → つながる
//   向かい合わせ：2台が見せながら読む。手順は face-handshake.ts、先に見せるのはいつもホスト
//   つながった後：ホストが作品を送り、参加者が受け取る
//
// - 先に見せるのは、ふつうはホスト。入れ替えても、使う作品はホストのもののまま。
// - 見せながら読むか、交互にするかは、画面が決める。読んだコードは、待っている間だけ受け付ける。
// - 相手が別のつなぎ方なら、読んだコードで分かる。読んだ側が、相手のつなぎ方に合わせる。
// - カメラの許可を、(A) や (B) を作る前にもらう。許可がないと、ブラウザーが端末のアドレスを隠し、つながらない網がある。
// - 切れた後のつなぎ直しも同じ手順。部屋に残っている参加者は、離れていた間の分だけを受け取る。

import type {StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import type {CoCreationRoom, CommandRefusal, RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {CameraError, type CameraProblem} from './camera.ts';
import type {Lines} from './lines.ts';
import {createFaceHandshake, type FaceHandshake, type FaceState} from './face-handshake.ts';
import {isOtherFaceStatus, readFaceStatus} from './face-status.ts';
import type {AutoStart} from './settings.ts';
import {many} from './people.ts';
import {CodeCollector, makeCodes, type CodeRead, type PairMessage} from './pair-codes.ts';

/**
 * `not-connected`: the codes were read, but no line came up. `over`: the host works with another person now.
 * `same-side`: both invite, or both join. `version`: the other device has another version of these codes.
 */
export type PairProblem = CommandRefusal | CameraProblem | 'not-connected' | 'over' | 'same-side' | 'version' | 'error';
export interface PairingState {
    /** `idle`: waits for `begin`. */
    phase: 'idle' | 'starting' | 'facing' | 'show' | 'read' | 'answer' | 'connecting' | 'sending' | 'receiving' | 'done' | 'failed';
    /** What to show the other device, one after another. */
    codes: StructuredAppendSymbol[];
    /** Codes read of the message under way; `required` is 0 before the first. */
    received: number;
    required: number;
    missing: readonly number[];
    /** All of them were read. What follows from it comes with the next phase. */
    whole: boolean;
    /** This device shows its code first, and reads after that. */
    first: boolean;
    /** The two face each other, showing and reading at the same time; with `phase` `facing`, how far they are. */
    facing: boolean;
    face: FaceState | null;
    /** The other device shows its code first as well, so nobody would answer. */
    bothFirst: boolean;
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
    /** From the beginning, whatever it was at. Without `how`, as it was. */
    begin(how?: {first: boolean; facing: boolean}): void;
    /** Facing each other: starts without waiting any longer. */
    request(): void;
    /** Back to waiting for `begin`. False when it is too late for that. */
    rest(): boolean;
    /** A code the camera saw. */
    read(code: CodeRead): void;
    /** The camera did not open, or not again. */
    blind(error: unknown): void;
    /** Stops. False when the project is being loaded already, which cannot be undone. */
    cancel(): boolean;
    dispose(): void;
}
export interface PairingOptions {
    side: RoomSide;
    room: CoCreationRoom;
    lines: Lines;
    /** The host invites one more, rather than connecting again. */
    more?: boolean;
    /** Gets leave to use the camera. Rejects with a `CameraError`. */
    prepare(): Promise<unknown>;
    /** The host's counts for both devices. */
    autoStart?(): AutoStart;
    connectMs?: number;
    log?(message: string, detail?: unknown): void;
}

export function createPairing(options: PairingOptions): Pairing {
    const {side, room, lines, prepare} = options;
    const log = options.log ?? (() => {});
    const listeners = new Set<() => void>();
    const again = !!room.state()?.id && !options.more;
    /** The host has, or may get, lines to others: only the one of these codes counts. */
    const several = side === 'host' && !!room.state() && (!!options.more || many(room.state()!));
    if (several) lines.anew();
    let first = side === 'host';
    let facing = false;
    const unread = {received: 0, required: 0, missing: [], whole: false, bothFirst: false};
    const blank = (): PairingState => ({phase: 'starting', codes: [], ...unread, first, facing, face: null, lost: false, share: null, problem: null, again});
    let state = blank();
    /** The offer this side made, or answered. */
    let exchange = '';
    let collector: CodeCollector;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let turn = 0;
    let stopped = false;
    /** The lines are being closed on purpose: that is not a loss to recover from. */
    let leaving = false;
    const leave = () => {
        leaving = true;
        const left = lines.cancel();
        leaving = false;
        return left;
    };
    let handshake: FaceHandshake | null = null;
    let ticking: ReturnType<typeof setInterval> | undefined;
    const letGo = () => {
        handshake?.stop();
        handshake = null;
        clearInterval(ticking);
    };

    const set = (next: Partial<PairingState>) => {
        if (stopped) return;
        if (next.phase && next.phase !== 'facing') letGo();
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

    const wants = (message: PairMessage): boolean => {
        // 自分の画面が、鏡や窓に映ることもある
        if (message.id === exchange) return false;
        // 向かい合わせの途中のコードは、相手の名を持つ
        if (message.kind === 'offer' && message.to) return false;
        if (facing) return message.kind === 'offer';
        if (message.kind === (first ? 'answer' : 'offer') && (!first || message.to === exchange)) return true;
        if (first && message.kind === 'offer') {
            if (message.side === side) fail('same-side');
            else set({bothFirst: true});
        }
        return false;
    };
    const collect = () => new CodeCollector(wants, () => fail('version'));
    const trouble = (error: unknown): PairProblem => error instanceof CameraError ? error.problem : 'error';

    /** Tells whoever has work of their own before anything is asked of them. */
    async function mayJoin(mine: number): Promise<boolean> {
        if (side === 'host' || room.state()) return true;
        const replaceable = await room.replaceable();
        if (mine !== turn) return false;
        if (!replaceable) fail('unsaved');
        return replaceable;
    }
    async function start(lost = false): Promise<void> {
        const mine = ++turn;
        clearTimeout(timer);
        exchange = '';
        collector = collect();
        set({...blank(), lost});
        try {
            // 切れた後なら、もう確かめてある
            if (!lost && !await mayJoin(mine)) return;
            if (side === 'guest') lines.receive();
            await prepare();
            if (mine !== turn) return;
            if (facing) return face(mine);
            if (!first) return set({phase: 'read'});
            const data = await lines.offer();
            if (mine !== turn) return;
            exchange = newId();
            set({phase: 'show', codes: makeCodes({kind: 'offer', side, id: exchange, to: '', data})});
        } catch (error) {
            log('pairing: it did not start', error);
            if (mine === turn) fail(trouble(error));
        }
    }

    /** Shows and reads at the same time, from placing the two devices to the last code. */
    function face(mine: number): void {
        const now = handshake = createFaceHandshake({
            side, autoStart: options.autoStart?.() ?? 5,
            createOffer: () => lines.offer(), acceptOffer: offer => lines.answer(offer), acceptAnswer: answer => lines.accept(answer),
            show: symbol => { if (mine === turn) set({codes: [symbol]}); },
            onChange(next) {
                if (mine !== turn) return;
                if (next.phase === 'connecting' && state.face?.phase !== 'connecting') {
                    clearTimeout(timer);
                    timer = setTimeout(() => fail('not-connected'), options.connectMs ?? 20_000);
                }
                set({face: next});
            },
            onRead: progress => { if (mine === turn) set(progress); },
            onRestart: () => { if (mine === turn) void start(state.lost); },
            onSameSide: () => { if (mine === turn) fail('same-side'); },
            onError(error) {
                log('pairing: the codes could not be exchanged', error);
                if (mine === turn) fail('error');
            }
        });
        set({phase: 'facing', face: now.state()});
        now.begin();
        ticking = setInterval(() => now.tick(), 50);
    }
    /** What the other device shows while the two are placed; whether the code was one of those. */
    function meet(code: CodeRead): boolean {
        const status = readFaceStatus(code);
        if (!status) {
            if (!isOtherFaceStatus(code)) return false;
            fail('version');
            return true;
        }
        if (facing || first || state.phase !== 'read' || status.to) return true;
        if (status.side === side) fail('same-side');
        else {
            facing = true;
            first = side === 'host';
            void start(state.lost);
        }
        return true;
    }

    async function take(message: PairMessage): Promise<void> {
        const mine = ++turn;
        try {
            if (first) {
                set({phase: 'connecting', codes: []});
                timer = setTimeout(() => fail('not-connected'), options.connectMs ?? 20_000);
                await lines.accept(message.data);
                return;
            }
            if (message.side === side) return fail('same-side');
            exchange = message.id;
            const data = await lines.answer(message.data);
            if (mine !== turn) return;
            set({phase: 'answer', codes: makeCodes({kind: 'answer', side, id: newId(), to: exchange, data}), ...unread});
        } catch (error) {
            log('pairing: the code could not be used', error);
            if (mine === turn) fail('error');
        }
    }

    const check = () => {
        if (finished() || leaving) return;
        if (lines.over()) return fail('over');
        const alive = lines.first();
        // ホストには、ほかの人との線がもうあることがある：今つないだ線の相手を確かめる
        if (alive && (several ? lines.met() : room.state()?.linked) && !room.works().some(work => work.what === 'join')) {
            clearTimeout(timer);
            return set({phase: 'done', codes: [], share: null});
        }
        if (side === 'host') {
            if (alive && (state.phase === 'connecting' || state.phase === 'answer' || state.phase === 'facing')) {
                clearTimeout(timer);
                set({phase: 'sending', codes: [], lost: false});
            } else if (!alive && state.phase === 'sending') {
                // もう一度、同じ順番で見せ合う。相手は、残りだけを受け取る
                void start(true);
            }
            return;
        }
        if (room.state()) return;
        if (alive && state.phase !== 'receiving') {
            clearTimeout(timer);
            set({phase: 'receiving', codes: [], lost: false});
        } else if (!alive && state.phase === 'receiving') {
            // 受け取った分は残っている：次の線で続きから
            void start(true);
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
            if (state.phase !== 'show' && state.phase !== 'read' && state.phase !== 'answer' && state.phase !== 'facing') return;
            if (meet(code) && !facing) return;
            if (state.phase === 'facing') {
                handshake?.see(code);
                // 相手がまだ見つからないのに (A) が読めたら、相手は交互に見せるつなぎ方
                const offer = handshake && !handshake.met() ? collector.add(code) : null;
                if (!offer) return;
                facing = first = false;
                set({phase: 'read', facing, first, face: null, codes: [], received: Math.max(1, code.sequenceSize), required: Math.max(1, code.sequenceSize), missing: [], whole: true});
                void take(offer);
                return;
            }
            // 読み終えて、次に進むところ
            if (state.whole) return;
            const message = collector.add(code);
            // 返事を見せている間も同じ (A) が映り続ける：読めた枚数は出さない
            if (message) {
                const required = Math.max(1, code.sequenceSize);
                if (state.phase !== 'answer') set({received: required, required, missing: [], whole: true, bothFirst: false});
                void take(message);
            } else if (state.phase !== 'answer' && (collector.received !== state.received || collector.required !== state.required)) {
                set({received: collector.received, required: collector.required, missing: collector.missing});
            }
        },
        begin(how) {
            if (how) ({first, facing} = how);
            void start();
        },
        request() { handshake?.request(); },
        rest() {
            if (!leave()) return false;
            turn++;
            clearTimeout(timer);
            exchange = '';
            first = side === 'host';
            facing = false;
            set({...blank(), phase: 'idle'});
            return true;
        },
        blind(error) { fail(trouble(error)); },
        cancel() {
            if (state.phase !== 'done' && !leave()) return false;
            handle.dispose();
            return true;
        },
        dispose() {
            stopped = true;
            letGo();
            turn++;
            clearTimeout(timer);
            for (const off of offs) off();
            listeners.clear();
        }
    };
    void mayJoin(turn).catch(error => {
        log('pairing: it did not start', error);
        fail('error');
    }).then(may => { if (may && state.phase === 'starting' && !turn) set({phase: 'idle'}); });
    return handle;
}
