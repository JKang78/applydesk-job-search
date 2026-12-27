import {alarmName,schedule,scan} from "./watch.js";
chrome.runtime.onInstalled.addListener(async ({reason})=>{
  await chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
  await schedule();
  if(reason==="install") await chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(()=>schedule());
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local" && changes.watch) void schedule();});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name===alarmName)void scan(true).catch(()=>{});});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(message?.type!=="scan" || sender.url!==chrome.runtime.getURL("discover.html")) return;
  scan(false).then(status=>respond({status}),err=>respond({error:err.message}));
  return true;
});
