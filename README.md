# TurboWarp Plus Editor Co-creation

English | [日本語](README.ja.md)

Two people in the same room show each other QR codes, and make one project together in TurboWarp Plus Editor. No account, no relay server. An independent MPL-2.0 package.

**The first version is being prepared.** TurboWarp Plus Editor does not include it yet ([turbowarp-plus-editor#1073](https://github.com/kubohiroya/turbowarp-plus-editor/issues/1073)). The design is in [docs/design.ja.md](docs/design.ja.md) (Japanese).

## Who owns what

| Package | Owns |
| --- | --- |
| This package | The WebRTC lines and the spare line, QR codes and the camera, and the screens and texts to invite, join, hand over, reconnect and end |
| `turbowarp-plus-editor-workspace-hub` | The room and its owners, commands to the host, syncing the edits, handing the project to a guest |

The two meet only at the port `coCreationRoom(vm)` of workspace-hub returns. This package reads nothing but types from workspace-hub, and does not know what the texts it carries say.

## Use

```js
import {attachCoCreation, createDecoder} from '@kubohiroya/turbowarp-plus-editor-co-creation';
import {coCreationRoom} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const room = coCreationRoom(vm); // undefined while the project is not shared
const coCreation = attachCoCreation({
    document, room, container: codeArea, locale: () => 'en', notice: showNotice,
    decode: createDecoder(new URL('static/co-creation/zxing_reader.wasm', document.baseURI))
});
await coCreation.pair('host'); // invites a friend; 'guest' joins one
await coCreation.end();        // asks, then both go on alone
```

`zxing_reader.wasm` comes with this package: serve it where the page can read it. The reader is loaded when the camera is first used.

There is one port per project. When another project is opened, call `dispose()` and attach to the new port.

## Limits

- Only devices on the same network connect. A Wi-Fi that keeps devices apart does not work.
- Two people make a project together, each with any number of tabs.
- Not tried yet with real cameras, on separate machines, or in browsers other than Chromium.

## Test

`npm test` runs the unit tests. `npm run test:browser` connects two people's pages in headless Chromium.

## Rollback

Without a call of `attachCoCreation`, editing alone is as before.
