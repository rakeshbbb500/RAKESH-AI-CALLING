import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SARVAM_KEY = Deno.env.get("SARVAM_API_KEY") ?? "";
const EXOTEL_KEY = Deno.env.get("EXOTEL_API_KEY") ?? "";
const EXOTEL_TOKEN = Deno.env.get("EXOTEL_API_TOKEN") ?? "";
const EXOTEL_ACCOUNT = Deno.env.get("EXOTEL_ACCOUNT_SID") ?? "";
const EXOTEL_CALLER_ID = Deno.env.get("EXOTEL_CALLER_ID") ?? "";

const EXOTEL_API_BASE = (Deno.env.get("EXOTEL_API_BASE") ?? "https://api.exotel.com").replace(/\/$/, "");
const STREAM_TOKEN = Deno.env.get("EXOTEL_STREAM_TOKEN") ?? "";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, GET, OPTIONS" } });

function need(...values: string[]) { return values.every((v) => !!v && v.trim().length > 0); }
function dbHeaders() { return { apikey: SERVICE_KEY, authorization: `Bearer ${SERVICE_KEY}`, "content-type": "application/json" }; }
async function db(path: string, init: RequestInit = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...dbHeaders(), ...(init.headers ?? {}) } });
  const body = await response.text();
  if (!response.ok) throw new Error(`Database request failed (${response.status}): ${body.slice(0, 500)}`);
  return body ? JSON.parse(body) : null;
}
async function authenticatedUser(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !ANON_KEY) return null;
  const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, authorization: auth } });
  if (!response.ok) return null;
  return await response.json();
}
function e164(input: string) {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return `+${digits}`;
  return "";
}
function basicAuth() { return `Basic ${btoa(`${EXOTEL_KEY}:${EXOTEL_TOKEN}`)}`; }

