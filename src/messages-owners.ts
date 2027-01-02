// SPDX-License-Identifier: MPL-2.0
//
// 担当の表示の文言（docs/design.ja.md）。

import type {OwnerCase} from './owner-panel.ts';

export interface OwnerWords {
    region: string;
    stage: string;
    /** `who`, here and below: the other person, when there are several of them; otherwise it is "your friend". */
    says(which: OwnerCase, who?: string): string;
    give: string;
    giveTo(number: number): string;
    take: string;
    ask: string;
    withdraw: string;
    handOver: string;
    later: string;
    offline: string;
    /** Somebody else asks for it already. */
    taken: string;
    asked(name: string, who?: string): string;
    came(name: string): string;
    kept(name: string, who?: string): string;
    failed(name: string): string;
    /** In the list of the panel. */
    list: string;
    whose(which: OwnerCase, who?: string): string;
    /** A button of the list, read with the sprite it is for. */
    of(name: string, label: string): string;
    /** On the tile of a sprite. */
    mark: Record<'other' | 'free' | 'asked', string>;
    markOf(number: number): string;
}

/** At the beginning of an English sentence. */
const begin = (who = 'your friend') => who[0].toUpperCase() + who.slice(1);

const WORDS: Record<'ja' | 'en', OwnerWords> = {
    ja: {
        region: 'スプライトの担当',
        stage: 'ステージ',
        says: (which, who = '友だち') => ({
            mine: 'あなたの担当です',
            giving: '渡しています…',
            other: `${who}の担当です。見るだけできます`,
            asking: `${who}に頼んでいます…`,
            free: 'まだだれの担当でもありません'
        })[which],
        give: '友だちに渡す',
        giveTo: number => `${number}番に渡す`,
        take: '引き受ける',
        ask: '担当したいと頼む',
        withdraw: '頼むのをやめる',
        handOver: '渡す',
        later: 'あとで',
        offline: 'つながると押せます',
        taken: 'ほかの人が先に頼んでいます',
        asked: (name, who = '友だち') => `${who}が「${name}」を担当したいそうです`,
        came: name => `「${name}」があなたの担当になりました。`,
        kept: (name, who = '友だち') => `「${name}」は、${who}がまだ使っています。`,
        failed: name => `「${name}」の担当を変えられませんでした。もう一度試してください。`,
        list: 'スプライトの担当',
        whose: (which, who = '友だち') => ({mine: 'あなた', giving: '渡しています…', other: who, asking: `${who}に頼んでいます`, free: '空き'})[which],
        of: (name, label) => `「${name}」：${label}`,
        mark: {other: '友だち', free: '空き', asked: 'お願い'},
        markOf: number => `${number}番`
    },
    en: {
        region: 'Who edits the sprite',
        stage: 'Stage',
        says: (which, who) => ({
            mine: 'Yours to edit',
            giving: 'Handing over…',
            other: who ? `Edited by ${who}. You can only look` : "Your friend's. You can only look",
            asking: `Asking ${who ?? 'your friend'}…`,
            free: 'Nobody edits this yet'
        })[which],
        give: 'Give to friend',
        giveTo: number => `Give to ${number}`,
        take: 'Take it',
        ask: 'Ask for it',
        withdraw: 'Stop asking',
        handOver: 'Give',
        later: 'Later',
        offline: 'Works while you are connected',
        taken: 'Somebody else has asked first',
        asked: (name, who) => `${begin(who)} asks to edit "${name}"`,
        came: name => `"${name}" is yours to edit now.`,
        kept: (name, who) => `${begin(who)} is still using "${name}".`,
        failed: name => `Who edits "${name}" could not be changed. Please try again.`,
        list: 'Who edits each sprite',
        whose: (which, who) => ({mine: 'You', giving: 'Handing over…', other: begin(who), asking: `Asking ${who ?? 'your friend'}`, free: 'Nobody'})[which],
        of: (name, label) => `"${name}": ${label}`,
        mark: {other: 'Friend', free: 'Free', asked: 'Asked'},
        markOf: number => `No. ${number}`
    }
};

export const ownerWords = (locale: string): OwnerWords => WORDS[String(locale).toLowerCase().startsWith('ja') ? 'ja' : 'en'];
