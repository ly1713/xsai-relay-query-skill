import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  createExternalSkillRuntime,
  isFatalAuthError,
  isNewerVersion,
  isScopeError,
  parseScopes
} from "../runtime/runtime.mjs";
import { SKILL_VERSION, main as queryMain, normalizeQueryError } from "../scripts/query.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function makeTempDir(prefix = "xsai-query-auth-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

async function withEnv(key, value, fn) {
  const prev = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
}

test("query 接入 runtime.authorizedRequest：401 识别、403 scope_required 与非权限 403 区分、缓存过期自愈", async () => {
  const dir = makeTempDir();
  await withEnv("XSAI_QUERY_STATE_DIR", dir, async () => {
    await assert.rejects(() => queryMain(["auth"]), (err) => err.code === "invalid_request");

    // 1. 无状态时 auth status 如实返回 signed_out
    assert.equal((await withEnv("XSAI_DISABLE_UPDATE_CHECK", "1", () => queryMain(["auth", "status"]))).status, "signed_out");

    // 2. 逗号分隔 scopes + auth_recovery_required 如实反馈
    fs.writeFileSync(path.join(dir, "auth.json"), JSON.stringify({
      auth_base_url: "https://xsai5.xyz",
      base_url: "https://api.xsai5.xyz",
      refresh_token: "rt_q1",
      auth_recovery_required: true,
      scopes: "media.query_balance,media.list_models"
    }));
    const recStatus = await withEnv("XSAI_DISABLE_UPDATE_CHECK", "1", () => queryMain(["auth", "status"]));
    assert.equal(recStatus.status, "auth_recovery_required");
    assert.deepEqual(recStatus.scopes, ["media.query_balance", "media.list_models"]);
    assert.ok(recStatus.missing_scopes.includes("media.query_usage"));

    // 3. 401 authentication_error (code=null) 经 normalizeQueryError 转为 auth_recovery_required
    fs.writeFileSync(path.join(dir, "auth.json"), JSON.stringify({
      auth_base_url: "https://xsai5.xyz",
      base_url: "https://api.xsai5.xyz",
      refresh_token: "rt_q2",
      scopes: ["media.query_balance"]
    }));

    const fetch401 = async (url) => {
      if (String(url).endsWith("/device/token")) {
        return new Response(JSON.stringify({ access_token: "at_q", refresh_token: "rt_q3", expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: null, message: "缺少 API 密钥", type: "authentication_error" } }), { status: 401 });
    };
    await assert.rejects(
      () => queryMain(["balance"], fetch401),
      (err) => {
        assert.equal(isFatalAuthError(err), true);
        const norm = normalizeQueryError(err);
        assert.equal(norm.code, "auth_recovery_required");
        assert.match(norm.message, /node scripts\/query\.mjs auth login/);
        return true;
      }
    );

    // 4. 403 permission_error 正确变 scope_required；非权限 403 不被误导重登
    const fetchScope403 = async (url) => {
      if (String(url).endsWith("/device/token")) {
        return new Response(JSON.stringify({ access_token: "at_q2", refresh_token: "rt_q4", expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: "permission_error", message: "missing scope" } }), { status: 403 });
    };
    await assert.rejects(
      () => queryMain(["balance"], fetchScope403),
      (err) => {
        assert.equal(err.code, "scope_required");
        const norm = normalizeQueryError(err);
        assert.equal(norm.code, "scope_required");
        assert.match(norm.message, /node scripts\/query\.mjs auth login/);
        return true;
      }
    );

    const fetchAccount403 = async (url) => {
      if (String(url).endsWith("/device/token")) {
        return new Response(JSON.stringify({ access_token: "at_q3", refresh_token: "rt_q5", expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { code: "account_suspended", message: "账户被限制" } }), { status: 403 });
    };
    await assert.rejects(
      () => queryMain(["balance"], fetchAccount403),
      (err) => {
        assert.equal(isScopeError(err), false);
        assert.equal(err.code, "account_suspended");
        assert.equal(normalizeQueryError(err).message, "查询服务暂时不可用，请稍后重试。");
        return true;
      }
    );

    // 5. 正常请求命中内存缓存，并在缓存 token 偶发 401 时自动刷新重试一次
    fs.writeFileSync(path.join(dir, "auth.json"), JSON.stringify({
      auth_base_url: "https://xsai5.xyz",
      base_url: "https://api.xsai5.xyz",
      refresh_token: "rt_step5",
      scopes: ["media.query_balance"]
    }));
    let tokenCalls = 0;
    let balanceCalls = 0;
    const retry401Fetch = async (url) => {
      const href = String(url);
      if (href.endsWith("/device/token")) {
        tokenCalls += 1;
        return new Response(JSON.stringify({ access_token: `at_${tokenCalls}`, refresh_token: `rt_${tokenCalls}`, expires_in: 3600 }), { status: 200 });
      }
      balanceCalls += 1;
      if (balanceCalls === 2) {
        return new Response(JSON.stringify({ error: { code: "expired_token", message: "stale cache" } }), { status: 401 });
      }
      return new Response(JSON.stringify({ data: { balance_cny: 88.5 } }), { status: 200 });
    };
    const first = await queryMain(["balance"], retry401Fetch);
    assert.equal(first.balance_cny, 88.5);
    const second = await queryMain(["balance"], retry401Fetch);
    assert.equal(second.balance_cny, 88.5);
    assert.equal(tokenCalls, 2);
    assert.equal(balanceCalls, 3);
  });

  fs.rmSync(dir, { recursive: true, force: true });
});

test("query plugin-catalog.json 声明 auth=oauth 且运行时版本与文件清单完整", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "plugin-catalog.json"), "utf8"));
  assert.equal(SKILL_VERSION, pkg.version);
  assert.equal(catalog.version, pkg.version);
  assert.equal(catalog.auth, "oauth");
  assert.equal(catalog.runtime_version, "0.8.0");
  for (const rel of catalog?.install_payload?.files || []) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `清单文件缺失: ${rel}`);
  }
  assert.deepEqual(parseScopes("x, y"), ["x", "y"]);

  const rt = createExternalSkillRuntime({
    clientId: "xsai-external-skills",
    consumerClientId: "xsai-relay-skill",
    defaultBaseUrl: "https://api.xsai5.xyz",
    stateEnv: "XSAI_QUERY_STATE_DIR",
    stateName: "xsai"
  });
  assert.equal(typeof rt.handleAuthCommand, "function");
  assert.equal(typeof rt.getAuthStatus, "function");
  assert.equal(typeof rt.normalizeAuthError, "function");
  assert.equal(typeof rt.checkForUpdate, "function");
  assert.equal(typeof rt.checkUpdateStatus, "function");
  assert.equal(typeof rt.upgradeSkill, "function");
  assert.equal(typeof rt.attachUpdateNotice, "function");
});

