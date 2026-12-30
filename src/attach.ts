// SPDX-License-Identifier: MPL-2.0
//
// 共同編集の入口（docs/design.ja.md）：タブの線（lines.ts）、つなぐ画面、つなぎ直しの案内、担当の表示をまとめる。

import type {CoCreationRoom, RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import type {DecodeCodes} from './camera.ts';
import {openEndDialog} from './end-dialog.ts';
import {createLines, type Lines, type LinesOptions} from './lines.ts';
import {pairingWords} from './messages-pairing.ts';
import {createOwnerPanel, createOwners, type Owners} from './owner-panel.ts';
import {openPairingDialog, type PairingDialog, type PairingDialogOptions} from './pairing-dialog.ts';
import {createReconnectBand} from './reconnect-band.ts';
import {createSettings, joinAddress, readAddress, type PairingWay} from './settings.ts';

export interface CoCreationOptions {
    document: Document;
    /** The code area. */
    container: Element;
    /** The room port of the project shared now (`coCreationRoom` of workspace-hub). */
    room: CoCreationRoom;
    locale(): string;
    /** Reads QR codes: `createDecoder`. */
    decode: DecodeCodes;
    notice(text: string): void;
    /** Whether `room` is still that of the project on the page. False: the room is gone here because another project was opened. */
    current?(): boolean;
    /** The address the page was opened with: its arguments come before the settings (`ARGUMENTS`). */
    address?: string;
    /**
     * The address a friend can open the editor with, with what turns the co-creation on. The first screen shows it
     * as a QR code. Without it, the friend opens the editor by hand.
     */
    editorAddress?: string;
    peer?: LinesOptions['peer'];
    windows?: PairingDialogOptions['windows'];
    bandMs?: number;
    connectMs?: number;
    /** How long the word that all codes are read stays. */
    readMs?: number;
    log?(message: string, detail?: unknown): void;
}
export interface CoCreation {
    readonly lines: Lines;
    readonly owners: Owners;
    /** Opens the dialog. In a room already, the side is the one this person has. `way`: without asking which. */
    pair(side: RoomSide, way?: PairingWay): Promise<PairingDialog>;
    /** Asks, then ends the co-creation for both. Resolves to whether this person wanted it. */
    end(): Promise<boolean>;
    dispose(): void;
}

export function attachCoCreation(options: CoCreationOptions): CoCreation {
    const {document, container, room, locale, notice, windows, log} = options;
    const {editorAddress} = options;
    const settings = createSettings(() => document.defaultView!.localStorage, options.address ? readAddress(options.address) : {});
    const lines = createLines({room, window: document.defaultView!, peer: options.peer, log, host: room.host});
    let open: Promise<PairingDialog> | null = null;
    const pair = (side: RoomSide, way?: PairingWay) => {
        open ??= openPairingDialog({
            document, room, lines, side: room.side() ?? side, locale: locale(), decode: options.decode, notice, windows,
            connectMs: options.connectMs, readMs: options.readMs, log, settings, way,
            friendAddress: editorAddress ? swap => joinAddress(editorAddress, {swap}) : undefined
        }).then(dialog => {
            void dialog.closed.then(() => { open = null; });
            return dialog;
        }, error => {
            open = null;
            throw error;
        });
        return open;
    };
    let ending: Promise<boolean> | null = null;
    const end = () => ending ??= (async () => {
        if (!room.state()) return false;
        if (!await openEndDialog({document, room, locale: locale(), windows})) return false;
        if (await room.end()) return true;
        notice(pairingWords(locale()).end.failed);
        return false;
    })().finally(() => { ending = null; });
    // どのタブで終えても、相手が終えても、同じ所で知らせる
    let last = room.state();
    const offEnd = room.onChange(() => {
        const state = room.state();
        if (last && !state && (options.current?.() ?? true) && (last.id || last.linked || last.side === 'guest')) notice(pairingWords(locale()).end.done[last.ending ?? 'asked']);
        last = state;
    });
    const band = createReconnectBand({
        document, container, room, lines, locale, waitMs: options.bandMs,
        alone() { void end().catch(error => log?.('co-creation: it was not ended', error)); },
        reconnect() { void pair(room.side()!).catch(error => log?.('pairing: the dialog did not open', error)); }
    });
    const owners = createOwners({room, locale, notice});
    const panel = createOwnerPanel({document, container, room, locale, notice, owners});
    return {
        lines, owners, pair, end,
        dispose() {
            offEnd();
            panel.dispose();
            owners.dispose();
            band.dispose();
            void open?.then(dialog => dialog.close());
            lines.dispose();
        }
    };
}
