// SPDX-License-Identifier: MPL-2.0
//
// 共同編集を終えるかの確認（docs/design.ja.md）。文言は messages-pairing.ts。

import type {CoCreationRoom, RoomPerson} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {pairingWords} from './messages-pairing.ts';
import {many, nameOf} from './people.ts';
import type {PairingDialogOptions} from './pairing-dialog.ts';

export interface EndDialogOptions {
    document: Document;
    room: CoCreationRoom;
    locale: string;
    windows?: PairingDialogOptions['windows'];
    /** At the host: only about letting this guest out. */
    remove?: RoomPerson;
}

/** Resolves to true when this person wants to end it. Closes by itself when it ends or the line comes or goes: the question is another one then. */
export async function openEndDialog({document, room, locale, windows, remove}: EndDialogOptions): Promise<boolean> {
    const {createPlusDialog, dialogAction} = windows ?? await import('@kubohiroya/turbowarp-plus-editor-windows');
    const words = pairingWords(locale);
    const asked = room.state();
    if (!asked) return false;
    const kind = asked.linked ? 'linked' : 'alone';
    const leaving = !remove && many(asked) && asked.linked && asked.side === 'guest';
    const {title, text: body, confirm} = remove ? words.end.remove(nameOf(remove, locale)) : leaving ? words.end.leave :
        {title: words.end.title[kind], text: kind === 'alone' ? words.end.alone[asked.side] : many(asked) ? words.end.all : words.end.linked, confirm: words.end.confirm[kind]};
    return new Promise(resolve => {
        let ended = false;
        const close = (answer: boolean) => {
            if (ended) return;
            ended = true;
            off();
            frame.close();
            frame.dialog.remove();
            resolve(answer);
        };
        const button = (name: string, label: string, answer: boolean) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.className = `tw-plus-end__${name}`;
            element.textContent = label;
            element.addEventListener('click', () => close(answer));
            return element;
        };
        const frame = createPlusDialog(document, {title, closeLabel: words.close, onRequestClose: () => close(false)});
        frame.dialog.classList.add('tw-plus-end');
        const text = document.createElement('p');
        text.textContent = body;
        frame.body.append(text);
        frame.actions(dialogAction(button('cancel', words.end.cancel, false), 'cancel'), dialogAction(button('confirm', confirm, true), 'confirm'));
        const off = room.onChange(() => {
            const now = room.state();
            if (!now || now.ending || (remove ? !now.people.some(({id}) => id === remove) : now.linked !== asked.linked || many(now) !== many(asked))) close(false);
        });
        frame.showModal();
    });
}
