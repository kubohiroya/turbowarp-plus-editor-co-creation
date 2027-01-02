// SPDX-License-Identifier: MPL-2.0
//
// パネルの文言（docs/design.ja.md）。招待・参加・終えるなど、つなぐ画面と同じ言葉は messages-pairing.ts のものを使う。

export interface HomeWords {
    intro: string;
    before: string[];
    join: string;
    preparing: string;
    unavailable: string;
    linked: string;
    lost: string;
    over: string;
    hint: string;
    /** With several others. */
    together(count: number): string;
    you(number: number): string;
    people: string;
    here: string;
    away: string;
    /** At a guest without a line: nobody tells. */
    unknown: string;
    remove: string;
    more: string;
    full: string;
    hints: string;
    leave: string;
    end: string;
    left: string;
}

const WORDS: Record<'ja' | 'en', HomeWords> = {
    ja: {
        intro: '同じ部屋にいる友だちと、5人までで1つの作品をいっしょに作れます。',
        before: [
            '全員が、同じ Wi-Fi につなぎます。',
            '1人が「友だちを招待」、もう1人が「友だちの作品に参加」を押します。',
            '画面の案内に沿って、カメラで相手のQRコードを読み取ります。カメラの映像は、保存も送信もしません。',
            '3人以上で作るときは、招待した人が、1人ずつ続けて招待します。'
        ],
        join: '参加する人は、新しい作品を開いておきます。',
        preparing: '準備しています…',
        unavailable: 'この作品では、共同編集を使えません。ブラウザーが対応していないか、作品が大きすぎます。',
        linked: '友だちとつながっています',
        lost: '友だちとの接続が切れています。自分の担当は、このまま編集できます。',
        over: '友だちは、この共同編集を終えたか、あなたを外しています。',
        hint: '友だちの担当のスプライトは、見るだけできます。変えたいときは、担当したいと頼みます。',
        together: count => `${count}人でいっしょに作っています`,
        you: number => `あなたは${number}番です。`,
        people: 'いっしょに作っている人',
        here: 'つながっています',
        away: '接続が切れています',
        unknown: '様子が分かりません',
        remove: '外す',
        more: 'もう1人招待',
        full: 'いっしょに作れるのは5人までです。',
        hints: 'ほかの人の担当のスプライトは、見るだけできます。変えたいときは、担当したいと頼みます。',
        leave: '共同編集から抜ける',
        end: '共同編集を終える',
        left: '作品が変わったので、友だちとの共同編集から離れました。'
    },
    en: {
        intro: 'Make one project together with friends in the same room, up to five of you.',
        before: [
            'Connect all devices to the same Wi-Fi.',
            "One of you presses “Invite a friend”, the other “Join a friend's project”.",
            "Follow the screens to read each other's QR codes with the camera. What the camera sees is neither saved nor sent.",
            'For more than two, the one who invites goes on to invite the others, one by one.'
        ],
        join: 'Whoever joins opens a new project first.',
        preparing: 'Getting ready…',
        unavailable: 'This project cannot be edited together. The browser does not support it, or the project is too large.',
        linked: 'Connected to your friend',
        lost: 'The connection to your friend is lost. You can go on editing what is yours.',
        over: 'Your friend has ended this session or taken you out of it.',
        hint: "You can only look at your friend's sprites. Ask for one when you want to change it.",
        together: count => `${count} of you are working together`,
        you: number => `You are person ${number}.`,
        people: 'Who is working together',
        here: 'Connected',
        away: 'Not connected',
        unknown: 'Not known now',
        remove: 'Take out',
        more: 'Invite one more',
        full: 'Up to five people can work together.',
        hints: "You can only look at the others' sprites. Ask for one when you want to change it.",
        leave: 'Leave the others',
        end: 'Stop editing together',
        left: 'The project here is another one now, so you left the session with your friend.'
    }
};

export const homeWords = (locale: string): HomeWords => WORDS[String(locale).toLowerCase().startsWith('ja') ? 'ja' : 'en'];
