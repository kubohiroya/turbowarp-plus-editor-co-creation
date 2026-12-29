// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面（docs/design.ja.md）：見せるコードとカメラの映像を並べる。手順は pairing.ts。

import type {StructuredAppendSymbol} from '@kubohiroya/qrcode-structured-append';
import {createPairing, type Pairing, type PairingOptions} from './pairing.ts';
import {CameraError, openCamera, type CameraProblem, type CameraReader, type DecodeCodes} from './camera.ts';
import {pairingWords} from './messages-pairing.ts';

type Windows = typeof import('@kubohiroya/turbowarp-plus-editor-windows');
export interface PairingDialogOptions extends PairingOptions {
    document: Document;
    locale: string;
    decode: DecodeCodes;
    notice(text: string): void;
    /** How long each code of several is shown. */
    turnMs?: number;
    windows?: Pick<Windows, 'createPlusDialog' | 'dialogAction'>;
}
export interface PairingDialog {
    readonly pairing: Pairing;
    readonly closed: Promise<void>;
    close(): void;
}

const QUIET = 4;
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
    const {document} = options;
    const log = options.log ?? (() => {});
    const words = pairingWords(options.locale);
    const {createPlusDialog, dialogAction} = options.windows ?? await import('@kubohiroya/turbowarp-plus-editor-windows');
    const window = document.defaultView!;
    const pairing = createPairing(options);
    let camera: CameraReader | null = null;
    let cameraProblem: CameraProblem | 'opening' | null = 'opening';
    let shown: StructuredAppendSymbol[] = [];
    let at = 0;
    let done!: () => void;
    let ended = false;
    const closed = new Promise<void>(resolve => { done = resolve; });

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
        const element = document.createElement(tag);
        element.className = `tw-plus-pairing__${className}`;
        return element;
    };
    const button = (className: string, label: string, press: () => void) => {
        const element = make('button', className);
        element.type = 'button';
        element.textContent = label;
        element.addEventListener('click', press);
        return element;
    };
    const frame = createPlusDialog(document, {
        title: pairing.state().again ? words.again : words.title[pairing.side], closeLabel: words.close, size: 'large', onRequestClose: () => stop()
    });
    frame.dialog.classList.add('tw-plus-pairing');
    const face = make('p', 'face');
    face.textContent = words.face;
    const row = make('div', 'row');
    Object.assign(row.style, {display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', alignItems: 'center'});
    const code = make('canvas', 'code');
    code.setAttribute('role', 'img');
    code.setAttribute('aria-label', words.code);
    Object.assign(code.style, {width: 'min(22rem, 80vw)', imageRendering: 'pixelated', background: '#fff'});
    const video = make('video', 'video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('aria-label', words.video);
    Object.assign(video.style, {width: 'min(16rem, 80vw)', background: '#000', borderRadius: '0.5rem'});
    row.append(code, video);
    const status = make('p', 'status');
    status.setAttribute('role', 'status');
    const bar = make('progress', 'bar');
    bar.max = 1;
    bar.style.width = '100%';
    const retry = dialogAction(button('retry', words.retry, () => pairing.retry()), 'confirm');
    const change = button('switch', words.switchCamera, () => { void camera?.next().catch(error => failedCamera(error)); });
    const cancel = dialogAction(button('cancel', words.cancel, () => stop()), 'cancel');
    frame.body.append(face, row, status, bar);
    frame.actions(change, cancel, retry);

    const failedCamera = (error: unknown) => {
        log('pairing: the camera is not available', error);
        cameraProblem = error instanceof CameraError ? error.problem : 'none';
        render();
    };
    function close(): void {
        if (ended) return;
        ended = true;
        off();
        window.clearInterval(turning);
        camera?.close();
        pairing.dispose();
        frame.close();
        frame.dialog.remove();
        done();
    }
    /** ×, Esc and the button. Once the project is being loaded, it stays until that ends. */
    function stop(): void {
        if (pairing.cancel()) close();
    }
    function render(): void {
        if (ended) return;
        const state = pairing.state();
        const {phase} = state;
        if (phase === 'done') {
            options.notice(state.again ? words.done.again : words.done[pairing.side]);
            return close();
        }
        if (state.codes !== shown) {
            shown = state.codes;
            at = 0;
            if (shown.length) draw(code, shown[0], 700);
        }
        const looking = phase === 'show' || phase === 'read' || phase === 'answer';
        code.style.display = shown.length ? '' : 'none';
        video.style.display = looking && !cameraProblem ? '' : 'none';
        face.hidden = !looking;
        change.hidden = !looking || !!cameraProblem || !camera?.several();
        retry.hidden = phase !== 'failed' || state.problem === 'unsaved' || state.problem === 'over';
        cancel.textContent = phase === 'receiving' ? words.stop : words.cancel;
        bar.hidden = phase !== 'receiving' && phase !== 'sending';
        if (state.share === null) bar.removeAttribute('value');
        else bar.value = state.share;
        const text = phase === 'failed' ? words.problem[state.problem!] :
            looking && cameraProblem ? words.camera[cameraProblem] :
            looking && state.received ? words.reading(state.received, state.required) :
            looking && state.lost && phase !== 'answer' ? words.lost[pairing.side] : words.phase[phase];
        // 同じ文を入れ直すと、読み上げが繰り返される
        if (status.textContent !== text) status.textContent = text;
        bar.setAttribute('aria-label', text);
    }
    const turning = window.setInterval(() => {
        if (shown.length < 2) return;
        at = (at + 1) % shown.length;
        draw(code, shown[at], 700);
    }, options.turnMs ?? 500);
    /** Not before the steps need it: whoever cannot join is not asked for the camera. */
    let asked = false;
    function start(): void {
        const {phase} = pairing.state();
        if (asked || ended || (phase !== 'show' && phase !== 'read')) return;
        asked = true;
        open();
    }
    const open = () => void openCamera(document, video, options.decode, each => pairing.read(each), log).then(opened => {
        if (ended) return opened.close();
        camera = opened;
        cameraProblem = null;
        render();
    }, failedCamera);
    const off = pairing.onChange(() => {
        render();
        start();
    });
    render();
    frame.showModal();
    start();
    return {pairing, closed, close};
}
