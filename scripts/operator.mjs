import fs from "node:fs";
import {connect,load,dispatch,importHistory,stageHistory} from "../src/ledger.mjs";
import {gateway} from "../src/gateway.mjs";

const [action,file,arg]=process.argv.slice(2);
if (!file || !["stage","import","serve","pending","resolve"].includes(action)) throw Error("Use stage, import, serve, pending or resolve with a private ledger path");
if (action!=="stage" && action!=="import" && !fs.existsSync(file)) throw Error("Missing ledger");
const data=load();
const db=connect(file);
if (action==="stage") {
  stageHistory(db,JSON.parse(fs.readFileSync(arg)));
  console.log("HOLD. Distinct exclusions:",db.prepare("SELECT count(*) AS total FROM seen").get().total);
} else if (action==="import") {
  importHistory(db,JSON.parse(fs.readFileSync(arg)),data.release);
  console.log("Imported exclusions for",data.release);
} else if (action==="pending") {
  console.log(db.prepare("SELECT slot,enc,part,total,status,ticket FROM jobs WHERE status!='sent'").all());
} else if (action==="resolve") {
  const proof=JSON.parse(fs.readFileSync(arg));
  if (proof.reviewed!==true || !["sent","unsent"].includes(proof.outcome)) throw Error("Review Sent first");
  console.log(dispatch(db,data,proof.outcome==="sent"?"ack":"unsent",{...proof,offline:true,release:data.release}));
} else {
  if (process.env.DIGEST_APPROVED_RELEASE!==data.release) throw Error("No approval for this snapshot");
  gateway(db,data,process.env.DIGEST_KEY).listen(8764,"127.0.0.1");
}
if (action!=="serve") db.close();
