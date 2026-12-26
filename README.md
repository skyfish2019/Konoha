# Konoha

Konoha は、プロジェクトをフォルダで管理する人のための HTML ビュワーです(macOS・Windows / Electron 製)。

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
- 選んだフォルダで、Claude Code(`claude` コマンド)や Codex(`codex` コマンド)をターミナルで起動

## インストール(Windows)

Windows 10 以降の 64 ビット版が対象です。Node.js は要りません。

1. [Releases](https://github.com/skyfish2019/Konoha/releases) から、次のどちらかをダウンロードします。
   - `Konoha Setup x.y.z.exe`: インストール版(おすすめ)
   - `Konoha x.y.z.exe`: ポータブル版(インストール不要。起動に時間がかかります)
2. ダウンロードした exe を実行します。署名していないため「Windows によって PC が保護されました」と表示されたら、「詳細情報」→「実行」を選びます。
3. 起動すると `ユーザーフォルダ\Konoha` が作られ、サンプルの「Konoha喫茶」が表示されます。この中にプロジェクトのフォルダを置いてください。

アンインストールは、Windows の「設定 → アプリ」から行います。`Konoha` フォルダの中身は残ります。

「Claude Code で開く」「Codex で開く」を使う場合は、`claude` / `codex` コマンドを別途インストールしてください。

## インストール(macOS)

Apple シリコン(M1 以降)の Mac、macOS 13 以降が対象です。

1. [Releases](https://github.com/skyfish2019/Konoha/releases) から `Konoha-x.y.z-mac-arm64.zip` をダウンロードして展開し、`Konoha.app` を「アプリケーション」フォルダに移します。
2. 一度開きます。Apple の公証を受けていないためブロックされるので、「システム設定 → プライバシーとセキュリティ」を開き、下の方にある「このまま開く」を選びます(初回だけです)。


```sh
npm install
npm start      # 開発起動
npm test       # テスト
npm run pack   # macOS: dist/mac-arm64/Konoha.app を生成(署名・公証なし)
npm run build:win -- --x64   # Windows: dist/ にインストーラーとポータブル版を生成(署名なし)
```

要件: macOS または Windows 10 以降(64 ビット)、Node.js、(起動機能を使う場合)`claude` / `codex` コマンド。

Windows では、⌘ の代わりに Ctrl を使います。「エディタで開く」は、VS Code などが見つからなければメモ帳を使います。

## 仕組みと制限

- 読み込む場所は、標準では **`~/Konoha`** です(無ければ作り、サンプルの「Konoha喫茶」を入れます)。メニューの「ファイル → Konoha で見るフォルダを選ぶ…」で好きなフォルダに変えられます(設定は userData の `settings.json`、変更するとアプリが再起動します)。
- 読み込むフォルダ側のファイルは書き換えません(例外は、標準フォルダを新しく作るときに入れるサンプルだけです)。別名・説明文・並び順・ピンは、アプリ自身の設定ファイル(userData)にだけ保存します。
- ただし「完全な読み取り専用」ではありません。右クリックで Claude Code や Codex を起動すると、ターミナルでコマンドが走ります(起動後の操作はアプリの外です)。
- 配信は `konoha://` スキームで、プロジェクトのフォルダの外は読まない作りです。HTML 表示は CSP 付きの枠の中で行います。
- **既知の制限:** favicon を data URI で指定する場合、URI の中にシングルクォート(`'`)があると読み込めません(例: `xmlns='http://…'`)。`%22` などにエスケープするか、画像ファイルで指定してください。
- 署名・公証はしていません。Windows では SmartScreen の警告が出ることがあります。動作確認は macOS(arm64)と Windows 10(x64)です。
- Windows の制限: ネットワーク上のフォルダ(`\\server\share`)では Claude Code / Codex を起動できません。サイズ表示は `du` がないため、`node_modules` などの除外フォルダを含みません。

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
