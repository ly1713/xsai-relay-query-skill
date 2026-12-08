// v1.3.1 及之前，本技能是四个官方技能里**唯一没修**的一个：入口判断写成
// `file://${process.argv[1]}`。当时的 CHANGELOG 还写着「该技能没有独立的 CLI
// 入口判断，不受影响」—— 那是错的，query.mjs 最后一行的守卫就是这个写法。
//
// 症状：安装路径含空格或中文、或在 Windows 上时 import.meta.url 与裸路径永不
// 相等，main() 一行不执行、退出码仍然是 0。用户敲 `query.mjs balance` 得到的是
// 一片空白，看起来像「查询没有数据」，而不是报错。
//
// 这个用例把真实症状钉住：在带空格和中文的目录里跑 `help`，stdout 必须有内容。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { normalizeQueryError, parseQueryArgs } from "../scripts/query.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function runCli(cwd, args) {
  return spawnSync(process.execPath, [path.join(cwd, "scripts", "query.mjs"), ...args], {
    cwd,
    encoding: "utf8",
    // 指向不存在的状态目录，用例永远碰不到真实凭据。
    env: { ...process.env, XSAI_QUERY_STATE_DIR: path.join(os.tmpdir(), "xsai-query-test-no-state") }
  });
}

test("含空格和中文的安装路径下 CLI 仍然会执行", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "xsai query 技能-"));
  try {
    for (const part of ["scripts", "runtime"]) {
      fs.cpSync(path.join(ROOT, part), path.join(dir, part), { recursive: true });
    }
    const result = runCli(dir, ["help"]);
    assert.equal(result.status, 0, `期望退出码 0，得到 ${result.status}；stderr=${result.stderr}`);
    assert.notEqual(result.stdout.trim(), "", "stdout 为空说明入口守卫没命中，main() 根本没跑");
    assert.match(result.stdout, /xsai-query auth\|models/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("普通路径下 CLI 也要正常输出（防止修复矫枉过正）", () => {
  const result = runCli(ROOT, ["help"]);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /xsai-query auth\|models/);
});

// 只读边界：这是「查询」技能，绝不能出现花钱或改数据的命令。
test("只读边界：未知命令和充值命令一律拒绝", () => {
  for (const command of ["topup", "pay", "refund", "delete", "bogus"]) {
    assert.throws(
      () => parseQueryArgs([command]),
      (error) => error.code === "unsupported_command",
      `${command} 应该被拒绝`
    );
  }
});

test("允许的命令一个不少", () => {
  for (const command of ["models", "balance", "usage", "rankings", "requests", "errors", "help", "auth"]) {
    assert.equal(parseQueryArgs([command]).command, command);
  }
});

test("空参数默认走 help，不会误发请求", () => {
  assert.equal(parseQueryArgs([]).command, "help");
});

// 错误归一化：不认识的错误码必须换成固定文案，不能把上游原文（可能含内部细节）
// 直接透给用户。
test("未知错误码不透传原文", () => {
  const normalized = normalizeQueryError({ code: "mysql_connection_refused", message: "connect ECONNREFUSED 10.0.0.5:3306" });
  assert.equal(normalized.message, "查询服务暂时不可用，请稍后重试。");
  assert.doesNotMatch(JSON.stringify(normalized), /10\.0\.0\.5/);
});

test("已知错误码保留可行动文案", () => {
  const normalized = normalizeQueryError({ code: "scope_required", message: "缺少 media.query_balance 权限" });
  assert.equal(normalized.message, "缺少 media.query_balance 权限");
});
