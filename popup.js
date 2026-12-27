import {profileReady} from "./core.js";
import {packet,scopeKey} from "./run.js";
import {applicationPage} from "./form.js";
document.getElementById("desk").onclick=()=>chrome.runtime.openOptionsPage();
const fill=document.getElementById("fill"), result=document.getElementById("result");
fill.onclick=async()=>{
  fill.disabled=true;result.textContent="Checking this form…";
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(!tab?.url?.startsWith("https://")) throw Error("Open an HTTPS application page first.");
    const stored=await chrome.storage.local.get(["profile","resume","answers"]);
    if(!profileReady(stored.profile)) throw Error("Open the workspace and save your applicant profile first.");
    const url=new URL(tab.url), routes=[url.origin+url.pathname.replace(/\/$/,"")];
    const exactUrl=url.origin+url.pathname+url.search;
    const [probe]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:applicationPage,args:["probe",{routes,exactUrl}]});
    if(probe.result?.state!=="found") throw Error(probe.result?.issues?.join(" ") || "No application form found.");
    const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id,documentIds:[probe.documentId]},func:applicationPage,args:["fill",{routes,exactUrl,...packet(stored,scopeKey(tab.url))}]});
    if(frame.result?.state!=="found") throw Error("The application tab changed.");
    const {filled,issues}=frame.result;result.textContent="Filled "+filled.length+" fields. "+(issues.length?"Review: "+issues.join(" · "):"Ready for you to review and submit.");
  } catch(err){result.textContent=err.message;} finally{fill.disabled=false;}
};
