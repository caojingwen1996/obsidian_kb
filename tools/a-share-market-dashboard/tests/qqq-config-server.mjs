// Exercise the dashboard handler against a temporary settings file, never the live portfolio.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, mkdir, writeFile, rm, readFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';

export async function testInvestmentServer() {
  const dir = await mkdtemp(join(tmpdir(),'qqq-config-'));
  const folder = join(dir,'tools','dashboard');
  await mkdir(join(folder,'data'),{recursive:true});
  const file = join(folder,'data','qqq-daily-investment.json');
  const enhancementFile = join(folder,'data','qqq-enhancement-strategies.json');
  await writeFile(enhancementFile,JSON.stringify({version:1,initialized:false,active:null,profiles:[]}));
  const schema = JSON.parse(await readFile(new URL('../data/qqq-daily-investment.json',import.meta.url),'utf8'));
  await writeFile(file,JSON.stringify({...schema,initialized:false,active:{name:'',units:null,useBaseline:false},
    profiles:[],rebalanceNames:[],amounts:null,holdings:null,funding:'equal'}),'utf8');
  const child = spawn('python3',['-u','-c',
    'import sys; from scripts.local_proxy import create_server; s=create_server(port=0,dashboard_path=sys.argv[1]); print(s.server_port); s.serve_forever()',
    join(folder,'dashboard.html')],{cwd:fileURLToPath(new URL('..',import.meta.url)),stdio:['ignore','pipe','inherit']});
  const lines = createInterface({input:child.stdout});
  const closed = once(child,'exit');
  try {
    const port = await Promise.race([once(lines,'line').then(([line])=>Number(line)),closed.then(()=>{throw Error('配置测试服务启动失败');})]);
    const url = 'http://127.0.0.1:'+port+'/api/qqq-daily-investment';
    return {file, readEnhancements:async()=>JSON.parse(await readFile(enhancementFile,'utf8')), read:async()=>JSON.parse(await readFile(file,'utf8')), url,
      async journals(directory) {
        const run = join(folder,directory);
        return Promise.all((await readdir(run)).sort().map(async file =>
          (await readFile(join(run,file),'utf8')).trim().split('\n').map(line=>JSON.parse(line))));
      },
      async attach(page) {
        await page.route(/\/api\/qqq-(daily-investment|enhancement-strategies|backtest-records)$/,async route => {
          const req = route.request();
          const res = await fetch(new URL(new URL(req.url()).pathname,url),{method:req.method(),headers:{'Content-Type':'application/json'},body:req.postData() ?? undefined});
          await route.fulfill({status:res.status,contentType:'application/json',body:await res.text()});
        });
      },
      async close() { child.kill(); await closed; await rm(dir,{recursive:true,force:true}); }
    };
  } catch (error) {
    child.kill();
    await rm(dir,{recursive:true,force:true});
    throw error;
  }
}
