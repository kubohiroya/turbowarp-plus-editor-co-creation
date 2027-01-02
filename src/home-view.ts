// SPDX-License-Identifier: MPL-2.0
//
// パネルの中身（docs/design.ja.md）：つながる前は招待と参加、つながった後は、だれが何の担当かと、終える操作。

import type {TargetKey} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import type {CoCreationHomeOptions, HomeModel, Joined} from './home.ts';
import {homeWords} from './messages-home.ts';
import {ownerWords} from './messages-owners.ts';
import {pairingWords} from './messages-pairing.ts';
import {askedOf, met, nameIn, ownerButtons, ownerCase} from './owner-panel.ts';
import {MAX_PEOPLE, byNumber, calledIn, many, nameOf, numberOf} from './people.ts';

export const HOME_CLASS = 'tw-plus-co-creation-home';
const STYLE = `
.${HOME_CLASS} { flex: 1; min-height: 0; overflow: auto; box-sizing: border-box; padding: 0.75rem; font: 0.875rem/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif; }
.${HOME_CLASS}:focus { outline: none; }
.${HOME_CLASS} p { margin: 0 0 0.75rem; }
.${HOME_CLASS} ol { margin: 0 0 0.75rem; padding-inline-start: 1.5rem; }
.${HOME_CLASS} h2 { margin: 1rem 0 0.25rem; font-size: 0.875rem; }
.${HOME_CLASS} ul { margin: 0 0 0.75rem; padding: 0; list-style: none; }
.${HOME_CLASS} li.${HOME_CLASS}__target { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.5rem; padding: 0.375rem 0;
    border-bottom: 1px solid light-dark(#d5dde6, #444); }
.${HOME_CLASS}__name { flex: 1 1 6rem; min-width: 0; overflow-wrap: anywhere; font-weight: bold; }
.${HOME_CLASS}__asked { flex: 1 0 100%; }
.${HOME_CLASS}__status { font-weight: bold; padding-inline-start: 0.625rem; border-inline-start: 0.375rem solid #0a7d4b; }
.${HOME_CLASS}__status[data-lost] { border-color: #b85c00; }
.${HOME_CLASS}__actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0 0 0.75rem; }
.${HOME_CLASS} button { font: inherit; padding: 0.25rem 0.75rem; border: 1px solid light-dark(#595959, #aaa); border-radius: 0.25rem; cursor: pointer;
    background: light-dark(#fff, #2b2b2b); color: inherit; }
.${HOME_CLASS} button.${HOME_CLASS}__main { padding: 0.5rem 1rem; border-color: #0b5cad; background: #0b5cad; color: #fff; }
.${HOME_CLASS} button:disabled { opacity: 0.55; cursor: default; }
.${HOME_CLASS} button:focus-visible { outline: 2px solid #227eb0; outline-offset: 2px; }`;

