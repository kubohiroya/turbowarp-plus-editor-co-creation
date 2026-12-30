// SPDX-License-Identifier: MPL-2.0
//
// 前面カメラ向かい合わせモードの画面（docs/design.ja.md）。turbowarp-webrtc-qrcode-pairing の connection-check を元にした（MPL-2.0）。
//
// - 見せるコードは、カメラのすぐ下に置く。指で動かせ、大きさを変えられる。映像は右下、大きさのボタンは左下。
// - つないでいる間は映像を隠すが、カメラは動かし続ける。

import {follow, keepInside, largestSide, type Panel, type Point, type Square} from './code-place.ts';
import type {FaceState} from './face-handshake.ts';
import type {FaceWords} from './messages-steps.ts';
import type {CodeRead} from './pair-codes.ts';

/** Narrower than this share of the picture, a code is hard to read. */
const SMALL = 0.12;
/** The code can be made smaller, for a camera that sees less than the other one, in percent. */
const SIZE = {least: 30, most: 100, step: 10};

export interface FaceView {
    /** Holds the code and the picture of the camera while `take` has them. */
    readonly panel: HTMLElement;
    readonly seen: HTMLElement;
    readonly go: HTMLButtonElement;
    take(): void;
    /** What the camera saw, to draw where the other code is. */
    look(code: CodeRead, picture: {width: number; height: number}): void;
    update(state: FaceState | null): void;
    /** What to do now. */
    help(state: FaceState): string;
    place(): void;
    dispose(): void;
}

