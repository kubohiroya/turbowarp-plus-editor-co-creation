// SPDX-License-Identifier: MPL-2.0
//
// 担当を渡す・引き受ける画面（docs/design.ja.md）。文言は messages-owners.ts。
//
// - コードエリアの右上：表示しているスプライトがだれの担当かと、できることのボタン1つ。その下に、友だちが頼んでいるもの
// - スプライトの一覧：友だちの担当、空き、頼まれているものに印。GUI の要素は React のものなので、属性だけを付け、CSS で描く
// - 頼んだ結果と、受け取ったことは、スナックバーで知らせる
//
// だれの担当かはホストの hub が決める。ここは頼むだけで、答え（`room` の知らせ）が来るまで表示を変えない。

import type {CoCreationRoom, HubResult, RoomPerson, RoomState, RoomTarget, TargetKey} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {ownerWords, type OwnerWords} from './messages-owners.ts';
import {byNumber, calledIn, many, numberOf} from './people.ts';

export type OwnerCase = 'mine' | 'giving' | 'other' | 'asking' | 'free';
export type OwnerAction = 'give' | 'take' | 'ask' | 'withdraw';

export interface OwnerPanelOptions {
    document: Document;
    /** The code area. */
    container: Element;
    room: CoCreationRoom;
    locale(): string;
    notice(text: string): void;
}
export const OWNER_PANEL_CLASS = 'tw-plus-co-creation-owner';
const MARK = 'data-tw-plus-owner';
const LABEL = 'data-tw-plus-owner-label';

export const ACTIONS: Record<OwnerCase, OwnerAction | null> = {mine: 'give', giving: null, other: 'ask', asking: 'withdraw', free: 'take'};

/** Who has `key`, as this person sees it. Null: a target the room does not know (yet). */
export function ownerCase(state: RoomState, key: TargetKey, letting: boolean): OwnerCase | null {
    const owner = state.owners[key];
    if (owner === undefined) return null;
    if (owner === null) return 'free';
    if (owner === state.me) return letting ? 'giving' : 'mine';
    return state.wants[key] === state.me ? 'asking' : 'other';
}
/** The host's hub is the one that decides: it can take a free target without a line. All else needs the friend. */
export const canPress = (state: RoomState, action: OwnerAction): boolean => state.linked || (action === 'take' && state.side === 'host');
/** Somebody else asks for it already: one at a time. */
export const askedByOther = (state: RoomState, key: TargetKey): boolean => !!state.wants[key] && state.wants[key] !== state.me;
/** The others' askings that wait for this person. */
export const askedOf = (state: RoomState): TargetKey[] =>
    Object.keys(state.wants).filter(key => askedByOther(state, key as TargetKey) && state.owners[key] === state.me) as TargetKey[];

export type OwnerNews = {what: 'came' | 'kept'; key: TargetKey};
/** What to tell this person about the change from `before` to `now`; `dropped`: askings this person ended. */
export function ownerNews(before: RoomState | null, now: RoomState, dropped: ReadonlySet<TargetKey>): OwnerNews[] {
    if (!before || before.id !== now.id || before.me !== now.me) return [];
    const news: OwnerNews[] = [];
    for (const key of Object.keys(now.owners) as TargetKey[]) {
        const was = before.owners[key];
        if (was && was !== now.me && now.owners[key] === now.me) news.push({what: 'came', key});
        else if (before.wants[key] === now.me && !now.wants[key] && now.owners[key] === was && !dropped.has(key)) news.push({what: 'kept', key});
    }
    return news;
}

/** Who has what, and changing it: shared by the code area's rows and the panel, so that both know what was pressed in the other. */
export interface Owners {
    readonly busy: ReadonlySet<TargetKey>;
    /** The askings this person ended. */
    readonly dropped: Set<TargetKey>;
    /** `to`: who gets what is given. Without it, the one who asks, or the only other person. */
    act(action: OwnerAction, key: TargetKey, to?: RoomPerson): void;
    /** Turns somebody's asking down. */
    later(key: TargetKey): void;
    onBusy(listener: () => void): () => void;
    dispose(): void;
}
export const nameIn = (list: RoomTarget[], key: TargetKey, words: OwnerWords): string | undefined => {
    const target = list.find(each => each.key === key);
    return target?.stage ? words.stage : target?.name;
};
/** Somebody has come: before that there is nobody to give anything to. */
export const met = (state: RoomState | null): state is RoomState =>
    !!state && (state.linked || state.people.length > 0);

