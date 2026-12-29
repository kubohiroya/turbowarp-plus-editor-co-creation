// SPDX-License-Identifier: MPL-2.0
//
// 共同編集を終えるかの確認（docs/design.ja.md）。文言は messages-pairing.ts。

import type {CoCreationRoom} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {pairingWords} from './messages-pairing.ts';
import type {PairingDialogOptions} from './pairing-dialog.ts';

export interface EndDialogOptions {
    document: Document;
    room: CoCreationRoom;
    locale: string;
    windows?: PairingDialogOptions['windows'];
}

/** Resolves to true when this person wants to end it. Closes by itself when it ends or the line comes or goes: the question is another one then. */
export async function openEndDialog({document, room, locale, windows}: EndDialogOptions): Promise<boolean> {
    const {createPlusDialog, dialogAction} = windows ?? await import('@kubohiroya/turbowarp-plus-editor-windows');
    const words = pairingWords(locale);
    const asked = room.state();
    if (!asked) return false;
    const kind = asked.linked ? 'linked' : 'alone';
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
        const frame = createPlusDialog(document, {title: words.end.title[kind], closeLabel: words.close, onRequestClose: () => close(false)});
        frame.dialog.classList.add('tw-plus-end');
        const text = document.createElement('p');
        text.textContent = kind === 'linked' ? words.end.linked : words.end.alone[asked.side];
        frame.body.append(text);
        frame.actions(dialogAction(button('cancel', words.end.cancel, false), 'cancel'), dialogAction(button('confirm', words.end.confirm[kind], true), 'confirm'));
        const off = room.onChange(() => {
            const now = room.state();
            if (!now || now.ending || now.linked !== asked.linked) close(false);
        });
        frame.showModal();
    });
}
