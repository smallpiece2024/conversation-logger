/**
 * 使い方: node src/cli/validate.ts <出力のルート>
 * 問題がなければ終了コード 0、あれば問題の一覧を出して 1 で終わる。
 */
import { validateOutputRoot } from "../validate/validate-output.ts";

const root = process.argv[2];
if (root === undefined) {
  console.error("使い方: node src/cli/validate.ts <出力のルート>");
  process.exit(2);
}

const issues = validateOutputRoot(root);
if (issues.length === 0) {
  console.log(`問題なし: ${root}`);
} else {
  for (const issue of issues) {
    const where = issue.line === undefined ? issue.file : `${issue.file}:${issue.line}`;
    console.error(`${where}: ${issue.message}`);
  }
  console.error(`${issues.length} 件の問題`);
  process.exit(1);
}
