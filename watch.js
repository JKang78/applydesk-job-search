import {position,profileReady,updateQueue} from "./core.js";
import {discover,readFeed,validateConfig} from "./discovery.js";
import {recoverQueue,runQueue} from "./run.js";

export const alarmName="applydesk-discovery";
export async function defaults() {
  const config=await (await fetch(chrome.runtime.getURL("search-config.json"))).json();
  return {config,enabled:false,mode:"queue",repo:"",token:""};
}
export async function settings() {
  const {watch}=await chrome.storage.local.get("watch");
  return watch || defaults();
}
export async function schedule() {
  const s=await settings();
  if(!s.enabled) {await chrome.alarms.clear(alarmName);return;}
  if(!await chrome.alarms.get(alarmName)) await chrome.alarms.create(alarmName,{delayInMinutes:0.5,periodInMinutes:5});
}
export async function scan(automatic=false) {
  return navigator.locks.request("applydesk-search",{ifAvailable:true},async lock=>{
    if(!lock) throw Error("A discovery scan is already running.");
    const s=await settings();
    if(automatic && !s.enabled) return;
    let stopped=false;
    const changed=(updates,area)=>{if(area==="local" && updates.watch) stopped=true;};
    chrome.storage.onChanged.addListener(changed);
    try{
      const config=validateConfig(s.config);
      const feed=s.repo ? await readFeed(s,config) : await discover(config);
      if(stopped) return;
      if(automatic && s.mode!=="queue") await recoverQueue();
      const imported=await updateQueue(queue=>{
        const byKey=new Map(queue.map(r=>[r.key,r]));
        const ids=[];let added=0;
        for(const j of feed.matches) {
          const posting=position(j.url);
          if(!posting) continue;
          let row=byKey.get(posting.key);
          if(!row) {
            row={...posting,id:crypto.randomUUID(),origin:"discovery",status:"queued",title:j.title,location:j.location,updated:Date.now(),note:""};
            byKey.set(posting.key,row);queue.push(row);added++;
          }else if(row.origin==="discovery" && row.status==="queued"){
            row.title=j.title;row.location=j.location;
          }
          if(row.origin==="discovery" && row.status==="queued") ids.push(row.id);
        }
        return {added,ids};
      });
      const status={at:Date.now(),matches:feed.matches.length,added:imported.added,failed:feed.failed};
      await chrome.storage.local.set({discoveryStatus:status});
      if(automatic && !stopped && ["fill","send"].includes(s.mode) && imported.ids.length){
        const {profile}=await chrome.storage.local.get("profile");
        if(profileReady(profile)){
          if(!stopped) await runQueue(imported.ids.slice(0,3),s.mode==="send",()=>stopped);
        }
      }
      return status;
    }catch(err){
      await chrome.storage.local.set({discoveryStatus:{at:Date.now(),error:err.message}});throw err;
    }finally{chrome.storage.onChanged.removeListener(changed);}
  });
}
