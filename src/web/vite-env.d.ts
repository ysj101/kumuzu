/// <reference types="vite/client" />

interface ImportMetaEnv {
  // ビルドで決める既定の実行環境（local / browser）。画面の URL の ?mode= が優先する
  readonly VITE_KUMUZU_MODE?: string;
  // "true" なら静的に配るサイト。ローカル実行部が無いので、ブラウザ内だけを選べる
  readonly VITE_KUMUZU_STATIC_SITE?: string;
}
