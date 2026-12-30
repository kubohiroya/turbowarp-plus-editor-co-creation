// SPDX-License-Identifier: MPL-2.0
//
// つなぐための情報（offer・answer）を、QR コードの組にして渡す（docs/design.ja.md）。
//
// - 長いので何枚かに分ける。粗いコードほどカメラで読みやすいので、`MAX_VERSION` までの大きさにする。
// - 中身は「形式の版・種類・見せる側・この文の印・どの文への答えか・確かめの数・情報」。カメラには、前のやり取りのコードや、
//   別の組のコードも映る。種類と印が合わない組は捨て、読めた新しい組を集め直す。

import type {RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {createStructuredAppend, StructuredAppendAssembler, type StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';

export interface PairMessage {
    kind: 'offer' | 'answer';
    /** Who shows it: whether the project is theirs. */
    side: RoomSide;
    id: string;
    /** For an answer, the id of its offer. */
    to: string;
    data: string;
}
/** One code as zxing-wasm reads it. */
export interface CodeRead {
    readonly bytes: Uint8Array;
    readonly sequenceIndex: number;
    readonly sequenceSize: number;
    readonly sequenceId: string;
    /** Where it is in the picture, when the reader tells. */
    readonly position?: Record<'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft', {x: number; y: number}>;
}

const FORMAT = 'twco2';
const MAX_VERSION = 15;
/** Front cameras see less sharply, and from further away. */
export const FACE_VERSION = 10;

/** Tells a damaged or mixed message, not a forged one. */
function checkOf(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(36);
}

export function makeCodes({kind, side, id, to, data}: PairMessage, maxVersion = MAX_VERSION): StructuredAppendSymbol[] {
    return createStructuredAppend([FORMAT, kind, side, id, to || '-', checkOf(data), data].join(' '), {level: 'M', maxVersion});
}
/** Whose message a code belongs to, from its first code; null when it does not tell. */
export function headOf({bytes, sequenceIndex}: CodeRead): Omit<PairMessage, 'data'> | null {
    if (sequenceIndex > 0) return null;
    const [format, kind, side, id, to] = new TextDecoder().decode(bytes.subarray(0, 80)).split(' ');
    if (format !== FORMAT || (kind !== 'offer' && kind !== 'answer') || (side !== 'host' && side !== 'guest') || !id || !to) return null;
    return {kind, side, id, to: to === '-' ? '' : to};
}
function parse(text: string): PairMessage | null {
    const found = /^(\S+) (offer|answer) (host|guest) (\S+) (\S+) (\S+) ([^]+)$/.exec(text);
    if (!found || found[1] !== FORMAT || checkOf(found[7]) !== found[6]) return null;
    return {kind: found[2] as PairMessage['kind'], side: found[3] as RoomSide, id: found[4], to: found[5] === '-' ? '' : found[5], data: found[7]};
}

/** Collects codes until a message `wants` is whole. */
export class CodeCollector {
    private readonly assembler = new StructuredAppendAssembler();
    private readonly wants: (message: PairMessage) => boolean;
    /** Codes of this package in another version, which this one cannot read. */
    private readonly onOther: () => void;

    constructor(wants: (message: PairMessage) => boolean, onOther: () => void = () => {}) {
        this.wants = wants;
        this.onOther = onOther;
    }
    get received(): number { return this.assembler.received(); }
    get required(): number { return this.assembler.count(); }
    get missing(): number[] { return this.assembler.missing(); }

    add(read: CodeRead): PairMessage | null {
        // 1枚に収まる文には、組の見出しがない
        const single = read.sequenceSize < 2;
        const part = {
            bytes: read.bytes, index: single ? 0 : read.sequenceIndex, count: single ? 1 : read.sequenceSize,
            parity: single ? read.bytes.reduce((all, byte) => all ^ byte, 0) : Number(read.sequenceId)
        };
        try {
            if (!this.belongs(part)) {
                // 集めていた組のほうが古いかもしれない：新しく映った組に移る
                this.assembler.clear();
                this.assembler.add(part);
            }
            if (!this.assembler.isComplete()) return null;
            const text = this.assembler.text();
            this.assembler.clear();
            const message = parse(text);
            if (!message && /^twco\d+ /.test(text) && !text.startsWith(`${FORMAT} `)) this.onOther();
            return message && this.wants(message) ? message : null;
        } catch {
            this.assembler.clear();
            return null;
        }
    }
    /** Two messages may share a parity; then the same position holds other bytes. */
    private belongs(part: Parameters<StructuredAppendAssembler['add']>[0]): boolean {
        try {
            return this.assembler.add(part).result !== 'foreign';
        } catch {
            return false;
        }
    }
}
