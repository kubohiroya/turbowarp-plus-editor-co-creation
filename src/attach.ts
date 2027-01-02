// SPDX-License-Identifier: MPL-2.0
//
// 共同編集の入口（docs/design.ja.md）：タブの線（lines.ts）、つなぐ画面、つなぎ直しの案内、担当の表示をまとめる。

import type {CoCreationRoom, RoomPerson, RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import type {DecodeCodes} from './camera.ts';
import {openEndDialog} from './end-dialog.ts';
import {createLines, type Lines, type LinesOptions} from './lines.ts';
import {pairingWords} from './messages-pairing.ts';
import {createOwnerPanel, createOwners, type Owners} from './owner-panel.ts';
import {many, nameOf, peopleNews} from './people.ts';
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
    /** `more`: the host invites one more person, instead of connecting again with one who was there. */
    pair(side: RoomSide, way?: PairingWay, more?: boolean): Promise<PairingDialog>;
    /** At the host: asks, then lets a guest out. */
    remove(person: RoomPerson): Promise<boolean>;
    /** Asks, then ends the co-creation for all; a guest leaves it, if others stay. Resolves to whether this person wanted it. */
    end(): Promise<boolean>;
    dispose(): void;
}

export function attachCoCreation(options: CoCreationOptions): CoCreation {
    const {document, container, room, locale, notice, windows, log} = options;
    const {editorAddress} = options;
    const settings = createSettings(() => document.defaultView!.localStorage, options.address ? readAddress(options.address) : {});
    const lines = createLines({room, window: document.defaultView!, peer: options.peer, log, host: room.host});
    let open: Promise<PairingDialog> | null = null;
    const pair = (side: RoomSide, way?: PairingWay, more?: boolean) => {
        open ??= openPairingDialog({
            document, room, lines, side: room.side() ?? side, locale: locale(), decode: options.decode, notice, windows,
            connectMs: options.connectMs, readMs: options.readMs, log, settings, way, more,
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
    const remove = async (person: RoomPerson) => {
        const state = room.state();
        if (!state || state.side !== 'host' || ending) return false;
        // 1人しかいなければ、外すのも終えるのも同じ
        if (!many(state)) return end();
        if (!await openEndDialog({document, room, locale: locale(), windows, remove: person})) return false;
        if (await room.remove(person)) return true;
        notice(pairingWords(locale()).end.failed);
        return false;
    };
    // どのタブで終えても、相手が終えても、同じ所で知らせる
    let last = room.state();
    const offEnd = room.onChange(() => {
        const state = room.state();
        if (last && !state && (options.current?.() ?? true) && (last.id || last.linked || last.side === 'guest')) {
            const {end: words} = pairingWords(locale());
            notice(last.ending === 'agreed' && many(last) ? words.out : words.done[last.ending ?? 'asked']);
        }
        const news = pairingWords(locale()).people;
        const said = last && state ? peopleNews(last, state).map(({what, id}) => news[what](nameOf(id, locale()))) : [];
        if (said.length) notice(said.join(' '));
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
        lines, owners, pair, remove, end,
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
