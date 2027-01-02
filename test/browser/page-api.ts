// SPDX-License-Identifier: MPL-2.0
//
// 試験のページが `window.coTest` に出す口の型。Node 側（Playwright）とページ側の両方が使う。`vm`・`ws` は固定版の
// scratch-vm と scratch-blocks の実物で、型を持たないので `any` にする。

import type {EditGateState, RoomPerson, RoomSide, RoomState, TargetKey} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

/** One block of a target, without what differs between VMs (the id is the key of the record it is in). */
export interface BlockSummary {
    opcode: string;
    parent: string | null;
    next: string | null;
    topLevel: boolean;
    shadow: boolean;
    fields: Record<string, unknown>;
    inputs: Record<string, [string | null, string | null]>;
}

export interface TargetSummary {
    name: string;
    isStage: boolean;
    x?: number;
    y?: number;
    direction?: number;
    size?: number;
    visible?: boolean;
    draggable?: boolean;
    rotationStyle?: string;
    currentCostume: number;
    costumes: {name: string; md5ext: string}[];
    sounds: {name: string; md5ext: string}[];
    /** `id → [name, type, value]` without broadcasts. */
    variables: Record<string, [string, string, unknown]>;
    blocks: Record<string, BlockSummary>;
}

/** What should be the same in two tabs that share a project. */
export interface VmSummary {
    /** Original targets in the runtime's order (the sprite list), stage first. */
    targets: TargetSummary[];
    monitors: Record<string, {visible: boolean; x: number; y: number; mode: string}>;
    settings: {framerate: number; interpolation: boolean; stageWidth: number; stageHeight: number; runtimeOptions: unknown};
}

export interface PageInstance {
    vm: any;
    ws: any;
    storage: any;
    /** The original target named `name` (`Stage`, `Sprite1`, …). */
    target(name: string): any;
}

export interface CoPage {
    createInstance(toolbox?: string): Promise<void>;
    instance(): PageInstance;
    /** Loads the small project (Stage, Sprite1, Sprite2) and waits for the workspace. */
    loadProject(): Promise<void>;
    summary(): VmSummary;
    /** Waits for Blockly's queued events (setTimeout 0, twice) and microtasks. */
    settle(): Promise<void>;
    /** Imitates this page coming to the front or leaving it. */
    setPageFront(front: boolean): void;
    keyOf(targetName: string): TargetKey;
    /** The JSON of a sprite with one costume and a local variable. */
    spriteJson(spriteName: string): string;
    /** The same with a costume of `bytes` that does not compress. */
    bigSpriteJson(spriteName: string, bytes: number): string;
    /** Connects the VM to the hub, as Plus Editor does. */
    start(urlProjectId: string): Promise<void>;
    /** Whether the project is shared, and its targets have keys. */
    ready(): boolean;
    gate(): EditGateState | undefined;
    idle(): Promise<void>;
    state(): RoomState | null;
    /** Makes the room; nobody has any target. */
    host(): Promise<void>;
    take(targetName: string): Promise<void>;
    /** To the other person. */
    give(targetName: string): Promise<boolean>;
    remove(person: RoomPerson): Promise<boolean>;
    /** Why things this tab asked for were not done, so far. */
    refusals(): string[];
    /** What the screen says. `sent`: the largest progress seen, in bytes. */
    status(): {cursor: number; notices: string[]; line: string; sent: [number, number];
        /** What this guest got of the host's project, in bytes; null when it is not receiving. */
        joining: [number, number] | null};
    /** The GUI's list of sprites, imitated: one tile per sprite. */
    tiles(): void;
    /** The whole of the package: lines, dialogs, the band and the owner panel. */
    attach(address?: string): void;
    /** The same with the panel, following the project of the VM. Its elements: `#code-area` and `#panel`. */
    home(address?: string): void;
    /** The code area is made anew, as when the GUI changes its layout. */
    renewCodeArea(): void;
    /** Another project takes the place of this one. */
    openOther(): Promise<void>;
    /** The first save to a file, the way the GUI does it: through the arbitration, then the tab has the handle. */
    saveFile(name: string): Promise<void>;
    key(): string | undefined;
    /** `way`: `null` opens the choice. */
    pair(side: RoomSide, way?: 'rear' | 'face' | null): Promise<void>;
    /** Opens the question whether to end the co-creation. */
    end(): void;
    /** Only the lines, unless `attach` made them. `guest`: without a room, it asks the other side for the project. */
    lines(guest?: boolean): void;
    line(step: 'offer' | 'answer' | 'accept', text?: string): Promise<string>;
    lineList(): {id: string; alive: boolean; carries: boolean}[];
    over(): boolean;
    /** Closes the lines there are; new ones can be made. */
    closeLines(): void;
    dropLines(): void;
    /** A network that carries nothing for a while: what the page sends waits. */
    cut(cut: boolean): void;
    /** Runs `what` once, when a guest has got `bytes` of the images and sounds. */
    whenGot(bytes: number, what: () => void): void;
}
