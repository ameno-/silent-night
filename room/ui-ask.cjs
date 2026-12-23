// Types one message into the room's Control UI in headless Chromium and waits for the reply.
// Usage: node ui-ask.cjs PROMPT_FILE SENTINEL [--incognito] [--shot PNG]
// Needs playwright-core (NODE_PATH) and CHROME (path to a headless chromium). Never prints the page text.
const {chromium}=require('playwright-core');const fs=require('fs');
const [promptFile,sentinel,...rest]=process.argv.slice(2);
const incog=rest.includes('--incognito'); const si=rest.indexOf('--shot'); const shot=si>=0?rest[si+1]:null;
const tok=fs.readFileSync((process.env.ROOM_STATE||'/dev/shm/silent-night-room')+'/token','utf8').trim();
const prompt=fs.readFileSync(promptFile,'utf8').trim();
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
 const p=await b.newPage({viewport:{width:1280,height:800}});
 await p.goto('http://127.0.0.1:'+(process.env.UI_PORT||18790)+'/#token='+tok);await p.waitForTimeout(4000);
 await p.locator('a[aria-label="New session"]').click();await p.waitForTimeout(2000);
 if(incog){await p.locator('[aria-label="Incognito"]').first().click();await p.waitForTimeout(1000);}
 const ta=p.locator('textarea[aria-label="Chat composer"]');await ta.fill(prompt,{force:true});await ta.press('Enter');
 let ok=false;
 for(let i=0;i<(+process.env.WAIT_LOOPS||90);i++){await p.waitForTimeout(2000);
  const n=(await p.innerText('body')).split(sentinel).length-1; if(n>=(+process.env.SENTINEL_MIN||2)){ok=true;break;}}
 if(ok)await p.waitForTimeout(3000);
 const seen=process.env.DOC?(await p.innerText('body')).includes(process.env.DOC):null;
 if(shot)await p.screenshot({path:shot});
 await b.close();console.log((ok?'reply-received':'no-reply')+(seen===null?'':seen?' doc-text-on-page':' doc-text-not-on-page'));process.exit(ok?0:2);
})().catch(e=>{console.error('ERR',e.message.slice(0,200));process.exit(1)});
