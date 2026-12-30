// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面の設定と、アドレスの引数（docs/design.ja.md）。
//
// 引数が一番強く、次に、この端末に保存した設定、なければ最初の値。引数の値は保存しない。

export type PairingWay = 'rear' | 'face';
/** Seconds that two devices see each other before they start by themselves; `off`: only when told to. */
export type AutoStart = number | 'off';
export const AUTO_START = {least: 1, most: 60, first: 5} as const;
const isAutoStart = (value: unknown): value is AutoStart => value === 'off' ||
    (Number.isInteger(value) && (value as number) >= AUTO_START.least && (value as number) <= AUTO_START.most);
export const ARGUMENTS = {join: 'twPlusCoCreationJoin', swap: 'twPlusCoCreationSwap', autoStart: 'twPlusCoCreationAutoStart'} as const;

/** What the address of the page asks for; undefined for what it does not say, or not in a way that can be read. */
export interface AddressAsks {
    /** Opened with the code of a friend: how they connect. */
    join?: PairingWay;
    swap?: boolean;
    autoStart?: AutoStart;
}
export function readAddress(address: string): AddressAsks {
    const values = new URL(address).searchParams;
    const join = values.get(ARGUMENTS.join), swap = values.get(ARGUMENTS.swap);
    const wait = values.get(ARGUMENTS.autoStart) ?? '';
    const autoStart = /^[1-9]\d?$/.test(wait) ? Number(wait) : wait;
    return {
        ...(join === 'rear' ? {join} : {}),
        ...(swap === '1' || swap === '0' ? {swap: swap === '1'} : {}),
        ...(isAutoStart(autoStart) ? {autoStart} : {})
    };
}
/** The address without the request to join, which counts once. The other arguments stay for as long as the page. */
export function withoutJoin(address: string): string {
    const url = new URL(address);
    url.searchParams.delete(ARGUMENTS.join);
    return url.href;
}
/** Where a friend opens the editor, ready to join. `editor` has what turns the co-creation on. */
export function joinAddress(editor: string, {swap}: {swap: boolean}): string {
    const url = new URL(editor);
    url.searchParams.set(ARGUMENTS.join, 'rear');
    url.searchParams.set(ARGUMENTS.swap, swap ? '1' : '0');
    return url.href;
}

export interface PairingSettings {
    /** The way used last; null before the first time. */
    way(): PairingWay | null;
    /** Whether the button that turns round who shows the code first is there. */
    swap(): boolean;
    autoStart(): AutoStart;
    /** The address decides it, so it cannot be changed here. */
    fixed(name: 'swap' | 'autoStart'): boolean;
    save(what: {way?: PairingWay; swap?: boolean; autoStart?: AutoStart}): void;
}
const KEY = 'tw-plus-co-creation:pairing';

export function createSettings(storage: () => Pick<Storage, 'getItem' | 'setItem'>, asks: AddressAsks = {}): PairingSettings {
    // 保存できないブラウザーでも、開いている間は覚えておく
    let kept: {way?: unknown; swap?: unknown; autoStart?: unknown} = {};
    try {
        const found: unknown = JSON.parse(storage().getItem(KEY) ?? '{}');
        if (found && typeof found === 'object') kept = found;
    } catch { /* 読めなければ、最初の値を使う */ }
    return {
        way: () => kept.way === 'rear' || kept.way === 'face' ? kept.way : null,
        swap: () => asks.swap ?? (typeof kept.swap === 'boolean' ? kept.swap : true),
        autoStart: () => asks.autoStart ?? (isAutoStart(kept.autoStart) ? kept.autoStart : AUTO_START.first),
        fixed: name => asks[name] !== undefined,
        save(what) {
            kept = {...kept, ...what};
            try {
                storage().setItem(KEY, JSON.stringify(kept));
            } catch { /* 次に開いたときは、最初の値に戻る */ }
        }
    };
}
