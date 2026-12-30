// SPDX-License-Identifier: MPL-2.0
//
// 向かい合わせた2台が、見せながら読んで、つなぐための情報を渡し合う手順（docs/design.ja.md）。
// turbowarp-webrtc-qrcode-pairing の connection-check を元にした（MPL-2.0）。
//
// - 1台が一度に見せるのは1枚。見せているものが、相手のコードをどこまで読めたかも伝える。
// - 始めるのは、互いに見えてから。どちらかの人が頼むか、決めた秒数が過ぎると、2台がそろって始める。
// - 途中で見えなくなったら位置合わせに戻り、読めた分は残す。

import {createStructuredAppend, type StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import type {RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {formatFaceStatus, newFaceId, readFaceStatus, SIGHT, type FaceStatus} from './face-status.ts';
import {CodeCollector, FACE_VERSION, headOf, makeCodes, type CodeRead, type PairMessage} from './pair-codes.ts';
import type {AutoStart} from './settings.ts';

/** A code stays this long unless the other device says earlier that it has it. */
const TURN_MS = 700;
/** Without a readable code for this long, the devices are no longer facing each other. */
const LOST_MS = 3000;
/** The same while the devices are being placed, where the screen has to tell what is true now. */
const BLINK_MS = 1200;
/** Long enough for the other one to read that it is on the same side. */
const SAME_SIDE_MS = 1000;

export interface FaceState {
    /** `aligning`: looking for each other. `exchanging`: they started. `connecting`: every code has arrived. */
    phase: 'aligning' | 'exchanging' | 'connecting';
    /** After the start, the devices have to find each other again. What was read is kept. */
    lost: boolean;
    /** While they are being placed: this device sees the other, and the other sees this one. */
    sees: boolean;
    isSeen: boolean;
    /** Asks the other device to start. */
    ready: boolean;
    /** Whole seconds until they start by themselves; null when they do not, or do not see each other. */
    seconds: number | null;
}
export interface FaceHandshake {
    readonly id: string;
    state(): FaceState;
    /** The other device was recognised. */
    met(): boolean;
    /** Shows the first code, and prepares the message. */
    begin(): void;
    see(code: CodeRead): void;
    /** The person need not wait. One of the two devices is enough. */
    request(): void;
    /** To be called at least ten times a second. */
    tick(): void;
    stop(): void;
}
export interface FaceOptions {
    /** The host shows its message first. */
    side: RoomSide;
    /** Of this device. The host's counts for both. */
    autoStart: AutoStart;
    createOffer(): Promise<string>;
    acceptOffer(offer: string): Promise<string>;
    acceptAnswer(answer: string): Promise<void>;
    show(symbol: StructuredAppendSymbol): void;
    onChange(state: FaceState): void;
    onRead(progress: {received: number; required: number; missing: number[]; whole: boolean}): void;
    /** The other device started again, so this one has to as well. */
    onRestart(): void;
    /** Both invite, or both join. */
    onSameSide(): void;
    onError(error: unknown): void;
    now?(): number;
    id?: string;
}

function bits(required: number, missing: readonly number[]): number {
    let value = 0;
    for (let index = 0; index < required; index++) if (!missing.includes(index)) value |= 1 << index;
    return value;
}

export function createFaceHandshake(options: FaceOptions): FaceHandshake {
    const {side} = options;
    const id = options.id ?? newFaceId();
    const now = options.now ?? (() => performance.now());
    const first = side === 'host';
    let phase: FaceState['phase'] = 'aligning';
    let lost = false, sees = false, isSeen = false, ready = false;
    let {autoStart} = options;
    /** The device recognised; fixed once both have started. */
    let peer = '';
    let since = 0, seenAt = 0, turnedAt = 0;
    /** When another device of the same side was first seen. */
    let sameAt: number | null = null;
    /**
     * What is being collected, by the sequence the codes name. The pair beside may be in view as well, and its codes
     * must not push out what was read. Null while no message is expected.
     */
    let collectors: Map<string, {collector: CodeCollector; verified: boolean}> | null = null;
    let got = 0, read = 0;
    let codes: StructuredAppendSymbol[] = [];
    /** Codes the other device has read, one bit each. */
    let delivered = 0;
    let current = -1;
    /** Made while the devices are placed, which can take seconds, so that nobody waits for it after the start. */
    let offer: Promise<string> | null = null;
    let shownText = '';
    let stopped = false;
    let told = '';

    /** The devices are being placed, for the first time or again. */
    const placing = () => phase === 'aligning' || lost;
    const remainingMs = () => autoStart === 'off' ? Infinity : Math.max(0, autoStart * 1000 - (now() - since));
    const state = (): FaceState => ({phase, lost, sees, isSeen, ready, seconds: isSeen && autoStart !== 'off' ? Math.ceil(remainingMs() / 1000) : null});
    const changed = () => {
        const next = state(), text = JSON.stringify(next);
        if (stopped || text === told) return;
        told = text;
        options.onChange(next);
    };
    const fail = (error: unknown) => { if (!stopped) options.onError(error); };
    const missing = () => codes.map((_, index) => index).filter(index => !(delivered & (1 << index)));

    function display(): void {
        if (stopped) return;
        if (!placing() && missing().includes(current)) {
            shownText = '';
            return options.show(codes[current]);
        }
        const sight = !placing() ? SIGHT.started : ready ? SIGHT.ready : sees ? SIGHT.sees : SIGHT.none;
        const text = formatFaceStatus({from: id, to: peer, got, sight, side, autoStart: options.autoStart});
        if (text === shownText) return;
        shownText = text;
        options.show(createStructuredAppend(text, {level: 'M', maxVersion: FACE_VERSION})[0]);
    }
    /** On to the next code the other device still lacks. */
    function turn(): void {
        const left = missing();
        current = left.find(index => index > current) ?? left[0] ?? -1;
        turnedAt = now();
        display();
    }
    function send(kind: PairMessage['kind'], data: string): void {
        if (stopped) return;
        codes = makeCodes({kind, side, id, to: peer, data}, FACE_VERSION);
        delivered = 0;
        if (first) collectors = new Map();
        turn();
    }
    function start(): void {
        sees = isSeen = ready = false;
        if (phase === 'aligning') {
            phase = 'exchanging';
            void offer?.then(data => send('offer', data)).catch(fail);
        } else lost = false;
        changed();
        turn();
    }
    /** Out of sight while being placed. Another device may be meant now, unless they had started. */
    function forget(): void {
        sees = isSeen = ready = false;
        sameAt = null;
        if (phase === 'aligning') {
            peer = '';
            collectors = null;
        }
        changed();
        display();
    }
    function lose(): void {
        lost = true;
        forget();
    }
    function settle(): void {
        if (isSeen && remainingMs() === 0) request();
        changed();
    }
    function request(): void {
        if (stopped || !placing() || !isSeen || ready) return;
        ready = true;
        changed();
        display();
    }
    /** The other device is in sight, and tells how well it sees this one. */
    function look(theirs: FaceStatus['sight']): void {
        seenAt = now();
        if (!placing()) {
            // 1台だけでは進めない：2台とも、位置合わせに戻る
            if (phase === 'exchanging' && theirs < SIGHT.ready) lose();
            return;
        }
        if (theirs === SIGHT.ready || (ready && theirs === SIGHT.started)) return start();
        // 始めた端末は、見えなくなったことに、まだ気づいていないかもしれない
        const seen = theirs === SIGHT.sees;
        if (seen && !isSeen) since = now();
        if (!seen) ready = false;
        sees = true;
        isSeen = seen;
        settle();
        display();
    }
    function hear(status: FaceStatus): void {
        const mine = status.to === id;
        if (phase === 'aligning') {
            // ほかの端末の名を出しているのは、隣の組
            if (status.to && !mine) return;
            if (!peer) {
                peer = status.from;
                collectors = first ? null : new Map();
            }
        }
        if (status.from !== peer) {
            // 相手を見失った後だけ、ほかの端末に応える
            if (lost && (mine || !status.to) && status.side !== side) options.onRestart();
            return;
        }
        if (status.side === side) {
            seenAt = now();
            sameAt ??= now();
            sees = true;
            changed();
            return display();
        }
        if (!first) ({autoStart} = status);
        look(mine ? status.sight : SIGHT.none);
        if (!mine || !codes.length) return;
        delivered |= status.got;
        if (!missing().length) {
            if (!first && phase === 'exchanging') {
                phase = 'connecting';
                lost = false;
                changed();
            }
            display();
        } else if (delivered & (1 << current)) turn();
    }
    function take({data}: PairMessage): void {
        if (first) {
            phase = 'connecting';
            lost = false;
            changed();
            options.acceptAnswer(data).catch(fail);
        } else void options.acceptOffer(data).then(answer => send('answer', answer)).catch(fail);
    }
    const wants = (head: Omit<PairMessage, 'data'>) => head.kind === (first ? 'answer' : 'offer') && head.id === peer && head.to === id;

    return {
        id, state, request,
        met: () => peer !== '',
        begin() {
            if (first) offer = options.createOffer();
            offer?.catch(fail);
            display();
        },
        see(code) {
            if (stopped) return;
            const status = readFaceStatus(code);
            if (status) {
                // 鏡や窓に、自分のコードが映ることもある
                if (status.from !== id) hear(status);
                return;
            }
            if (!collectors || (phase === 'aligning' && !ready)) return;
            const head = headOf(code);
            if (head && !wants(head)) {
                collectors.delete(code.sequenceId);
                return;
            }
            const known = collectors.get(code.sequenceId) ?? {collector: new CodeCollector(wants), verified: false};
            collectors.set(code.sequenceId, known);
            known.verified ||= !!head;
            const {collector} = known;
            const message = collector.add(code);
            const {received} = collector;
            if (!message && !received) collectors.delete(code.sequenceId);
            // 最初の1枚を読むまで、だれのものか分からない。困るのは、ほかの組も映っているときだけ
            if (!message && (!received || (collectors.size > 1 && !known.verified))) return;
            // 相手がコードを見せるのは、始めた後だけ
            look(SIGHT.started);
            // 答えは、全部を読んでから作られる
            if (first) delivered = -1;
            const required = message ? Math.max(1, code.sequenceSize) : collector.required;
            const left = message ? [] : collector.missing;
            got = bits(required, left);
            if (required - left.length !== read) {
                read = required - left.length;
                options.onRead({received: read, required, missing: left, whole: !!message});
            }
            if (message) collectors = null;
            display();
            if (message) take(message);
        },
        tick() {
            if (stopped) return;
            if (sameAt !== null && now() - sameAt >= SAME_SIDE_MS) return options.onSameSide();
            if (placing()) {
                if (sees && now() - seenAt > BLINK_MS) forget();
                else settle();
                return;
            }
            if (phase === 'exchanging' && now() - seenAt > LOST_MS) lose();
            if (missing().length > 1 && now() - turnedAt >= TURN_MS) turn();
        },
        stop() { stopped = true; }
    };
}
