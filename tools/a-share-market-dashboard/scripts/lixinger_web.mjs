// Isolated browser profile for the dashboard's Lixinger webpage reads only.
import {existsSync, readdirSync, mkdirSync, readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const url='https://www.lixinger.com/equity/index/detail/sh/000300/300/fundamental/valuation/pe-ttm';
const login=process.argv.includes('--login');
const profile=resolve(root,'.local/lixinger-web-profile');
let context;
try {
  const modulePath=process.env.PLAYWRIGHT_MODULE || resolve(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
  const {chromium}=await import(pathToFileURL(modulePath).href);
  let executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  if (!executablePath) {
    const cache=resolve(homedir(),'Library/Caches/ms-playwright');
    const candidates=existsSync(cache)?readdirSync(cache).filter(n=>/^chromium-\d+$/.test(n)).sort((a,b)=>Number(b.split('-')[1])-Number(a.split('-')[1])):[];
    executablePath=candidates.map(n=>resolve(cache,n,'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')).find(existsSync);
    executablePath ||= chromium.executablePath();
  }
  if (!existsSync(executablePath) || executablePath.includes('/Google Chrome.app/')) throw new Error('browser_unavailable');
  const versionFile=resolve(profile,'Last Version');
  if(existsSync(versionFile)) {
    const stored=readFileSync(versionFile,'utf8').trim().split('.').map(Number);
    const current=execFileSync(executablePath,['--version'],{timeout:3000,encoding:'utf8'}).match(/(\d+\.\d+\.\d+\.\d+)/)?.[1].split('.').map(Number);
    if(!current || stored.some(Number.isNaN)) throw new Error('browser_unavailable');
    const difference=stored.findIndex((value,i)=>value!==current[i]);
    if(difference>=0 && stored[difference]>current[difference]) throw new Error('profile_version_newer');
  }
  mkdirSync(profile,{recursive:true,mode:0o700});
  context=await chromium.launchPersistentContext(profile,{headless:!login,executablePath,timeout:10000,viewport:{width:1280,height:900}});
  const page=context.pages()[0] || await context.newPage();
  if (login) {
    await page.goto('https://www.lixinger.com/',{waitUntil:'domcontentloaded',timeout:15000});
    process.stdout.write(JSON.stringify({status:'login_window_open',instruction:'在独立窗口登录理杏仁，完成后关闭该窗口，再刷新资金面日报。'})+'\n');
    await new Promise(resolve=>{
      context.once('close',resolve);
      const check=()=>{if(context.pages().length===0) void context.close().then(resolve).catch(resolve);};
      context.pages().forEach(p=>p.on('close',check));
      context.on('page',p=>p.on('close',check));
      check();
    });
  } else {
    const header=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/stock/stocks/index/sh/000300/300' && r.status()===200,{timeout:15000}).catch(()=>null);
    const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
    if ([401,403].includes(response?.status())) throw new Error('login_required');
    if (!response?.ok()) throw new Error('page_unavailable');
    await page.waitForFunction(()=>document.body.innerText.includes('自由流通市值'),{},{timeout:5000});
    const text=await page.locator('body').innerText();
    if (text.length>500000) throw new Error('page_too_large');
    const headerResponse=await header;
    if(!headerResponse) throw new Error('page_unavailable');
    const data=await headerResponse.json();
    const quote={stockCode:data.stockCode,name:data.name,date:data.priceMetrics?.date,ecmc:data.priceMetrics?.ecmc};
    process.stdout.write(JSON.stringify({text,url:page.url(),quote})+'\n');
  }
} catch(error) {
  const allowed=['login_required','page_unavailable','browser_unavailable','page_too_large','profile_version_newer'];
  const code=allowed.includes(error.message)?error.message:error.message.includes('ProcessSingleton')?'profile_busy':'browser_read_failed';
  process.stdout.write(JSON.stringify({error:code})+'\n');
  process.exitCode=1;
} finally { if(context) await context.close().catch(()=>{}); }
