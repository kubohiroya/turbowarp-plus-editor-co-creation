// SPDX-License-Identifier: MPL-2.0
//
// エディターに置く入口（docs/design.ja.md）：今の作品の口につなぎ、作品が変わったらつなぎ直す。画面は mount が描く。
//
// つなぐのは、パネルを開く前から。同じ人のほかのタブも、予備の線を受け持つため。

import type * as Hub from '@kubohiroya/turbowarp-plus-editor-workspace-hub';
import {attachCoCreation, type CoCreation, type CoCreationOptions} from './attach.ts';
import {mountHome} from './home-view.ts';
import {homeWords} from './messages-home.ts';
import {met} from './owner-panel.ts';
import {readAddress} from './settings.ts';

/** What the package takes from workspace-hub: hand in the module, or these two of it. */
export type HubPorts = Pick<typeof Hub, 'coCreationRoom' | 'shareSessionOf'>;

export interface CoCreationHomeOptions extends Omit<CoCreationOptions, 'room' | 'container' | 'current'> {
    /** The VM `installWorkspaceHub` was called for. */
    vm: object;
    hub: HubPorts;
    /** The code area now; null while it is not on the page. Its position is not `static`. */
    container(): Element | null;
}
export interface Joined {
    room: Hub.CoCreationRoom;
    coCreation: CoCreation;
}
export interface CoCreationHome {
    /** Shows the panel in `element`, until disposed. The connection goes on without it. */
    mount(element: HTMLElement): {dispose(): void};
    dispose(): void;
}
export interface HomeModel {
    /** The project shared now; `preparing` while it is being loaded, `unavailable` when it is not shared. */
    now(): Joined | 'preparing' | 'unavailable';
    onChange(listener: () => void): () => void;
}

export function createCoCreationHome(options: CoCreationHomeOptions): CoCreationHome {
    const {vm, hub, container, document} = options;
    const listeners = new Set<() => void>();
    const tell = () => { for (const listener of [...listeners]) listener(); };
    // 帯と担当の表示の置き場所。コードエリアが作り直されても、置き直すだけで済む
    const layer = document.createElement('div');
    layer.className = 'tw-plus-co-creation-layer';
    // ブロックの一覧（40）より上、Workbench の引出し（90）より下
    layer.style.cssText = 'position:absolute;inset:0;z-index:50;pointer-events:none';
    const place = () => {
        const parent = container();
        if (parent && layer.parentElement !== parent) parent.append(layer);
    };
    let joined: (Joined & {off(): void; together: boolean}) | null = null;
    /** The page was opened from a friend's code: once, for the first project here. */
    let asked = options.address ? readAddress(options.address).join : undefined;
    let disposed = false;

    function leave(): void {
        joined?.off();
        joined?.coCreation.dispose();
        joined = null;
    }
    function follow(): void {
        if (disposed) return;
        place();
        const room = hub.coCreationRoom(vm);
        if (joined && room === joined.room) {
            joined.together = met(room.state());
            return tell();
        }
        // 別の作品を開いた。部屋の状態は、もう消えていることがある
        const left = joined?.together;
        leave();
        if (left) options.notice(homeWords(options.locale()).left);
        if (room) {
            const coCreation = attachCoCreation({...options, room, container: layer, current: () => hub.coCreationRoom(vm) === room});
            const offs = [room.onChange(follow), room.onTargets(follow), coCreation.lines.onChange(tell), coCreation.owners.onBusy(tell)];
            joined = {room, coCreation, together: met(room.state()), off() { for (const off of offs) off(); }};
            if (asked && !room.state()) {
                void coCreation.pair('guest', asked).catch(error => options.log?.('pairing: the dialog did not open', error));
            }
            asked = undefined;
        }
        tell();
    }
    const session = hub.shareSessionOf(vm);
    const off = session?.listen({started: follow, events: follow});
    follow();

    const model: HomeModel = {
        now: () => joined ?? (session && session.current()?.kind !== 'alone' ? 'preparing' : 'unavailable'),
        onChange(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        }
    };
    return {
        mount: element => mountHome(element, model, options),
        dispose() {
            if (disposed) return;
            disposed = true;
            off?.();
            leave();
            layer.remove();
            listeners.clear();
        }
    };
}
