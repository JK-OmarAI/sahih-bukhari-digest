import fs from "node:fs";
import {plan,render,verify,compose} from "./src/digest.mjs";
import {load,sha} from "./src/ledger.mjs";

const data=load();
const {release,version,records}=data;
const nodes=[], connections={};
function add(name,type,typeVersion,x,y,parameters,other={}) {
  const suffix=String(nodes.length+1).padStart(12,"0");
  nodes.push({id:"7433c3fa-fb93-4dbd-9aad-"+suffix, name, type:"n8n-nodes-base."+type,
    typeVersion, position:[x,y], parameters, ...other});
}
const code=(name,x,y,jsCode)=>add(name,"code",2,x,y,{jsCode});
function link(from,to,branch=0) {
  const edges=(connections[from]??={main:[]}).main;
  (edges[branch]??=[]).push({node:to,type:"main",index:0});
}
function request(name,x,path,jsonBody) {
  add(name,"httpRequest",4.4,x,300,{method:"POST",url:"http://127.0.0.1:8764/"+path,
    authentication:"genericCredentialType",genericAuthType:"httpHeaderAuth",
    sendBody:true,specifyBody:"json",jsonBody,options:{timeout:15000,
      redirect:{redirect:{followRedirects:false}},response:{response:{responseFormat:"json"}}}},
    {retryOnFail:false});
}
const shared=[render.toString(),verify.toString()];
const demo=records.find(r=>r.id===4560) || records[0];
const samples=[demo,...records.filter(r=>r!==demo).slice(0,2)].map(row=>({
  row,version,messages:compose(row,version)
}));
add("Manual preview","manualTrigger",1,0,0,{});
code("Preview only",240,0,[...shared,
  'const samples='+JSON.stringify(samples)+';',
  'const {row,version,messages}=samples[Math.floor(Date.now()/7200000)%samples.length];',
  'verify(row,version,messages);',
  'return messages.map(m=>({json:{...m,deliver:false,id:row.id,version}}));'].join("\n"));
add("Preview result","noOp",1,480,0,{});
link("Manual preview","Preview only");
link("Preview only","Preview result");

const settings={executionOrder:"v1",timezone:"UTC",executionTimeout:90,
  saveDataSuccessExecution:"none",saveDataErrorExecution:"none",saveManualExecutions:false};
function save(name,wf) {
  const file=new URL("./"+name+".json",import.meta.url);
  const text=JSON.stringify(wf,null,2)+"\n";
  if(process.argv.includes("--check")){
    if(fs.readFileSync(file,"utf8")!==text)throw Error("Stale "+name+".json");
  }else fs.writeFileSync(file,text);
}
save("preview",{name:"Sahih al-Bukhari V2 | Preview only",active:false,nodes,connections,settings});
add("Every two hours","scheduleTrigger",1.3,0,300,{rule:{interval:[{field:"hours",hoursInterval:2}]}});
code("Delivery settings",220,300,[plan.toString(),
  'const job=plan(Date.now(),{scheduled:true,enabled:false,recipient:""},$execution.mode);',
  'return job.deliver ? [{json:{...job,release:"'+release+'"}}] : [];'].join("\n"));
request("Reserve once",460,"claim",'={{ JSON.stringify({slot:$json.slot,recipient:$json.recipient,release:$json.release}) }}');
function fingerprint(row) {
  return JSON.stringify([row.id,row.numbers,row.aliases,row.reference,row.attribution,row.grade,row.hadeeth,row.explanation]);
}
const pins=Object.fromEntries(records.map(r=>[r.id,sha(fingerprint(r))]));
code("Verify before sending",700,300,[...shared,fingerprint.toString(),
  'const input=$input.first().json;',
  'if (["sent","skipped"].includes(input.status)) return [];',
  'if(input.status==="exhausted") throw Error("Rotation exhausted. Review new sources.");',
  'const {row,version,messages,part,ticket}=input;',
  'const job=$("Delivery settings").first().json;',
  'const hash=s=>require("crypto").createHash("sha256").update(s).digest("hex");',
  'const pins='+JSON.stringify(pins)+';',
  'if(input.status!=="pending" || !job.deliver || $execution.mode!=="production" ||',
  '   job.release!==input.release || version!=="'+version+'" || hash(job.recipient)!==input.recipientHash ||',
  '   pins[row.id]!==hash(fingerprint(row)) || !Number.isSafeInteger(part) || !messages[part] || !ticket)',
  '   throw Error("FAIL: invalid release, recipient or record");',
  'verify(row,version,messages);',
  'const {subject,html}=messages[part];',
  'return [{json:{ticket,release:job.release,recipient:job.recipient,subject,html,part}}];'].join("\n"));
add("Send via Gmail","gmail",2.2,960,300,{resource:"message",operation:"send",
  sendTo:"={{ $json.recipient }}",subject:"={{ $json.subject }}",message:"={{ $json.html }}",
  emailType:"html",options:{appendAttribution:false}},{retryOnFail:false});
request("Record success",1200,"ack",
  '={{ JSON.stringify({ticket:$("Verify before sending").first(0,$runIndex).json.ticket,release:$("Delivery settings").first().json.release,id:$json.id}) }}');
link("Every two hours","Delivery settings");
link("Delivery settings","Reserve once");
link("Reserve once","Verify before sending");
link("Verify before sending","Send via Gmail");
link("Send via Gmail","Record success");
link("Record success","Verify before sending");
save("workflow",{name:"Sahih al-Bukhari V2 | Arabic digest",active:false,nodes,connections,settings});
