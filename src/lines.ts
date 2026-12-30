// SPDX-License-Identifier: MPL-2.0
//
// 共同編集の線の管理（docs/design.ja.md）。タブごとに1つ動く。
//
// - 最初の1本は、QR コードで渡す offer・answer でつなぐ（`offer`・`answer`・`accept`）。
// - 作品を運ぶ線は、2人の間でいつも1本。その両端のタブが接続役（`room.bridge`）になる。
// - つながっている間に、別のタブ同士で予備の線を張る。つなぐための情報は、使っている線で運ぶ。接続役のタブが閉じたり
//   線の返事がなくなったりしたら、予備の線を持つタブがすぐに代わる。QR コードを読み直さなくてよい。
// - 予備の線を張る相手を決めるのは、ホストの接続役だけ。使う線が2本になったときも、ホストが1本に決める。
// - 同じ人のタブ同士は BroadcastChannel で話す。運ぶものはつなぐための情報と、タブの出入りだけ。

import type {CoCreationRoom, RoomBridge, RoomHandover, TabId} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {createPeer, type Peer, type PeerOptions} from './peer.ts';

export interface LinesOptions {
    room: CoCreationRoom;
    window: Window;
    /** Without a room here, ask the other side for its project (`receive`). */
    guest?: boolean;
    /** Makes the room when somebody asks for the project and there is none yet. Without it, they are not answered. */
    host?(): Promise<void>;
    peer?: Pick<PeerOptions, 'iceServers' | 'pingMs' | 'silenceMs'>;
    log?(message: string, detail?: unknown): void;
}
export interface Lines {
    offer(): Promise<string>;
    answer(offer: string): Promise<string>;
    accept(answer: string): Promise<void>;
    /** This tab's lines: whether each is alive, and whether it carries the project. */
    list(): {id: string; alive: boolean; carries: boolean}[];
    /** Whether the line made with the codes is alive. */
    first(): boolean;
    /** From now on, without a room here, asks the other side for its project. */
    receive(): void;
    /** Stops receiving, and closes the line of the codes unless it is in use. False when it is too late. */
    cancel(): boolean;
    /** The host no longer knows this guest's stay: it cannot go on, only receive the project anew, into a new one. */
    over(): boolean;
    /** Closes every line of this tab, and stays ready for new ones. */
    closeAll(): void;
    onChange(listener: () => void): () => void;
    dispose(): void;
}

interface Line {id: string; peer: Peer; bridge: RoomBridge | null; join: RoomHandover | null}
/** To the other end of a line, besides the bridge's texts. */
type Aside =
    | {t: 'tabs'; me: TabId; tabs: TabId[]}
    | {t: 'signal'; line: string; kind: 'offer' | 'answer'; to: TabId; data: string}
    /** The host carries the project on another line. */
    | {t: 'rest'};
/** Between the tabs of one person. */
type Local =
    | {t: 'who' | 'here' | 'gone'}
    | {t: 'make'; to: TabId; line: string; peer: TabId}
    | {t: 'signal'; to: TabId; line: string; kind: 'offer' | 'answer'; data: string; peer?: TabId}
    | {t: 'up' | 'down'; line: string}
    | {t: 'close'; to: TabId; line: string};
const FIRST = 'first';
const MAKE_MS = 8000;
const LAST_MS = 500;

