#!/usr/bin/env node
import process from "node:process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createExternalSkillRuntime } from "../runtime/runtime.mjs";

const CLIENT_ID = "xsai-external-skills";
const CONSUMER_CLIENT_ID = "xsai-relay-skill";
const BASE_URL = process.env.XSAI_QUERY_BASE_URL || "https://api.xsai5.xyz";
const AUTH_BASE_URL = process.env.XSAI_QUERY_AUTH_BASE_URL || "https://xsai5.xyz";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWED = new Set(["models", "balance", "usage", "rankings", "requests", "errors", "help", "auth"]);
// 只读查询套件需要的全部权限;不带 --scope 时按这个申请,否则用户第一次
// 查余额就会撞 403 而不得不重新授权一遍。
const FULL_SCOPES = ["media.list_models", "media.read_capabilities", "media.query_balance", "media.query_usage", "media.query_rankings", "media.query_requests", "media.query_errors"];
const runtime = createExternalSkillRuntime({
  clientId: CLIENT_ID,
  consumerClientId: CONSUMER_CLIENT_ID,
  defaultBaseUrl: BASE_URL,
  defaultAuthBaseUrl: AUTH_BASE_URL,
  // 安装器写下的「客户端当时连的那对地址」就在技能根目录里。授权状态目录按这对
  // 地址命名，缺了它，开发实例里客户端写进的授权技能永远找不到。
  configDir: ROOT,
  stateEnv: "XSAI_QUERY_STATE_DIR",
  stateName: "xsai",
  defaultScopes: FULL_SCOPES
});
const { readState, removeState, tokenFromRefresh, login } = runtime;

function parseQueryArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = String(argv[i]);
    if (!token.startsWith("--")) { args._.push(token); continue; }
    const body = token.slice(2); const equal = body.indexOf("=");
    if (equal >= 0) args[body.slice(0, equal)] = body.slice(equal + 1);
    else args[body] = argv[i + 1] && !String(argv[i + 1]).startsWith("--") ? argv[++i] : true;
  }
  args.command = args._[0] || "help"; args.subcommand = args._[1] || "";
  if (!ALLOWED.has(args.command) || args.command === "topup" || args.command === "pay") throw Object.assign(new Error("只支持只读查询命令"), { code: "unsupported_command" });
  return args;
}

function normalizeQueryError(error) {
  const code = String(error?.code || "query_failed").replace(/[^a-z0-9_\-]/gi, "_").slice(0, 64);
  const known = new Set(["auth_required", "auth_recovery_required", "auth_busy", "unsupported_command", "invalid_request", "invalid_scope", "scope_required", "not_found", "timeout"]);
  return { code, message: known.has(code) ? String(error.message || "请求失败") : "查询服务暂时不可用，请稍后重试。" };
}
async function token(fetchImpl = globalThis.fetch) { return tokenFromRefresh(await readState(), fetchImpl); }
async function request(pathname, params, fetchImpl = globalThis.fetch) {
  const accessToken = await token(fetchImpl); const url = new URL(runtime.endpoint(runtime.baseUrl(), pathname)); Object.entries(params || {}).forEach(([key, value]) => { if (value !== undefined && value !== "") url.searchParams.set(key, String(value)); });
  return runtime.fetchJson(url, { headers: { accept: "application/json", authorization: `Bearer ${accessToken}` } }, fetchImpl);
}
async function main(argv = process.argv.slice(2), fetchImpl = globalThis.fetch) {
  const args = parseQueryArgs(argv);
  if (args.command === "help") return { usage: "xsai-query auth|models|balance|usage|rankings|requests|errors" };
  if (args.command === "auth" && args.subcommand === "login") return login(args, fetchImpl);
  if (args.command === "auth" && args.subcommand === "status") { const state = await readState(); const scopes = Array.isArray(state?.scopes) ? state.scopes : String(state?.scopes || "").split(/\s+/).filter(Boolean); return state ? { status: "configured", scopes } : { status: "signed_out" }; }
  if (args.command === "auth" && args.subcommand === "logout") { await removeState(); return { status: "signed_out" }; }
  if (args.command === "models") return request("/v1/models", {}, fetchImpl);
  const paths = { balance: "/v1/relay/query/balance", usage: "/v1/relay/query/usage", rankings: "/v1/relay/query/rankings", requests: "/v1/relay/query/requests", errors: "/v1/relay/query/errors" };
  const params = args.command === "usage" || args.command === "rankings" ? { range: args.range || "30d" } : args.command === "requests" ? { days: args.days || 30, limit: args.limit || 50, before: args.before } : { limit: args.limit || 50 };
  return (await request(paths[args.command], params, fetchImpl)).data;
}
export { main, normalizeQueryError, parseQueryArgs };
// 入口判断必须走 pathToFileURL：`file://${process.argv[1]}` 只在「纯 ASCII、无空格、
// POSIX 绝对路径」下才碰巧成立。含空格或中文时 import.meta.url 是百分号编码的
// (%20)，Windows 上 argv[1] 是 C:\... 而 import.meta.url 是 file:///C:/... ——
// 两种情况都不相等，main() 一行不执行、退出码还是 0，技能表现为「静默失效」。
function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try { return import.meta.url === pathToFileURL(entry).href; } catch { return false; }
}
export { isDirectRun };
if (isDirectRun()) {
  main()
    .then((result) => process.stdout.write(`${JSON.stringify(result)}\n`))
    .catch((error) => {
      process.stderr.write(`${JSON.stringify(normalizeQueryError(error))}\n`);
      process.exitCode = 1;
    });
}
