const $ = (id) => document.getElementById(id);
const toast = (message) => {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => el.classList.remove("show"), 2600);
};
const views = { call: ["view-call", "New Call"], history: ["view-history", "Call History"], settings: ["view-settings", "Agent Settings"] };
document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((item) => item.classList.remove("active"));
    document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
    button.classList.add("active");
    const [viewId, title] = views[button.dataset.view];
    $(viewId).classList.add("active");
    $("page-title").textContent = title;
  });
});
const draftKeys = ["phone", "script-one", "script-two"];
$("save-draft").addEventListener("click", () => {
  const draft = Object.fromEntries(draftKeys.map((key) => [key, $(key).value]));
  localStorage.setItem("rakesh-ai-call-draft", JSON.stringify(draft));
  toast("Script draft આ બ્રાઉઝરમાં સેવ થઈ ગઈ.");
});
try {
  const draft = JSON.parse(localStorage.getItem("rakesh-ai-call-draft") || "null");
  if (draft) draftKeys.forEach((key) => { if (typeof draft[key] === "string") $(key).value = draft[key]; });
} catch { /* Ignore invalid local draft data. */ }
$("save-settings").addEventListener("click", () => {
  const settings = { businessName: $("business-name").value.trim(), businessInfo: $("business-info").value.trim(), language: $("voice-language").value };
  localStorage.setItem("rakesh-ai-agent-settings", JSON.stringify(settings));
  $("settings-note").textContent = "Settings આ બ્રાઉઝરમાં સેવ થઈ છે. Supabase sync હજી સેટ કરવાનું બાકી છે.";
  toast("Agent settings draft સેવ થઈ.");
});
try {
  const settings = JSON.parse(localStorage.getItem("rakesh-ai-agent-settings") || "null");
  if (settings) { $("business-name").value = settings.businessName || ""; $("business-info").value = settings.businessInfo || ""; $("voice-language").value = settings.language || "gu-IN"; }
} catch { /* Ignore invalid local settings. */ }
$("call-button").addEventListener("click", () => toast("Calling provider હજી કનેક્ટ નથી. વાસ્તવિક કોલ શરૂ થયો નથી."));
$("refresh-history").addEventListener("click", () => toast("History માટે Supabase connection હજી સેટ કરવાનું બાકી છે."));
$("phone").addEventListener("input", (event) => { event.target.value = event.target.value.replace(/\\D/g, "").slice(0, 10); });