import {applicationPage} from "./form.js";
import {packet} from "./run.js";
const report=document.getElementById("report");
document.getElementById("try").onclick=async()=>{
  const stored=await chrome.storage.local.get(["profile","resume","answers"]);
  const data=packet(stored,"practice");
  if(!stored.profile) data.profile={first:"Alex",last:"Example",email:"alex@example.org",school:"Example University"};
  const result=await applicationPage("fill",data);
  report.textContent="Filled "+result.filled.length+" fields. "+(result.issues.length?"Still needs your input: "+result.issues.join(" · "):"Ready for your review.");
};
document.querySelector("form").onsubmit=e=>{e.preventDefault();report.textContent="Practice complete. This was a local demonstration.";};
