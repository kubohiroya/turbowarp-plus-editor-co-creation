// SPDX-License-Identifier: MPL-2.0
//
// 担当の表示の文言（docs/design.ja.md）。

import type {OwnerCase} from './owner-panel.ts';

export interface OwnerWords {
    region: string;
    stage: string;
    says: Record<OwnerCase, string>;
    give: string;
    take: string;
    ask: string;
    withdraw: string;
    handOver: string;
    later: string;
    offline: string;
    asked(name: string): string;
    came(name: string): string;
    kept(name: string): string;
    failed(name: string): string;
    /** In the list of the panel. */
    list: string;
    whose: Record<OwnerCase, string>;
    /** A button of the list, read with the sprite it is for. */
    of(name: string, label: string): string;
    /** On the tile of a sprite. */
    mark: Record<'other' | 'free' | 'asked', string>;
}

const WORDS: Record<'ja' | 'en', OwnerWords> = {
    ja: {
        region: 'スプライトの担当',
        stage: 'ステージ',
        says: {
            mine: 'あなたの担当です',
            giving: '渡しています…',
            other: '友だちの担当です。見るだけできます',
            asking: '友だちに頼んでいます…',
            free: 'まだだれの担当でもありません'
        },
        give: '友だちに渡す',
        take: '引き受ける',
        ask: '担当したいと頼む',
        withdraw: '頼むのをやめる',
        handOver: '渡す',
        later: 'あとで',
        offline: '友だちとつながると押せます',
        asked: name => `友だちが「${name}」を担当したいそうです`,
        came: name => `「${name}」があなたの担当になりました。`,
        kept: name => `「${name}」は、友だちがまだ使っています。`,
        failed: name => `「${name}」の担当を変えられませんでした。もう一度試してください。`,
        list: 'スプライトの担当',
        whose: {mine: 'あなた', giving: '渡しています…', other: '友だち', asking: '友だちに頼んでいます', free: '空き'},
        of: (name, label) => `「${name}」：${label}`,
        mark: {other: '友だち', free: '空き', asked: 'お願い'}
    },
    en: {
        region: 'Who edits the sprite',
        stage: 'Stage',
        says: {
            mine: 'Yours to edit',
            giving: 'Handing over…',
            other: "Your friend's. You can only look",
            asking: 'Asking your friend…',
            free: 'Nobody edits this yet'
        },
        give: 'Give to friend',
        take: 'Take it',
        ask: 'Ask for it',
        withdraw: 'Stop asking',
        handOver: 'Give',
        later: 'Later',
        offline: 'Works while you are connected to your friend',
        asked: name => `Your friend asks to edit "${name}"`,
        came: name => `"${name}" is yours to edit now.`,
        kept: name => `Your friend is still using "${name}".`,
        failed: name => `Who edits "${name}" could not be changed. Please try again.`,
        list: 'Who edits each sprite',
        whose: {mine: 'You', giving: 'Handing over…', other: 'Your friend', asking: 'Asking your friend', free: 'Nobody'},
        of: (name, label) => `"${name}": ${label}`,
        mark: {other: 'Friend', free: 'Free', asked: 'Asked'}
    }
};

export const ownerWords = (locale: string): OwnerWords => WORDS[String(locale).toLowerCase().startsWith('ja') ? 'ja' : 'en'];
