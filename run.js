import {position, updateQueue, wait} from "./core.js";
import {applicationPage} from "./form.js";

export function scopeKey(raw) {
  if (!raw) return "";
  const job = position(raw);
  if (job) return job.key;
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password) throw Error("Use the HTTPS address of an application.");
  url.hash = "";
  return url.href;
}
export function packet(stored, key) {
  const rows = stored.answers || [];
  return {profile:stored.profile || {}, resume:stored.resume || null,
    answers:[...rows.filter(row=>row.scope===key && row.scope), ...rows.filter(row=>!row.scope)]};
}
function addresses(job) {
  const initial = new URL(job.url);
  const origins = [initial.origin];
  if (job.key.startsWith("gh/")) origins.push("https://boards.greenhouse.io","https://job-boards.greenhouse.io");
  return {company:job.company, postId:job.postId, origins:[...new Set(origins)], routes:[...new Set(origins)].map(origin=>origin+initial.pathname.replace(/\/$/,""))};
}
async function call(tabId, action, data, documentId) {
  const target = documentId ? {tabId, documentIds:[documentId]} : {tabId};
  const [frame] = await chrome.scripting.executeScript({target,func:applicationPage,args:[action,data]});
  if (!frame?.result) throw Error("The application tab changed or closed.");
  return {doc:frame.documentId,...frame.result};
}
function record(id, patch) {
  return updateQueue(queue => {
    const row = queue.find(item=>item.id===id);
    if (!row) throw Error("The position was removed.");
    Object.assign(row,patch,{updated:Date.now()});
  });
}
export async function recoverQueue() {
  return navigator.locks.request("applydesk-run",{ifAvailable:true}, async lock => {
    if (!lock) return;
    await updateQueue(queue=>{
      for (const row of queue) {
        if (row.status==="sending") Object.assign(row,{status:"check",note:"The workspace closed during submission. Check your inbox or the application tab."});
        if (row.status==="working") Object.assign(row,{status:"review",note:"Filling was interrupted. Review the open tab or requeue the position."});
      }
    });
  });
}
async function processOne(row, stored, send, stopped) {
  const target = addresses(row);
  let armed = false;
  try {
    await record(row.id,{status:"working",note:"Opening the application…"});
    const tab = await chrome.tabs.create({url:row.url,active:false});
    await chrome.storage.session.set({["tab-"+row.id]:tab.id});
    let found;
    for (let i=0;i<30 && !stopped();i++) {
      // Navigation initially exposes an empty document. Poll the page without applicant data.
      try { found=await call(tab.id,"probe",target); } catch { found=null; }
      if (found?.state==="found") break;
      await wait(400);
    }
    if (found?.state!=="found" || stopped()) {
      await record(row.id,{status:"review",note:stopped()?"Stopped before submission.":found?.issues?.join(" ") || "Open the tab and check that the position is available."});
      return;
    }
    const result = await call(tab.id,"fill",{...target,...packet(stored,row.key)},found.doc);
    const title = found.title || row.title;
    const summary = result.filled?.length ? "Filled " + result.filled.length + " fields." : "Finished checking saved answers.";
    if (result.state!=="found" || result.issues.length || !send || stopped()) {
      await record(row.id,{title,status:"review",note:summary+" "+(result.issues?.length ? "Review: "+result.issues.join(" · ") : "Ready for your review.")});
      return;
    }
    // Persist before the external click. A lost reply can never cause an automatic retry.
    await record(row.id,{title,status:"sending",note:"Waiting for the site's confirmation."});
    if (stopped()) { await record(row.id,{status:"review",note:"Stopped before submission."}); return; }
    armed=true;
    let submitted;
    try { submitted=await call(tab.id,"submit",target,found.doc); } catch { /* navigation may discard Chrome's reply */ }
    if (submitted && !submitted.clicked) {
      await record(row.id,{status:"review",note:submitted.issues?.join(" · ") || "The form changed. Review it in the tab."});
      return;
    }
    for (let i=0;i<22;i++) {
      await wait(550);
      try {
        if ((await call(tab.id,"receipt",target)).confirmed) {
          await record(row.id,{status:"sent",note:"The site displayed a submission confirmation."}); return;
        }
      } catch { /* a navigation is still settling */ }
    }
    await record(row.id,{status:"check",note:"A submit was attempted. Check the tab or your inbox before applying again."});
  } catch (error) {
    await record(row.id,{status:armed?"check":"review",note:armed?"Submission outcome unknown. Check the site or inbox.":"Review the position. "+error.message});
  }
}
export async function runQueue(ids, send, stopped) {
  return navigator.locks.request("applydesk-run",{ifAvailable:true},async lock=>{
    if (!lock) throw Error("A queue is already running in another Applydesk tab.");
    const stored = await chrome.storage.local.get(["profile","resume","answers"]);
    for (const id of ids) {
      if (stopped()) break;
      const {queue=[]} = await chrome.storage.local.get("queue");
      const row = queue.find(item=>item.id===id);
      if (row?.status==="queued") await processOne(row,stored,send,stopped);
    }
  });
}
export async function openApplication(row) {
  const key = "tab-"+row.id;
  const tabId = (await chrome.storage.session.get(key))[key];
  if (tabId) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.url && (position(tab.url)?.key===row.key || (["check","sent","sending"].includes(row.status) && addresses(row).origins.includes(new URL(tab.url).origin)))) {
        await chrome.tabs.update(tabId,{active:true});
        await chrome.windows.update(tab.windowId,{focused:true}); return;
      }
    } catch { /* a closed review tab can be reopened at the posting */ }
  }
  const tab = await chrome.tabs.create({url:row.url});
  await chrome.storage.session.set({[key]:tab.id});
}
