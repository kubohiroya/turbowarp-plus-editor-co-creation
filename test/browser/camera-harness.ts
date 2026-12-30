// SPDX-License-Identifier: MPL-2.0
//
// 偽のカメラ：相手の画面のコードを、少し傾け、縮め、ざらつかせて映す（docs/design.ja.md）。

import type {TestContext} from 'node:test';
import type {BrowserContextOptions, Page} from 'playwright';
import {toFront} from './co-harness.ts';
import {hubPage, inPage, type TestEnvironment} from './harness.ts';

function fakeCamera(allowed: boolean): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const context = canvas.getContext('2d')!;
    const camera = {
        on: 0, asked: 0,
        async see(url: string | null) {
            // 絵の用意を待ってから、一度に描く：途中の、何も映らないコマを撮らせない
            const image = new Image();
            if (url) {
                image.src = url;
                await image.decode();
            }
            context.fillStyle = '#665';
            context.fillRect(0, 0, 1280, 720);
            if (url) {
                context.save();
                context.translate(660, 350);
                context.rotate(0.06);
                context.filter = 'blur(0.8px) contrast(0.75)';
                context.drawImage(image, -270, -270, 540, 540);
                context.restore();
                context.fillStyle = 'rgba(120,110,90,0.35)';
                for (let i = 0; i < 1500; i++) context.fillRect(Math.random() * 1280, Math.random() * 720, 2, 2);
            }
        }
    };
    Object.assign(globalThis, {camera});
    navigator.mediaDevices.getUserMedia = async () => {
        camera.asked++;
        if (!allowed) throw new DOMException('no', 'NotAllowedError');
        const stream = canvas.captureStream(20);
        camera.on++;
        // 描いた時だけコマが出る。本物のように、変わらなくても流し続ける
        const flow = setInterval(() => {
            context.fillStyle = '#665';
            context.fillRect(0, 0, 1, 1);
        }, 50);
        const [track] = stream.getTracks();
        const stop = track.stop.bind(track);
        track.stop = () => {
            camera.on--;
            clearInterval(flow);
            stop();
        };
        return stream;
    };
}
/** One person's tab, with the package attached (`attach`) or its panel (`home`). */
export async function personOf(environment: TestEnvironment, t: TestContext, id: string, {allowed = true, home = false, address = 'https://editor.example/?twPlusCoCreationAutoStart=1', device}: {allowed?: boolean; home?: boolean; address?: string; device?: BrowserContextOptions} = {}): Promise<Page> {
    const context = await environment.newContext(t, device);
    await context.addInitScript(fakeCamera, allowed);
    const page = await hubPage(environment, context, id);
    await toFront(page);
    await inPage(page, (api, arg) => { if (arg.home) api.home(arg.address || undefined); else api.attach(arg.address || undefined); }, {home, address});
    return page;
}
/** What each camera is turned to. */
const views = new WeakMap<Page, object>();
/** Each camera sees the other's screen, until the test ends or it faces another person. The result covers and uncovers both. */
export function facing(t: TestContext, a: Page, b: Page): (covered: boolean) => void {
    let on = true, dark = false;
    t.after(() => { on = false; });
    const watch = async (from: Page, to: Page) => {
        const view = {};
        views.set(to, view);
        while (on && views.get(to) === view) {
            const url = dark ? null : await from.evaluate(() => {
                const canvas = document.querySelector<HTMLCanvasElement>('.tw-plus-pairing__code');
                return canvas?.offsetParent ? canvas.toDataURL() : null;
            });
            await to.evaluate(seen => (globalThis as any).camera.see(seen), url);
            await new Promise(resolve => setTimeout(resolve, 60));
        }
    };
    for (const [from, to] of [[a, b], [b, a]]) void watch(from, to).catch(() => {});
    return covered => { dark = covered; };
}
