// Provider, model, tool and skill settings in the formats the pinned app saves (`src/app/ai`).
import { acpAgentFor, ACP_AGENTS, AI_PROVIDERS, DEFAULT_AI_MODEL, DEFAULT_AI_PROVIDER, providerKind } from "@open-pencil/core/constants";
import { ALL_TOOLS, CORE_TOOLS, isToolExposed, isToolForDocuments } from "@open-pencil/core/tools";
import { uniq } from "es-toolkit/array";
import * as v from "valibot";

const CLOUD_PROVIDER_ID = "openpencil";
const thinkingLevels = ["default", "off", "minimal", "low", "medium", "high", "xhigh"];
const defaultMaxOutputTokens = 16_384;

const providerDefinition = id => AI_PROVIDERS.find(provider => provider.id === id);
const isProviderID = value => typeof value === "string" && (providerKind(value) === "acp" || !!providerDefinition(value));
const profileModelID = profile => profile.customModelID.trim() || profile.modelID.trim();
const deferred = () => Object.assign(new Error("deferred_to_0403"), { code: "deferred_to_0403" });

export function listProviders() {
  return [
    ...AI_PROVIDERS.filter(provider => provider.id !== CLOUD_PROVIDER_ID),
    ...ACP_AGENTS.map(agent => ({ id: `acp:${agent.id}`, name: agent.name })),
  ].map(provider => ({ ...provider, kind: providerKind(provider.id) }));
}

const connectionSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  providerID: v.custom(isProviderID),
  customBaseURL: v.fallback(v.string(), ""),
  customAPIType: v.fallback(v.picklist(["completions", "responses"]), "completions"),
  credentialProfileId: v.pipe(v.string(), v.minLength(1)),
  cloudWorkspaceId: v.fallback(v.optional(v.string()), undefined),
});

const thinkingLevelSchema = v.picklist(thinkingLevels);
const agentChoiceSchema = v.fallback(v.optional(v.pipe(v.string(), v.nonEmpty())), undefined);
const capabilitySchema = v.picklist(["tools", "vision"]);

const profileSchema = v.object({
  id: v.custom(id => typeof id === "string" && id.startsWith("model-")),
  name: v.fallback(v.string(), "Model"),
  connectionId: v.string(),
  modelID: v.fallback(v.string(), ""),
  customModelID: v.fallback(v.string(), ""),
  maxOutputTokens: v.fallback(
    v.pipe(v.number(), v.finite(), v.transform(tokens => Math.min(128_000, Math.max(1024, Math.round(tokens))))),
    defaultMaxOutputTokens,
  ),
  thinkingLevel: v.optional(v.unknown()),
  harnessThinkingLevel: v.optional(v.unknown()),
  reasoningEffort: v.optional(v.unknown()),
  agentChoices: v.fallback(v.optional(v.object({
    thought_level: agentChoiceSchema,
    mode: agentChoiceSchema,
    collaboration_mode: agentChoiceSchema,
  })), undefined),
  harnessPermissionMode: v.fallback(v.optional(v.picklist(["allow-reads", "allow-edits", "allow-all"])), undefined),
  capabilities: v.fallback(
    v.pipe(v.array(v.unknown()), v.transform(values => uniq(values.filter(value => v.is(capabilitySchema, value))))),
    () => ["tools"],
  ),
});

const settingsSchema = v.object({
  version: v.literal(1),
  connections: v.fallback(v.array(v.unknown()), () => []),
  models: v.fallback(v.array(v.unknown()), () => []),
  assignments: v.fallback(v.record(v.string(), v.unknown()), () => ({})),
});

function migrateThinkingLevel({ thinkingLevel, harnessThinkingLevel, reasoningEffort }) {
  for (const value of [thinkingLevel, harnessThinkingLevel]) {
    if (v.is(thinkingLevelSchema, value)) return value;
  }
  const effort = typeof reasoningEffort === "string" ? reasoningEffort.trim().toLowerCase() : "";
  if (effort === "none") return "off";
  if (effort === "max") return "xhigh";
  return v.is(thinkingLevelSchema, effort) ? effort : "default";
}

function curatedCapabilities(providerID, modelID) {
  const provider = providerDefinition(providerID);
  const model = [...(provider?.models ?? []), ...(provider?.retiredModels ?? [])]
    .find(candidate => candidate.id === modelID);
  return model?.capabilities ? [...model.capabilities] : null;
}

