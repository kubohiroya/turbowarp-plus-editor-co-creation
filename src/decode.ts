// SPDX-License-Identifier: MPL-2.0
//
// QR コードの読み取り器（zxing-wasm）。最初に使うときに読み込む。

import type {DecodeCodes} from './camera.ts';

/** `wasmUrl`: where the page serves this package's `zxing_reader.wasm` from. */
export function createDecoder(wasmUrl: string | URL): DecodeCodes {
    let reader: Promise<typeof import('zxing-wasm/reader')> | null = null;
    const load = () => reader ??= import('zxing-wasm/reader').then(module => {
        module.prepareZXingModule({overrides: {locateFile: () => String(wasmUrl)}});
        return module;
    }).catch(error => {
        // 次のコマで、もう一度読み込む
        reader = null;
        throw error;
    });
    return async image => (await (await load()).readBarcodes(image, {formats: ['QRCode'], maxNumberOfSymbols: 16})).filter(({isValid}) => isValid);
}
