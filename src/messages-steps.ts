// SPDX-License-Identifier: MPL-2.0
//
// つなぎ方を選ぶ画面と、番号の付いた画面の文言（docs/design.ja.md）。
//
// 相手の端末は言語が違うことがあり、ボタンの名前も違う。相手のボタンは、位置・色・画面番号で示す。

export type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const NUMBERS = '①②③④⑤⑥⑦';

export interface SceneWords {
    you: string;
    other: string;
    show: string;
    scan: string;
    face: string;
    distance: string;
    label(you: string, other: string): string;
    caption(name: string, action: string): string;
}
export interface FaceWords {
    align: string;
    alignLost: string;
    exchanging: string;
    iSee: string;
    theySee: string;
    connectNow: string;
    pressSpace: string;
    codeSize: string;
    smaller: string;
    larger: string;
    alignHelp: string;
    lostHelp: string;
    tooSmall: string;
    turnToOther: string;
    startsIn(seconds: number): string;
    /** The same when they do not start by themselves. */
    canStart: string;
    aboutToStart: string;
    keepStill: string;
}
export interface StepWords {
    face: FaceWords;
    title: Record<Step, string>;
    way: Record<'rear' | 'face', {name: string; suits: string}>;
    settings: string;
    swapSetting: string;
    /** The setting is a number between these two. */
    autoStart: [string, string];
    fixed: string;
    swap: string;
    opens(step: Step): string;
    back: {step(step: Step): string; ways: string};
    next: string;
    startCamera: string;
    openPage: string[];
    openedAlready: string;
    openedAlreadyHelp: string;
    openByHand: string;
    loading: string;
    allowCamera: string;
    startingCamera: string;
    makingCodes: string;
    scan: Record<2 | 4, string>;
    show: string;
    thenStartCamera: string;
    askToSwap: string;
    askToStartCamera: string;
    readSoFar(read: number, count: number): string;
    codeOf(index: number, count: number): string;
    allRead: string;
    connected: string;
    failed: string;
    bothFirst: Record<'swap' | 'back', string>;
    turnCamera(facing: string | undefined): string;
    scene: SceneWords;
}

