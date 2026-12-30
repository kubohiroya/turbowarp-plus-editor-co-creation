// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面（docs/design.ja.md）。手順は pairing.ts。
//
// - つなぎ方を選ぶ。2回目からは、前に使ったつなぎ方を先に出す。つなぎ直すときは、選ばずに始める。
// - 背面カメラ併用モード：番号の付いた画面で、1つのことだけをする。見せる・読むを交互に行う。
//     ① 相手にページを開いてもらう　② (A) を読む　③ (A) を見せる　④ (B) を読む　⑤ (B) を見せる　⑥ 送る　⑦ 受け取る
// - 前面カメラ向かい合わせモード：見せるコードと映像を1つの画面に置き、見せながら読む（face-view.ts）。

import {createStructuredAppend, type StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import {createPairing, type Pairing, type PairingOptions} from './pairing.ts';
import {openCamera, type CameraChoice, type CameraReader, type DecodeCodes} from './camera.ts';
import {Chime, connectedNotes, readingNotes} from './chime.ts';
import {createFaceView} from './face-view.ts';
import {drawProgress, flash, vibrate} from './feedback.ts';
import {keepInView} from './keep-in-view.ts';
import {pairingWords} from './messages-pairing.ts';
import {stepWords, type Step} from './messages-steps.ts';
import {PAIRING_STYLE} from './pairing-style.ts';
import {faceScene, scene} from './scene.ts';
import {AUTO_START, type PairingSettings, type PairingWay} from './settings.ts';

type Windows = typeof import('@kubohiroya/turbowarp-plus-editor-windows');
export interface PairingDialogOptions extends Omit<PairingOptions, 'prepare' | 'autoStart'> {
    document: Document;
    locale: string;
    decode: DecodeCodes;
    settings: PairingSettings;
    /** Where a friend opens the editor, ready to join (screen 1). Without it, the friend opens it by hand. */
    friendAddress?(swap: boolean): string;
    /** Starts with this way at once, as when a friend's code opened the page. */
    way?: PairingWay;
    notice(text: string): void;
    /** How long each code of several is shown. */
    turnMs?: number;
    /** How long the word that all is read stays before the next screen. */
    readMs?: number;
    windows?: Pick<Windows, 'createPlusDialog' | 'dialogAction'>;
}
export interface PairingDialog {
    readonly pairing: Pairing;
    readonly closed: Promise<void>;
    close(): void;
}

const QUIET = 4;
const TURN_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M10.5 12.5h2l1.25-1.5h4.5l1.25 1.5h2a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z"/><circle cx="16" cy="16.25" r="1.9"/><path d="M3.5 11A13.5 13.5 0 0 1 28 8M28.5 3.5V8H24M28.5 21A13.5 13.5 0 0 1 4 24M3.5 28.5V24H8"/></svg>';

/** Whole pixels per module, so that the edges stay sharp. */
function draw(canvas: HTMLCanvasElement, symbol: StructuredAppendSymbol, side: number): void {
    const pixels = Math.max(3, Math.floor(side / (symbol.size + 2 * QUIET)));
    canvas.width = canvas.height = pixels * (symbol.size + 2 * QUIET);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    for (let y = 0; y < symbol.size; y++) {
        for (let x = 0; x < symbol.size; x++) {
            if (symbol.isDark(x, y)) context.fillRect((x + QUIET) * pixels, (y + QUIET) * pixels, pixels, pixels);
        }
    }
}

export async function openPairingDialog(options: PairingDialogOptions): Promise<PairingDialog> {
    const {document, settings} = options;
    const log = options.log ?? (() => {});
    const words = pairingWords(options.locale), steps = stepWords(options.locale);
    const {createPlusDialog, dialogAction} = options.windows ?? await import('@kubohiroya/turbowarp-plus-editor-windows');
    const window = document.defaultView!;
    const chime = new Chime();
    let camera: CameraReader | null = null;
    let opening: Promise<void> | null = null;
    /** Counts the times the camera was closed, to know one that opens too late. */
    let eye = 0;
    /** The camera the person picked, which every later screen keeps. */
    let chosen: CameraChoice | null = null;
    let way: PairingWay | null = null;
    /** Screen 1, before anything has begun. */
    let inviting = false;
    /** Screen 4 rather than 3: the own code has been shown, and the other one is to be read. */
    let looking = false;
    /** Until then the word that all is read stays, whatever has happened since. */
    let holding = false;
    let rang = false;
    let saidConnected = false;
    let seen = 0;
    let shown: readonly StructuredAppendSymbol[] = [];
    let at = 0;
    let done!: () => void;
    let ended = false;
    const closed = new Promise<void>(resolve => { done = resolve; });

    const pairing = createPairing({...options, prepare: () => openEye(), autoStart: () => settings.autoStart()});
    const {side} = pairing;
    const {again} = pairing.state();

    /* --- the elements --- */

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
        const element = document.createElement(tag);
        element.className = `tw-plus-pairing__${className}`;
        if (text) element.textContent = text;
        return element;
    };
    const button = (className: string, label: string, press: () => void) => {
        const element = make('button', className, label);
        element.type = 'button';
        element.addEventListener('click', press);
        return element;
    };
    const frame = createPlusDialog(document, {title: again ? words.again : words.title[side], closeLabel: words.close, size: 'full', onRequestClose: () => stop()});
    frame.dialog.classList.add('tw-plus-pairing');
    const style = document.createElement('style');
    style.textContent = PAIRING_STYLE;

    const corners = make('div', 'corners');
    const back = button('back', '←', () => goBack());
    const swap = button('swap', '', () => {
        looking = inviting = false;
        pairing.begin({first: !pairing.state().first, facing: false});
    });
    corners.append(back, swap);

    const choose = make('div', 'choose');
    const ways = make('div', 'ways');
    for (const each of settings.way() === 'face' ? ['face', 'rear'] as const : ['rear', 'face'] as const) {
        const card = button('way', '', () => pick(each));
        card.dataset.way = each;
        card.innerHTML = each === 'rear' ? scene('you', steps.scene) : faceScene(steps.scene);
        card.prepend(Object.assign(document.createElement('strong'), {textContent: steps.way[each].name}));
        card.append(Object.assign(document.createElement('span'), {textContent: steps.way[each].suits}));
        ways.append(card);
    }
    const setting = make('details', 'settings');
    const swapSetting = document.createElement('input');
    swapSetting.type = 'checkbox';
    swapSetting.checked = settings.swap();
    swapSetting.disabled = settings.fixed('swap');
    swapSetting.addEventListener('change', () => { settings.save({swap: swapSetting.checked}); });
    const swapLabel = document.createElement('label');
    swapLabel.append(swapSetting, ` ${steps.swapSetting}`);
    const autoOn = Object.assign(document.createElement('input'), {type: 'checkbox', className: 'tw-plus-pairing__auto'});
    const seconds = Object.assign(document.createElement('input'), {type: 'number', className: 'tw-plus-pairing__seconds', required: true,
        min: String(AUTO_START.least), max: String(AUTO_START.most), step: '1'});
    const showAuto = () => {
        const wait = settings.autoStart();
        autoOn.checked = wait !== 'off';
        autoOn.disabled = settings.fixed('autoStart');
        seconds.disabled = autoOn.disabled || !autoOn.checked;
        seconds.value = String(wait === 'off' ? AUTO_START.first : wait);
    };
    showAuto();
    autoOn.setAttribute('aria-label', steps.autoStart.join(' … '));
    seconds.setAttribute('aria-label', steps.autoStart.join(' … '));
    for (const input of [autoOn, seconds]) {
        input.addEventListener('change', () => {
            // 決められない数は、前の値に戻す
            if (!autoOn.checked) settings.save({autoStart: 'off'});
            else if (seconds.checkValidity()) settings.save({autoStart: seconds.valueAsNumber});
            showAuto();
        });
    }
    const autoLabel = document.createElement('div');
    autoLabel.append(autoOn, ` ${steps.autoStart[0]} `, seconds, ` ${steps.autoStart[1]}`);
    const decided = () => Object.assign(document.createElement('p'), {textContent: steps.fixed});
    setting.append(Object.assign(document.createElement('summary'), {textContent: steps.settings}), swapLabel);
    if (settings.fixed('swap')) setting.append(decided());
    setting.append(autoLabel);
    if (settings.fixed('autoStart')) setting.append(decided());
    choose.append(ways, setting);

    const picture = make('div', 'scene');
    const banner = make('p', 'banner');
    banner.setAttribute('role', 'status');
    const status = make('div', 'status');
    status.setAttribute('role', 'status');
    const boxes = make('div', 'boxes');
    boxes.setAttribute('aria-hidden', 'true');
    const row = make('div', 'row');
    const code = make('canvas', 'code');
    code.setAttribute('role', 'img');
    code.setAttribute('aria-label', words.code);
    const view = make('div', 'view');
    const video = make('video', 'video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('aria-label', words.video);
    const turn = button('turn', '', () => { void camera?.next().then(() => {
        chosen = camera?.choice() ?? chosen;
        render();
    }).catch(error => { pairing.blind(error); }); });
    turn.innerHTML = TURN_ICON;
    view.append(video, turn);
    row.append(code, view);
    const count = make('p', 'count');
    const main = button('main', '', () => forward());
    const already = make('details', 'already');
    const address = make('p', 'address');
    already.append(Object.assign(document.createElement('summary'), {textContent: steps.openedAlready}), Object.assign(document.createElement('p'), {textContent: steps.openedAlreadyHelp}), address);
    const bar = make('progress', 'bar');
    bar.max = 1;
    const retry = dialogAction(button('retry', words.retry, () => {
        looking = false;
        pairing.begin();
    }), 'confirm');
    const cancel = dialogAction(button('cancel', words.cancel, () => stop()), 'cancel');
    const light = make('div', 'flash');
    light.setAttribute('aria-hidden', 'true');
    const face = createFaceView(document, steps.face, {code, view, video}, frame.dialog, () => {
        chime.unlock();
        pairing.request();
    }, () => render());
    frame.body.append(corners, choose, face.panel, picture, banner, status, face.seen, boxes, row, count, main, already, face.go, bar);
    frame.actions(cancel, retry);
    frame.dialog.append(style, light);

    /* --- the camera --- */

    /** A phone is pointed at the other screen; a computer or tablet is faced towards it. */
    function camerasFace(): CameraChoice {
        const phone = window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) < 600;
        return {facingMode: way === 'rear' && phone ? 'environment' : 'user'};
    }
    function openEye(): Promise<void> {
        if (camera) return Promise.resolve();
        if (opening) return opening;
        const mine = eye;
        const now: Promise<void> = openCamera(document, video, options.decode, (each, picture) => {
            if (!camera) return;
            if (way === 'face') face.look(each, picture);
            pairing.read(each);
        }, log, chosen ?? camerasFace()).then(opened => {
            // 開くのを待つ間に、要らなくなった
            if (ended || mine !== eye) return opened.close();
            camera = opened;
            chime.unlock();
            render();
        }).finally(() => { if (opening === now) opening = null; });
        return opening = now;
    }
    function closeEye(): void {
        eye++;
        opening = null;
        camera?.close();
        camera = null;
    }

    /* --- the ways and the steps --- */

    /** The code and the picture stand in the screen of the way in use. */
    function setWay(next: PairingWay): void {
        if (way === next) return;
        closeEye();
        // 別のつなぎ方では、別のカメラから始める
        chosen = null;
        way = next;
        shown = [];
        code.removeAttribute('style');
        if (way === 'face') face.take();
        else row.append(code, view);
    }
    let awake: WakeLockSentinel | null = null;
    /** Two devices on a desk are not touched while they are placed. */
    function stayAwake(on: boolean): void {
        if (!on) {
            void awake?.release().catch(() => {});
            awake = null;
        } else if (!awake) {
            void window.navigator.wakeLock?.request('screen').then(lock => {
                if (ended || awake) void lock.release();
                else awake = lock;
            }).catch(() => {});
        }
    }
    function pick(next: PairingWay): void {
        setWay(next);
        settings.save({way: next});
        looking = false;
        // 設定が変わっているかもしれない
        invitation = null;
        // 相手が画面②にいなければ、QR コードを見せても読めない
        inviting = way === 'rear' && side === 'host' && !again;
        if (inviting) render();
        else pairing.begin({first: side === 'host', facing: way === 'face'});
    }
    function stepOf(): Step | null {
        const {phase, first} = pairing.state();
        if (way !== 'rear') return null;
        if (inviting) return 1;
        if (phase === 'connecting' || phase === 'sending' || phase === 'receiving' || phase === 'done') return side === 'host' ? 6 : 7;
        if (phase === 'answer') return 5;
        return !first ? 2 : looking ? 4 : 3;
    }
    /** Where the way back leads; `ways` for the choice. Null where there is none. */
    function before(step: Step | null): Step | 'ways' | null {
        const {phase, problem, lost} = pairing.state();
        if (!way || phase === 'done' || phase === 'connecting' || phase === 'sending' || phase === 'receiving') return null;
        if (phase === 'failed') return again || problem === 'unsaved' ? null : 'ways';
        if (step === 4) return 3;
        if (step === 5) return 2;
        // つなぎ直すときは、前と同じつなぎ方で
        if (again || lost) return null;
        if (step === null) return 'ways';
        // 役割を交代した端末は、交代した画面に戻る
        const swapped = pairing.state().first !== (side === 'host');
        if (step === 3) return swapped ? 2 : 1;
        return step === 2 && swapped ? 1 : 'ways';
    }
    function goBack(): void {
        const to = before(stepOf());
        if (to === 'ways') {
            // 線を片付けてから、選び直す
            if (!pairing.rest()) return;
            closeEye();
            way = null;
            inviting = looking = false;
        } else if (to === 1) {
            if (!pairing.rest()) return;
            closeEye();
            inviting = true;
        } else if (to === 3) {
            // 見せていたコードのまま
            looking = false;
        } else if (to === 2) {
            looking = false;
            return pairing.begin({first: false, facing: false});
        }
        render();
    }
    function forward(): void {
        chime.unlock();
        if (inviting) {
            inviting = false;
            pairing.begin({first: true, facing: false});
            return;
        }
        looking = true;
        render();
        void openEye().catch(error => { pairing.blind(error); });
    }

    function close(): void {
        if (ended) return;
        ended = true;
        off();
        window.clearInterval(turning);
        resized.disconnect();
        kept.dispose();
        face.dispose();
        stayAwake(false);
        closeEye();
        pairing.dispose();
        frame.close();
        frame.dialog.remove();
        done();
    }
    /** ×, Esc and the button. Once the project is being loaded, it stays until that ends. */
    function stop(): void {
        if (pairing.cancel()) close();
    }

    /* --- what is on the screen --- */

    /** Tells of one code, or of the whole message, without the person having to read. */
    function signal(all: boolean): void {
        flash(light, all);
        vibrate(all, window.navigator);
    }
    /** What happened, before what to show. */
    function notice(): void {
        const {phase, received, required, whole, first} = pairing.state();
        if (received > seen) {
            signal(whole);
            chime.play(readingNotes(whole ? required : received, whole));
            if (whole && way === 'rear') {
                render();
                hold();
            }
        }
        seen = received;
        const connected = phase === 'sending' || phase === 'receiving' || phase === 'done';
        if (connected && !rang) {
            signal(true);
            chime.play(connectedNotes(first));
        }
        // つなぎ直したら、また鳴らす
        rang = connected;
    }
    /** Keeps what is on the screen long enough to be read. */
    function hold(): void {
        holding = true;
        window.setTimeout(() => {
            holding = false;
            render();
        }, options.readMs ?? 1000);
    }
    const setText = (element: HTMLElement, text: string) => {
        // 同じ文を入れ直すと、読み上げが繰り返される
        if (element.textContent !== text) element.textContent = text;
    };
    function say(text: string | readonly string[]): void {
        if (typeof text === 'string') return setText(status, text);
        if (status.firstElementChild && status.textContent === text.join('')) return;
        const list = document.createElement('ol');
        for (const each of text) list.append(Object.assign(document.createElement('li'), {textContent: each}));
        status.replaceChildren(list);
    }
    function showCodes(codes: readonly StructuredAppendSymbol[]): void {
        if (codes === shown || (!codes.length && !shown.length)) return;
        shown = codes;
        at = 0;
        drawNow();
    }
    function drawNow(): void {
        if (!shown.length || code.hidden) return;
        if (way === 'face') {
            // 少し粗く描いて縮めるより、細かく描いて縮める方が、縁がはっきりする
            draw(code, shown[at], 1000);
            return face.place();
        }
        const numbered = way === 'rear';
        const ratio = numbered ? window.devicePixelRatio || 1 : 1;
        draw(code, shown[at], numbered ? Math.min(row.clientWidth, row.clientHeight) * ratio : 700);
        code.style.width = numbered ? `${code.width / ratio}px` : '';
        setText(count, numbered && shown.length > 1 ? steps.codeOf(at + 1, shown.length) : '');
    }
    /** The code screen 1 shows. One code without a sequence, which every camera app can read. */
    let invitation: StructuredAppendSymbol[] | null = null;
    function invite(): StructuredAppendSymbol[] {
        if (invitation) return invitation;
        const friend = options.friendAddress?.(settings.swap());
        address.textContent = friend ?? '';
        const codes = friend ? createStructuredAppend(friend, {level: 'M', maxVersion: 40}) : [];
        return invitation = codes.length === 1 ? codes : [];
    }
    function render(): void {
        if (ended || holding) return;
        const state = pairing.state();
        const {phase, problem} = state;
        if (phase === 'done' && saidConnected) return close();
        // 小さな作品は、すぐに届く。つながったことを読めるだけの間は、画面を残す
        if (phase === 'done') {
            saidConnected = true;
            options.notice(state.again ? words.done.again : words.done[side]);
            hold();
        }
        const step = stepOf(), failed = phase === 'failed', choosing = !way && !failed;
        const wait = phase === 'sending' || phase === 'receiving' || phase === 'done';
        const reads = !failed && (step === null ? phase === 'facing' : step === 2 || step === 4);
        // 使わない画面では、カメラを止める。許可をもらうためだけに開いたときは、コードができるまで待つ
        if (camera && (step === null ? !way || failed || wait : !reads && phase !== 'starting')) closeEye();

        frame.dialog.dataset.screen = choosing ? 'ways' : failed ? 'failed' : step ? String(step) : wait ? 'linked' : 'face';
        frame.dialog.dataset.size = way && !failed ? 'full' : 'large';
        const placed = !failed && way === 'face' && !wait, met = placed ? state.face : null;
        const facingNow = met && met.phase !== 'aligning' && !met.lost;
        setText(frame.title, step && !failed ? steps.title[step] : placed ? facingNow ? steps.face.exchanging : met?.lost ? steps.face.alignLost : steps.face.align : again ? words.again : words.title[side]);
        const to = before(step);
        back.hidden = !to;
        const label = to ? to === 'ways' ? steps.back.ways : steps.back.step(to) : '';
        back.title = label;
        back.setAttribute('aria-label', label);
        const other: Step | null = failed || !settings.swap() ? null : step === 1 || step === 3 ? 2 : step === 2 ? 3 : null;
        swap.hidden = !other;
        if (other) labelStep(swap, steps.swap, other);
        // コードをカメラに近づけるため、向かい合わせでは見出しの横に置く
        const home = placed ? frame.dialog.querySelector('header')! : corners;
        if (back.parentElement !== home) home.prepend(back);
        corners.hidden = placed || (back.hidden && swap.hidden);
        choose.hidden = !choosing;

        face.panel.hidden = !placed;
        picture.hidden = failed || (step !== 1 && step !== 4);
        if (!picture.hidden) {
            const which = step === 1 ? 'you' : 'they';
            if (picture.dataset.showing !== which) picture.innerHTML = scene(which, steps.scene);
            picture.dataset.showing = which;
        }
        const word = failed && (problem === 'not-connected' || problem === 'error') ? steps.failed : way && wait ? steps.connected : step && state.whole && reads ? steps.allRead : '';
        banner.hidden = !word;
        banner.toggleAttribute('data-failed', failed);
        setText(banner, word);

        boxes.hidden = step === null ? !facingNow : !reads;
        if (!boxes.hidden) drawProgress(boxes, state.required, state.missing);
        const codes = failed || choosing ? [] : step === 1 ? invite() : placed || step === 3 || step === 5 ? state.codes : [];
        row.toggleAttribute('data-numbered', step !== null);
        code.hidden = !codes.length;
        // 描かれない映像は止まることがあるので、許可を待つ間も隠さない
        view.hidden = placed ? false : !reads || !camera;
        row.hidden = step === null || failed || choosing || (code.hidden && view.hidden && (wait || phase === 'connecting' || step === 1));
        turn.hidden = !camera?.several();
        if (camera) {
            turn.title = steps.turnCamera(camera.facing());
            turn.setAttribute('aria-label', turn.title);
        }
        count.hidden = !(step === 3 || step === 5) || codes.length < 2;
        main.hidden = failed || (step !== 1 && step !== 3);
        if (step === 1) labelStep(main, steps.next, 3);
        if (step === 3) labelStep(main, steps.startCamera, 4);
        main.disabled = step === 3 && phase !== 'show';
        face.update(met);
        if (!placed) face.seen.hidden = face.go.hidden = true;
        stayAwake(placed);
        already.hidden = step !== 1 || !codes.length;

        retry.hidden = !failed || problem === 'unsaved' || problem === 'over';
        cancel.hidden = !choosing && !failed && phase !== 'receiving' && phase !== 'sending' && phase !== 'connecting';
        cancel.textContent = phase === 'receiving' ? words.stop : words.cancel;
        bar.hidden = !wait;
        if (state.share === null && phase !== 'done') bar.removeAttribute('value');
        else bar.value = phase === 'done' ? 1 : state.share!;

        say(failed ? words.problem[problem!] : choosing ? '' : met ? state.lost && met.phase === 'aligning' && !met.sees ? words.lost[side] : face.help(met) : step === null || step > 5 ? told() : instructions(step));
        status.hidden = choosing;
        bar.setAttribute('aria-label', status.textContent!);
        showCodes(codes);
    }
    function labelStep(target: HTMLElement, text: string, step: Step): void {
        const opens = steps.opens(step);
        if (target.textContent === text + opens) return;
        target.replaceChildren(text, make('span', 'opens', opens));
    }
    /** Without numbers, and while the project is on its way. */
    function told(): string {
        const {phase} = pairing.state();
        return phase === 'starting' && !camera ? steps.allowCamera : words.phase[phase as keyof typeof words.phase] ?? '';
    }
    function instructions(step: Step): string | readonly string[] {
        const {phase, received, required, bothFirst, lost, first} = pairing.state();
        const known = lost ? [words.lost[side]] : [];
        if (step === 1) return invite().length ? steps.openPage : [steps.openedAlreadyHelp, steps.openByHand];
        if (step === 5) return [steps.askToStartCamera, steps.show];
        if (step === 3) {
            if (phase !== 'show') return camera ? steps.makingCodes : steps.allowCamera;
            return [...known, ...first && side === 'guest' && !again ? [steps.askToSwap] : [], steps.show, steps.thenStartCamera];
        }
        if (phase === 'starting') return steps.allowCamera;
        if (!camera) return steps.startingCamera;
        if (bothFirst) return steps.bothFirst[settings.swap() ? 'swap' : 'back'];
        if (received) return steps.readSoFar(received, required);
        const what = steps.scan[step === 4 ? 4 : 2];
        return lost && step === 2 ? [...known, what] : what;
    }

    const turning = window.setInterval(() => {
        if (shown.length < 2 || code.hidden) return;
        at = (at + 1) % shown.length;
        drawNow();
    }, options.turnMs ?? 700);
    const resized = new window.ResizeObserver(() => { if (way === 'rear') drawNow(); });
    resized.observe(row);
    const off = pairing.onChange(() => {
        // 読んだコードから、相手のつなぎ方が分かった
        const {facing, phase} = pairing.state();
        if (way && phase !== 'idle' && phase !== 'failed' && facing !== (way === 'face')) setWay(facing ? 'face' : 'rear');
        // 切れたら、同じ順番で初めから見せ合う
        if (pairing.state().phase === 'starting') looking = false;
        notice();
        render();
    });
    render();
    frame.showModal();
    const kept = keepInView(frame.dialog);
    frame.dialog.addEventListener('pointerup', () => { chime.unlock(); }, {capture: true});
    // 選ばずに始めるのは、相手の QR コードから開いたときと、つなぎ直すとき
    const straight = options.way ?? (again ? settings.way() : null);
    if (straight && pairing.state().phase !== 'failed') pick(straight);
    return {pairing, closed, close};
}