function hydrateCapabilities(profile, providerID) {
  const kind = providerKind(providerID);
  if (kind !== "api") {
    return kind === "acp" && profile.capabilities.includes("vision") ? ["tools", "vision"] : ["tools"];
  }
  const curated = profile.customModelID ? null : curatedCapabilities(providerID, profile.modelID);
  return curated ? uniq(curated) : profile.capabilities;
}

export function parseModelSettings(value) {
  const stored = v.safeParse(settingsSchema, value);
  if (!stored.success) return null;
  const connections = stored.output.connections
    .map(entry => v.safeParse(connectionSchema, entry))
    .filter(result => result.success)
    .map(result => result.output);
  const models = stored.output.models.flatMap(entry => {
    const result = v.safeParse(profileSchema, entry);
    const connection = result.success && connections.find(({ id }) => id === result.output.connectionId);
    if (!connection) return [];
    const { harnessThinkingLevel, reasoningEffort, ...profile } = result.output;
    return [{
      ...profile,
      thinkingLevel: migrateThinkingLevel({ ...profile, harnessThinkingLevel, reasoningEffort }),
      capabilities: hydrateCapabilities(profile, connection.providerID),
    }];
  });
  if (!models.length) return null;

  const modelIds = new Set(models.map(profile => profile.id));
  const raw = stored.output.assignments;
  const optional = entry => entry === "design" || modelIds.has(entry) ? entry : null;
  const assignments = {
    design: modelIds.has(raw.design) ? raw.design : models[0].id,
    review: optional(raw.review),
    fast: optional(raw.fast),
    vision: optional(raw.vision),
  };
  const visionId = assignments.vision === "design" ? assignments.design : assignments.vision;
  if (!models.find(profile => profile.id === visionId)?.capabilities.includes("vision")) assignments.vision = null;
  return { version: 1, connections, models, assignments };
}

function legacyModelSettings(read) {
  const legacy = name => read(`open-pencil:${name}`);
  const storedProvider = legacy("ai-provider");
  const providerID = isProviderID(storedProvider) ? storedProvider : DEFAULT_AI_PROVIDER;
  const provider = providerDefinition(providerID);
  const modelID = legacy("ai-model") ?? provider?.defaultModel ?? DEFAULT_AI_MODEL;
  const customModelID = legacy("ai-custom-model") ?? "";
  const displayModel = profileModelID({ modelID, customModelID });
  // As pinned: a missing value is Number(null), 0, until the saved settings are parsed again.
  const maxOutputTokens = Number(legacy("ai-max-output-tokens"));
  const curated = customModelID ? null : curatedCapabilities(providerID, modelID);
  return {
    version: 1,
    connections: [{
      id: "connection-default",
      providerID,
      customBaseURL: legacy("ai-base-url") ?? "",
      customAPIType: legacy("ai-api-type") === "responses" ? "responses" : "completions",
      credentialProfileId: "default",
    }],
    models: [{
      id: "model-default",
      name: displayModel
        ? provider?.models.find(model => model.id === displayModel)?.name || displayModel
        : "Design model",
      connectionId: "connection-default",
      modelID,
      customModelID,
      maxOutputTokens: Number.isFinite(maxOutputTokens) ? maxOutputTokens : defaultMaxOutputTokens,
      thinkingLevel: "default",
      capabilities: curated ?? ["tools"],
    }],
    assignments: {
      design: "model-default",
      review: "design",
      fast: "design",
      vision: curated?.includes("vision") ? "design" : null,
    },
  };
}

