export const profileFields = [
  ["first", "First name", "text"], ["last", "Last name", "text"], ["email", "Email", "email"],
  ["phone", "Phone (include country code)", "tel"], ["city", "Current city", "text"],
  ["school", "University", "text"], ["degree", "Degree", "text"], ["major", "Field of study", "text"],
  ["linkedin", "LinkedIn URL", "url"], ["github", "GitHub URL", "url"], ["website", "Portfolio / website", "url"],
  ["scholar", "Google Scholar URL", "url"], ["orcid", "ORCID URL", "url"]
];
export const labels = {queued:"Queued", working:"Filling", review:"Needs review", sending:"Submitting",
  check:"Check receipt", sent:"Applied"};
export function tidy(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s*[*✱∗＊]+\s*/g," ").replace(/\s+/g," ").trim();
}
export function position(raw) {
  let u;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  let match, platform, path, key;
  if (["jobs.lever.co","jobs.eu.lever.co"].includes(u.hostname)) {
    match = u.pathname.match(/^\/([\w.-]+)\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:\/apply)?\/?$/i);
    if (!match) return null;
    platform = "Lever"; path = "/" + match[1] + "/" + match[2] + "/apply";
    key = u.origin + path.toLowerCase();
  } else if (["boards.greenhouse.io","job-boards.greenhouse.io","job-boards.eu.greenhouse.io"].includes(u.hostname)) {
    match = u.pathname.match(/^\/([\w.-]+)\/jobs\/(\d+)\/?$/);
    if (!match) return null;
    platform = "Greenhouse"; path = "/" + match[1] + "/jobs/" + match[2];
    key = (u.hostname.includes(".eu.") ? "gh-eu/" : "gh/") + match[1].toLowerCase() + "/" + match[2];
  } else return null;
  u.pathname = path; u.hash = "";
  return {key, url:u.href, platform, company:match[1], postId:match[2]};
}
export async function updateQueue(edit) {
  return navigator.locks.request("applydesk-queue", async () => {
    const {queue=[]} = await chrome.storage.local.get("queue");
    const result = edit(queue);
    await chrome.storage.local.set({queue});
    return result;
  });
}
export function profileReady(profile={}) {
  return ["first","last","email"].every(key => profile[key]?.trim());
}
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
