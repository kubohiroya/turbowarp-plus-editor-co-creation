// SPDX-License-Identifier: MPL-2.0
//
// 読み取りを知らせる振動・光・枠。turbowarp-webrtc-qrcode-pairing の connection-check から写した（MPL-2.0）。

/** Vibration for one code, and for a whole message, in milliseconds. */
const ONE = 60;
const ALL = [120, 60, 120, 60, 120, 60, 240];
const FLASH_ONE_MS = 150;
const FLASH_ALL_MS = 300;

/** On devices that can; Safari cannot. */
export function vibrate(all: boolean, device: {vibrate?: (pattern: number | number[]) => boolean}): void {
    device.vibrate?.(all ? ALL : ONE);
}

/** Lights the edge of the screen, which works on every device. Codes arrive slowly enough not to flicker. */
export function flash(frame: HTMLElement, all: boolean): void {
    frame.animate([{opacity: 1}, {opacity: 1, offset: 0.4}, {opacity: 0}], {duration: all ? FLASH_ALL_MS : FLASH_ONE_MS});
}

/** One box per code, numbered as the other device numbers them, because they arrive in any order. */
export function drawProgress(boxes: HTMLElement, required: number, missing: readonly number[]): void {
    boxes.replaceChildren(
        ...Array.from({length: required}, (_, index) => {
            const box = boxes.ownerDocument.createElement('span');
            box.className = missing.includes(index) ? '' : 'read';
            box.textContent = String(index + 1);
            return box;
        })
    );
}
