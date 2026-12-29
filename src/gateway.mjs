import http from "node:http";
import {timingSafeEqual} from "node:crypto";
import {dispatch} from "./ledger.mjs";
import {plan} from "./digest.mjs";

export function gateway(db,data,key,options={}) {
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw Error("Missing local header credential");
  const secret=Buffer.from(key);
  return http.createServer({requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
    res.setHeader("Content-Type","application/json");
    res.setHeader("Cache-Control","no-store");
    const deny=(status)=>{res.writeHead(status);res.end('{"error":"Delivery blocked"}')};
    const token=Buffer.from(req.headers["x-digest-key"]||"");
    if (token.length!==secret.length || !timingSafeEqual(token,secret)) return deny(403);
    if (req.method!=="POST" || !["/claim","/ack"].includes(req.url) ||
        !req.headers["content-type"]?.startsWith("application/json")) return deny(400);
    try {
      let body="";
      for await (const chunk of req) {
        body+=chunk.toString("utf8");
        if (body.length>2048) return deny(413);
      }
      const input=JSON.parse(body);
      if (req.url==="/claim") plan(Date.now(),{enabled:true,scheduled:true,recipient:input.recipient},"production");
      if (input.offline!==undefined) return deny(400);
      const result=dispatch(db,data,req.url.slice(1),input,Date.now(),options.limit);
      res.end(JSON.stringify(result));
    } catch {deny(409)}
  });
}
