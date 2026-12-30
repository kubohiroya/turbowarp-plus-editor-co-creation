// SPDX-License-Identifier: MPL-2.0
//
// つなぐ画面の見た目（docs/design.ja.md）。番号の付いた画面は、QR コードか映像に、残りの場所をすべて使う。

const P = '.tw-plus-pairing', E = '.tw-plus-pairing__';
export const PAIRING_STYLE = `
${P} [hidden] { display: none !important; }
${P} .tw-plus-dialog__body { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem 1rem; line-height: 1.5; }
${P} .tw-plus-dialog__body > * { flex: none; margin: 0; }
${P} .tw-plus-dialog__title { padding-inline: 0; }
${E}corners { display: flex; justify-content: space-between; gap: 0.5rem; }
${E}corners button { min-height: 2.25rem; padding: 0.125rem 0.75rem; }
${E}back { min-width: 3rem; font-size: 1.25rem; }
${E}swap { margin-inline-start: auto; }
${P} button { font: inherit; cursor: pointer; }
${E}corners button, ${E}way { border: 1px solid light-dark(#595959, #aaa); border-radius: 0.375rem; background: light-dark(#fff, #2b2b2b); color: inherit; }
${P} button:focus-visible, ${P} summary:focus-visible { outline: 2px solid #227eb0; outline-offset: 2px; }
${E}ways { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(17rem, 100%), 1fr)); gap: 0.75rem; }
${E}way { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.75rem; border-width: 2px; }
${E}way strong { font-size: 1.125rem; }
${E}way svg, ${E}scene svg { display: block; width: 100%; max-height: 8rem; }
${E}scene svg { max-height: 7rem; }
${E}status { font-weight: 600; white-space: pre-line; }
${E}status ol { margin: 0; padding-inline-start: 1.5em; }
${E}banner { padding: 0.375rem 1rem; border-radius: 0.5rem; background: #15803d; color: #fff; font-size: 1.75rem; font-weight: 700; line-height: 1.3; text-align: center; }
${E}banner[data-failed] { background: #b91c1c; }
${P}[data-size="full"] ${E}status { align-self: center; }
${E}boxes { display: flex; gap: 0.5rem; min-height: 2rem; }
${E}boxes span { flex: 1; display: flex; align-items: center; justify-content: center; box-sizing: border-box; border: 2px solid #15803d; border-radius: 0.25rem; font-weight: 700; }
${E}boxes span.read { background: #15803d; color: #fff; }
${E}row { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: center; align-items: center; }
${E}code { width: min(22rem, 80vw); background: #fff; image-rendering: pixelated; }
${E}view { position: relative; }
${E}video { display: block; width: min(16rem, 80vw); border-radius: 0.5rem; background: #000; }
${P} [data-numbered]${E}row { flex: 1 1 0; min-height: 12rem; }
${P} [data-numbered] ${E}code { width: auto; max-width: 100%; max-height: 100%; aspect-ratio: 1; object-fit: contain; }
${P} [data-numbered] ${E}view { position: absolute; inset: 0; }
${P} [data-numbered]${E}row { position: relative; overflow: hidden; }
${P} [data-numbered] ${E}video { width: 100%; height: 100%; border-radius: 0; object-fit: contain; }
${E}panel { position: relative; flex: 1 1 0 !important; min-height: 13rem; margin: -0.25rem -0.5rem 0 !important; container-type: size; overflow: hidden; background: #fff; color: #111;
    cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
${E}panel[data-held] { cursor: grabbing; }
${E}panel ${E}code { position: absolute; image-rendering: auto; pointer-events: none; }
${E}size { position: absolute; bottom: 0.25rem; left: 0.25rem; display: flex; align-items: center; gap: 0.125rem; cursor: auto; }
${E}size button { width: 2.5rem; min-height: 2.25rem; padding: 0; border: 1px solid #64748b; border-radius: 0.375rem; background: #f1f5f9; color: #111; font-weight: 700; }
${E}size button:disabled { opacity: 0.35; cursor: default; }
${E}percent { min-width: 3rem; font-size: 0.9rem; text-align: center; }
${E}panel ${E}view { position: absolute; right: 0.25rem; bottom: 0.25rem; aspect-ratio: var(--ratio, 1.333); width: min(45cqw, 34cqh * var(--ratio, 1.333)); background: #000; cursor: auto; }
@container (min-aspect-ratio: 1.4) { ${E}panel ${E}view { width: min(24cqw, 60cqh * var(--ratio, 1.333)); } }
${E}panel ${E}video, ${E}outline { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 0; object-fit: contain; }
${E}row ${E}outline { display: none; }
${E}outline polygon { fill: none; stroke: #22c55e; stroke-linejoin: round; stroke-width: 24; }
${E}outline rect { fill: none; stroke: #fff; stroke-dasharray: 48 32; stroke-width: 12; }
/* 映像を隠しても、カメラは動かし続ける。描かれない映像は、止まることがある */
${E}panel[data-exchanging] ${E}view { width: 1px; height: 1px; opacity: 0; overflow: hidden; pointer-events: none; }
${E}seen { display: flex; flex-wrap: wrap; gap: 0.5rem; padding: 0; list-style: none; }
${E}seen li { flex: 1 1 9rem; padding: 0.25rem 0.5rem; border: 2px solid #94a3b8; border-radius: 0.5rem; font-weight: 600; }
${E}seen li::before { content: '○ '; }
${E}seen li[data-done] { background: #15803d; border-color: #15803d; color: #fff; }
${E}seen li[data-done]::before { content: '✓ '; }
${P} header > ${E}back { position: absolute; inset-inline-start: 0.5rem; min-height: 2.25rem; padding: 0; border: 1px solid currentColor; border-radius: 0.375rem; background: transparent; color: inherit; }
${E}key { white-space: pre; }
@media (hover: none) { ${E}key { display: none; } }
${E}seconds { width: 4rem; }
${E}turn { position: absolute; top: 0.25rem; right: 0.25rem; display: grid; place-items: center; width: 2.75rem; height: 2.75rem; padding: 0; border: 1px solid #fff; border-radius: 50%;
    background: rgb(0 0 0 / 0.6); color: #fff; }
${E}turn svg { width: 2.1rem; height: 2.1rem; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
${E}count { font-size: 1.125rem; font-weight: 700; text-align: center; }
${P} :is(${E}main, ${E}go) { width: 100%; min-height: 3rem; padding: 0.5rem 1.25rem; border: 0; border-radius: 0.5rem; background: #1d4ed8; color: #fff; font-weight: 700; }
${P} :is(${E}main, ${E}go):disabled { background: #94a3b8; cursor: default; }
${E}opens { display: inline-block; white-space: pre; }
${E}bar { width: 100%; }
${E}address { overflow-wrap: anywhere; user-select: all; }
${E}flash { position: fixed; inset: 0; z-index: 1; border: 1.25rem solid #22c55e; opacity: 0; pointer-events: none; }
${P} .tw-plus-dialog-actions:not(:has(button:not([hidden]))) { display: none; }
/* 低い画面では、図より QR コードと映像に場所を使う */
@media (max-height: 43rem) { ${P} ${E}scene { display: none; } }
@media (max-width: 40rem) {
    ${P}[data-size="full"] { inline-size: 100vw; max-inline-size: none; block-size: 100dvh; max-block-size: none; margin: 0; border: 0; border-radius: 0; }
    ${E}seen li { padding: 0.25rem; font-size: 0.8125rem; white-space: nowrap; }
    ${P}[data-screen="face"] ${E}status { font-size: 0.875rem; line-height: 1.4; }
    ${P}[data-screen="face"] .tw-plus-dialog__body { padding-block: 0.5rem; gap: 0.375rem; }
    ${P} ${E}go { min-height: 2.75rem; }
    ${E}panel ${E}turn { width: 2rem; height: 2rem; }
    ${E}panel ${E}turn svg { width: 1.5rem; height: 1.5rem; }
    ${P} .tw-plus-dialog__title { font-size: 0.9375rem; line-height: 1.25; letter-spacing: 0; white-space: normal; }
}`;
