// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面と、つなぎ直しの帯の文言（docs/design.ja.md）。

import type {PairingState, PairProblem} from './pairing.ts';
import type {RoomSide} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

export interface PairingWords {
    title: Record<RoomSide, string>;
    again: string;
    close: string;
    face: string;
    retry: string;
    cancel: string;
    stop: string;
    code: string;
    video: string;
    phase: Record<Exclude<PairingState['phase'], 'idle' | 'failed' | 'done'>, string>;
    lost: Record<RoomSide, string>;
    reading(received: number, required: number): string;
    done: Record<RoomSide | 'again', string>;
    problem: Record<PairProblem, string>;
    band: {lost: string; over: string; reconnect: string; alone: string; hide: string};
    end: {
        title: Record<'linked' | 'alone', string>;
        linked: string;
        /** Without a line. */
        alone: Record<RoomSide, string>;
        confirm: Record<'linked' | 'alone', string>;
        cancel: string;
        done: Record<'asked' | 'agreed', string>;
        failed: string;
    };
}

const WORDS: Record<'ja' | 'en', PairingWords> = {
    ja: {
        title: {host: '友だちを招待', guest: '友だちの作品に参加'},
        again: 'つなぎ直す',
        close: '閉じる',
        face: '2台の画面を向かい合わせて、相手のコードがカメラに映るようにしてください。',
        retry: 'もう一度',
        cancel: 'やめる',
        stop: '受け取りをやめる',
        code: '相手に見せるコード',
        video: 'カメラの映像',
        phase: {
            starting: '準備しています…',
            show: '相手の画面で「友だちの作品に参加」を開いてください。',
            read: '相手のコードを読み取っています…',
            answer: 'コードを読み取りました。このまま相手に画面を見せてください。',
            connecting: 'つないでいます…',
            sending: '作品を送っています…',
            receiving: '友だちの作品を受け取っています…'
        },
        lost: {
            host: '接続が切れました。もう一度、相手にこのコードを見せてください。続きから送ります。',
            guest: '接続が切れました。もう一度、相手のコードを読み取ってください。続きから受け取ります。'
        },
        reading: (received, required) => `読み取り中（${required}枚のうち${received}枚）`,
        done: {host: '友だちとつながりました。', guest: '友だちの作品を開きました。', again: 'もう一度つながりました。'},
        problem: {
            denied: 'カメラを使えません。ブラウザーの設定で、このページにカメラの使用を許可してください。',
            none: 'カメラが見つからないか、ほかのアプリが使っています。',
            'same-side': '2台が、どちらも「招待」か、どちらも「参加」になっています。作品を持っている人が招待、もう1人が参加を選んでください。',
            version: '2台の Plus Editor の版が違います。2台とも、ページを開き直してください。',
            'not-connected': 'コードは読み取れましたが、つながりませんでした。2台が同じ Wi-Fi につながっているか確かめてください。学校などの Wi-Fi は、端末どうしの通信を止めていることがあります。そのときは、スマートフォンのテザリングに2台ともつないでみてください。',
            over: '友だちは、この共同編集を終えたか、ほかの人との作業を始めています。もう一度参加するには、新しい作品を開いてください。',
            error: 'うまくいきませんでした。もう一度やってみてください。',
            full: '友だちは、ほかの人と作業しています。',
            unsaved: 'このタブの作品には変更があるか、保存したファイルとつながっています。新しい作品を開いてから参加してください。',
            offline: '作品を受け取れませんでした。',
            'not-owner': '作品を受け取れませんでした。',
            'other-newer': '作品を受け取れませんでした。',
            gone: '作品を受け取れませんでした。',
            'name-used': '作品を受け取れませんでした。',
            'in-use': '作品を受け取れませんでした。'
        },
        band: {
            lost: '友だちとの接続が切れました。自分の担当は、このまま編集できます。', over: '友だちは、この共同編集を終えたか、ほかの人との作業を始めています。',
            reconnect: 'つなぎ直す', alone: 'ひとりで続ける', hide: '閉じる'
        },
        end: {
            title: {linked: '共同編集を終えますか？', alone: 'ひとりで続けますか？'},
            linked: '2人とも、今の作品をそのまま持って、ひとりでの編集に戻ります。この後の変更は、相手に届きません。',
            alone: {
                host: 'すべてのスプライトが、あなたの担当に戻ります。友だちが接続の切れている間に変えた分は、この作品には入りません。',
                guest: 'この作品は、あなたの作品として残り、すべてのスプライトを編集できます。接続が切れている間に変えた分は、友だちには届きません。'
            },
            confirm: {linked: '終える', alone: 'ひとりで続ける'},
            cancel: 'キャンセル',
            done: {asked: '共同編集を終えました。', agreed: '友だちが共同編集を終えました。この作品は、あなたの作品として残っています。'},
            failed: '共同編集を終えられませんでした。もう一度試してください。'
        }
    },
    en: {
        title: {host: 'Invite a friend', guest: "Join a friend's project"},
        again: 'Reconnect',
        close: 'Close',
        face: "Turn the two screens to face each other, so that each camera sees the other's code.",
        retry: 'Try again',
        cancel: 'Cancel',
        stop: 'Stop receiving',
        code: 'The code to show',
        video: 'What the camera sees',
        phase: {
            starting: 'Getting ready…',
            show: "Open “Join a friend's project” on the other screen.",
            read: "Reading the other screen's code…",
            answer: 'The code was read. Keep showing this screen to the other.',
            connecting: 'Connecting…',
            sending: 'Sending the project…',
            receiving: "Receiving your friend's project…"
        },
        lost: {
            host: 'The connection was lost. Show this code to the other screen again to send the rest.',
            guest: "The connection was lost. Read the other screen's code again to receive the rest."
        },
        reading: (received, required) => `Reading (${received} of ${required})`,
        done: {host: 'You are connected.', guest: "Opened your friend's project.", again: 'You are connected again.'},
        problem: {
            denied: 'The camera cannot be used. Allow it for this page in the settings of the browser.',
            none: 'There is no camera, or another app is using it.',
            'same-side': 'Both devices invite, or both join. Whoever has the project invites, the other one joins.',
            version: 'The two devices have different versions of Plus Editor. Reload the page on both.',
            'not-connected': 'The codes were read, but the connection failed. Check that both devices are on the same Wi-Fi. Some networks, such as those of schools, keep devices apart. If so, try connecting both to the hotspot of a phone.',
            over: 'Your friend has ended this session or started working with another person. To join again, open a new project.',
            error: 'It did not work. Try again.',
            full: 'Your friend is working with another person.',
            unsaved: 'The project in this tab has changes or belongs to a saved file. Open a new project before you join.',
            offline: 'Could not receive the project.',
            'not-owner': 'Could not receive the project.',
            'other-newer': 'Could not receive the project.',
            gone: 'Could not receive the project.',
            'name-used': 'Could not receive the project.',
            'in-use': 'Could not receive the project.'
        },
        band: {
            lost: 'The connection to your friend was lost. You can go on editing what is yours.', over: 'Your friend has ended this session or is working with another person now.',
            reconnect: 'Reconnect', alone: 'Go on alone', hide: 'Close'
        },
        end: {
            title: {linked: 'Stop working together?', alone: 'Go on alone?'},
            linked: 'You both keep the project as it is now and go on alone. Later changes do not reach the other.',
            alone: {
                host: 'All sprites are yours to edit again. What your friend changed while disconnected does not come into this project.',
                guest: 'This project stays with you, and you can edit all of it. What you changed while disconnected does not reach your friend.'
            },
            confirm: {linked: 'Stop', alone: 'Go on alone'},
            cancel: 'Cancel',
            done: {asked: 'You stopped working together.', agreed: 'Your friend stopped working together. This project stays with you.'},
            failed: 'It could not be ended. Please try again.'
        }
    }
};
export const pairingWords = (locale: string): PairingWords => WORDS[locale.toLowerCase().startsWith('ja') ? 'ja' : 'en'];
