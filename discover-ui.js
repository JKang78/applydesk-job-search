import {settings} from "./watch.js";
import {parseRepo,validateConfig} from "./discovery.js";
const $=id=>document.getElementById(id);
const lists=["titles","prefer","exclude","locations"];
let loaded;
function status(entry) {
  if(!entry) {$("status").textContent="Your first search is ready to run.";return;}
  const when=new Date(entry.at).toLocaleString();
  $("status").textContent=entry.error ? when+" · "+entry.error : when+" · "+entry.matches+" matches · "+entry.added+" added to your queue."+(entry.failed.length?" Unavailable boards: "+entry.failed.join(", "):"");
}
$("source").onchange=()=>{$("git").hidden=$("source").value!=="repo";};
async function init(){
  loaded=await settings();
  for(const key of lists) $(key).value=loaded.config[key].join(", ");
  $("boards").value=loaded.config.boards.join("\n");$("source").value=loaded.repo?"repo":"boards";$("source").onchange();
  $("repo").value=loaded.repo;$("token").value=loaded.token;$("enabled").checked=loaded.enabled;$("behavior").value=loaded.mode;
  status((await chrome.storage.local.get("discoveryStatus")).discoveryStatus);
}
async function save() {
  const config=Object.fromEntries(lists.map(k=>[k,$(k).value.split(",").map(v=>v.trim()).filter(Boolean)]));
  config.boards=$("boards").value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  const useRepo=$("source").value==="repo",repo=useRepo?parseRepo($("repo").value):"";
  if(useRepo&&!repo) throw Error("Enter the repository that publishes your matches.");
  const watch={config:validateConfig(config),enabled:$("enabled").checked,mode:$("behavior").value,repo,token:useRepo?$("token").value.trim():""};
  if(watch.enabled && watch.mode==="send" && JSON.stringify(watch)!==JSON.stringify(loaded) &&
    !confirm("Enable automatic submission to employers matching this search? Up to three completed applications can be sent per five-minute check.")) return false;
  await chrome.storage.local.set({watch});loaded=watch;return true;
}
$("settings").onsubmit=async e=>{
  e.preventDefault();try{if(await save()) $("notice").textContent="Search saved.";}catch(err){$("notice").textContent=err.message;}
};
$("now").onclick=async()=>{
  if(!$("settings").reportValidity())return;
  $("now").disabled=true;
  try{if(!await save())return;$("status").textContent="Checking for matching positions…";
    const reply=await chrome.runtime.sendMessage({type:"scan"});
    if(reply?.error)throw Error(reply.error);if(reply?.status)status(reply.status);
  }catch(err){$("status").textContent=err.message;}finally{$("now").disabled=false;}
};
chrome.storage.onChanged.addListener((c,area)=>{if(area==="local" && c.discoveryStatus)status(c.discoveryStatus.newValue);});
init().catch(err=>{$("status").textContent=err.message;});