export function createOwners({room, locale, notice}: Pick<OwnerPanelOptions, 'room' | 'locale' | 'notice'>): Owners {
    /** Asked for, and not answered by the hub: a second press does nothing. */
    const busy = new Set<TargetKey>();
    const dropped = new Set<TargetKey>();
    const listeners = new Set<() => void>();
    let disposed = false;
    const tell = () => { for (const listener of [...listeners]) listener(); };
    async function press(key: TargetKey, run: () => Promise<boolean>): Promise<void> {
        if (busy.has(key)) return;
        const words = ownerWords(locale());
        const name = nameIn(room.targets(), key, words) ?? '';
        busy.add(key);
        tell();
        const done = await run().catch(() => false);
        busy.delete(key);
        if (disposed) return;
        if (!done) notice(words.failed(name));
        tell();
    }
    const run: Record<OwnerAction, (key: TargetKey, to?: RoomPerson) => Promise<boolean>> = {
        give: async (key, to) => {
            const state = room.state();
            const next = to ?? state?.wants[key] ?? (state && !many(state) ? state.people[0]?.id : undefined);
            return !!next && room.give(key, next);
        },
        take: async key => (await room.take(key)).ok,
        ask: async key => (await room.take(key)).ok,
        withdraw: async key => {
            dropped.add(key);
            const {ok} = await room.drop(key);
            if (!ok) dropped.delete(key);
            return ok;
        }
    };
    return {
        busy, dropped,
        act(action, key, to) { void press(key, () => run[action](key, to)); },
        later(key) { void press(key, async () => (await room.drop(key)).ok); },
        onBusy(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        dispose() {
            disposed = true;
            listeners.clear();
        }
    };
}

export interface OwnerButton {id: string; label: string; off: string | false; run(owners: Owners): void}
/** What this person can do about a target: one button, or one for each person it can be given to. */
export function ownerButtons(state: RoomState, key: TargetKey, which: OwnerCase, words: OwnerWords): OwnerButton[] {
    const action = ACTIONS[which];
    if (!action) return [];
    if (action === 'give' && many(state)) {
        return byNumber(state.people).map(({id}) => ({id: `give-${id}`, label: words.giveTo(numberOf(id)), off: !canPress(state, 'give') && words.offline,
            run: owners => owners.act('give', key, id)}));
    }
    return [{id: action, label: words[action], off: !canPress(state, action) ? words.offline : action === 'ask' && askedByOther(state, key) && words.taken,
        run: owners => owners.act(action, key)}];
}

export function createOwnerPanel(options: OwnerPanelOptions & {owners: Owners}): {dispose(): void} {
    const {document, room, owners} = options;
    const {busy, dropped} = owners;
    const window = document.defaultView!;
    const style = document.createElement('style');
    style.textContent = `
.${OWNER_PANEL_CLASS} { position: absolute; top: 0.5rem; right: 0.5rem; z-index: 1000; display: flex; flex-direction: column; align-items: flex-end;
    gap: 0.25rem; max-width: calc(100% - 1rem); pointer-events: none; font: 0.8125rem/1.4 "Helvetica Neue", Helvetica, Arial, sans-serif; }
.${OWNER_PANEL_CLASS}[hidden] { display: none; }
.${OWNER_PANEL_CLASS}__row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; padding: 0.25rem 0.5rem; border-radius: 0.5rem; pointer-events: auto;
    background: #fff; color: #333; border: 1px solid rgba(0, 0, 0, 0.25); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15); }
.${OWNER_PANEL_CLASS}__row[data-case="mine"] { border-left: 0.375rem solid #0a7d4b; }
.${OWNER_PANEL_CLASS}__row:not([data-case="mine"]) { border-left: 0.375rem solid #b85c00; }
.${OWNER_PANEL_CLASS}__row button { flex: none; white-space: nowrap; font: inherit; padding: 0.125rem 0.625rem; border-radius: 0.25rem; cursor: pointer;
    border: 1px solid #595959; background: #fff; color: #333; }
.${OWNER_PANEL_CLASS}__row button:disabled { opacity: 0.5; cursor: default; }
[${MARK}]::after { content: attr(${LABEL}); position: absolute; left: 0; top: 0; z-index: 1; max-width: 100%; box-sizing: border-box; padding: 0 0.25rem;
    overflow: hidden; white-space: nowrap; font-size: 0.625rem; line-height: 1rem; border-radius: 0.25rem 0 0.25rem 0; pointer-events: none;
    background: #595959; color: #fff; }
[${MARK}="asked"]::after { background: #b85c00; }`;
    document.head.append(style);
    const element = document.createElement('div');
    element.className = OWNER_PANEL_CLASS;
    element.setAttribute('role', 'region');
    element.hidden = true;
    options.container.append(element);

    const rows = new Map<string, {row: HTMLElement; text: HTMLElement; buttons: HTMLButtonElement[]}>();
    const marked = new Set<HTMLElement>();
    let before: RoomState | null = room.state();
    let frame = 0;
    let disposed = false;

    /** Keeps the elements, so that a button does not change under a press and keeps the focus. */
    function row(id: string, kind: string, text: string, buttons: {label: string; run(): void; off?: string | false}[]): string {
        let entry = rows.get(id);
        if (!entry) {
            entry = {row: document.createElement('div'), text: document.createElement('span'), buttons: []};
            entry.row.className = `${OWNER_PANEL_CLASS}__row`;
            entry.text.setAttribute('role', 'status');
            entry.row.append(entry.text);
            // 表示しているスプライトの行を、いつも一番上に置く
            if (id === 'shown') element.prepend(entry.row);
            else element.append(entry.row);
            rows.set(id, entry);
        }
        entry.row.dataset.case = kind;
        if (entry.text.textContent !== text) entry.text.textContent = text;
        while (entry.buttons.length > buttons.length) entry.buttons.pop()!.remove();
        while (entry.buttons.length < buttons.length) {
            const button = document.createElement('button');
            button.type = 'button';
            entry.buttons.push(button);
            entry.row.append(button);
        }
        buttons.forEach(({label, run, off}, i) => {
            const button = entry.buttons[i];
            if (button.textContent !== label) button.textContent = label;
            button.onclick = run;
            button.disabled = off !== undefined && off !== false;
            button.title = off || '';
        });
        return id;
    }

    function mark(state: RoomState | null, list: RoomTarget[], words: OwnerWords): void {
        const now = new Set<HTMLElement>();
        for (const target of state ? list : []) {
            const which = ownerCase(state!, target.key, false);
            const kind = which === 'other' || which === 'asking' ? 'other' : which === 'free' ? 'free' :
                which === 'mine' && state!.wants[target.key] ? 'asked' : null;
            const tile = kind && tileOf(document, target);
            if (!kind || !tile) continue;
            now.add(tile);
            marked.add(tile);
            tile.setAttribute(MARK, kind);
            tile.setAttribute(LABEL, kind === 'other' && many(state!) ? words.markOf(numberOf(state!.owners[target.key]!)) : words.mark[kind]);
        }
        for (const tile of marked) {
            if (now.has(tile)) continue;
            tile.removeAttribute(MARK);
            tile.removeAttribute(LABEL);
            marked.delete(tile);
        }
    }

    function render(): void {
        if (disposed) return;
        const words = ownerWords(options.locale());
        const all = room.state();
        const state = met(all) && !all.ending ? all : null;
        const list = room.targets();
        const used = new Set<string>();
        const key = room.shown();
        if (state && key) {
            const which = ownerCase(state, key, busy.has(key) || !room.mayEdit(key));
            if (which) used.add(row('shown', which, words.says(which, calledIn(state, state.owners[key], options.locale())),
                askedOf(state).includes(key) && many(state) ? [] : ownerButtons(state, key, which, words)
                    .map(({label, off, run}) => ({label, run: () => run(owners), off: busy.has(key) ? '' : off}))));
        }
        for (const asked of state ? askedOf(state) : []) {
            const name = nameIn(list, asked, words);
            if (name === undefined) continue;
            const off = busy.has(asked) || !room.mayEdit(asked) ? '' : !state!.linked && words.offline;
            used.add(row(`asked:${asked}`, 'asked', words.asked(name, calledIn(state!, state!.wants[asked], options.locale())), [
                {label: words.handOver, run: () => owners.act('give', asked), off},
                {label: words.later, run: () => owners.later(asked), off}
            ]));
        }
        for (const [id, entry] of rows) {
            if (used.has(id)) continue;
            entry.row.remove();
            rows.delete(id);
        }
        element.hidden = !used.size;
        element.setAttribute('aria-label', words.region);
        mark(state, list, words);
    }
    const changed = () => {
        const now = room.state();
        if (now) {
            const words = ownerWords(options.locale());
            const news = ownerNews(before, now, dropped);
            for (const key of [...dropped]) if (now.wants[key] !== now.me) dropped.delete(key);
            const list = room.targets();
            const said = news.flatMap(({what, key}) => {
                const name = nameIn(list, key, words);
                return name === undefined ? [] : [what === 'came' ? words.came(name) : words.kept(name, calledIn(now, now.owners[key], options.locale()))];
            });
            if (said.length) options.notice(said.join(' '));
        }
        before = now;
        render();
    };
    // ボタンが前のスプライトのまま残らないように、すぐに描く。一覧の印は、GUI が描き直してからもう一度付ける
    const retarget = () => {
        render();
        if (!frame) frame = window.requestAnimationFrame(() => {
            frame = 0;
            render();
        });
    };
    const offs = [room.onChange(changed), room.onTargets(retarget), owners.onBusy(render)];
    render();
    return {
        dispose() {
            if (disposed) return;
            for (const off of offs) off();
            window.cancelAnimationFrame(frame);
            mark(null, [], ownerWords(options.locale()));
            disposed = true;
            element.remove();
            style.remove();
        }
    };
}

/** The tile of the stage in the GUI. */
export const stageTile = (document: Document): HTMLElement | undefined =>
    document.querySelector<HTMLElement>('[class*="stage-selector_stage-selector_"]') ?? undefined;
/** The tile of a sprite in the GUI's list: names are unique among sprites. */
export const spriteTile = (document: Document, name: string): HTMLElement | undefined =>
    [...document.querySelectorAll<HTMLElement>('[class*="sprite-selector-item_sprite-selector-item_"]')]
        .find(tile => tile.querySelector('[class*="sprite-selector-item_sprite-name_"]')?.textContent === name);
const tileOf = (document: Document, target: RoomTarget) => target.stage ? stageTile(document) : spriteTile(document, target.name);
