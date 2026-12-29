# TurboWarp Plus Editor Co-creation

[English](README.md) | 日本語

同じ部屋にいる2人が、QR コードを見せ合うだけでつながり、TurboWarp Plus Editor で1つの作品をいっしょに作るためのパッケージです。アカウントも中継サーバーも使いません。MPL-2.0 の独立パッケージです。

**最初の版の準備中です。** TurboWarp Plus Editor にはまだ組み込んでいません（[turbowarp-plus-editor#1073](https://github.com/kubohiroya/turbowarp-plus-editor/issues/1073)）。設計は [docs/design.ja.md](docs/design.ja.md) にあります。

## 役割の分担

| パッケージ | 持つもの |
| --- | --- |
| このパッケージ | WebRTC の線と予備の線、QR コードとカメラ、招待・参加・担当・つなぎ直し・終了の画面と文言 |
| `turbowarp-plus-editor-workspace-hub` | 部屋と担当、ホストへの命令、編集の同期、途中参加で作品を渡す処理 |

2つの間は、workspace-hub の `coCreationRoom(vm)` が返す口だけでつなぎます。このパッケージが workspace-hub から読むのは型だけで、線で運ぶ文字列の中身は知りません。

## 組み込み

```js
import {attachCoCreation, createDecoder} from '@kubohiroya/turbowarp-plus-editor-co-creation';
import {coCreationRoom} from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const room = coCreationRoom(vm); // 作品をまだ共有していなければ undefined
const coCreation = attachCoCreation({
    document, room, container: codeArea, locale: () => 'ja', notice: showNotice,
    decode: createDecoder(new URL('static/co-creation/zxing_reader.wasm', document.baseURI))
});
await coCreation.pair('host'); // 友だちを招待。参加する側は 'guest'
await coCreation.end();        // 確かめてから、2人とも1人の編集に戻る
```

`zxing_reader.wasm` はこのパッケージに入っています。ページから読める場所に置いてください。読み取り器は、カメラを使うときに初めて読み込みます。

口は作品ごとに1つです。別の作品を開いたら `dispose()` し、新しい口でつなぎ直してください。

## 制限

- 同じネットワークにいる端末どうしだけがつながります。端末どうしの通信を止めている Wi-Fi では使えません。
- 1つの作品をいっしょに作れるのは2人までです。1人が何枚のタブを開いてもかまいません。
- 本物のカメラ、別々の機械、Chromium 以外のブラウザーでは、まだ確かめていません。

## 試す・検証する

`npm test` は単体の試験、`npm run test:browser` はヘッドレスの Chromium で2人分のページをつなぐ試験です。

## 切り戻し

`attachCoCreation` を呼ばなければ、1人の編集は今までと変わりません。
