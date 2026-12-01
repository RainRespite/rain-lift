import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir,access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('..',import.meta.url));
const read=file=>readFile(path.join(root,file),'utf8');
const version=JSON.parse(await read('package.json')).version;

async function assetFiles(dir){
 const names=await readdir(path.join(root,dir));
 return names.filter(name=>/\.(js|html|css)$/.test(name)).map(name=>path.join(dir,name));
}

test('README, app, service worker and asset versions match package.json',async()=>{
 const app=await read('docs/app.js');
 const appVersion=app.match(/const APP_VERSION='([^']+)'/)?.[1];
 assert.equal(appVersion,version,'docs/app.js APP_VERSION');

 const sw=await read('docs/sw.js');
 const cacheVersion=sw.match(/const CACHE='rainlift-shell-v([^']+)'/)?.[1];
 assert.equal(cacheVersion,version,'docs/sw.js CACHE');

 const readme=await read('README.md');
 const readmeVersion=readme.match(/当前版本 \*\*v([0-9.]+)\*\*/)?.[1];
 assert.equal(readmeVersion,version,'README current version');

 const changelog=await read('CHANGELOG.md');
 const changelogVersion=changelog.match(/^## v([0-9.]+)/m)?.[1];
 assert.equal(changelogVersion,version,'CHANGELOG latest entry');

 for(const dir of ['docs','dist'])for(const file of await assetFiles(dir)){
  const text=await read(file);
  for(const match of text.matchAll(/\?v=(\d+\.\d+\.\d+)/g))assert.equal(match[1],version,`${file} version query`);
 }
});

test('README and CHANGELOG relative links resolve',async()=>{
 for(const file of ['README.md','CHANGELOG.md']){
  const text=await read(file);
  for(const match of text.matchAll(/\]\(([^)\s]+)\)/g)){
   const target=match[1];
   if(/^[a-z][a-z0-9+.-]*:/i.test(target)||target.startsWith('#'))continue;
   const relative=decodeURIComponent(target.split('#')[0].split('?')[0]);
   await assert.doesNotReject(access(path.join(root,relative)),`${file} links to missing ${target}`);
  }
 }
});
