// SPDX-License-Identifier: MPL-2.0
//
// 試験のページが読む、固定版の scratch-vm とストレージ（scripts/build.ts --test-page が dist/test-page/vendor.js にする）。
// 製品には入らない。

globalThis.VirtualMachine = require('scratch-vm');
const Storage = require('@turbowarp/scratch-storage');
globalThis.ScratchStorage = Storage.default || Storage.ScratchStorage || Storage;
// What Plus Editor passes as `vmModules`: loading a costume or a sound another tab sent.
globalThis.vmModules = {
    loadCostume: require('scratch-vm/src/import/load-costume').loadCostume,
    loadSound: require('scratch-vm/src/import/load-sound').loadSound
};
