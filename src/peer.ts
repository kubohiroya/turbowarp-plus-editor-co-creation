// SPDX-License-Identifier: MPL-2.0
//
// 共同編集の線1本（docs/design.ja.md）：WebRTC のデータチャンネルで、文字列を順番どおりに運ぶ。
//
// - つなぐための情報（offer・answer）は、呼ぶ側が QR コードか、ほかの線で相手に渡す。候補は集め終えてから1つにまとめる。
// - 長い文字列は `PIECE` バイトずつに分け、受け側で1つに戻す。送り待ちが `HIGH` を超えたら、減るまで次を渡さない。
// - 何か届くか、送り待ちが減っていれば生きている。`silenceMs` の間どちらもなければ、返事がない（`alive` が false）。
//   線は残し、また届けば true に戻る。使えなくなったら `onEnd`。

export interface PeerOptions {
    iceServers?: RTCIceServer[];
    pingMs?: number;
    silenceMs?: number;
    /** Bytes under way that the other side has not confirmed, at most. */
    windowBytes?: number;
    onText(text: string): void;
    onAlive(alive: boolean): void;
    onEnd(): void;
}
export interface Peer {
    offer(): Promise<string>;
    /** Answers the other side's offer. */
    answer(offer: string): Promise<string>;
    accept(answer: string): Promise<void>;
    /** Resolves when the text was given to the channel: the sender waits for it before making the next large one. */
    send(text: string): Promise<void>;
    readonly alive: boolean;
    close(): void;
}

const PIECE = 16 * 1024;
/**
 * 相手が受け取ったと答えていない分の上限。まとめて流し込むと、途中でこぼれて何秒も止まる
 * （同じ機械の Chromium 同士で、1MB を超えると約6秒）。
 */
const WINDOW = 256 * 1024;
const HIGH = 1024 * 1024;
const LOW = 256 * 1024;
const GATHER_MS = 3000;
const LAST = 0, MORE = 1, PING = 2, PONG = 3, GOT = 4;

export function createPeer(options: PeerOptions): Peer {
    const pingMs = options.pingMs ?? 1500;
    const silenceMs = options.silenceMs ?? 5000;
    const connection = new RTCPeerConnection({iceServers: options.iceServers ?? []});
    let channel: RTCDataChannel | null = null;
    let alive = false;
    let ended = false;
    let heardAt = 0;
    let buffered = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    let pieces: Uint8Array[] = [];
    const windowBytes = options.windowBytes ?? WINDOW;
    let underWay = 0;
    let unconfirmed = 0;
    let queue: Promise<void> = Promise.resolve();
    const wakes = new Set<() => void>();
    const wake = () => { for (const each of [...wakes]) each(); };

    const setAlive = (next: boolean) => {
        if (alive === next || (ended && next)) return;
        alive = next;
        options.onAlive(next);
    };
    const end = () => {
        if (ended) return;
        ended = true;
        clearInterval(timer);
        wake();
        setAlive(false);
        connection.close();
        options.onEnd();
    };
    const control = (kind: number) => {
        if (channel?.readyState === 'open') channel.send(new Uint8Array([kind]));
    };
    const heard = () => {
        heardAt = performance.now();
        setAlive(true);
    };
    const receive = (data: ArrayBuffer) => {
        // 閉じる前に届いていた分が、閉じた後に渡されることがある
        if (ended) return;
        heard();
        const bytes = new Uint8Array(data);
        if (bytes[0] === PING) return control(PONG);
        if (bytes[0] === PONG) return;
        if (bytes[0] === GOT) {
            underWay -= new DataView(data).getUint32(1);
            return wake();
        }
        unconfirmed += bytes.length;
        // 細切れに返さない。短い文字列の終わりでは、すぐに返す
        if (unconfirmed >= windowBytes / 4 || bytes[0] === LAST) {
            const got = new DataView(new ArrayBuffer(5));
            got.setUint8(0, GOT);
            got.setUint32(1, unconfirmed);
            unconfirmed = 0;
            if (channel?.readyState === 'open') channel.send(got.buffer);
        }
        pieces.push(bytes.subarray(1));
        if (bytes[0] === MORE) return;
        const whole = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
        let at = 0;
        for (const piece of pieces) {
            whole.set(piece, at);
            at += piece.length;
        }
        pieces = [];
        options.onText(new TextDecoder().decode(whole));
    };
    const use = (next: RTCDataChannel) => {
        channel = next;
        next.binaryType = 'arraybuffer';
        next.bufferedAmountLowThreshold = LOW;
        next.addEventListener('bufferedamountlow', wake);
        next.addEventListener('message', ({data}) => receive(data as ArrayBuffer));
        next.addEventListener('close', end);
        const open = () => {
            heard();
            wake();
            timer = setInterval(() => {
                // 細い線で大きな絵を送っている間：返事は遅れるが、送り待ちが減っていれば届いている
                if (next.bufferedAmount < buffered) heardAt = performance.now();
                buffered = next.bufferedAmount;
                if (performance.now() - heardAt > silenceMs) setAlive(false);
                control(PING);
            }, pingMs);
        };
        if (next.readyState === 'open') open();
        else next.addEventListener('open', open, {once: true});
    };
    connection.addEventListener('datachannel', ({channel: next}) => use(next));
    connection.addEventListener('connectionstatechange', () => {
        if (connection.connectionState === 'failed' || connection.connectionState === 'closed') end();
    });
    const described = async (description: RTCSessionDescriptionInit) => {
        await connection.setLocalDescription(description);
        if (connection.iceGatheringState !== 'complete') {
            await new Promise<void>(resolve => {
                const limit = setTimeout(resolve, GATHER_MS);
                connection.addEventListener('icegatheringstatechange', () => {
                    if (connection.iceGatheringState !== 'complete') return;
                    clearTimeout(limit);
                    resolve();
                });
            });
        }
        return JSON.stringify(connection.localDescription);
    };
    const push = async (text: string) => {
        const bytes = new TextEncoder().encode(text);
        for (let at = 0; at === 0 || at < bytes.length; at += PIECE) {
            while (!ended && (channel?.readyState !== 'open' || channel.bufferedAmount > HIGH || underWay >= windowBytes)) {
                await new Promise<void>(resolve => {
                    const go = () => {
                        wakes.delete(go);
                        resolve();
                    };
                    wakes.add(go);
                });
            }
            if (ended) return;
            const piece = bytes.subarray(at, at + PIECE);
            const frame = new Uint8Array(piece.length + 1);
            frame[0] = at + PIECE < bytes.length ? MORE : LAST;
            frame.set(piece, 1);
            try {
                channel!.send(frame);
                underWay += frame.length;
            } catch {
                // 送る直前に閉じた：届かなかった分は、次の線で送り直す
                return end();
            }
        }
    };

    return {
        async offer() {
            use(connection.createDataChannel('co-creation'));
            return described(await connection.createOffer());
        },
        async answer(offer) {
            await connection.setRemoteDescription(JSON.parse(offer) as RTCSessionDescriptionInit);
            return described(await connection.createAnswer());
        },
        accept: answer => connection.setRemoteDescription(JSON.parse(answer) as RTCSessionDescriptionInit),
        send: text => queue = queue.then(() => push(text)),
        get alive() { return alive; },
        close: end
    };
}
