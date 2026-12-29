// SPDX-License-Identifier: MPL-2.0
//
// つなぐための情報（offer・answer）を、QR コードの組にして渡す（docs/design.ja.md）。
//
// - 長いので何枚かに分ける。粗いコードほどカメラで読みやすいので、`MAX_VERSION` までの大きさにする。
// - 中身は「種類・この文の印・どの文への答えか・確かめの数・情報」。カメラには、前のやり取りのコードや、
//   別の組のコードも映る。種類と印が合わない組は捨て、読めた新しい組を集め直す。

import {createStructuredAppend, StructuredAppendAssembler, type StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';

export interface PairMessage {
    kind: 'offer' | 'answer';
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
}

const FORMAT = 'twco1';
const MAX_VERSION = 15;

/** Tells a damaged or mixed message, not a forged one. */
function checkOf(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(36);
}

export function makeCodes({kind, id, to, data}: PairMessage): StructuredAppendSymbol[] {
    return createStructuredAppend([FORMAT, kind, id, to || '-', checkOf(data), data].join(' '), {level: 'M', maxVersion: MAX_VERSION});
}
function parse(text: string): PairMessage | null {
    const found = /^(\S+) (offer|answer) (\S+) (\S+) (\S+) ([^]+)$/.exec(text);
    if (!found || found[1] !== FORMAT || checkOf(found[6]) !== found[5]) return null;
    return {kind: found[2] as PairMessage['kind'], id: found[3], to: found[4] === '-' ? '' : found[4], data: found[6]};
}

/** Collects codes until a message `wants` is whole. */
export class CodeCollector {
    private readonly assembler = new StructuredAppendAssembler();
    private readonly wants: (message: PairMessage) => boolean;

    constructor(wants: (message: PairMessage) => boolean) {
        this.wants = wants;
    }
    get received(): number { return this.assembler.received(); }
    get required(): number { return this.assembler.count(); }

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
            const message = parse(this.assembler.text());
            this.assembler.clear();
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