const WORDS: Record<'ja' | 'en', StepWords> = {
    ja: {
        face: {
            align: '位置を合わせる',
            alignLost: '位置がずれました',
            exchanging: '自動でつないでいます',
            iSee: '相手のQRコードを読めた',
            theySee: '相手がこちらを読めた',
            connectNow: '接続を開始',
            pressSpace: '（スペースを押す）',
            codeSize: 'QRコードの大きさ',
            smaller: '小さく',
            larger: '大きく',
            alignHelp: '2台を向かい合わせ、相手のQRコードが点線の枠に入るようにしてください。合わないときは、相手の画面のQRコードを、指で動かすか小さくします。',
            lostHelp: '相手のQRコードが見えなくなりました。向かい合わせに戻すと、続きから始めます。',
            tooSmall: '相手のQRコードが小さく映っています。2台を近づけるか、相手の画面の「＋」で大きくしてください。',
            turnToOther: 'こちらは相手を読めました。この画面が相手のカメラに映るように、向きを合わせてください。',
            startsIn: seconds => `互いに読めています。「接続を開始」か、相手の画面の青いボタンを押してください。押さなくても、あと${seconds}秒で始まります。`,
            canStart: '互いに読めています。「接続を開始」か、相手の画面の青いボタンを押してください。',
            aboutToStart: '始めます。そのまま動かさないでください。',
            keepStill: 'そのまま動かさずにお待ちください。'
        },
        title: {
            1: '画面①：相手にページを開いてもらう', 2: '画面②：QRコード(A)を撮影', 3: '画面③：QRコード(A)を見せる', 4: '画面④：QRコード(B)を撮影',
            5: '画面⑤：QRコード(B)を見せる', 6: '画面⑥：作品を送る', 7: '画面⑦：作品を受け取る'
        },
        way: {
            rear: {name: '背面カメラ併用モード', suits: 'スマートフォンやタブレットを、手に持って使うとき'},
            face: {name: '前面カメラ向かい合わせモード', suits: 'ノートPCや、スタンドで立てたタブレットを、机に置いて使うとき'}
        },
        settings: '設定',
        swapSetting: '「役割を交代」ボタンを出す（QRコードを見せる順番だけが入れ替わります）',
        autoStart: ['向かい合わせモードで、互いに読めたら', '秒後に自動で始める'],
        fixed: 'このページのアドレスで決められているので、ここでは変えられません。',
        swap: '役割を交代',
        opens: step => `（画面${NUMBERS[step - 1]}を開く）`,
        back: {step: step => `画面${NUMBERS[step - 1]}に戻る`, ways: 'つなぎ方を選ぶ画面に戻る'},
        next: '次へ',
        startCamera: 'カメラを起動',
        openPage: ['相手のカメラアプリで、このQRコードを読む', '相手に画面②が出たら、「次へ」を押す'],
        openedAlready: '相手がもう Plus Editor を開いているとき',
        openedAlreadyHelp: '相手の端末でも共同編集のパネルを開き、2つ目の青いボタン（参加）を押して、人が2人いる図の方を選んでもらいます。画面②が出ます。',
        openByHand: '相手に画面②が出たら、「次へ」を押してください。',
        loading: '相手の端末で開くまで、少し時間がかかります。',
        allowCamera: 'カメラの使用を許可してください。',
        startingCamera: 'カメラを起動しています。',
        makingCodes: 'QRコードを作っています。',
        scan: {
            2: '相手の画面③のQRコードを映してください。読み終わると自動で進みます。',
            4: '相手の画面⑤のQRコードを映してください。読み終わると自動で進みます。'
        },
        show: 'このQRコードを、相手のカメラに見せる',
        thenStartCamera: '相手が画面⑤に変わったら、「カメラを起動」を押す',
        askToSwap: '相手に、画面の右上のボタン（画面②を開く）を押してもらう',
        askToStartCamera: '相手に、画面③の青いボタン（画面④を開く）を押してもらう',
        readSoFar: (read, count) => `${count}枚中${read}枚を読み取りました。そのまま映してください。`,
        codeOf: (index, count) => `${index} / ${count} 枚目`,
        allRead: '読み取り完了',
        connected: '接続できました',
        failed: '接続できませんでした',
        bothFirst: {
            swap: '相手も QRコード(A) を見せています。どちらか1台で画面③に戻り、右上のボタン（画面②を開く）を押してください。',
            back: '相手も QRコード(A) を見せています。どちらか1台で、はじめからやり直してください。'
        },
        turnCamera: facing => facing === 'user' ? 'カメラを切り替え（今：前面）' : facing === 'environment' ? 'カメラを切り替え（今：背面）' : 'カメラを切り替え',
        scene: {
            you: 'あなた', other: '相手', show: 'QRコードを見せる', scan: 'カメラで撮影',
            face: '2台のノートPCを、キーボードが内側になるように向かい合わせる', distance: '画面どうしを 50cm ほど',
            label: (you, other) => `あなたが${you}、相手が${other}`, caption: (name, action) => `${name}：${action}`
        }
    },
    en: {
        face: {
            align: 'Line up the devices',
            alignLost: 'The devices moved',
            exchanging: 'Connecting by itself',
            iSee: 'I can read the other',
            theySee: 'The other can read me',
            connectNow: 'Connect',
            pressSpace: ' (press Space)',
            codeSize: 'Size of the QR code',
            smaller: 'Smaller',
            larger: 'Larger',
            alignHelp: 'Turn the devices so that the other QR code fits the dotted frame. If not, move or shrink the code on the other screen.',
            lostHelp: 'The other QR code is out of sight. Turn the devices back to each other to go on from here.',
            tooSmall: 'The other QR code looks small. Move the devices closer, or press “＋” on the other one.',
            turnToOther: 'This device can read the other. Turn it so that the other camera sees this screen.',
            startsIn: seconds => `The devices can read each other. Press “Connect”, or the blue button on the other one, or wait: it starts in ${seconds} s.`,
            canStart: 'The devices can read each other. Press “Connect”, or the blue button on the other one.',
            aboutToStart: 'Starting. Please keep the devices still.',
            keepStill: 'Please keep the devices still.'
        },
        title: {
            1: 'Screen ①: Open the page on the other device', 2: 'Screen ②: Scan QR code (A)', 3: 'Screen ③: Show QR code (A)', 4: 'Screen ④: Scan QR code (B)',
            5: 'Screen ⑤: Show QR code (B)', 6: 'Screen ⑥: Send the project', 7: 'Screen ⑦: Receive the project'
        },
        way: {
            rear: {name: 'Rear camera mode', suits: 'Phones and tablets held in your hands'},
            face: {name: 'Face-to-face mode (front cameras)', suits: 'Laptops, or tablets on a stand, placed on a desk'}
        },
        settings: 'Settings',
        swapSetting: 'Offer the “Switch roles” button (it only turns round who shows the QR code first)',
        autoStart: ['In face-to-face mode, start by itself', 'seconds after the devices see each other'],
        fixed: 'The address of this page decides this, so it cannot be changed here.',
        swap: 'Switch roles',
        opens: step => ` (opens screen ${NUMBERS[step - 1]})`,
        back: {step: step => `Back to screen ${NUMBERS[step - 1]}`, ways: 'Back to choosing how to connect'},
        next: 'Next',
        startCamera: 'Start the camera',
        openPage: ['Scan this QR code with the camera app of the other device', 'When the other device shows screen ②, press “Next”'],
        openedAlready: 'If Plus Editor is open on the other device already',
        openedAlreadyHelp: 'Open the co-creation panel there too, press the second blue button (join), and choose the picture with two people. Screen ② appears.',
        openByHand: 'When the other device shows screen ②, press “Next”.',
        loading: 'It takes a moment to open on the other device.',
        allowCamera: 'Please allow the use of the camera.',
        startingCamera: 'Starting the camera.',
        makingCodes: 'Making the QR codes.',
        scan: {
            2: 'Point the camera at the QR code on screen ③ of the other device. It goes on by itself when all is read.',
            4: 'Point the camera at the QR code on screen ⑤ of the other device. It goes on by itself when all is read.'
        },
        show: 'Show this QR code to the camera of the other device',
        thenStartCamera: 'When the other device changes to screen ⑤, press “Start the camera”',
        askToSwap: 'Have the button at the upper right of the other device pressed, which opens screen ②',
        askToStartCamera: 'Have the blue button on screen ③ of the other device pressed, which opens screen ④',
        readSoFar: (read, count) => `Read ${read} of ${count}. Keep the camera on the codes.`,
        codeOf: (index, count) => `Code ${index} of ${count}`,
        allRead: 'All read',
        connected: 'Connected',
        failed: 'Could not connect',
        bothFirst: {
            swap: 'The other device shows QR code (A) as well. On one of the two, go back to screen ③ and press the button at the upper right, which opens screen ②.',
            back: 'The other device shows QR code (A) as well. Start again on one of the two.'
        },
        turnCamera: facing => facing === 'user' ? 'Switch camera (now: front)' : facing === 'environment' ? 'Switch camera (now: rear)' : 'Switch camera',
        scene: {
            you: 'You', other: 'Other', show: 'show the code', scan: 'scan the code',
            face: 'Two laptops facing each other, with the keyboards on the inside', distance: 'Screens about 50 cm apart',
            label: (you, other) => `You: ${you}. Other device: ${other}.`, caption: (name, action) => `${name}: ${action}`
        }
    }
};

export const stepWords = (locale: string): StepWords => WORDS[String(locale).toLowerCase().startsWith('ja') ? 'ja' : 'en'];