export function createFaceView(document: Document, words: FaceWords, parts: {code: HTMLCanvasElement; view: HTMLElement; video: HTMLVideoElement},
    dialog: HTMLElement, onGo: () => void, onChange: () => void): FaceView {
    const window = document.defaultView!;
    const {code, view, video} = parts;
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text = '') => {
        const element = document.createElement(tag);
        element.className = `tw-plus-pairing__${name}`;
        element.textContent = text;
        return element;
    };
    const button = (name: string, text: string, label: string, press: () => void) => {
        const element = make('button', name, text);
        element.type = 'button';
        if (label) element.setAttribute('aria-label', element.title = label);
        element.addEventListener('click', press);
        return element;
    };
    const panel = make('div', 'panel');
    const sizes = make('div', 'size');
    sizes.setAttribute('role', 'group');
    sizes.setAttribute('aria-label', words.codeSize);
    const smaller = button('smaller', '−', words.smaller, () => step(false));
    const larger = button('larger', '＋', words.larger, () => step(true));
    const percent = make('output', 'percent', '100%');
    larger.disabled = true;
    sizes.append(smaller, percent, larger);
    panel.append(sizes);
    const outline = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    outline.classList.add('tw-plus-pairing__outline');
    outline.setAttribute('aria-hidden', 'true');
    const seen = make('ul', 'seen');
    const iSee = make('li', 'i-see', words.iSee), theySee = make('li', 'they-see', words.theySee);
    seen.append(iSee, theySee);
    const go = button('go', words.connectNow, '', onGo);
    go.append(make('span', 'key', words.pressSpace));

    let size = SIZE.most;
    /** Where the code stands in the room it has left: 0 is the left or upper edge, 1 the other one. */
    let at: Point = {x: 0.5, y: 0};
    let square: Square = {x: 0, y: 0, side: 0};
    let held: {square: Square; from: Point[]} | null = null;
    let small = false;
    const fingers = new Map<number, Point>();

    function measure(): Panel {
        const {clientWidth: width, clientHeight: height} = panel;
        const hasPicture = !view.hidden && !panel.hasAttribute('data-exchanging');
        return {
            width, height,
            buttons: {x: sizes.offsetLeft + sizes.offsetWidth + 4, y: sizes.offsetTop - 4},
            picture: hasPicture ? {x: view.offsetLeft - 4, y: view.offsetTop - 4} : {x: width, y: height}
        };
    }
    function place(): void {
        if (code.parentElement !== panel) return;
        const room = measure();
        if (!room.width || !room.height) return;
        const side = largestSide(room) * size / 100;
        square = keepInside({x: at.x * (room.width - side), y: at.y * (room.height - side), side}, room);
        Object.assign(code.style, {left: `${square.x}px`, top: `${square.y}px`, width: `${side}px`, height: `${side}px`});
    }
    function setSize(next: number): void {
        size = Math.min(SIZE.most, Math.max(SIZE.least, next));
        percent.textContent = `${Math.round(size)}%`;
        smaller.disabled = size === SIZE.least;
        larger.disabled = size === SIZE.most;
        place();
    }
    /** The next step up or down, also from a size between two steps. */
    function step(up: boolean): void {
        const steps = Math.round(size) / SIZE.step;
        setSize((up ? Math.floor(steps) + 1 : Math.ceil(steps) - 1) * SIZE.step);
    }
    /** Takes over a square the person asked for. An axis without any room keeps its place for later. */
    function moveTo(wanted: Square): void {
        const room = measure(), most = largestSide(room);
        if (!most) return;
        const {x, y, side} = keepInside(wanted, room);
        const share = (from: number, free: number, before: number) => free > 1 ? from / free : before;
        at = {x: share(x, room.width - side, at.x), y: share(y, room.height - side, at.y)};
        setSize(side / most * 100);
    }
    const sides = () => {
        const most = largestSide(measure());
        return {least: most * SIZE.least / 100, most};
    };
    const pointIn = ({clientX, clientY}: MouseEvent): Point => {
        const {left, top, width} = panel.getBoundingClientRect();
        // 画面ごと拡大して置くことがある（keep-in-view.ts）
        const by = panel.clientWidth / width || 1;
        return {x: (clientX - left) * by, y: (clientY - top) * by};
    };
    /** From here on, moves count from the present state. */
    function hold(): void {
        held = fingers.size ? {square, from: [...fingers.values()]} : null;
        panel.toggleAttribute('data-held', !!held);
    }
    panel.addEventListener('pointerdown', event => {
        if (event.button !== 0 || fingers.size >= 2 || [sizes, view].some(part => part.contains(event.target as Node))) return;
        panel.setPointerCapture(event.pointerId);
        fingers.set(event.pointerId, pointIn(event));
        hold();
    });
    panel.addEventListener('pointermove', event => {
        if (!held || !fingers.has(event.pointerId)) return;
        fingers.set(event.pointerId, pointIn(event));
        moveTo(follow(held.square, held.from, [...fingers.values()], sides()));
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        panel.addEventListener(type, event => { if (fingers.delete(event.pointerId)) hold(); });
    }
    panel.addEventListener('wheel', event => {
        // トラックパッドのピンチは、Ctrl 付きのホイールとして届く
        if (!event.ctrlKey) return;
        event.preventDefault();
        const {x, y} = pointIn(event), {least, most} = sides();
        const side = Math.min(most, Math.max(least, square.side * Math.exp(-event.deltaY / 100)));
        const zoom = side / square.side;
        moveTo({x: x - (x - square.x) * zoom, y: y - (y - square.y) * zoom, side});
    }, {passive: false});

    /** Where the other code should be, and where it is now. */
    function drawOutline(found?: {corners: Point[]; width: number; height: number}): void {
        const {width, height} = found ?? {width: video.videoWidth || 1280, height: video.videoHeight || 720};
        const side = Math.min(width, height) * 0.9;
        outline.setAttribute('viewBox', `0 0 ${width} ${height}`);
        outline.style.transform = video.style.transform;
        outline.innerHTML = `<rect x="${(width - side) / 2}" y="${(height - side) / 2}" width="${side}" height="${side}" rx="24"/>` +
            (found ? `<polygon points="${found.corners.map(({x, y}) => `${x},${y}`).join(' ')}"/>` : '');
    }
    const turned = () => {
        view.style.setProperty('--ratio', String(video.videoWidth / video.videoHeight || 4 / 3));
        drawOutline();
    };
    video.addEventListener('resize', turned);
    const resized = new window.ResizeObserver(place);
    for (const part of [panel, sizes, view]) resized.observe(part);

    /** The last move of the focus was made with the keyboard. A browser's own :focus-visible turns true with any key. */
    let tabbed = false;
    const touched = () => { tabbed = false; };
    const key = (event: KeyboardEvent) => {
        if (event.code === 'Tab') tabbed = true;
        if (event.code !== 'Space' || !panel.checkVisibility()) return;
        // キーボードで選んだボタンは、そのボタンの働きのまま
        const focused = document.activeElement;
        if (tabbed && focused instanceof window.HTMLButtonElement && focused !== go) return;
        // まだ始められないときも、開いたときに選ばれている「←」を押したことにしない
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'keydown' && !event.repeat && !go.disabled && !go.hidden) onGo();
    };
    window.addEventListener('pointerdown', touched, true);
    dialog.addEventListener('keydown', key, true);
    dialog.addEventListener('keyup', key, true);

    return {
        panel, seen, go, place,
        take() {
            view.append(outline);
            panel.append(code, view);
            small = false;
            turned();
            place();
        },
        look({position}, picture) {
            if (!position || view.parentElement !== panel) return;
            const {topLeft, topRight, bottomRight, bottomLeft} = position;
            drawOutline({corners: [topLeft, topRight, bottomRight, bottomLeft], ...{width: picture.width, height: picture.height}});
            const now = Math.abs(topRight.x - topLeft.x) < picture.width * SMALL;
            if (now === small) return;
            small = now;
            onChange();
        },
        update(state) {
            const exchanging = !!state && state.phase !== 'aligning' && !state.lost;
            if (!state?.sees) drawOutline();
            panel.toggleAttribute('data-exchanging', exchanging);
            seen.hidden = !state || exchanging;
            iSee.toggleAttribute('data-done', !!state?.sees);
            theySee.toggleAttribute('data-done', !!state?.isSeen);
            go.hidden = exchanging;
            go.disabled = !state?.isSeen || state.ready;
            place();
        },
        help({phase, lost, sees, isSeen, ready, seconds}) {
            if (phase !== 'aligning' && !lost) return words.keepStill;
            if (sees && isSeen) return ready ? words.aboutToStart : seconds === null ? words.canStart : words.startsIn(seconds);
            if (lost && !sees) return words.lostHelp;
            return sees ? small ? words.tooSmall : words.turnToOther : words.alignHelp;
        },
        dispose() {
            resized.disconnect();
            window.removeEventListener('pointerdown', touched, true);
        }
    };
}