async function startCall(req: Request) {
  const user = await authenticatedUser(req);
  if (!user?.id) return json({ error: "Sign in to the dashboard first." }, 401);
  if (!need(SARVAM_KEY, EXOTEL_KEY, EXOTEL_TOKEN, EXOTEL_ACCOUNT, EXOTEL_CALLER_ID, STREAM_TOKEN)) {
    return json({ error: "Calling provider secrets are not configured in Supabase yet." }, 503);
  }
  const input = await req.json();
  const consentId = String(input.consent_id ?? "");
  const phone = e164(String(input.phone ?? ""));
  if (!consentId || !phone) return json({ error: "A valid phone number and consent record are required." }, 400);

  const consentRows = await db(`voice_call_consents?id=eq.${encodeURIComponent(consentId)}&owner_id=eq.${encodeURIComponent(user.id)}&select=id,phone_e164,opted_in,consent_at,opted_out_at`);
  const consent = consentRows?.[0];
  if (!consent || consent.phone_e164 !== phone || consent.opted_in !== true || !consent.consent_at || consent.opted_out_at) {
    return json({ error: "No valid, active consent record exists for this number. Do not call." }, 403);
  }

  const sessions = await db("call_sessions", {
    method: "POST",
    headers: { prefer: "return=representation" },
    body: JSON.stringify([{
      owner_id: user.id,
      consent_id: consent.id,
      phone_number: phone,
      status: "queued",
      script_one_snapshot: String(input.script_one ?? "").slice(0, 2000),
      script_two_snapshot: String(input.script_two ?? "").slice(0, 4000),
      business_knowledge_snapshot: String(input.business_knowledge ?? "").slice(0, 8000)
    }])
  });
  const session = sessions?.[0];
  if (!session?.id) throw new Error("Could not create call session.");

  const streamUrl = `${SUPABASE_URL.replace("https://", "wss://")}/functions/v1/rakesh-ai-call?mode=stream&token=${encodeURIComponent(STREAM_TOKEN)}&sample-rate=8000&session_id=${encodeURIComponent(session.id)}`;
  const form = new FormData();
  form.set("From", phone);
  form.set("CallerId", EXOTEL_CALLER_ID);
  form.set("StreamUrl", streamUrl);
  form.set("StreamType", "bidirectional");
  form.set("TimeLimit", "180");
  form.set("CustomField", `session_id=${session.id}`);
  form.set("StatusCallback", `${SUPABASE_URL}/functions/v1/rakesh-ai-call?mode=status&token=${encodeURIComponent(STREAM_TOKEN)}`);
  form.append("StatusCallbackEvents[]", "terminal");
  form.append("StatusCallbackEvents[]", "answered");
  const response = await fetch(`${EXOTEL_API_BASE}/v1/Accounts/${encodeURIComponent(EXOTEL_ACCOUNT)}/Calls/connect`, {
    method: "POST",
    headers: { authorization: basicAuth() },
    body: form
  });
  const text = await response.text();
  if (!response.ok) {
    await db(`call_sessions?id=eq.${session.id}`, { method: "PATCH", body: JSON.stringify({ status: "failed", summary: `Exotel API error ${response.status}` }) });
    return json({ error: `Exotel could not start the call (HTTP ${response.status}). Check Exotel account, caller ID, and Voicebot flow.`, detail: text.slice(0, 500) }, 502);
  }
  const callId = text.match(/<(?:Sid|CallSid)>([^<]+)<\//i)?.[1] ?? null;
  if (callId) await db(`call_sessions?id=eq.${session.id}`, { method: "PATCH", body: JSON.stringify({ provider_call_id: callId }) });
  return json({ ok: true, session_id: session.id, message: "Exotel accepted the call request. Actual ringing depends on the Exotel flow and account." }, 202);
}

function wavHeader(dataLength: number) {
  const h = new ArrayBuffer(44);
  const v = new DataView(h);
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) v.setUint8(offset + i, value.charCodeAt(i)); };
  write(0, "RIFF"); v.setUint32(4, dataLength + 36, true); write(8, "WAVE"); write(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true);
  v.setUint16(34, 16, true); write(36, "data"); v.setUint32(40, dataLength, true);
  return new Uint8Array(h);
}
function concat(parts: Uint8Array[]) {
  const size = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size); let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