function parseJSON(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** `read(key)` returns the stored string or null, as `localStorage.getItem` does. */
export function loadModelSettings(read) {
  return parseModelSettings(parseJSON(read("open-pencil:ai-model-settings"))) ?? legacyModelSettings(read);
}

export function resolveModelRole(settings, role) {
  const assignment = settings.assignments[role];
  const profileId = assignment === "design" ? settings.assignments.design : assignment;
  const profile = settings.models.find(({ id }) => id === profileId);
  if (!profile) return null;
  if (role === "design" && !profile.capabilities.includes("tools")) return null;
  if (role === "vision" && !profile.capabilities.includes("vision")) return null;
  const connection = settings.connections.find(({ id }) => id === profile.connectionId);
  return connection ? { requestedRole: role, profile, connection } : null;
}

/** The credential store key of a connection, never the secret itself. */
function credentialKey(integrationId, profileId) {
  if (![integrationId, profileId].every(segment => /^[a-z0-9._-]{1,64}$/.test(segment))) {
    throw new Error("Credential reference is invalid");
  }
  return `v1:${integrationId}:${profileId}:api-key`;
}

/** What starting a chat for `role` needs, by the kind of session it is. */
export function describeSession(settings, role) {
  const resolved = resolveModelRole(settings, role);
  if (!resolved) return null;
  const { profile, connection } = resolved;
  if (connection.providerID === CLOUD_PROVIDER_ID) throw deferred();
  const kind = providerKind(connection.providerID);
  if (kind === "acp") {
    const agent = acpAgentFor(connection.providerID);
    if (!agent) throw new Error(`Unknown ACP agent: ${connection.providerID}`);
    return {
      kind,
      agentID: agent.id,
      command: agent.command,
      args: [...agent.args],
      model: profileModelID(profile),
      agentChoices: Object.fromEntries(Object.entries(profile.agentChoices ?? {}).filter(([, value]) => value)),
      capabilities: [...profile.capabilities],
    };
  }
  if (kind === "harness") {
    return {
      kind,
      adapter: "pi",
      sandbox: "just-bash",
      model: profileModelID(profile),
      settings: {
        ...(profile.thinkingLevel !== "default" && { thinkingLevel: profile.thinkingLevel }),
        permissionMode: profile.harnessPermissionMode ?? "allow-edits",
      },
      credential: credentialKey("harness-pi", connection.credentialProfileId),
    };
  }
  return {
    kind,
    providerID: connection.providerID,
    modelID: providerDefinition(connection.providerID)?.supportsCustomModel ? profileModelID(profile) : profile.modelID,
    customBaseURL: connection.customBaseURL,
    customAPIType: connection.customAPIType,
    maxOutputTokens: profile.maxOutputTokens,
    thinkingLevel: profile.thinkingLevel,
    capabilities: [...profile.capabilities],
    credential: credentialKey(connection.providerID, connection.credentialProfileId),
  };
}

const defaultTools = new Set([
  ...CORE_TOOLS.map(tool => tool.name),
  "list_components", "list_libraries", "insert_library_component",
  "list_comments", "add_comment", "reply_to_comment", "resolve_comment",
  "list_variables", "create_collection", "create_variable", "set_variable", "bind_variable",
  "set_variable_mode", "get_variable_modes",
  "lint", "lint_fix", "export_image", "list_pages", "create_page",
  ...ALL_TOOLS.filter(tool => tool.documentKinds).map(tool => tool.name),
]);

const toolOverridesSchema = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.boolean()));

export function parseToolOverrides(raw) {
  const result = v.safeParse(toolOverridesSchema, raw);
  return result.success ? result.output : {};
}

export function enabledToolNames(overrides, documentKind) {
  return ALL_TOOLS
    .filter(tool => isToolExposed(tool, "ai") && (overrides[tool.name] ?? defaultTools.has(tool.name))
      && isToolForDocuments(tool, [documentKind]))
    .map(tool => tool.name);
}

const toggles = v.optional(v.record(v.string(), v.boolean()), {});
const skillPreferencesSchema = v.pipe(v.string(), v.parseJson(), v.object({
  sources: toggles,
  skills: toggles,
  trustedFolders: toggles,
  pickedSources: toggles,
}));
const sourcesOnByDefault = { openpencil: true, project: true, agents: false, claude: false, builtin: true };

export function parseSkillPreferences(raw) {
  const result = v.safeParse(skillPreferencesSchema, raw);
  return result.success ? result.output : { sources: {}, skills: {}, trustedFolders: {}, pickedSources: {} };
}

function isSkillEnabled({ source, name, skillsFolder }, preferences) {
  const key = skillsFolder === undefined ? `${source}/${name}` : `${source}/${skillsFolder}/${name}`;
  return (preferences.sources[source] ?? sourcesOnByDefault[source])
    && (skillsFolder === undefined || (preferences.trustedFolders[skillsFolder] ?? false))
    && (preferences.skills[key] ?? !preferences.pickedSources[source]);
}

export function enabledSkillsFrom(skills, preferences) {
  const seen = new Set();
  return skills.filter(skill => {
    if (!isSkillEnabled(skill, preferences) || seen.has(skill.name)) return false;
    seen.add(skill.name);
    return true;
  });
}
