# TurboWarp Plus Editor Co-creation

[English](README.md) | 日本語

同じ部屋にいる2〜5人が、QR コードを見せ合うだけでつながり、TurboWarp Plus Editor で1つの作品をいっしょに作るためのパッケージです。アカウントも中継サーバーも使いません。MPL-2.0 の独立パッケージです。

**最初の版の準備中です。** TurboWarp Plus Editor にはまだ組み込んでいません（[turbowarp-plus-editor#1073](https://github.com/kubohiroya/turbowarp-plus-editor/issues/1073)）。設計は [docs/design.ja.md](docs/design.ja.md) にあります。

## 役割の分担

| パッケージ | 持つもの |
| --- | --- |
| このパッケージ | WebRTC の線と予備の線、QR コードとカメラ、招待・参加・担当・つなぎ直し・終了の画面と文言 |
| `turbowarp-plus-editor-workspace-hub` | 部屋と担当、ホストへの命令、編集の同期、途中参加で作品を渡す処理 |

2つの間は、workspace-hub の `coCreationRoom(vm)` が返す口だけでつなぎます。このパッケージが workspace-hub から読むのは型だけで、線で運ぶ文字列の中身は知りません。

## 組み込み

```js
import {createCoCreationHome, createDecoder} from '@kubohiroya/turbowarp-plus-editor-co-creation';
import * as hub from '@kubohiroya/turbowarp-plus-editor-workspace-hub';

const home = createCoCreationHome({ // installWorkspaceHub(vm, …) の後で
    vm, hub, document, container: () => codeArea, locale: () => 'ja', notice: showNotice,
    decode: createDecoder(new URL('static/co-creation/zxing_reader.wasm', document.baseURI)),
    address: location.href, editorAddress // 友だちが開くアドレス。共同編集を有効にする引数を含める
});
const panel = home.mount(element); // パネル：招待・参加・担当の受け渡し・終える
```

`zxing_reader.wasm` はこのパッケージに入っています。ページから読める場所に置いてください。読み取り器は、カメラを使うときに初めて読み込みます。

`editorAddress` を渡すと、招待の最初の画面に、友だちがエディターを開くための QR コードが出ます。`address` は、開いたときのアドレスです。次の引数を読みます。参加の印は1回だけ使うので、`createCoCreationHome` を呼んだ後に、`history.replaceState(history.state, '', withoutJoin(location.href))` でアドレスから消してください。

| 引数 | 意味 |
| --- | --- |
| `twPlusCoCreationJoin=rear` | 参加の画面をすぐに開く（友だち用の QR コードが付ける） |
| `twPlusCoCreationSwap=1`・`0` | 「役割を交代」のボタンを出す・出さない。設定の画面での指定より優先する |
| `twPlusCoCreationAutoStart=1`〜`60`・`off` | 向かい合わせモードで、互いに読めてから自動で始めるまでの秒数。`off` は自動で始めない。設定の画面での指定より優先する。2台は、招待した側の値に従う |

`home` は、VM が開いている作品に付いていきます。別の作品を開くと、共同編集から離れて新しい作品につなぎ直します。パネルを表示していない間も、つながりは続きます。`attachCoCreation` は、作品1つ（workspace-hub の口1つ）だけを扱う、パネルのない形です。

## 制限

- 同じネットワークにいる端末どうしだけがつながります。端末どうしの通信を止めている Wi-Fi では使えません。
- 1つの作品をいっしょに作れるのは、ホストを含めて5人までです。1人が何枚のタブを開いてもかまいません。全員がホストと1人ずつつながり、ホストが終えると全員が終わります。
- 本物のカメラ、別々の機械、Chromium 以外のブラウザーでは、まだ確かめていません。

## 試す・検証する

`npm test` は単体の試験、`npm run test:browser` はヘッドレスの Chromium で2〜5人分のページをつなぐ試験です。

## 切り戻し

`createCoCreationHome` も `attachCoCreation` も呼ばなければ、1人の編集は今までと変わりません。
