const { _electron: electron } = require('playwright-core');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

(async()=>{
 const fixture=path.join(process.env.TEMP,'harvionyx-known-speech.wav');
 const app=await electron.launch({executablePath:path.join(__dirname,'../node_modules/electron/dist/electron.exe'),args:[path.resolve(__dirname,'..')],env:{...process.env,HARVIONYX_PYTHON:'python',HARVIONYX_MODEL_DIR:path.join(process.env.LOCALAPPDATA,'HarvionyxFlow/models')},timeout:30000,dumpio:true});
 try{
  const page=await app.firstWindow();await page.waitForLoadState('domcontentloaded');
  const data=await app.evaluate(({app})=>app.getPath('userData'));
  const recDir=path.join(data,'recordings');await fs.mkdir(recDir,{recursive:true});const target=path.join(recDir,'known-speech.wav');await fs.copyFile(fixture,target);await page.reload();
  await page.getByRole('button',{name:'Play',exact:true}).waitFor();
  await page.getByRole('button',{name:'Transcribe',exact:true}).click();
  const expected='Hello, this is a local speech recognition test. The quick brown fox jumps over the lazy dog.';
  await page.getByLabel('Transcription result').waitFor({timeout:300000});
  const actual=await page.getByLabel('Transcription result').inputValue();assert.equal(actual,expected);
  await page.getByRole('button',{name:'Copy Text'}).click();
  const clipboard=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(clipboard,expected);
  console.log(JSON.stringify({window:await page.title(),recordingListed:true,transcript:actual,clipboardMatches:true}));
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