test("query 命令行 24 小时无感版本提醒与缓存降级", async () => {
  assert.equal(isNewerVersion("1.6.0", SKILL_VERSION), true);
  assert.equal(isNewerVersion("1.0.0", SKILL_VERSION), false);

  const dir = makeTempDir("xsai-query-update-");
  let clock = 1_700_000_000_000;
  const rt = createExternalSkillRuntime({
    clientId: "xsai-external-skills",
    consumerClientId: "xsai-relay-skill",
    skillId: "xsai-relay-query-skill",
    skillVersion: SKILL_VERSION,
    skillRepository: "ly1713/xsai-relay-query-skill",
    updateCheckTtlMs: 24 * 60 * 60 * 1000,
    updateCheckTimeoutMs: 120,
    defaultBaseUrl: "https://api.xsai5.xyz",
    defaultAuthBaseUrl: "https://xsai5.xyz",
    stateEnv: "XSAI_QUERY_UPDATE_TEST_DIR",
    stateName: "xsai",
    now: () => clock
  });
  await withEnv("XSAI_QUERY_UPDATE_TEST_DIR", dir, async () => {
    await withEnv("XSAI_DISABLE_UPDATE_CHECK", undefined, async () => {
      const bal = await rt.attachUpdateNotice({ balance_cny: 10 }, {
        force: true,
        fetchImpl: async () => new Response(JSON.stringify({
          updates: [{ plugin_id: "xsai-relay-query-skill", current_version: SKILL_VERSION, latest_version: "1.6.0" }]
        }), { status: 200 })
      });
      assert.equal(bal.balance_cny, 10);
      assert.equal(bal.update_notice.latest_version, "1.6.0");
      assert.equal(bal.update_notice.release_url, "https://github.com/ly1713/xsai-relay-query-skill/releases/tag/v1.6.0");

      const cached = await rt.checkForUpdate({ fetchImpl: async () => { throw new Error("should use cache"); } });
      assert.equal(cached.latest_version, "1.6.0");

      const checkRes = await rt.checkUpdateStatus({
        fetchImpl: async () => new Response(JSON.stringify({
          updates: [{ plugin_id: "xsai-relay-query-skill", current_version: SKILL_VERSION, latest_version: "1.6.0" }]
        }), { status: 200 })
      });
      assert.equal(checkRes.status, "update_available");

      clock += 24 * 60 * 60 * 1000 + 1;
      const errSilent = await rt.checkForUpdate({ force: true, fetchImpl: async () => { throw new TypeError("net down"); } });
      assert.equal(errSilent, null);
    });
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