export function createLines(options: LinesOptions): Lines {
    const {room} = options;
    const {tabId} = room;
    const log = options.log ?? (() => {});
    const lines = new Map<string, Line>();
    const tabs = new Set<TabId>([tabId]);
    const listeners = new Set<() => void>();
    let others: {me: TabId; tabs: TabId[]} | null = null;
    /** At the host's bridge: the spare line it asked for. */
    let spare: {line: string; own: TabId; other: TabId; up: boolean; timer: ReturnType<typeof setTimeout>} | null = null;
    let made = 0;
    let over = false;
    let wanted = !!options.guest;
    let hosting: Promise<void> | null = null;
    /** `room.receive` calls `check` back. */
    let beginning = false;
    let disposed = false;
    let inRoom = !!room.state();

    const air = new BroadcastChannel(`tw-plus-co-creation:${room.key}`);
    const tell = (message: Local) => {
        if (disposed) return;
        if ('to' in message && message.to === tabId) hearLocal(tabId, message);
        else air.postMessage({from: tabId, message});
    };
    air.onmessage = ({data}) => {
        const {from, message} = data as {from: TabId; message: Local};
        if (!('to' in message) || message.to === tabId) hearLocal(from, message);
    };
    const changed = () => { for (const listener of [...listeners]) listener(); };
    const carrying = () => [...lines.values()].find(line => line.bridge);
    const aside = (line: Line, what: Aside) => void line.peer.send(`A${JSON.stringify(what)}`);
    const tellTabs = () => {
        const line = carrying();
        if (line) aside(line, {t: 'tabs', me: tabId, tabs: [...tabs]});
    };

    /* --- the line that carries the project --- */

    function carry(line: Line): void {
        // 使い始めた線は、もう予備ではない。相手の知らせで予備を張り直すときに、閉じない
        if (spare?.line === line.id) {
            clearTimeout(spare.timer);
            spare = null;
        }
        // 切れたと分かる前の線が残っていれば、先にやめる
        for (const each of lines.values()) if (each !== line && each.bridge) rest(each);
        line.bridge?.dispose();
        line.bridge = room.bridge({send: text => line.peer.send(`B${text}`),
            onOver() {
                over = true;
                changed();
            }});
        tellTabs();
        changed();
    }
    function rest(line: Line): void {
        line.bridge?.dispose();
        line.bridge = null;
        changed();
    }
    /** Takes over when nobody carries; the host stops a second one. */
    function check(): void {
        const state = room.state();
        if (disposed) return;
        const ended = inRoom && !state;
        inRoom = !!state;
        if (ended) finish();
        if (!state) return ask();
        const line = carrying();
        if (!state.linked) {
            const ready = line?.peer.alive ? line : [...lines.values()].find(each => each.peer.alive);
            if (ready && (!ready.bridge || ready.bridge.greeted)) carry(ready);
        } else if (line && state.side === 'host' && state.bridge !== tabId) {
            aside(line, {t: 'rest'});
            rest(line);
        }
        plan();
    }

    /** The co-creation is over: this person is alone again, and can invite or join anew. */
    function finish(): void {
        over = wanted = false;
        others = null;
        if (spare) clearTimeout(spare.timer);
        spare = null;
        // 最後の知らせを受け取ったと、相手に答えてから閉じる
        const old = [...lines.values()];
        setTimeout(() => { for (const line of old) line.peer.close(); }, LAST_MS);
        changed();
    }

    /** No room here yet: a guest asks for the project on the first line that is alive. */
    function ask(): void {
        const line = [...lines.values()].find(each => each.peer.alive);
        if (!line || line.join || !wanted || beginning) return;
        beginning = true;
        line.join = room.receive(text => line.peer.send(`J${text}`));
        beginning = false;
    }

    /* --- one line --- */

    function add(id: string): Line {
        lines.get(id)?.peer.close();
        const line: Line = {
            id, bridge: null, join: null,
            peer: createPeer({
                ...options.peer,
                onText(text) {
                    if (text[0] === 'A') return hearAside(line, JSON.parse(text.slice(1)) as Aside);
                    if (text[0] === 'J') {
                        if (!room.state() && !wanted && options.host) {
                            // 相手が来た：ここで部屋を作る。招待しただけでは、1人の編集に何も足さない
                            hosting ??= options.host().catch(error => log('lines: the room was not made', error)).finally(() => { hosting = null; });
                            void hosting.then(() => { if (room.side() === 'host' && line.peer.alive) hearJoin(line, text); });
                            return;
                        }
                        return hearJoin(line, text);
                    }
                    if (!room.state()) {
                        // 終わった共同編集の続きをしようとしている。受け取る途中なら、まだ部屋に入っていないだけ
                        const answer = wanted ? null : room.ended(text.slice(1));
                        if (answer) void line.peer.send(`B${answer}`);
                        return;
                    }
                    // 相手が先に、この線に切り替えた
                    if (!line.bridge && room.greets(text.slice(1))) carry(line);
                    line.bridge?.receive(text.slice(1));
                },
                onAlive(alive) {
                    if (id !== FIRST) tell({t: alive ? 'up' : 'down', line: id});
                    if (!alive) rest(line);
                    hearLocal(tabId, {t: alive ? 'up' : 'down', line: id});
                    check();
                    changed();
                },
                onEnd() {
                    if (lines.get(id) === line) lines.delete(id);
                    line.join?.dispose();
                    line.join = null;
                    rest(line);
                    if (id !== FIRST) tell({t: 'down', line: id});
                    hearLocal(tabId, {t: 'down', line: id});
                }
            })
        };
        lines.set(id, line);
        return line;
    }

    function hearJoin(line: Line, text: string): void {
        if (room.side() === 'host') {
            line.join ??= room.welcome(reply => line.peer.send(`J${reply}`));
        }
        line.join?.receive(text.slice(1));
    }

    /* --- the spare line --- */

    function plan(): void {
        const state = room.state();
        const line = carrying();
        if (disposed || state?.side !== 'host' || state.bridge !== tabId || !line?.peer.alive || !others) return;
        const own = [...tabs].find(tab => tab !== tabId) ?? tabId;
        const other = others.tabs.find(tab => tab !== others!.me) ?? others.me;
        if (own === tabId && other === others.me) return;
        if (spare?.own === own && spare.other === other) return;
        if (spare) drop();
        const id = `${tabId}:${++made}`;
        spare = {line: id, own, other, up: false, timer: setTimeout(() => {
            // 応えないタブは、もういないとみなす。戻ってきたら `here` で知らせてくる
            if (spare?.line !== id || spare.up) return;
            if (own !== tabId) tabs.delete(own);
            drop();
            tell({t: 'who'});
        }, MAKE_MS)};
        tell({t: 'make', to: own, line: id, peer: other});
    }
    function drop(): void {
        if (!spare) return;
        const {line, own, timer} = spare;
        clearTimeout(timer);
        spare = null;
        tell({t: 'close', to: own, line});
    }
    const failed = (what: string) => (error: unknown) => log(`lines: ${what} failed`, error);

    function hearLocal(from: TabId, message: Local): void {
        if (disposed) return;
        switch (message.t) {
        case 'who':
            tell({t: 'here'});
        // falls through: 尋ねたタブも、いるタブ
        case 'here':
            if (tabs.has(from)) return;
            tabs.add(from);
            tellTabs();
            return plan();
        case 'gone':
            if (!tabs.delete(from)) return;
            tellTabs();
            return plan();
        case 'make': {
            const {line: id, peer} = message;
            add(id).peer.offer().then(data => tell({t: 'signal', to: from, line: id, kind: 'offer', data, peer}), failed('an offer'));
            return;
        }
        case 'signal': {
            const {line: id, kind, data, peer} = message;
            // 相手のタブ宛て：使っている線で運ぶ
            if (peer) {
                const line = carrying();
                if (line) aside(line, {t: 'signal', line: id, kind, to: peer, data});
            } else if (kind === 'offer') {
                add(id).peer.answer(data).then(answer => tell({t: 'signal', to: from, line: id, kind: 'answer', data: answer, peer: id as TabId}), failed('an answer'));
            } else {
                lines.get(id)?.peer.accept(data).catch(failed('a connection'));
            }
            return;
        }
        case 'up':
            if (spare?.line === message.line) spare.up = true;
            return;
        case 'down':
            if (spare?.line === message.line) {
                clearTimeout(spare.timer);
                spare = null;
                // 同じタブがすぐ応えるとは限らない：少し置いて張り直す
                setTimeout(plan, 1000);
            }
            return;
        case 'close': {
            // 頼んだタブが知らないうちに、使い始めていることがある
            const line = lines.get(message.line);
            if (!line?.bridge) line?.peer.close();
        }
        }
    }
    function hearAside(line: Line, message: Aside): void {
        if (message.t === 'tabs') {
            others = message;
            plan();
        } else if (message.t === 'rest') {
            rest(line);
            check();
        } else if (message.kind === 'offer') {
            tell({t: 'signal', to: message.to, line: message.line, kind: 'offer', data: message.data});
        } else if (spare?.line === message.line) {
            tell({t: 'signal', to: spare.own, line: message.line, kind: 'answer', data: message.data});
        }
    }

    const off = room.onChange(check);
    const leave = () => handle.dispose();
    options.window.addEventListener('pagehide', leave);
    const handle: Lines = {
        offer() {
            over = false;
            return add(FIRST).peer.offer();
        },
        answer(offer) {
            over = false;
            return add(FIRST).peer.answer(offer);
        },
        accept: async answer => { await lines.get(FIRST)?.peer.accept(answer); },
        list: () => [...lines.values()].map(({id, peer, bridge}) => ({id, alive: peer.alive, carries: !!bridge})),
        over: () => over,
        first: () => !!lines.get(FIRST)?.peer.alive,
        receive() {
            wanted = true;
            check();
        },
        closeAll() { for (const line of [...lines.values()]) line.peer.close(); },
        cancel() {
            const line = lines.get(FIRST);
            if ([...lines.values()].some(each => each.join?.adopting)) return false;
            if (options.guest === undefined) wanted = false;
            room.stopReceiving();
            if (line && !line.bridge?.greeted) line.peer.close();
            return true;
        },
        onChange(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        dispose() {
            if (disposed) return;
            tell({t: 'gone'});
            disposed = true;
            off();
            options.window.removeEventListener('pagehide', leave);
            if (spare) clearTimeout(spare.timer);
            room.stopReceiving();
            for (const line of [...lines.values()]) line.peer.close();
            air.close();
        }
    };
    tell({t: 'who'});
    return handle;
}
