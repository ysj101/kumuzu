import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEmulatorCredentials } from "../src/emulator/credentials.ts";

test("エミュレーターが書き出す形式からアクセスキーを読む", () => {
  const fileText =
    "[default]\naws_access_key_id = AKIDEXAMPLE\naws_secret_access_key = secret/with=sign\n";

  assert.deepEqual(parseEmulatorCredentials(fileText), {
    accessKeyId: "AKIDEXAMPLE",
    secretAccessKey: "secret/with=sign",
  });
});

test("空白の有無と改行コードの違いを許す", () => {
  const fileText = "[default]\r\naws_access_key_id=AKID\r\n  aws_secret_access_key =  secret  \r\n";

  assert.deepEqual(parseEmulatorCredentials(fileText), {
    accessKeyId: "AKID",
    secretAccessKey: "secret",
  });
});

test("キーが欠けている・値が空・似た名前だけのファイルは拒否する", () => {
  const brokenFiles = [
    "",
    "[default]\n",
    "aws_access_key_id = AKID\n",
    "aws_secret_access_key = secret\n",
    "aws_access_key_id =\naws_secret_access_key = secret\n",
    "aws_access_key_id_old = AKID\naws_secret_access_key = secret\n",
  ];

  brokenFiles.forEach((fileText) => {
    assert.throws(() => parseEmulatorCredentials(fileText), /アクセスキーがありません/, fileText);
  });
});
