// SPDX-License-Identifier: MPL-2.0
//
// カメラで QR コードを読む（docs/design.ja.md）。読み取り器（zxing-wasm など）は、呼ぶ側が渡す。

import type {CodeRead} from './pair-codes.ts';

export type DecodeCodes = (image: ImageData) => Promise<readonly CodeRead[]>;
/** A phone tells which way a camera faces; computers have only a list. */
export type CameraChoice = {facingMode: 'user' | 'environment'} | {deviceId: {exact: string}};
export interface CameraReader {
    /** Uses the other camera of a phone, or the next one of a computer. */
    next(): Promise<void>;
    several(): boolean;
    /** The one in use, to ask for again. */
    choice(): CameraChoice;
    /** Which way it faces, when the device tells. */
    facing(): string | undefined;
    close(): void;
}
/** `denied`: the person or the browser refused it. `none`: no camera, or it is in use. */
export type CameraProblem = 'denied' | 'none';
export class CameraError extends Error {
    readonly problem: CameraProblem;
    constructor(problem: CameraProblem, cause?: unknown) {
        super(`camera: ${problem}`, {cause});
        this.problem = problem;
    }
}

const REST_MS = 80;
const MAX_EDGE = 1280;

export async function openCamera(document: Document, video: HTMLVideoElement, decode: DecodeCodes, onRead: (code: CodeRead, picture: {width: number; height: number}) => void,
    log: (message: string, detail?: unknown) => void, first: CameraChoice = {facingMode: 'user'}): Promise<CameraReader> {
    const window = document.defaultView!;
    const media = window.navigator.mediaDevices as MediaDevices | undefined;
    if (!media?.getUserMedia) throw new CameraError('none');
    const canvas = document.createElement('canvas');
    let stream: MediaStream | null = null;
    let cameras: string[] = [];
    let closed = false;
    let chosen = first;
    const facing = () => stream?.getVideoTracks()[0]?.getSettings().facingMode;

    const stop = () => {
        for (const track of stream?.getTracks() ?? []) track.stop();
        stream = null;
    };
    const use = async (choice: CameraChoice) => {
        stop();
        let next: MediaStream;
        try {
            next = await media.getUserMedia({audio: false, video: {
                ...choice, width: {ideal: 1280}, height: {ideal: 720}
            }});
        } catch (error) {
            throw new CameraError((error as {name?: string}).name === 'NotAllowedError' ? 'denied' : 'none', error);
        }
        // 許しを待つ間に閉じられた：カメラを点けたままにしない
        if (closed) {
            for (const track of next.getTracks()) track.stop();
            return;
        }
        stream = next;
        chosen = choice;
        video.srcObject = next;
        // 自分が映るカメラは、鏡のように見せる。読み取りは元の向きのまま
        video.style.transform = facing() === 'environment' ? '' : 'scaleX(-1)';
        await video.play().catch(error => log('camera: the video did not play', error));
    };
    const look = async () => {
        const {videoWidth, videoHeight} = video;
        if (!stream || !videoWidth || !videoHeight) return;
        const scale = Math.min(1, MAX_EDGE / Math.max(videoWidth, videoHeight));
        canvas.width = Math.round(videoWidth * scale);
        canvas.height = Math.round(videoHeight * scale);
        const context = canvas.getContext('2d', {willReadFrequently: true})!;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        for (const code of await decode(context.getImageData(0, 0, canvas.width, canvas.height))) if (!closed) onRead(code, canvas);
    };
    const run = async () => {
        while (!closed) {
            await look().catch(error => log('camera: a frame was not read', error));
            await new Promise(resolve => window.setTimeout(resolve, REST_MS));
        }
    };

    await use(first);
    cameras = (await media.enumerateDevices().catch(() => [])).filter(({kind}) => kind === 'videoinput').map(({deviceId}) => deviceId);
    if (!closed) void run();
    return {
        async next() {
            const before = chosen, side = facing();
            const now = stream?.getVideoTracks()[0]?.getSettings().deviceId ?? '';
            try {
                await use(side === 'user' || side === 'environment' ? {facingMode: side === 'user' ? 'environment' : 'user'} :
                    {deviceId: {exact: cameras[(cameras.indexOf(now) + 1) % cameras.length]}});
            } catch (error) {
                log('camera: the other one did not open', error);
                await use(before);
            }
        },
        several: () => cameras.length > 1,
        choice: () => chosen,
        facing,
        close() {
            closed = true;
            stop();
            video.srcObject = null;
        }
    };
}
