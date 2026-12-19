# Konoha

Konoha は、プロジェクトをフォルダで管理する人のための HTML ビュワーです(macOS / Electron 製)。

フォルダを選ぶと、そのフォルダの「トップページ」が開きます。トップページには、フォルダ直下の `index.html` を使います。`index.html` がなければ `README.md` を表示するので、既存のプロジェクトもそのまま見られます。

おすすめは、LLM(Claude など)に `index.html` を書かせて、`README.md` の代わりに置くことです。目的、現在の状態、経緯がレイアウト付きで1ページにまとまり、フォルダの中身をひと目で把握できます。

名前の由来は「木の葉」です。

| ダッシュボード | プロジェクトを開いた画面 | アクティビティ |
| --- | --- | --- |
| ![dashboard](docs/screenshot-dashboard.png) | ![project](docs/screenshot-project.png) | ![activity](docs/screenshot-activity.png) |

※スクリーンショットは、架空のサンプルプロジェクトを読み込んだものです。

## 機能

- 左にプロジェクトのツリー、右にダッシュボード(列ヘッダーのクリックで名前・更新・サイズ・ファイル数を並べ替え。「アクティビティ」タブに直近1年の作業量カレンダーもあり)
- プロジェクト検索
- 各フォルダの `index.html` の favicon をアイコンとして表示
- 「固定」欄に任意のフォルダを置いて、お気に入りとして管理
- 選んだフォルダで、Terminal から Claude Code(`claude` コマンド)を起動

## 動かし方

```sh
npm install
npm start      # 開発起動
npm test       # テスト
npm run pack   # dist/mac-arm64/Konoha.app を生成(署名・公証なし)
```

要件: macOS、Node.js、(Claude Code の起動機能を使う場合)`claude` コマンド。

## 仕組みと制限

- 読み込む場所は、標準では **`~/Konoha`** です(無ければ作ります)。メニューの「ファイル → Konoha で見るフォルダを選ぶ…」で好きなフォルダに変えられます(設定は userData の `settings.json`、変更するとアプリが再起動します)。
- 読み込むフォルダ側のファイルは書き換えません。別名・説明文・並び順・ピンは、アプリ自身の設定ファイル(userData)にだけ保存します。
- ただし「完全な読み取り専用」ではありません。右クリックで Claude Code を起動すると、Terminal でコマンドが走ります(起動後の操作はアプリの外です)。
- 配信は `konoha://` スキームで、プロジェクトのフォルダの外は読まない作りです。HTML 表示は CSP 付きの枠の中で行います。
- **既知の制限:** favicon を data URI で指定する場合、URI の中にシングルクォート(`'`)があると読み込めません(例: `xmlns='http://…'`)。`%22` などにエスケープするか、画像ファイルで指定してください。
- 署名・公証はしていません。動作確認は macOS(arm64)のみです。

## `index.html` の置き方(推奨)

- CSS/JS はインラインにして、外部 CDN や外部画像に依存しない(単体で開ける)
- `<meta name="description">` に1〜2文の要約を書く
- 先頭に「いまの到達点」(目的・現在の状態・未了)、続けて日付つきの経緯を書く
- 実測・記録と推測を分ける。パスワードやトークンなどの秘密の値は載せない

## 同梱しているライブラリ

- [marked](https://github.com/markedjs/marked)(MIT)
- [DOMPurify](https://github.com/cure53/DOMPurify)(Apache-2.0 / MPL-2.0)

## ライセンス

[MIT License](LICENSE)
