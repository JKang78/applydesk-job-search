import {profileFields, profileReady, position, updateQueue, tidy, labels} from "./core.js";
import {scopeKey, runQueue, openApplication, recoverQueue} from "./run.js";
const $ = id => document.getElementById(id);
const newEl = (tag, value, cls) => {
  const node=document.createElement(tag); if(value) node.textContent=value; if(cls) node.className=cls; return node;
};
let queue=[], profile={}, running=false, stopping=false, confirmedIds=[], resumeRemoved=false, noticeTimer;
function notice(message) {
  $("notice").textContent=message; clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{$("notice").textContent="";},6500);
}
function showTab() {
  const name=["positions","profile","answers"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "positions";
  document.querySelectorAll(".pane").forEach(node=>{node.hidden=node.id!==name;});
  document.querySelectorAll("nav a").forEach(a=>{if(a.hash==="#"+name) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current");});
}
window.addEventListener("hashchange",showTab);
function button(label, action) {
  const el=newEl("button",label); el.type="button";
  el.addEventListener("click",()=>Promise.resolve().then(action).catch(err=>notice(err.message))); return el;
}
function empty(title, details) {
  const box=newEl("div","","empty"); box.append(newEl("h3",title),newEl("p",details)); return box;
}
async function changeStatus(id, from, status, note) {
  await updateQueue(items=>{
    const row=items.find(r=>r.id===id && r.status===from);
    if(row) Object.assign(row,{status,note,updated:Date.now()});
  });
  await refreshQueue();
}
function renderQueue() {
  const count = status => queue.filter(r=>r.status===status).length;
  $("stat-queued").textContent=count("queued"); $("stat-review").textContent=count("review")+count("check"); $("stat-sent").textContent=count("sent");
  $("setup").hidden=profileReady(profile);
  $("run").disabled=running || !count("queued") || !profileReady(profile);
  $("run").textContent=running ? "Running…" : "Run queue"; $("stop").hidden=!running; $("mode").disabled=running;
  const root=$("jobs"); root.replaceChildren();
  const visibleQueue=queue.filter(row=>row.status!=="dismissed");
  if(!visibleQueue.length) root.append(empty("No positions yet","Add a posting link to start your application queue."));
  for(const row of visibleQueue) {
    const item=newEl("article","","job"), main=newEl("div","","job-main"), actions=newEl("div","","job-actions");
    main.append(newEl("p",[row.platform,row.company,row.location].filter(Boolean).join(" / "),"meta"),newEl("h3",row.title || "Posting "+row.postId));
    if(row.note) main.append(newEl("p",row.note));
    actions.append(newEl("span",labels[row.status] || row.status,"status "+row.status),button("Open",()=>openApplication(row)));
    if(row.status==="review" && !running) actions.append(button("Requeue",()=>changeStatus(row.id,"review","queued","Ready for a new run.")));
    if(["review","check"].includes(row.status)) actions.append(button("Mark applied",()=>changeStatus(row.id,row.status,"sent","Marked as applied by you.")));
    if(row.status==="check" && !running) actions.append(button("Requeue…",async()=>{
      if(confirm("Have you verified that the employer did not receive this application? Requeueing allows another submission.")) await changeStatus(row.id,"check","queued","You verified the earlier attempt before requeueing.");
    }));
    if(row.status==="queued"&&!running) actions.append(button("Remove",async()=>{
      await updateQueue(items=>{const i=items.findIndex(r=>r.id===row.id && r.status==="queued");if(i>=0)items[i].status="dismissed";}); await refreshQueue();
    }));
    item.append(main,actions);root.append(item);
  }
}
async function refreshQueue() {
  ({queue=[]}=await chrome.storage.local.get("queue")); renderQueue();
}
for(const [i,[key,label,type]] of profileFields.entries()) {
  const outer=newEl("label",label+(i<3?" *":"")); const input=newEl("input"); input.id="p-"+key; input.type=type; input.required=i<3;
  outer.append(input);$(i<5?"contact-fields":"other-fields").append(outer);
}
async function loadProfile() {
  const stored=await chrome.storage.local.get(["profile","resume"]); profile=stored.profile || {};
  for(const [key] of profileFields) $("p-"+key).value=profile[key] || "";
  $("resume").value="";resumeRemoved=false;
  $("file-status").textContent=stored.resume?.name || "Choose PDF";$("remove-resume").hidden=!stored.resume;renderQueue();
}
$("resume").onchange=()=>{if($("resume").files[0]){$("file-status").textContent=$("resume").files[0].name;resumeRemoved=false;}};
$("remove-resume").onclick=()=>{resumeRemoved=true;$("resume").value="";$("file-status").textContent="PDF removed when you save";$("remove-resume").hidden=true;};
async function pdfRecord(file) {
  if(file.size>4*1024*1024 || !file.name.toLowerCase().endsWith(".pdf") || !(await file.slice(0,5).text()).startsWith("%PDF-")) throw Error("Choose a PDF file up to 4 MB.");
  const base64=await new Promise((resolve,reject)=>{const r=new FileReader();r.onerror=()=>reject(Error("Could not read the PDF."));r.onload=()=>resolve(r.result.split(",")[1]);r.readAsDataURL(file);});
  return {name:file.name,base64};
}
$("profile-form").onsubmit=async e=>{
  e.preventDefault();
  try{
    const changes={profile:Object.fromEntries(profileFields.map(([key])=>[key,$("p-"+key).value.trim()]))};
    if(!profileReady(changes.profile)) throw Error("Enter a first name, last name and email.");
    if($("resume").files[0]) changes.resume=await pdfRecord($("resume").files[0]);
    else if(resumeRemoved) changes.resume=null;
    await chrome.storage.local.set(changes);await loadProfile();notice("Profile saved.");
  }catch(err){notice(err.message);}
};
async function writeAnswers(change) {
  await navigator.locks.request("applydesk-answers",async()=>{const {answers=[]}=await chrome.storage.local.get("answers");change(answers);await chrome.storage.local.set({answers});});
}
async function showAnswers() {
  const {answers=[]}=await chrome.storage.local.get("answers");const root=$("bank");root.replaceChildren();
  if(!answers.length) root.append(empty("No saved answers","Add a recurring question above to reuse your response."));
  for(const a of answers) {
    const row=newEl("article","","answer-row"),main=newEl("div","","answer-main");
    main.append(newEl("h3",a.question),newEl("p",a.answer),newEl("p",a.raw || "All positions","hint"));
    row.append(main,button("Edit",()=>{$("question").value=a.question;$("answer").value=a.answer;$("scope").value=a.raw || "";$("question").focus();
      $("answer-form").dataset.editId=a.id;}),button("Remove",async()=>{await writeAnswers(list=>{const i=list.findIndex(item=>item.id===a.id);if(i>=0)list.splice(i,1);});if($("answer-form").dataset.editId===a.id){$("answer-form").reset();delete $("answer-form").dataset.editId;}await showAnswers();}));
    root.append(row);
  }
}
$("answer-form").onsubmit=async e=>{
  e.preventDefault();
  try{
    const question=$("question").value.trim(),answer=$("answer").value.trim(),raw=$("scope").value.trim(),scope=scopeKey(raw);
    if(!question || !answer) throw Error("Enter the question and your answer.");
    const id=e.currentTarget.dataset.editId || crypto.randomUUID();
    await writeAnswers(list=>{
      const collision=list.find(a=>a.scope===scope && tidy(a.question)===tidy(question));
      const editing=list.find(a=>a.id===id);
      if(editing && collision && collision!==editing) throw Error("An answer already exists for this question and scope.");
      const fields={question,answer,raw,scope};if(editing || collision) Object.assign(editing || collision,fields);
      else list.push({...fields,id});
    });
    $("answer-form").reset();delete $("answer-form").dataset.editId;await showAnswers(); notice("Answer saved.");
  }catch(err){notice(err.message);}
};
$("show-add").onclick=()=>{$("add-error").textContent="";$("add").showModal();$("urls").focus();};
document.querySelectorAll(".cancel").forEach(b=>b.onclick=()=>b.closest("dialog").close());
$("add-form").onsubmit=async e=>{
  e.preventDefault();
  try {
    const raw=$("urls").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(!raw.length) throw Error("Paste at least one posting URL.");
    const jobs=raw.map(position);const bad=jobs.findIndex(j=>!j);
    if(bad!==-1)throw Error("Link "+(bad+1)+" must be a hosted Greenhouse or Lever position URL. For other application forms, use the extension toolbar.");
    const n=await updateQueue(items=>{let n=0;const known=new Set(items.map(r=>r.key));for(const j of jobs){if(known.has(j.key)){const old=items.find(r=>r.key===j.key);if(old.status==="dismissed"){Object.assign(old,{status:"queued",origin:"manual"});n++;}continue;}known.add(j.key);items.push({...j,id:crypto.randomUUID(),status:"queued",note:"",updated:Date.now()});n++;}return n;});
    $("urls").value="";$("add").close();await refreshQueue();notice(n ? n+" position"+(n===1?"":"s")+" added." : "These positions are already in your queue.");
  }catch(err){$("add-error").textContent=err.message;}
};
async function start(ids,send) {
  running=true;stopping=false;$("stop").disabled=false;renderQueue();
  try{await runQueue(ids,send,()=>stopping);notice(stopping?"Queue stopped.":"Queue finished.");}catch(err){notice(err.message);}
  finally{running=false;await refreshQueue();}
}
$("run").onclick=()=>{
  const ids=queue.filter(row=>row.status==="queued").map(row=>row.id);
  if($("mode").value==="send"){confirmedIds=ids;$("confirm-text").textContent="The queue contains "+ids.length+" selected position"+(ids.length===1?".":"s.");$("confirm-send").showModal();}
  else void start(ids,false);
};
$("confirm-run").onclick=()=>{$("confirm-send").close();void start(confirmedIds,true);};
$("stop").onclick=()=>{stopping=true;$("stop").disabled=true;notice("Stopping. Any submission already in progress will finish its receipt check.");};
chrome.storage.onChanged.addListener((changes,area)=>{if(area!=="local")return;if(changes.queue){queue=changes.queue.newValue || [];renderQueue();}if(changes.answers)void showAnswers();if(changes.profile){profile=changes.profile.newValue || {};renderQueue();}});
async function init(){showTab();await recoverQueue();await Promise.all([loadProfile(),refreshQueue(),showAnswers()]);}
init().catch(err=>notice(err.message));