function fromB64(value: string) {
  const binary = atob(value); const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
function toB64(value: Uint8Array) {
  let binary = "";
  for (let i = 0; i < value.length; i += 0x8000) binary += String.fromCharCode(...value.subarray(i, i + 0x8000));
  return btoa(binary);
}
function rms(pcm: Uint8Array) {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let sum = 0; const count = Math.floor(pcm.byteLength / 2);
  for (let i = 0; i < count; i++) { const n = view.getInt16(i * 2, true); sum += n * n; }
  return count ? Math.sqrt(sum / count) : 0;
}
async function speak(socket: WebSocket, streamSid: string, text: string) {
  if (!text.trim() || socket.readyState !== WebSocket.OPEN) return;
  const response = await fetch("https://api.sarvam.ai/text-to-speech/stream", {
    method: "POST",
    headers: { "api-subscription-key": SARVAM_KEY, "content-type": "application/json" },
    body: JSON.stringify({
      text: text.slice(0, 3500), model: "bulbul:v3", speaker: "priya",
      language_code: "gu-IN", output_audio_codec: "linear16", speech_sample_rate: 8000, pace: 1.0
    })
  });
  if (!response.ok) throw new Error(`Sarvam TTS failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  const audio = new Uint8Array(await response.arrayBuffer());
  // Exotel Voicebot expects 8 kHz, mono, signed 16-bit PCM in base64 media frames.
  for (let i = 0; i < audio.length; i += 3200) {
    if (socket.readyState !== WebSocket.OPEN) break;
    const chunk = audio.subarray(i, Math.min(i + 3200, audio.length));
    if (chunk.length < 320 || chunk.length % 320 !== 0) continue;
    socket.send(JSON.stringify({ event: "media", stream_sid: streamSid, media: { payload: toB64(chunk) } }));
  }
}
async function transcribe(pcm: Uint8Array) {
  const wav = concat([wavHeader(pcm.length), pcm]);
  const form = new FormData();
  form.append("file", new Blob([wav], { type: "audio/wav" }), "caller.wav");
  form.append("model", "saaras:v4");
  form.append("language_code", "gu-IN");
  form.append("mode", "transcribe");
  const response = await fetch("https://api.sarvam.ai/speech-to-text", {
    method: "POST", headers: { "api-subscription-key": SARVAM_KEY }, body: form
  });
  if (!response.ok) throw new Error(`Sarvam STT failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  const data = await response.json();
  return String(data.transcript ?? data.text ?? "").trim();
}
async function reply(messages: {role: string; content: string}[]) {
  const response = await fetch("https://api.sarvam.ai/v1/chat/completions", {
    method: "POST", headers: { "api-subscription-key": SARVAM_KEY, "content-type": "application/json" },
    body: JSON.stringify({ model: "sarvam-105b-conversations", messages, temperature: 0.4, max_tokens: 180 })
  });
  if (!response.ok) throw new Error(`Sarvam chat failed (${response.status}): ${(await response.text()).slice(0, 300)}`);
  const data = await response.json();
  return String(data.choices?.[0]?.message?.content ?? "").trim();
}
function isNo(text: string) { return /(^|\s)(ના|નહીં|નહિ|નથી|બંધ|રોકો|બસ|no|stop|don't|do not)(\s|$)/i.test(text); }
function isYes(text: string) { return /(^|\s)(હા|હાં|ચાલે|બોલો|કહો|જરૂર|બરાબર|ઓકે|okay|yes|sure)(\s|$)/i.test(text); }
async function logMessage(callId: string, speaker: string, message: string) {
  await db("call_messages", { method: "POST", body: JSON.stringify([{ call_id: callId, speaker, message_text: message.slice(0, 4000) }]) });
}
async function updateSession(id: string, patch: Record<string, unknown>) {
  await db(`call_sessions?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
}
async function handleStream(req: Request) {
  if (!STREAM_TOKEN || new URL(req.url).searchParams.get("token") !== STREAM_TOKEN) return json({ error: "Unauthorized stream." }, 401);
  const upgrade = req.headers.get("upgrade") ?? "";
  if (upgrade.toLowerCase() !== "websocket") return json({ error: "WebSocket upgrade required." }, 400);
  const { socket, response } = Deno.upgradeWebSocket(req);
  let streamSid = "";
  let sessionId = "";
  let session: any = null;
  let consentAccepted = false;
  let unclearCount = 0;
  let audioParts: Uint8Array[] = [];
  let silenceMs = 0;
  let speaking = false;
  let transcript = "";
  const conversation: {role: string; content: string}[] = [];
  const flushUtterance = async () => {
    if (!audioParts.length) return;
    const audio = concat(audioParts); audioParts = []; silenceMs = 0; speaking = false;
    if (audio.length < 3200) return;
    const words = await transcribe(audio);
    if (!words) return;
    transcript += `\nગ્રાહક: ${words}`;
    await logMessage(sessionId, "customer", words);
    if (!consentAccepted) {
      if (isNo(words)) {
        await updateSession(sessionId, { status: "declined", consent_result: "no", ended_at: new Date().toISOString(), transcript_text: transcript });
        const bye = "બરાબર, આપનો સમય આપવા બદલ આભાર. હવે હું કોલ બંધ કરું છું. આપનો દિવસ શુભ રહે.";
        await logMessage(sessionId, "assistant", bye); await speak(socket, streamSid, bye); socket.close();
        return;
      }
      if (isYes(words)) {
        consentAccepted = true;
        await updateSession(sessionId, { status: "in_progress", consent_result: "yes", started_at: new Date().toISOString() });
        const opening = session.script_two_snapshot || "અમે RAKESH BARAIYA BUSINESS તરફથી વેબસાઇટ અને મોબાઇલ એપ્લિકેશન બનાવીએ છીએ. આપના વ્યવસાય માટે કઈ પ્રકારની ડિજિટલ સેવા ઉપયોગી થઈ શકે તે સમજવા માંગીએ છીએ.";
        conversation.push({ role: "assistant", content: opening });
        transcript += `\nસહાયક: ${opening}`;
        await logMessage(sessionId, "assistant", opening); await speak(socket, streamSid, opening);
        return;
      }
      unclearCount++;
      const ask = unclearCount > 1
        ? "તમારો જવાબ સ્પષ્ટ સંભળાયો નથી. હું અત્યારે કોલ બંધ કરું છું. આભાર."
        : "શું હું બે મિનિટ વાત આગળ વધારી શકું? કૃપા કરીને હા અથવા ના કહો.";
      await logMessage(sessionId, "assistant", ask); await speak(socket, streamSid, ask);
      if (unclearCount > 1) { await updateSession(sessionId, { status: "declined", consent_result: "unclear", ended_at: new Date().toISOString() }); socket.close(); }
      return;
    }
    if (isNo(words) && /(કોલ|વાત|બંધ|રોકો|નહીં|નહિ|stop|don't|do not)/i.test(words)) {
      const bye = "બરાબર, હવે વાત બંધ કરું છું. આપનો આભાર અને દિવસ શુભ રહે.";
      await logMessage(sessionId, "assistant", bye); await speak(socket, streamSid, bye);
      transcript += `\nસહાયક: ${bye}`;
      await updateSession(sessionId, { status: "completed", ended_at: new Date().toISOString(), transcript_text: transcript });
      socket.close(); return;
    }
    conversation.push({ role: "user", content: words });
    const answer = await reply([
      { role: "system", content: `તમે RAKESH BARAIYA Application & Website Developer ની ગુજરાતી મહિલા AI Receptionist છો. તમે સ્પષ્ટ રીતે AI તરીકે ઓળખ આપી છે. માત્ર ગુજરાતી ભાષામાં ટૂંકા, સ્વાભાવિક, ફોન પર બોલી શકાય એવા જવાબ આપો. ક્યારેય ખોટી કિંમત, ખાતરી, અનુભવ કે સુવિધા ન બનાવો. માહિતી ન હોય તો કહો કે રાકેશભાઈ પાછા સંપર્ક કરશે. ગ્રાહક ના કહે, stop કહે, અથવા વાત બંધ કરવા કહે તો તરત નમ્રતાથી સમાપ્ત કરો. ગ્રાહકના પ્રશ્નનો જવાબ આપો અને દબાણ ન કરો. બિઝનેસ માહિતી: ${session.business_knowledge_snapshot || "વેબસાઇટ ડેવલપમેન્ટ, એન્ડ્રોઇડ એપ, UI/UX ડિઝાઇન, બિઝનેસ મેનેજમેન્ટ સોફ્ટવેર અને WhatsApp ઓટોમેશન."}. મુખ્ય સ્ક્રિપ્ટ: ${session.script_two_snapshot || ""}` },
      ...conversation.slice(-10)
    ]);
    if (!answer) return;
    conversation.push({ role: "assistant", content: answer });
    transcript += `\nસહાયક: ${answer}`;
    await logMessage(sessionId, "assistant", answer);
    await updateSession(sessionId, { transcript_text: transcript });
    await speak(socket, streamSid, answer);
  };

  socket.onmessage = async (event) => {
    try {
      const data = JSON.parse(String(event.data));
      if (data.event === "connected") {\n        return;\n      } else if (data.event === "start") {
        streamSid = data.start?.stream_sid ?? data.stream_sid ?? "";
        const custom = data.start?.custom_parameters ?? {};
        sessionId = new URL(req.url).searchParams.get("session_id") ?? custom.session_id ?? custom.CustomField?.match?.(/session_id=([0-9a-f-]+)/i)?.[1] ?? "";
        if (!sessionId) { socket.close(1008, "missing session id"); return; }
        const rows = await db(`call_sessions?id=eq.${encodeURIComponent(sessionId)}&select=*`);
        session = rows?.[0];
        if (!session) { socket.close(1008, "unknown session"); return; }
        const greeting = "નમસ્તે, હું RAKESH BARAIYA ની મહિલા AI Receptionist બોલું છું. આ એક AI દ્વારા કરવામાં આવતો કોલ છે. શું હું આપની સાથે બે મિનિટ વાત કરી શકું? આપ વાત ન કરવા માંગતા હો તો ના કહી શકો છો.";
        transcript = `સહાયક: ${greeting}`;
        await logMessage(sessionId, "assistant", greeting);
        await speak(socket, streamSid, greeting);
      } else if (data.event === "media" && sessionId) {
        const chunk = fromB64(data.media?.payload ?? "");
        const level = rms(chunk);
        if (level > 420) { speaking = true; silenceMs = 0; audioParts.push(chunk); }
        else if (speaking) { audioParts.push(chunk); silenceMs += Math.round(chunk.length / 16); }
        if (speaking && silenceMs >= 700) await flushUtterance();
        if (audioParts.reduce((n, p) => n + p.length, 0) > 240000) await flushUtterance();
      } else if (data.event === "stop") {
        if (sessionId) await updateSession(sessionId, { status: "completed", ended_at: new Date().toISOString(), transcript_text: transcript });
        socket.close();
      }
    } catch (error) {
      console.error("Voicebot event error:", error);
      if (sessionId) await updateSession(sessionId, { status: "failed", ended_at: new Date().toISOString(), summary: String(error).slice(0, 500), transcript_text: transcript });
      if (socket.readyState === WebSocket.OPEN) socket.close(1011, "voicebot error");
    }
  };
  socket.onerror = (event) => console.error("Exotel websocket error:", event);
  socket.onclose = () => {
    if (sessionId && session) updateSession(sessionId, { status: "completed", ended_at: new Date().toISOString(), transcript_text: transcript }).catch((e) => console.error(e));
  };
  // Keep the Edge Function worker alive for the lifetime of the Exotel stream.
  const closed = new Promise<void>((resolve) => { socket.addEventListener("close", () => resolve(), { once: true }); });
  // @ts-ignore Supabase Edge Runtime extension.
  EdgeRuntime.waitUntil(closed);
  return response;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, GET, OPTIONS" } });
  const url = new URL(req.url);
  if (url.searchParams.get("mode") === "stream") return await handleStream(req);
  if (url.searchParams.get("mode") === "status") {
    if (!STREAM_TOKEN || url.searchParams.get("token") !== STREAM_TOKEN) return json({ error: "Unauthorized callback." }, 401);
    const form = await req.text();
    const values = new URLSearchParams(form);
    const custom = values.get("CustomField") ?? "";
    const id = custom.match(/session_id=([0-9a-f-]+)/i)?.[1] ?? "";
    if (id) {
      const status = (values.get("Status") ?? values.get("CallStatus") ?? "").toLowerCase();
      const mapped = status.includes("no-answer") ? "no_answer" : status.includes("busy") ? "no_answer" : status.includes("fail") ? "failed" : status.includes("complete") ? "completed" : status.includes("progress") ? "in_progress" : "ringing";
      await updateSession(id, { status: mapped });
    }
    return new Response("OK", { status: 200 });
  }
  if (req.method !== "POST") return json({ service: "RAKESH AI CALLING", status: "ready", routes: ["POST / (action=start)", "WSS ?mode=stream", "POST ?mode=status"] });
  try {
    const input = await req.clone().json();
    if (input.action === "start") return await startCall(req);
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("Call API error:", error);
    return json({ error: String(error).slice(0, 500) }, 500);
  }
});