export function mountHome(parent: HTMLElement, model: HomeModel, options: CoCreationHomeOptions): {dispose(): void} {
    const log = options.log ?? (() => {});
    const document = parent.ownerDocument;
    const element = document.createElement('div');
    element.className = HOME_CLASS;
    element.tabIndex = -1;
    const style = document.createElement('style');
    style.textContent = STYLE;
    parent.append(style, element);
    let drawn = '';

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
        const node = document.createElement(tag);
        if (text) node.textContent = text;
        if (className) node.className = `${HOME_CLASS}__${className}`;
        return node;
    };
    /** `id` finds the button again after drawing, to keep the focus. */
    const button = (id: string, label: string, press: () => void, {name, off, main}: {name?: string; off?: string | false; main?: boolean} = {}) => {
        const node = make('button', label, main ? 'main' : '');
        node.type = 'button';
        node.dataset.id = id;
        if (name) node.setAttribute('aria-label', ownerWords(options.locale()).of(name, label));
        node.disabled = off !== undefined && off !== false;
        node.title = off || '';
        node.addEventListener('click', press);
        return node;
    };
    const actions = (...buttons: HTMLElement[]) => {
        const row = make('div', '', 'actions');
        row.append(...buttons);
        return row;
    };
    const status = (text: string, lost = false) => {
        const node = make('p', text, 'status');
        node.setAttribute('role', 'status');
        if (lost) node.dataset.lost = '';
        return node;
    };

    function before({coCreation}: Joined): HTMLElement[] {
        const words = homeWords(options.locale()), {title} = pairingWords(options.locale());
        const steps = make('ol');
        steps.append(...words.before.map(text => make('li', text)));
        const pair = (side: 'host' | 'guest') => () => void coCreation.pair(side).catch(error => log('pairing: the dialog did not open', error));
        return [make('p', words.intro), actions(button('host', title.host, pair('host'), {main: true}), button('guest', title.guest, pair('guest'), {main: true})),
            steps, make('p', words.join)];
    }
    function together({room, coCreation}: Joined): HTMLElement[] {
        const words = homeWords(options.locale()), own = ownerWords(options.locale()), {band} = pairingWords(options.locale());
        const state = room.state()!, {owners, lines} = coCreation;
        const over = !state.linked && lines.over();
        const end = () => void coCreation.end().catch(error => log('co-creation: it was not ended', error));
        const list = make('ul'), targets = room.targets(), asked = new Set(askedOf(state));
        list.setAttribute('aria-label', own.list);
        for (const {key} of targets) {
            const which = ownerCase(state, key, owners.busy.has(key) || !room.mayEdit(key));
            const name = nameIn(targets, key, own)!;
            if (!which) continue;
            const row = make('li', '', 'target');
            row.append(make('span', name, 'name'), make('span', own.whose(which, calledIn(state, state.owners[key], options.locale()))));
            const add = (id: string, label: string, press: (key: TargetKey) => void, off: string | false) =>
                row.append(button(`${id}:${key}`, label, () => press(key), {name, off: owners.busy.has(key) || state.ending ? '' : off}));
            if (asked.has(key)) {
                row.append(make('span', own.asked(name, calledIn(state, state.wants[key], options.locale())), 'asked'));
                add('give', own.handOver, each => owners.act('give', each), !state.linked && own.offline);
                add('later', own.later, owners.later, !state.linked && own.offline);
            } else {
                for (const {id, label, off, run} of ownerButtons(state, key, which, own)) add(id, label, () => run(owners), off);
            }
            list.append(row);
        }
        const several = many(state), hosting = state.side === 'host';
        const pair = (more: boolean) => () => void coCreation.pair(state.side, undefined, more).catch(error => log('pairing: the dialog did not open', error));
        const people = make('ul');
        people.setAttribute('aria-label', words.people);
        for (const {id, linked} of several ? byNumber(state.people) : []) {
            const name = nameOf(id, options.locale()).replace(/^./, first => first.toUpperCase());
            const row = make('li', '', 'target');
            // 参加者に見えるのは、ホストが知らせた様子。自分がつながっていなければ、分からない
            row.append(make('span', name, 'name'), make('span', !state.linked && !hosting ? words.unknown : linked ? words.here : words.away));
            if (hosting) {
                const off = state.ending ? '' : false;
                if (!linked) row.append(button(`again:${id}`, band.reconnect, pair(false), {name, off}));
                row.append(button(`remove:${id}`, words.remove, () => void coCreation.remove(id).catch(error => log('co-creation: nobody was taken out', error)), {name, off}));
            }
            people.append(row);
        }
        const full = state.people.length >= MAX_PEOPLE - 1;
        return [
            status(state.linked ? several ? words.together(state.people.length + 1) : words.linked : over ? words.over : words.lost, !state.linked),
            ...several ? [make('p', words.you(numberOf(state.me))), people] : [],
            ...hosting && state.linked ? [full ? make('p', words.full) : actions(button('more', words.more, pair(true), {off: state.ending ? '' : false}))] : [],
            ...state.linked ? [] : [actions(
                ...over ? [] : [button('again', band.reconnect, pair(false), {main: true})],
                button('alone', band.alone, end))],
            make('h2', own.list), list, make('p', several ? words.hints : words.hint),
            ...state.linked ? [actions(button('end', several && !hosting ? words.leave : words.end, end))] : []
        ];
    }
    function render(): void {
        const words = homeWords(options.locale());
        const now = model.now();
        const nodes = now === 'preparing' ? [status(words.preparing)] : now === 'unavailable' ? [make('p', words.unavailable)] :
            met(now.room.state()) ? together(now) : before(now);
        // 変わっていなければ、描き直さない：押している途中のボタンと、読み上げを保つ
        const next = nodes.map(node => node.outerHTML).join('');
        if (next === drawn && now === last) return;
        drawn = next;
        last = now;
        const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(`.${HOME_CLASS} button`)?.dataset.id;
        element.replaceChildren(...nodes);
        if (focused) ([...element.querySelectorAll('button')].find(each => each.dataset.id === focused && !each.disabled) ?? element).focus();
    }
    let last: ReturnType<HomeModel['now']> | undefined;
    const off = model.onChange(render);
    render();
    return {
        dispose() {
            off();
            element.remove();
            style.remove();
        }
    };
}
