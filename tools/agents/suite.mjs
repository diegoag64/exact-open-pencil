import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACP_AGENTS, AI_PROVIDERS, providerKind } from "@open-pencil/core/constants";
import { DOCUMENT_KINDS } from "@open-pencil/scene-graph";
import * as port from "../../engine/agents.mjs";

const source = process.argv[2];
const app = path => import(join(source, "src/app", path));
const upstreamStore = await app("ai/models/store.ts");
const upstreamCatalog = await app("ai/tools/catalog.ts");
const upstreamSkills = await app("ai/skills/preferences.ts");
const { providerCredentialRef } = await app("settings/credentials/migration.ts");
const { credentialKey } = await app("settings/credentials/reference.ts");

let checks = 0;
const same = (actual, expected, label) => {
  assert.deepStrictEqual(actual, expected, label);
  checks++;
};
const stored = entries => key => entries[key] ?? null;
const upstreamLoad = entries => JSON.parse(execFileSync(process.execPath, [
  fileURLToPath(new URL("upstream.mjs", import.meta.url)), source, JSON.stringify(entries),
], { encoding: "utf8" }));

const connection = (id, providerID, extra = {}) =>
  ({ id, providerID, customBaseURL: "", customAPIType: "completions", credentialProfileId: id, ...extra });
const profile = (id, connectionId, extra = {}) =>
  ({ id, name: id, connectionId, modelID: "", customModelID: "", capabilities: ["tools"], ...extra });
const curated = AI_PROVIDERS.find(p => p.id !== "openpencil" && p.models.some(m => m.capabilities?.includes("vision")));
const vision = curated.models.find(m => m.capabilities?.includes("vision"));
const planted = "sk-planted-secret";

const mixed = {
  version: 1,
  connections: [
    connection("api-1", curated.id, { apiKey: planted }),
    connection("custom-1", "openai-compatible", { customBaseURL: "http://127.0.0.1:9/v1", customAPIType: "responses" }),
    connection("acp-1", "acp:codex"),
    connection("pi-1", "harness:pi"),
    connection("cloud-1", "openpencil", { cloudWorkspaceId: "workspace" }),
  ],
  models: [
    profile("model-api", "api-1", { modelID: vision.id, capabilities: [], maxOutputTokens: 1, apiKey: planted }),
    profile("model-custom", "custom-1", { customModelID: " local ", modelID: "listed", reasoningEffort: " MAX " }),
    profile("model-acp", "acp-1", { capabilities: ["vision", "vision", "x"], agentChoices: { mode: "plan", thought_level: "" } }),
    profile("model-pi", "pi-1", { capabilities: ["vision"], harnessThinkingLevel: "high", maxOutputTokens: 1e9 }),
    profile("model-cloud", "cloud-1", { modelID: "hosted" }),
  ],
  assignments: { design: "model-api", review: "model-acp", fast: "model-pi", vision: "design" },
};
const fixtures = [
  mixed,
  null, 7, "text", [], {}, { version: 2, models: mixed.models }, { version: 1 },
  { version: 1, connections: mixed.connections, models: [] },
  { version: 1, connections: "x", models: mixed.models },
  { ...mixed, connections: [connection("", "openai"), connection("a", "unknown"), { id: "b", providerID: "openai" },
    connection("acp-1", "acp:later", { customBaseURL: 1, customAPIType: "other" })] },
  { ...mixed, assignments: null },
  { ...mixed, assignments: { design: "model-gone", review: "model-gone", fast: "design", vision: "model-custom" } },
  { ...mixed, assignments: { design: 3, review: null, vision: "model-api" } },
  { ...mixed, models: [profile("bad", "api-1"), profile("model-x", "gone"),
    profile("model-y", "custom-1", { name: 4, modelID: 4, capabilities: "tools", reasoningEffort: "none", harnessPermissionMode: "root", agentChoices: 3, maxOutputTokens: "9" })] },
];
for (const [index, fixture] of fixtures.entries()) {
  same(port.parseModelSettings(fixture), upstreamStore.parseAIModelSettings(fixture), `settings ${index}`);
}

const storageCases = [
  {},
  { "open-pencil:ai-provider": curated.id, "open-pencil:ai-model": vision.id, "open-pencil:ai-max-output-tokens": "2048" },
  { "open-pencil:ai-provider": "openai-compatible", "open-pencil:ai-custom-model": "local", "open-pencil:ai-base-url": "http://127.0.0.1:9", "open-pencil:ai-api-type": "responses", "open-pencil:ai-max-output-tokens": "many" },
  { "open-pencil:ai-provider": "removed" },
  { "open-pencil:ai-model-settings": JSON.stringify(mixed), "open-pencil:ai-provider": "openai" },
  { "open-pencil:ai-model-settings": "{broken", "open-pencil:ai-provider": "openai" },
  { "open-pencil:ai:tool-access": JSON.stringify({ render: false, export_image: false }),
    "open-pencil:ai:skills": JSON.stringify({ sources: { claude: true }, trustedFolders: { "/p": true }, extra: 1 }) },
  { "open-pencil:ai:tool-access": JSON.stringify({ render: "no" }), "open-pencil:ai:skills": "{broken" },
];
for (const [index, entries] of storageCases.entries()) {
  const upstream = upstreamLoad(entries);
  const read = stored(entries);
  same(JSON.parse(JSON.stringify(port.loadModelSettings(read))), upstream.models, `stored models ${index}`);
  same(port.parseToolOverrides(read("open-pencil:ai:tool-access")), upstream.tools, `stored tools ${index}`);
  same(port.parseSkillPreferences(read("open-pencil:ai:skills")), upstream.skills, `stored skills ${index}`);
}

