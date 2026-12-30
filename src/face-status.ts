// SPDX-License-Identifier: MPL-2.0
//
// 向かい合わせた2台が、位置合わせの間に見せ合うコード。turbowarp-webrtc-qrcode-pairing の connection-check を元にした（MPL-2.0）。
//
// 大文字と数字だけにすると、コードが粗くなって読みやすい。

import type {RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {AUTO_START, type AutoStart} from './settings.ts';
import type {CodeRead} from './pair-codes.ts';

/** How far a device is with the one it names: does not see it now, sees it, asks it to start, has started. */
export const SIGHT = {none: 0, sees: 1, ready: 2, started: 3} as const;
export type Sight = (typeof SIGHT)[keyof typeof SIGHT];

export interface FaceStatus {
    /** This device, for as long as the attempt lasts. */
    readonly from: string;
    /** The device it has recognised, or nothing. */
    readonly to: string;
    /** The codes of the other device's message it has read, one bit each. */
    readonly got: number;
    readonly sight: Sight;
    readonly side: RoomSide;
    readonly autoStart: AutoStart;
}

const PREFIX = 'TWCOFACE1';
const FORM = /^TWCOFACE1:([0-9A-F]{8}):([0-9A-F]{8}|-):([0-9A-F]{1,8}):([0-3]):([HG]):(\d{1,2})$/;

export const newFaceId = (): string => crypto.randomUUID().slice(0, 8).toUpperCase();
export function formatFaceStatus({from, to, got, sight, side, autoStart}: FaceStatus): string {
    return [PREFIX, from, to || '-', (got >>> 0).toString(16).toUpperCase(), sight, side === 'host' ? 'H' : 'G', autoStart === 'off' ? 0 : autoStart].join(':');
}
const textOf = ({bytes, sequenceSize}: CodeRead): string => sequenceSize < 2 && bytes.length < 80 ? new TextDecoder().decode(bytes) : '';
export function readFaceStatus(code: CodeRead): FaceStatus | null {
    const found = FORM.exec(textOf(code));
    if (!found) return null;
    const seconds = Number(found[6]);
    if (seconds > AUTO_START.most) return null;
    return {
        from: found[1], to: found[2] === '-' ? '' : found[2], got: parseInt(found[3], 16), sight: Number(found[4]) as Sight,
        side: found[5] === 'H' ? 'host' : 'guest', autoStart: seconds || 'off'
    };
}
/** The same of another version of this package. */
export const isOtherFaceStatus = (code: CodeRead): boolean => {
    const text = textOf(code);
    return /^TWCOFACE\d+:/.test(text) && !text.startsWith(`${PREFIX}:`);
};
