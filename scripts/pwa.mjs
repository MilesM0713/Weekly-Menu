import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const assets = (await readdir("dist/assets")).map((name) => "assets/" + name);
const files = [
  "index.html",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "images/kitchen.webp",
  ...assets,
];
const hash = createHash("sha256");
for (const file of files) hash.update(await readFile("dist/" + file));
const version = hash.digest("hex").slice(0, 16);
await writeFile(
  "dist/sw.js",
  `const scope=self.registration.scope;
const prefix="weekly-menu-shell:"+scope+":";
const name=prefix+${JSON.stringify(version)};
const files=${JSON.stringify(files)}.map(p=>new URL(p,scope).href);
self.addEventListener("message",e=>{if(e.data==="activate")e.waitUntil(self.skipWaiting())});
self.addEventListener("install",e=>e.waitUntil(caches.open(name).then(c=>c.addAll(files))));
self.addEventListener("activate",e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith(prefix)&&k!==name)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener("fetch",e=>{if(e.request.method!=="GET"||!e.request.url.startsWith(scope))return;
if(e.request.mode==="navigate"){e.respondWith(caches.open(name).then(c=>c.match(files[0])));return}
if(files.includes(e.request.url))e.respondWith(caches.open(name).then(async c=>(await c.match(e.request.url,{ignoreVary:true}))||fetch(e.request)))});
`,
);
