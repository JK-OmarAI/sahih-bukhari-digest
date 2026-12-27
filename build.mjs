import fs from "node:fs";
import {choose, plan, compose} from "./src/digest.mjs";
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
add("Manual preview","manualTrigger",1,0,0,{});
code("Preview only",220,0,"return [{json:{scheduled:false}}];");
add("Every two hours","scheduleTrigger",1.3,0,260,{rule:{interval:[{field:"hours",hoursInterval:2}]}});
code("Delivery settings",220,260,
  '// Configure locally. Keep the recipient out of version control.\n'+
  'return [{json:{scheduled:true, enabled:false, recipient:""}}];');
code("Choose number",480,110,[choose.toString(),plan.toString(),
  'const input=$input.first().json;',
  'const saved=$getWorkflowStaticData("global");',
  'const job=plan(Date.now(),input,$execution.mode,input.scheduled,saved.lastSentSlot);',
  'return job ? [{json:job}] : [];'].join("\n"));
add("Read Arabic source","httpRequest",4.4,720,110,
  {url:"={{ $json.url }}",options:{timeout:15000,response:{response:{responseFormat:"json"}}}});
code("Prepare message",950,110,compose.toString()+
  '\nreturn [{json:compose($input.first().json,$("Choose number").first().json)}];');
add("Send enabled","if",2,1180,110,{conditions:{
  options:{caseSensitive:true,leftValue:"",typeValidation:"strict"},
  conditions:[{id:"explicit-send",leftValue:"={{ $json.deliver }}",rightValue:true,
    operator:{type:"boolean",operation:"true"}}],combinator:"and"}});
add("Send via Gmail","gmail",2.2,1410,0,{resource:"message",operation:"send",
  sendTo:"={{ $json.recipient }}",subject:"={{ $json.subject }}",message:"={{ $json.html }}",
  emailType:"html",options:{appendAttribution:false}},{retryOnFail:false});
code("Record success",1640,0,[
  'if (!$input.first().json.id) throw new Error("No Gmail message ID returned");',
  'const job=$("Prepare message").first().json;',
  'const state=$getWorkflowStaticData("global");',
  'state.lastSentSlot=Math.max(state.lastSentSlot ?? -1,job.slot);',
  'return [{json:{status:"sent",number:job.number,slot:job.slot}}];'].join("\n"));
add("Preview result","noOp",1,1410,220,{});
link("Manual preview","Preview only");
link("Every two hours","Delivery settings");
for (const name of ["Preview only","Delivery settings"]) link(name,"Choose number");
link("Choose number","Read Arabic source");
link("Read Arabic source","Prepare message");
link("Prepare message","Send enabled");
link("Send enabled","Send via Gmail",0);
link("Send enabled","Preview result",1);
link("Send via Gmail","Record success");
const wf={name:"Sahih al-Bukhari | Arabic digest",active:false,nodes,connections,
  settings:{executionOrder:"v1",timezone:"UTC",executionTimeout:90,
    saveDataSuccessExecution:"none",saveDataErrorExecution:"none",saveManualExecutions:false}};
const content=JSON.stringify(wf,null,2)+"\n";
const target=new URL("./workflow.json",import.meta.url);
if(process.argv.includes("--check")){
  if(fs.readFileSync(target,"utf8")!==content)throw new Error("Run node build.mjs to update workflow.json");
}else fs.writeFileSync(target,content);


const previewNames=["Manual preview","Preview only","Choose number","Read Arabic source","Prepare message","Preview result"];
const preview={...wf,name:"Sahih al-Bukhari | Preview only",
  nodes:nodes.filter(n=>previewNames.includes(n.name)),
  connections:Object.fromEntries(previewNames.slice(0,-1).map((name,i)=>[name,{
    main:[[{node:previewNames[i+1],type:"main",index:0}]]
  }]))};
const previewFile=new URL("./preview.json",import.meta.url);
const output=JSON.stringify(preview,null,2)+"\n";
if(process.argv.includes("--check")){
  if(fs.readFileSync(previewFile,"utf8")!==output)throw new Error("Run node build.mjs to update preview.json");
}else fs.writeFileSync(previewFile,output);
