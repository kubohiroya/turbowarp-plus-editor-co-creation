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
    end: string;
    left: string;
}

const WORDS: Record<'ja' | 'en', HomeWords> = {
    ja: {
        intro: '同じ部屋にいる友だちと2人で、1つの作品をいっしょに作れます。',
        before: [
            '2台とも、同じ Wi-Fi につなぎます。',
            '1人が「友だちを招待」、もう1人が「友だちの作品に参加」を押します。',
            '2台の画面を向かい合わせると、カメラがコードを読み取ってつながります。カメラの映像は、保存も送信もしません。'
        ],
        join: '参加する人は、新しい作品を開いておきます。',
        preparing: '準備しています…',
        unavailable: 'この作品では、共同編集を使えません。ブラウザーが対応していないか、作品が大きすぎます。',
        linked: '友だちとつながっています',
        lost: '友だちとの接続が切れています。自分の担当は、このまま編集できます。',
        over: '友だちは、この共同編集を終えたか、ほかの人との作業を始めています。',
        hint: '友だちの担当のスプライトは、見るだけできます。変えたいときは、担当したいと頼みます。',
        end: '共同編集を終える',
        left: '作品が変わったので、友だちとの共同編集から離れました。'
    },
    en: {
        intro: 'Make one project together with a friend in the same room.',
        before: [
            'Connect both devices to the same Wi-Fi.',
            "One of you presses “Invite a friend”, the other “Join a friend's project”.",
            'Turn the two screens to face each other. The cameras read the codes and connect you. What the camera sees is neither saved nor sent.'
        ],
        join: 'Whoever joins opens a new project first.',
        preparing: 'Getting ready…',
        unavailable: 'This project cannot be edited together. The browser does not support it, or the project is too large.',
        linked: 'Connected to your friend',
        lost: 'The connection to your friend is lost. You can go on editing what is yours.',
        over: 'Your friend has ended this session or started working with another person.',
        hint: "You can only look at your friend's sprites. Ask for one when you want to change it.",
        end: 'Stop editing together',
        left: 'The project here is another one now, so you left the session with your friend.'
    }
};

export const homeWords = (locale: string): HomeWords => WORDS[String(locale).toLowerCase().startsWith('ja') ? 'ja' : 'en'];
