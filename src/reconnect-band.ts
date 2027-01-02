// SPDX-License-Identifier: MPL-2.0
//
// 相手との線がすべて切れたままのときの案内（docs/design.ja.md）。予備の線がすぐ代わることもあるので、
// 少し待ってから出す。つながるか、閉じるまで残す。編集は止めない。

import type {CoCreationRoom} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import type {Lines} from './lines.ts';
import {pairingWords} from './messages-pairing.ts';

export interface ReconnectBandOptions {
    document: Document;
    container: Element;
    room: CoCreationRoom;
    lines: Lines;
    locale(): string;
    /** Opens the pairing dialog. */
    reconnect(): void;
    /** Asks whether to end the co-creation. */
    alone(): void;
    waitMs?: number;
}
export const RECONNECT_BAND_CLASS = 'tw-plus-co-creation-reconnect';

export function createReconnectBand(options: ReconnectBandOptions): {dispose(): void} {
    const {document, room, lines} = options;
    const element = document.createElement('div');
    element.className = RECONNECT_BAND_CLASS;
    element.hidden = true;
    Object.assign(element.style, {
        pointerEvents: 'auto', boxSizing: 'border-box', width: 'max-content', maxWidth: 'calc(100vw - 16px)',
        position: 'absolute', top: '0', left: '50%', transform: 'translateX(-50%)', zIndex: '1002', alignItems: 'center', gap: '0.75rem',
        padding: '0.375rem 0.75rem', borderRadius: '0 0 0.5rem 0.5rem', background: 'rgba(255, 191, 0, 0.95)', color: '#000', fontSize: '0.8125rem'
    });
    const label = document.createElement('span');
    label.setAttribute('role', 'status');
    const reconnect = document.createElement('button');
    reconnect.type = 'button';
    reconnect.addEventListener('click', () => {
        show(false);
        options.reconnect();
    });
    const alone = document.createElement('button');
    alone.type = 'button';
    alone.addEventListener('click', () => { options.alone(); });
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.textContent = '×';
    hide.addEventListener('click', () => { show(false); });
    for (const button of [reconnect, alone, hide]) Object.assign(button.style, {flex: 'none', whiteSpace: 'nowrap'});
    element.append(label, reconnect, alone, hide);
    options.container.append(element);
    let timer: ReturnType<typeof setTimeout> | undefined;

    function show(on: boolean): void {
        element.hidden = !on;
        element.style.display = on ? 'flex' : 'none';
        if (!on) return;
        const {band} = pairingWords(options.locale());
        const over = lines.over();
        label.textContent = over ? band.over : band.lost;
        reconnect.textContent = band.reconnect;
        reconnect.hidden = over;
        alone.textContent = band.alone;
        hide.title = band.hide;
        hide.setAttribute('aria-label', band.hide);
    }
    let lost = false;
    const check = () => {
        const state = room.state();
        // まだだれも来ていない部屋では出さない。ホストは、だれか1人とでもつながっていれば出さない：切れた人はパネルに出る
        const now = !!state?.id && !state.linked;
        if (now === lost) {
            if (now && !element.hidden) show(true);
            return;
        }
        lost = now;
        clearTimeout(timer);
        if (now) timer = setTimeout(() => show(true), options.waitMs ?? 3000);
        else show(false);
    };
    show(false);
    const offs = [room.onChange(check), lines.onChange(check)];
    check();
    return {
        dispose() {
            clearTimeout(timer);
            for (const off of offs) off();
            element.remove();
        }
    };
}
