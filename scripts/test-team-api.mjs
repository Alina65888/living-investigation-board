// Runs the API suite against a throwaway copy of PHP server + SQLite database.
import {mkdtemp,cp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
const root=resolve(import.meta.dirname,'..'),dir=await mkdtemp(join(tmpdir(),'hq-api-suite-'));
const socket=createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
await cp(join(root,'server/public/api'),join(dir,'api'),{recursive:true,filter:path=>!/(?:config\.php|config\.deploy\.php|google-drive\.local\.php)$/.test(path)});
await writeFile(join(dir,'api/config.php'),`<?php return ['admin_email'=>'boss@example.com','db'=>['driver'=>'sqlite','path'=>${JSON.stringify(join(dir,'hq.sqlite'))}],'data_dir'=>${JSON.stringify(join(dir,'private'))}];`);
await writeFile(join(dir,'router.php'),`<?php require __DIR__.'/api/index.php';`);
const server=spawn(process.env.PHP_BINARY||'php',['-S',`127.0.0.1:${port}`,join(dir,'router.php')],{cwd:dir,stdio:['ignore','pipe','pipe']});
let serverLog='';server.stdout.on('data',data=>serverLog+=data);server.stderr.on('data',data=>serverLog+=data);server.on('error',error=>serverLog+=error.message);
try{
  const base=`http://127.0.0.1:${port}`;
  for(let n=0;;n++){try{const result=await fetch(base+'/api/me');if(result.ok)break;}catch{}if(n>=80)throw Error('PHP server failed to start: '+serverLog);await new Promise(r=>setTimeout(r,75));}
  const tests=spawn(process.execPath,['--test','server/test/api.test.mjs'],{cwd:root,env:{...process.env,BASE:base},stdio:'inherit'});
  const status=await new Promise(resolve=>tests.on('exit',resolve));if(status!==0){console.error(serverLog.slice(-6000));process.exitCode=Number.isInteger(status)?status:1;}
}finally{if(server.exitCode===null&&server.pid){const exited=new Promise(r=>server.once('exit',r));server.kill();await exited;}await rm(dir,{recursive:true,force:true});}
