# 発行と観察

## Sub-features

入力先、履歴の受付、未確認、受信後の注文 ID。

## How to get to it (user POV)

購読を作った画面で入力先を orders にし、注文を「トピックへ発行」する。shipping の「受信して調べる」を押す。

## Driving it with Playwright

drive.ts docker は流すデータに毎回異なる orderId を設定し、履歴の「API が受け付けた」と「結果を調べる」内の「未確認」を確認する。同じ領域で受信本文の完全一致を待つ。

## Gotchas

入力欄や履歴にも同じ本文が出る。ページ全体の文字列一致で受信を判定しない。受信は削除を伴うので再確認するには再発行する。
