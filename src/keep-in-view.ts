// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面を、見えている範囲に置く（docs/design.ja.md）。
//
// Plus Editor のページは 1024px より狭くならない。スマートフォンではその一部だけが見え、固定して置いた画面も、見えない所に
// 出ることがある。見えている範囲（visualViewport）いっぱいに広げ、ページごと縮んでいるときは、文字の大きさを元に戻す。

/** How far apart two sizes may be and still be the same: the width of a scroll bar, and what is lost by rounding. */
const SAME = 40;

/** Keeps `dialog` on the part of the page that is seen, until disposed. Where all of the page is seen, it changes nothing. */
export function keepInView(dialog: HTMLElement): {dispose(): void} {
    const window = dialog.ownerDocument.defaultView!, seen = window.visualViewport;
    if (!seen) return {dispose() {}};
    const place = () => {
        const {scale, width, height, offsetLeft, offsetTop} = seen;
        // 自分で拡大して見ている間は、追いかけない
        if (scale > 1.01) return;
        const {style} = dialog;
        if (window.innerWidth - width < SAME && offsetLeft < 1 && offsetTop < 1 && scale > 0.99) {
            for (const name of PLACED) style.removeProperty(name);
            return;
        }
        const px = (length: number) => `${length * scale}px`;
        const values: Record<(typeof PLACED)[number], string> = {
            zoom: String(1 / scale), margin: '0', inset: `${px(offsetTop)} auto auto ${px(offsetLeft)}`,
            'inline-size': px(width), 'block-size': px(height), 'max-inline-size': 'none', 'max-block-size': 'none'
        };
        for (const name of PLACED) style.setProperty(name, values[name]);
    };
    place();
    seen.addEventListener('resize', place);
    seen.addEventListener('scroll', place);
    return {dispose() {
        seen.removeEventListener('resize', place);
        seen.removeEventListener('scroll', place);
    }};
}
const PLACED = ['zoom', 'margin', 'inset', 'inline-size', 'block-size', 'max-inline-size', 'max-block-size'] as const;
