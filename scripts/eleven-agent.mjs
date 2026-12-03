// Creates or updates the ElevenLabs agent behind voice mode (VOICE_PROVIDER=elevenlabs) and its post-call webhook.
// The agent only listens and speaks: its "custom LLM" is this site's /api/voice/llm, which writes every answer.
//
//   node --env-file=<.env.local> scripts/eleven-agent.mjs <site base url> [--agent <agent id>] [--webhook]
//
// Env: ELEVENLABS_API_KEY, VOICE_LLM_SECRET (the bearer ElevenLabs sends to /api/voice/llm; any long random string,
// also set in Vercel), optional VERCEL_BYPASS (a Vercel "Protection Bypass for Automation" secret, for a protected
// preview). Without --agent it creates a new agent; with it, it updates that one in place. --webhook also creates a
// workspace webhook pointing at <base>/api/webhooks/elevenlabs and prints its secret (ELEVENLABS_WEBHOOK_SECRET).
// Prints the ids to put in Vercel: ELEVENLABS_AGENT_ID, ELEVENLABS_WEBHOOK_SECRET.

const [base, ...rest] = process.argv.slice(2);
const flag = (n) => rest.includes(n);
const arg = (n) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : undefined);
const KEY = process.env.ELEVENLABS_API_KEY, LLM_SECRET = process.env.VOICE_LLM_SECRET, BYPASS = process.env.VERCEL_BYPASS;
if (!base?.startsWith("https://") || !KEY || !LLM_SECRET) {
  console.error("usage: node --env-file=.env.local scripts/eleven-agent.mjs https://<site> [--agent <id>] [--webhook]  (needs ELEVENLABS_API_KEY, VOICE_LLM_SECRET)");
  process.exit(1);
}
const host = new URL(base).host;

/** One ElevenLabs API call; exits with the error body on failure. */
async function api(method, path, body) {
  const res = await fetch(`https://api.elevenlabs.io${path}`, { method, headers: { "xi-api-key": KEY, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) { console.error(`${method} ${path} -> ${res.status}: ${text.slice(0, 1500)}`); process.exit(1); }
  return text ? JSON.parse(text) : {};
}
/** Stores a value as a workspace secret (agents reference it by id, so it never sits in the agent config). */
const secret = async (name, value) => (await api("POST", "/v1/convai/secrets", { type: "new", name, value })).secret_id;

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const llmKey = await secret(`rag-voice-llm-${host}-${stamp}`, LLM_SECRET);
const bypass = BYPASS ? { "x-vercel-protection-bypass": { secret_id: await secret(`vercel-bypass-${host}-${stamp}`, BYPASS) } } : {};

let webhooks;
if (flag("--webhook")) {
  const w = await api("POST", "/v1/workspace/webhooks", { settings: { auth_type: "hmac", name: `rag-post-call-${host}`, webhook_url: `${base}/api/webhooks/elevenlabs`, ...(BYPASS ? { request_headers: { "x-vercel-protection-bypass": BYPASS } } : {}) } });
  webhooks = { post_call_webhook_id: w.webhook_id, events: ["transcript"] };
  console.log(`ELEVENLABS_WEBHOOK_SECRET=${w.webhook_secret}`);
}

const agent = {
  name: `RAG voice (${host})`,
  conversation_config: {
    agent: {
      first_message: "", // the visitor speaks first, as with GPT-Live
      language: "en",
      prompt: {
        prompt: "RAG, the voice of rithvik.ai. The real instructions are written by the custom LLM endpoint.",
        llm: "custom-llm",
        custom_llm: { url: `${base}/api/voice/llm`, model_id: "rag", api_key: { secret_id: llmKey }, request_headers: bypass, api_type: "chat_completions" },
        tools: [{
          type: "client", name: "site_action", expects_response: true, response_timeout_secs: 60,
          description: "Runs one of the site's tools on the visitor's page. name is the tool, args its JSON arguments.",
          parameters: { type: "object", required: ["name", "args"], properties: {
            name: { type: "string", description: "The site tool to run" },
            args: { type: "string", description: "The tool's arguments as a JSON object string" },
          } },
        }],
      },
    },
    tts: { model_id: "eleven_v4_turbo", voice_id: "cgSgspJ2msm6clMCkdW9" }, // Jessica, the default pick (lib/voice VOICES[0])
    conversation: {
      max_duration_seconds: 600, // the 10-minute cap, enforced by ElevenLabs as well as the page
      client_events: ["conversation_initiation_metadata", "audio", "interruption", "user_transcript", "agent_response", "agent_response_correction", "client_tool_call", "vad_score"],
    },
  },
  platform_settings: {
    auth: { enable_auth: true }, // conversations start only from a token /api/voice/live minted
    overrides: {
      custom_llm_extra_body: true, // the signed visitor context
      conversation_config_override: { tts: { voice_id: true, speed: true, stability: true, similarity_boost: true } },
    },
    privacy: { record_voice: false },
    ...(webhooks ? { workspace_overrides: { webhooks } } : {}),
  },
};

const id = arg("--agent");
const out = id ? await api("PATCH", `/v1/convai/agents/${id}`, agent) : await api("POST", "/v1/convai/agents/create", agent);
console.log(`ELEVENLABS_AGENT_ID=${id ?? out.agent_id}`);
