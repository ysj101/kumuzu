import path from "node:path";

const root = path.resolve(import.meta.dirname, "../src");

// 各層の直下のディレクトリを課題 ID とする。共通ディレクトリだけを例外にする。
const shared = new Set(["web/design", "web/runtime", "web/terminal"]);
const ownerOf = (file) => {
  const [layer, feature, child] = file.split("/");
  if (!["web", "domain", "runner"].includes(layer)) return null;
  if (!feature || (!child && feature.includes("."))) return null;
  return shared.has(layer + "/" + feature) ? null : feature;
};

// 課題の登録・起動を担当するファイルだけが、複数の課題を参照できる。
// 拡張子を省略した import も同じモジュールとして扱う。
const moduleId = (file) => file.replace(/\.[cm]?[jt]sx?$/, "");
const entrypoints = new Set([
  "domain/catalog",
  "web/App",
  "runner/app",
  "runner/composeRunner",
  "runner/main",
  "runner/browserRunner",
  "browserAws/browserAws",
]);

// 共通コードから登録先を経由して別課題を参照できないよう、読み込み元も限定する。
const bootstrap = new Map([
  ["web/main", ["web/App"]],
  ["web/challengePaths", ["domain/catalog"]],
  ["web/ChallengePicker", ["domain/catalog"]],
  ["web/runtime/browserRuntime", ["browserAws/browserAws", "runner/browserRunner"]],
]);

const relative = (file) => path.relative(root, file).split(path.sep).join("/");
const resolveSource = (filename, specifier) => {
  const source = specifier.split(/[?#]/)[0];
  if (source.startsWith("/src/")) return relative(path.resolve(root, "..", source.slice(1)));
  if (!source.startsWith(".") && !path.isAbsolute(source)) return null;
  return relative(path.resolve(path.dirname(filename), source));
};

export const challengeBoundaries = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      boundary:
        "{{from}} から {{target}} は参照できません。共通処理は課題ディレクトリの外に切り出してください。",
      execution: "課題の操作は runnerClient の challengeExecution を通してください。",
      dynamic: "課題の境界を検査できるように import 先を文字列で指定してください。",
    },
  },
  create(context) {
    const filename = context.physicalFilename;
    const file = moduleId(relative(filename));
    const owner = ownerOf(relative(filename));
    if (entrypoints.has(file)) return {};
    const taskUI = owner && file.startsWith("web/");
    function check(node) {
      if (!node) return;
      const value =
        node.type === "TemplateLiteral" && !node.expressions.length
          ? node.quasis[0].value.cooked
          : node.value;
      if (typeof value !== "string") {
        context.report({ node, messageId: "dynamic" });
        return;
      }
      const target = resolveSource(filename, value);
      if (!target) return;
      const other = ownerOf(target);
      const id = moduleId(target);
      if (
        taskUI &&
        ([
          "web/runtime/runnerRequest",
          "web/runtime/activeRuntime",
          "web/runtime/localRuntime",
          "web/runtime/browserRuntime",
        ].includes(id) ||
          id.startsWith("browserAws/") ||
          id.startsWith("web/terminal/"))
      ) {
        context.report({ node, messageId: "execution" });
        return;
      }
      const crossesTask = other && other !== owner;
      const crossesEntry = entrypoints.has(id) && !bootstrap.get(file)?.includes(id);
      if (crossesTask || crossesEntry || (owner && bootstrap.has(id))) {
        context.report({
          node,
          messageId: "boundary",
          data: { from: owner ?? "共通コード", target },
        });
      }
    }
    return {
      CallExpression(node) {
        if (!taskUI) return;
        const callee = node.callee;
        if (
          (callee.type === "Identifier" && callee.name === "fetch") ||
          (callee.type === "MemberExpression" &&
            ["window", "globalThis", "self"].includes(callee.object.name) &&
            (callee.property.name === "fetch" || callee.property.value === "fetch"))
        )
          context.report({ node, messageId: "execution" });
      },
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
    };
  },
};
