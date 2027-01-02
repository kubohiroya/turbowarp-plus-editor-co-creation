# TurboWarp Plus Editor Co-creation

English | [日本語](README.ja.md)

Two to five people in the same room show each other QR codes, and make one project together in TurboWarp Plus Editor. No account, no relay server. An independent MPL-2.0 package.

**The first version is being prepared.** TurboWarp Plus Editor does not include it yet ([turbowarp-plus-editor#1073](https://github.com/kubohiroya/turbowarp-plus-editor/issues/1073)). The design is in [docs/design.ja.md](docs/design.ja.md) (Japanese).

## Who owns what

| Package | Owns |
| --- | --- |
| This package | The WebRTC lines and the spare line, QR codes and the camera, and the screens and texts to invite, join, hand over, reconnect and end |
| `turbowarp-plus-editor-workspace-hub` | The room and its owners, commands to the host, syncing the edits, handing the project to a guest |

The two meet only at the port that `coCreationRoom(vm)` of workspace-hub returns. This package reads nothing but types from workspace-hub, and does not know what the texts it carries say.

## Use

```js
import {createCoCreationHome, createDecoder} from '@kubohiroya/turbowarp-plus-editor-co-creation';
import * as hub from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const home = createCoCreationHome({ // after installWorkspaceHub(vm, …)
    vm, hub, document, container: () => codeArea, locale: () => 'en', notice: showNotice,
    decode: createDecoder(new URL('static/co-creation/zxing_reader.wasm', document.baseURI)),
    address: location.href, editorAddress // what a friend opens, with the argument that turns the co-creation on
});
const panel = home.mount(element); // the panel: invite, join, hand over, end
```

`zxing_reader.wasm` comes with this package: serve it where the page can read it. The reader is loaded when the camera is first used.

With `editorAddress`, the first screen of an invitation shows a QR code that opens the editor for a friend. `address` is what this page was opened with; these arguments are read from it. The request to join counts once: after `createCoCreationHome`, take it out of the address with `history.replaceState(history.state, '', withoutJoin(location.href))`.

| Argument | Meaning |
| --- | --- |
| `twPlusCoCreationJoin=rear` | Opens the screen to join at once (the QR code for a friend adds it) |
| `twPlusCoCreationSwap=1` or `0` | Offers the “Switch roles” button or not. It comes before the choice in the settings |
| `twPlusCoCreationAutoStart=1` to `60`, or `off` | Seconds until two devices that see each other start by themselves in face-to-face mode; `off`: only when told to. It comes before the choice in the settings. Both devices follow the one that invites |

`home` follows the project of the VM: when another one is opened, it leaves the session and connects to the new project. The connection goes on while no panel is mounted. `attachCoCreation` is the same for one project (one port of workspace-hub), without the panel.

## Limits

- Only devices on the same network connect. A Wi-Fi that keeps devices apart does not work.
- Up to five people, the host among them, make a project together, each with any number of tabs. Everybody connects to the host, one after another; when the host ends it, it ends for all.
- Not tried yet with real cameras, on separate machines, or in browsers other than Chromium.

## Test

`npm test` runs the unit tests. `npm run test:browser` connects the pages of two to five people in headless Chromium.

## Rollback

Without a call of `createCoCreationHome` or `attachCoCreation`, editing alone is as before.
