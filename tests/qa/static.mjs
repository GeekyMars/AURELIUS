/** Offline release-artifact checks; run after npm run build. */
import { strict as assert } from 'node:assert';
import { readdir, readFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { test } from 'node:test';
const base=fileURLToPath(new URL('../../dist/', import.meta.url));
const html=await readFile(path.join(base,'index.html'),'utf8').catch(()=>{throw Error('No dist/index.html. Run npm run build first.');});
const walk=async(dir)=> (await Promise.all((await readdir(dir,{withFileTypes:true})).map(async x=>x.isDirectory()?walk(path.join(dir,x.name)):[path.join(dir,x.name)]))).flat();
const files=await walk(base);
const URLBASE='https://example.invalid/AURELIUS/';
const links=Array.from(html.matchAll(/<(?:script|link|img|source)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi),m=>m[1]);
function deployed(rel) {const url=new URL(rel,URLBASE);assert.equal(url.origin,'https://example.invalid',`external boot resource: ${rel}`);assert.ok(url.pathname.startsWith('/AURELIUS/'),`resource escapes Pages subpath: ${rel}`);return path.join(base,decodeURIComponent(url.pathname.slice('/AURELIUS/'.length)));}
await test('Production entry supports a clean mobile viewport, accessible name and no inline data export',()=>{assert.match(html,/<html\b[^>]*lang=["']ru["']/i);assert.match(html,/name=["']viewport["']/i);assert.match(html,/<title>[^<]+<\/title>/i);assert.match(html,/<script[^>]+type=["']module["']/);assert.doesNotMatch(html,/<iframe|<embed\b|\blocalStorage\s*\./i);});
await test('Every boot resource resolves inside the deployed project subpath',async()=>{assert.ok(links.length);for(const rel of links){if(rel.startsWith('data:'))continue;const dest=deployed(rel);assert.ok((await lstat(dest)).isFile(),rel);}});
await test('Published tree excludes developer state, credentials, source maps and common secret formats',async()=>{const badName=/(^|\/)(?:\.env(?:\.|\/|$)|\.git(?:\/|$)|node_modules\/|\.npmrc$|id_rsa$|.*\.(?:pem|p12|pfx|sqlite3?|map|log)$)/i;const token=/(-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{35,})/;for(const f of files){assert.ok(!badName.test(path.relative(base,f)),f);if(/\.(?:js|css|html|json|txt|svg|md)$/i.test(f))assert.doesNotMatch(await readFile(f,'utf8'),token,`credential-looking marker in ${path.basename(f)}`);}});
await test('Entrypoint does not eagerly request cinema resources',()=>{for(const rel of links){assert.doesNotMatch(rel,/(?:\.gl[bt]f|\.glb|\.ktx2|\.hdr|\.exr|\.wasm|\/cinema|\/sandfield|\/desertbackdrop|\/desert|\/dune|\/three|\/r3f|\/fiber)/i,rel);}assert.ok(files.filter(x=>x.endsWith('.js')).length>=3,'Expected separate ambient and 3D renderer chunks');});
await test('Public assets survive the production build byte-for-byte',async()=>{const pub=fileURLToPath(new URL('../../public/',import.meta.url));const assets=await walk(pub);assert.ok(assets.length,'Expected art files');for(const f of assets){const out=path.join(base,path.relative(pub,f));assert.deepEqual(await readFile(out),await readFile(f),path.relative(pub,f));}});

await test('Public entry retains same-origin CSP and no unsafe script eval',()=>{assert.match(html,/http-equiv=["']Content-Security-Policy["']/i);const policy=html.replace(/&#39;|&#x27;|&apos;/gi,"'");assert.match(policy,/script-src 'self'/);assert.doesNotMatch(policy,/script-src[^;]*'unsafe-eval'/);assert.match(policy,/connect-src 'self'/);});