const roles = ["design", "review", "fast", "vision"];
for (const [index, fixture] of fixtures.entries()) {
  const settings = port.parseModelSettings(fixture);
  if (!settings) continue;
  upstreamStore.replaceAIModelSettings(settings);
  for (const role of roles) {
    same(port.resolveModelRole(settings, role), upstreamStore.resolveAIModelRole(role), `role ${index} ${role}`);
  }
}

same(port.listProviders().map(p => p.id), [
  ...AI_PROVIDERS.filter(p => p.id !== "openpencil").map(p => p.id),
  ...ACP_AGENTS.map(agent => `acp:${agent.id}`),
], "providers");
for (const provider of port.listProviders()) same(provider.kind, providerKind(provider.id), provider.id);
same(port.listProviders().find(p => p.id === curated.id).models, curated.models, "model catalog");

const key = (providerID, profileId) => credentialKey(providerCredentialRef(providerID, profileId));
const settings = port.parseModelSettings(mixed);
const session = (id, role = "design") =>
  port.describeSession({ ...settings, assignments: { ...settings.assignments, [role]: id } }, role);
same(session("model-api"), {
  kind: "api", providerID: curated.id, modelID: vision.id, customBaseURL: "", customAPIType: "completions",
  maxOutputTokens: 1024, thinkingLevel: "default", capabilities: [...vision.capabilities],
  credential: key(curated.id, "api-1"),
}, "api session");
same(session("model-custom"), {
  kind: "api", providerID: "openai-compatible", modelID: "local", customBaseURL: "http://127.0.0.1:9/v1",
  customAPIType: "responses", maxOutputTokens: 16384, thinkingLevel: "xhigh", capabilities: ["tools"],
  credential: key("openai-compatible", "custom-1"),
}, "custom api session");
const codex = ACP_AGENTS.find(agent => agent.id === "codex");
same(session("model-acp"), {
  kind: "acp", agentID: "codex", command: codex.command, args: [...codex.args], model: "",
  agentChoices: { mode: "plan" }, capabilities: ["tools", "vision"],
}, "acp session");
same(session("model-pi"), {
  kind: "harness", adapter: "pi", sandbox: "just-bash", model: "",
  settings: { thinkingLevel: "high", permissionMode: "allow-edits" },
  credential: key("harness:pi", "pi-1"),
}, "harness session");
same(port.describeSession({ ...settings, assignments: { ...settings.assignments, review: null } }, "review"), null, "unassigned");
assert.throws(() => session("model-cloud"), { code: "deferred_to_0403" });
assert.throws(() => port.describeSession(port.parseModelSettings({
  ...mixed, connections: [connection("api-1", "acp:later")], models: [profile("model-api", "api-1")],
}), "design"), /Unknown ACP agent/);
assert.throws(() => port.describeSession(port.parseModelSettings({
  ...mixed, connections: [connection("api-1", "openai", { credentialProfileId: "../other" })],
  models: [profile("model-api", "api-1", { modelID: "m" })],
}), "design"), /Credential reference is invalid/);
checks += 3;
assert.ok(!JSON.stringify([settings, ...["model-api", "model-custom", "model-acp", "model-pi"].map(id => session(id))]).includes(planted));
checks++;

const names = upstreamCatalog.aiToolDefinitions.map(tool => tool.name);
const overrideCases = [{}, Object.fromEntries(names.map(name => [name, true])),
  Object.fromEntries(names.map((name, index) => [name, index % 2 === 0])), { unknown_tool: true }];
for (const [index, overrides] of overrideCases.entries()) {
  for (const kind of DOCUMENT_KINDS) {
    same(port.enabledToolNames(overrides, kind),
      upstreamCatalog.enabledAIToolDefinitions(overrides, kind).map(tool => tool.name), `tools ${index} ${kind}`);
  }
}

const skills = ["openpencil", "project", "agents", "claude", "builtin"].flatMap(origin => [
  { source: origin, name: "shared" },
  { source: origin, name: origin },
  { source: origin, name: "near", skillsFolder: "/p" },
]);
const none = port.parseSkillPreferences(null);
const skillCases = [
  none,
  { ...none, trustedFolders: { "/p": true } },
  { ...none, sources: { openpencil: false, agents: true, claude: true }, skills: { "agents/shared": false } },
  { ...none, sources: { agents: true }, pickedSources: { agents: true }, skills: { "agents/agents": true } },
  { ...none, trustedFolders: { "/p": true }, skills: { "project//p/near": false } },
];
for (const [index, preferences] of skillCases.entries()) {
  same(port.enabledSkillsFrom(skills, preferences),
    upstreamSkills.enabledSkillsFrom(skills, preferences), `skills ${index}`);
}

console.log(`PASS 0401 step 1: ${checks} checks, 0 skipped`);
