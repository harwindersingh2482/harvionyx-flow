const {app,BrowserWindow,Menu,Tray,nativeImage,ipcMain,session,systemPreferences,globalShortcut,screen,safeStorage,dialog,desktopCapturer,shell}=require('electron'); const fs=require('node:fs/promises');const fsSync=require('node:fs'); const path=require('node:path');const {spawn,execFile}=require('node:child_process');
const {readMicrophonePermissionStatus}=require('./microphone-permission.cjs');
const {createShortcutController}=require('./shortcut-controller.cjs');
const {createRecordingIndicator}=require('./recording-indicator.cjs');
const {resolveRecordingIndicatorPath}=require('./recording-indicator-path.cjs');
const {createHistoryStore}=require('./history-store.cjs');
const {createMeetingNotesStore}=require('./meeting-notes-store.cjs');
const {createMeetingNotesAI,SUMMARY_GUIDANCE}=require('./meeting-notes-ai.cjs');
const {createClearRecordingsOperation}=require('./clear-recordings.cjs');
const {saveImportedRecording,importRecordingFile,IMPORT_EXTENSIONS}=require('./import-audio.cjs');const {createMeetingDetector}=require('./meeting-detect.cjs');
const {createSettingsStore}=require('./settings-store.cjs');
const {createProviderVault,describeProviderFailure}=require('./provider-vault.cjs');
const {createGpuPack}=require('./gpu-pack.cjs');
const {createUpdateChecker,RELEASES_PAGE,REPO}=require('./update-check.cjs');
const {createFlowFeatures}=require('./flow-features.cjs');
const {createScratchpadStore}=require('./scratchpad-store.cjs');
const {createRewriteService}=require('./rewrite-service.cjs');
const {createModelDownloader}=require('./model-downloader.cjs');
const {createTextInserter}=require('./text-inserter.cjs');
const {createDiagnosticsLog}=require('./diagnostics-log.cjs');
const {resolveTranscriptionRuntime}=require('./transcription-runtime.cjs');
const {createTranscriptionWorker}=require('./transcription-worker.cjs');
const {replaceSpokenEmojiCommands}=require('./spoken-emoji.cjs');
const {isTrustedAppNavigation,shouldGrantMediaPermission}=require('./security-policy.cjs');
const {resolveRecordingPath}=require('./recording-path.cjs');
const {configureWindowsLogin,isHiddenStartup,shouldShowOnSecondInstance}=require('./windows-startup.cjs');
const {createDictationPipeline}=require('./dictation-pipeline.cjs');
const {LOCAL_MODELS}=require('./local-models.cjs');
const {createCloudTranscriber}=require('./cloud-transcription.cjs');
const {isSelectionCopyUnsafe,classifyApplication,normaliseAppStyles}=require('./app-context.cjs');
const {buildMeetingMarkdown,safeFileName}=require('./meeting-notes-export.cjs');
if(process.env.HARVIONYX_TEST_USER_DATA)app.setPath('userData',path.resolve(process.env.HARVIONYX_TEST_USER_DATA));
const diagnostics=createDiagnosticsLog({filePath:path.join(app.getPath('userData'),'diagnostics','events.jsonl'),fs});
const transcriptionRuntime=resolveTranscriptionRuntime({packaged:app.isPackaged,resourcesPath:process.resourcesPath,projectRoot:path.resolve(__dirname,'..'),python:process.env.HARVIONYX_PYTHON||'python'});
function recordDiagnostic(event,level='info',details={}){void diagnostics.record(event,level,details).catch(()=>{})}
recordDiagnostic('app.main-entered','info',{version:process.versions.electron,platform:process.platform,architecture:process.arch});
function testMark(stage){if(process.env.HARVIONYX_TEST_USER_DATA){try{require('node:fs').appendFileSync(path.join(process.env.HARVIONYX_TEST_USER_DATA,'launch.log'),`${new Date().toISOString()} ${stage}\n`)}catch{}}}
testMark('main-entered');
let mainWindow=null;
let tray=null;
let appSettings=null;
let isQuitting=false;
let launchHidden=false;
const hasSingleInstanceLock=app.requestSingleInstanceLock();
app.on('second-instance',(_event,argv)=>{if(shouldShowOnSecondInstance(argv))showMainWindow()});
let shortcutPaused=false;
let meetingShortcutPaused=false;
function trayIconPath(){return app.isPackaged?path.join(process.resourcesPath,'app-icon.ico'):path.join(__dirname,'../build/icon.ico')}
function showMainWindow(){if(!mainWindow||mainWindow.isDestroyed())return createWindow({show:true});if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();}
function sendRecordingCommand(action){if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isLoadingMainFrame())mainWindow.webContents.send('recording:command',action)}
function refreshTrayMenu(){if(!tray)return;tray.setContextMenu(Menu.buildFromTemplate([{label:'Open Harvionyx Flow',click:showMainWindow},{type:'separator'},{label:'Start dictation',click:()=>sendRecordingCommand('start')},{label:shortcutPaused?'Resume dictation shortcut':'Pause dictation shortcut',click:()=>{try{if(shortcutPaused){shortcutController.start(appSettings.shortcut,appSettings.shortcutMode);shortcutPaused=false;recordDiagnostic('shortcut.resumed','info',{result:'success'})}else{shortcutController.stop();shortcutPaused=true;recordDiagnostic('shortcut.paused','info',{result:'success'})}}catch(error){recordDiagnostic('shortcut.resume-failed','error',{code:'tray-shortcut-resume-failed'});tray?.displayBalloon?.({title:'Harvionyx Flow',content:'The dictation shortcut could not be resumed. Open the app to review Diagnostics.'})}refreshTrayMenu()}},{type:'separator'},{label:'Quit Harvionyx Flow',click:()=>{isQuitting=true;app.quit()}}]));}
function createTray(){if(tray||process.platform!=='win32')return;let icon=nativeImage.createFromPath(trayIconPath());if(icon.isEmpty())icon=nativeImage.createEmpty();tray=new Tray(icon);tray.setToolTip('Harvionyx Flow · local voice dictation');tray.on('click',showMainWindow);tray.on('double-click',showMainWindow);refreshTrayMenu()}
async function createWindow({show=true}={}){if(mainWindow&&!mainWindow.isDestroyed()){if(show)showMainWindow();return mainWindow}const iconPath=trayIconPath();const entryPath=path.resolve(__dirname,'../dist/index.html');const devServerUrl=process.env.VITE_DEV_SERVER_URL;const win=new BrowserWindow({title:'Harvionyx Flow',icon:iconPath,width:1100,height:760,minWidth:760,minHeight:600,show,backgroundColor:'#101218',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});mainWindow=win;win.webContents.setWindowOpenHandler(()=>({action:'deny'}));const guardNavigation=(event,url)=>{if(!isTrustedAppNavigation(url,{appEntryPath:entryPath,devServerUrl}))event.preventDefault()};win.webContents.on('will-navigate',guardNavigation);win.webContents.on('will-redirect',guardNavigation);win.webContents.on('render-process-gone',()=>{meetingCaptureAllowed=false;shortcutController.setOutputMuted(false);recordingIndicator.setMode('resting');if(meetingShortcutPaused){meetingShortcutPaused=false;if(!shortcutPaused&&appSettings){try{shortcutController.start(appSettings.shortcut,appSettings.shortcutMode)}catch{recordDiagnostic('shortcut.resume-after-render-crash-failed','error',{code:'shortcut-resume-failed'})}}}recordDiagnostic('meeting.capture.renderer-ended','error',{code:'renderer-process-gone'})});testMark('browser-window-created');recordDiagnostic('app.window-created','info',{electronSandbox:true,brandedWindowIcon:true,initiallyHidden:!show});win.on('ready-to-show',()=>{if(show&&!launchHidden)win.show()});win.on('close',event=>{if(!isQuitting&&appSettings?.closeToTray&&tray){event.preventDefault();win.hide();recordDiagnostic('app.window-hidden-to-tray','info',{result:'hidden'})}});win.on('closed',()=>{if(mainWindow===win)mainWindow=null;testMark('browser-window-closed')});const loaded=devServerUrl?win.loadURL(devServerUrl):win.loadFile(entryPath);await loaded;return win}
function installApplicationMenu(){const navigate=page=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('app:navigate',page)};Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Harvionyx Flow',submenu:[{label:'About Harvionyx Flow',click:()=>void dialog.showMessageBox(mainWindow||undefined,{title:'About Harvionyx Flow',message:'Harvionyx Flow',detail:'Private, local-first voice dictation. Local Whisper transcription is available offline after downloading a model.'})},{type:'separator'},{role:'quit'}]},{label:'Edit',submenu:[{role:'undo'},{role:'redo'},{type:'separator'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]},{label:'Help',submenu:[{label:'Getting started',click:()=>navigate('help')},{label:'Diagnostics',click:()=>navigate('diagnostics')}]}]));}
const hookPath=app.isPackaged?path.join(process.resourcesPath,'HarvionyxKeyboardHook.exe'):path.join(__dirname,'../native/HarvionyxKeyboardHook.exe');
function sendPasteInput(){return new Promise((resolve,reject)=>{const child=spawn(hookPath,['--paste'],{windowsHide:true,stdio:'ignore'});child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error(`Windows could not send the paste shortcut (exit ${code})`)))})}
function runHelper(args,timeoutMs=4000){return new Promise((resolve,reject)=>{let out='';const child=spawn(hookPath,args,{windowsHide:true,stdio:['ignore','pipe','ignore']});const timer=setTimeout(()=>{child.kill();reject(new Error('Keyboard helper timed out'))},timeoutMs);child.stdout.on('data',d=>{if(out.length<8192)out+=d});child.once('error',error=>{clearTimeout(timer);reject(error)});child.once('close',code=>{clearTimeout(timer);code===0?resolve(out):reject(new Error(`Keyboard helper exited ${code}`))})})}
async function getForegroundApp(){if(process.platform!=='win32'||!fsSync.existsSync(hookPath))return null;try{const parsed=JSON.parse((await runHelper(['--foreground'],2000)).trim());if(!parsed||typeof parsed.process!=='string')return null;const own=path.basename(process.execPath,path.extname(process.execPath)).toLocaleLowerCase();if(parsed.process.toLocaleLowerCase()===own)return null;return{process:parsed.process.slice(0,80),title:typeof parsed.title==='string'?parsed.title.slice(0,200):''}}catch{return null}}
const textInserter=createTextInserter({clipboard:require('electron').clipboard,sendPaste:sendPasteInput,sendCopy:()=>runHelper(['--copy'],3000)});
const emitShortcutEvent=event=>{if(event.type==='error')recordDiagnostic('shortcut.failed','error',{code:'shortcut-runtime-failure'});else if(event.type==='down'||event.type==='up')recordDiagnostic('shortcut.event','info',{reason:event.reason||event.type});for(const win of BrowserWindow.getAllWindows())if(!win.isDestroyed())win.webContents.send('shortcut:event',event)};
const shortcutController=createShortcutController({globalShortcut,spawn,helperPath:hookPath,emit:emitShortcutEvent});
let settingsStore=null;
const overlayPath=resolveRecordingIndicatorPath(__dirname);
const recordingIndicator=createRecordingIndicator({BrowserWindow,screen,filePath:overlayPath,preloadPath:path.join(__dirname,'indicator-preload.cjs'),setIntervalFn:setInterval,clearIntervalFn:clearInterval,settings:{get:()=>settingsStore?settingsStore.get():Promise.resolve(null),update:patch=>settingsStore?settingsStore.update(patch):Promise.resolve(null)},onAction:action=>{if(action==='language'){void flowFeatures?.cycleLanguage().catch(()=>undefined);return}if(action==='notes'){void openNotesPanel().catch(error=>recordDiagnostic('meeting.notes-panel-failed','error',{code:String(error?.message||'error').slice(0,120)}));return}sendRecordingCommand(action==='ask-ai'?'command':action)}});
// Notes side panel: the main window docks to the right edge of the display the
// pointer is on, switches to a compact notes layout, and starts a meeting note.
let savedMainBounds=null;
async function openNotesPanel(){const win=await createWindow({show:false});const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;if(win.isMaximized())win.unmaximize();if(!savedMainBounds)savedMainBounds=win.getBounds();const width=Math.min(460,area.width);win.setMinimumSize(380,520);win.setBounds({x:area.x+area.width-width-12,y:area.y+12,width,height:Math.max(520,area.height-24)});win.setAlwaysOnTop(true,'floating');showMainWindow();
  // Runs with a user gesture so the page may request PC-audio capture, and
  // waits until the notes page is mounted on a freshly created window.
  await win.webContents.executeJavaScript("new Promise(resolve=>{const started=Date.now();const go=()=>{if(document.documentElement.dataset.quickNoteReady==='true'){window.dispatchEvent(new CustomEvent('harvionyx:quick-note',{detail:{layout:'side'}}));resolve(true)}else if(Date.now()-started>8000)resolve(false);else setTimeout(go,50)};go()})",true);recordDiagnostic('meeting.notes-panel-opened','info',{result:'side-panel'})}
ipcMain.handle('window:layout',async(event,mode)=>{if(!mainWindow||mainWindow.isDestroyed()||event.sender!==mainWindow.webContents||(mode!=='side'&&mode!=='normal'))throw new Error('Invalid window layout');if(mode==='normal'){mainWindow.setAlwaysOnTop(false);mainWindow.setMinimumSize(760,600);if(savedMainBounds){mainWindow.setBounds(savedMainBounds);savedMainBounds=null}}return{mode}});
const ALLOWED_LANGUAGES=new Set(require('./languages.cjs').LANGUAGE_CODES);
let activeShortcut='CapsLock';
let historyStore=null;
let meetingNotesStore=null;
let scratchpadStore=null;
let flowFeatures=null;
let providerVault=null;
let meetingNotesAI=null;
let meetingCaptureAllowed=false;
let indicatorMuteOverride=null;
ipcMain.handle('recording:save',async(_e,{bytes,mimeType})=>{if(!Buffer.isBuffer(bytes)&&!(bytes instanceof Uint8Array))throw new Error('Invalid recording payload');const data=Buffer.from(bytes);if(!data.length)throw new Error('Recording is empty');let ext;if(mimeType?.includes('webm')&&data.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))ext='webm';else if(mimeType?.includes('ogg')&&data.subarray(0,4).toString()==='OggS')ext='ogg';else throw new Error('Recording format validation failed');const dir=path.join(app.getPath('userData'),'recordings');await fs.mkdir(dir,{recursive:true});const name=`recording-${new Date().toISOString().replace(/[:.]/g,'-')}.${ext}`,filePath=path.join(dir,name);await fs.writeFile(filePath,data,{flag:'wx'});return{saved:true,path:filePath,bytes:data.length};});
ipcMain.handle('recording:import',async(_event,{fileName,bytes})=>{if(typeof fileName!=='string'||(!Buffer.isBuffer(bytes)&&!(bytes instanceof Uint8Array)))throw new Error('Invalid audio import');return saveImportedRecording({recordingsDir:path.join(app.getPath('userData'),'recordings'),fileName,bytes,io:fs})});
ipcMain.handle('microphone:permission',async()=>{const status=readMicrophonePermissionStatus(systemPreferences);recordDiagnostic('microphone.permission','info',{permission:status});return{status}});
ipcMain.handle('settings:get',async()=>settingsStore.get());
ipcMain.handle('settings:update',async(_event,patch)=>{const current=await settingsStore.get();let next=await settingsStore.update(patch);if(next.shortcut!==current.shortcut||next.shortcutMode!==current.shortcutMode){if(meetingShortcutPaused){activeShortcut=next.shortcut}else try{shortcutController.start(next.shortcut,next.shortcutMode);shortcutPaused=false;activeShortcut=next.shortcut;recordDiagnostic('shortcut.registered','info',{shortcut:next.shortcut,mode:next.shortcutMode,result:'success',helperAvailable:fsSync.existsSync(hookPath)})}catch(error){recordDiagnostic('shortcut.registration-failed','error',{code:'shortcut-conflict-or-unsupported',shortcut:next.shortcut,mode:next.shortcutMode});await settingsStore.update({shortcut:current.shortcut,shortcutMode:current.shortcutMode});try{shortcutController.start(current.shortcut,current.shortcutMode);activeShortcut=current.shortcut}catch(restoreError){emitShortcutEvent({type:'error',message:`Previous shortcut could not be restored: ${restoreError.message}`})}throw error}}if(next.launchAtLogin!==current.launchAtLogin){try{const configured=configureWindowsLogin({app,settings:next});if(!configured)throw new Error('Windows sign-in startup is only available on Windows')}catch(error){await settingsStore.update({launchAtLogin:current.launchAtLogin});next={...next,launchAtLogin:current.launchAtLogin};recordDiagnostic('startup.configuration-failed','error',{code:'login-item-configuration-failed'});throw error}}if(next.gpuAcceleration!==current.gpuAcceleration){try{await refreshWorkerEnv();if(!jobs.size)transcriptionWorker.stop()}catch{}}appSettings=next;configurePasteLastShortcut(next.pasteLastShortcutEnabled);configureAICommandShortcut(next.aiCommandShortcutEnabled,next.aiCommandShortcutKey);recordingIndicator.setAICommandEnabled(next.aiCommandShortcutEnabled);recordingIndicator.setTheme('dark');flowFeatures?.configure(next);setupMeetingDetector().setEnabled(next.meetingDetection!==false);if(recordingIndicator.getMode()==='recording')shortcutController.setOutputMuted(indicatorMuteOverride??next.muteSystemAudioWhileRecording);refreshTrayMenu();recordDiagnostic('settings.updated','info',{launchAtLogin:next.launchAtLogin,closeToTray:next.closeToTray,muteSystemAudioWhileRecording:next.muteSystemAudioWhileRecording});return next});
ipcMain.handle('shortcut:get',async()=>({shortcut:activeShortcut}));
ipcMain.handle('shortcut:set',async(_event,{shortcut,mode='toggle'})=>{if(typeof shortcut!=='string'||shortcut.length>80||!/^[A-Za-z0-9+]+$/.test(shortcut)||!['hold','toggle'].includes(mode)||(shortcut==='CapsLock'&&mode==='toggle'))throw new Error('Unsupported shortcut');const current=await settingsStore.get(),next=await settingsStore.update({shortcut,shortcutMode:mode,dictationShortcutKey:shortcut});try{shortcutController.start(next.shortcut,next.shortcutMode);activeShortcut=next.shortcut;return{shortcut:activeShortcut,mode:next.shortcutMode}}catch(error){await settingsStore.update({shortcut:current.shortcut,shortcutMode:current.shortcutMode});try{shortcutController.start(current.shortcut,current.shortcutMode);activeShortcut=current.shortcut}catch(restoreError){emitShortcutEvent({type:'error',message:`Previous shortcut could not be restored: ${restoreError.message}`})}throw error}});
ipcMain.handle('recording:indicator-variant',async(event,variant)=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Invalid recording indicator sender');if(variant!=='dictation'&&variant!=='command')throw new Error('Invalid recording indicator variant');return{variant:recordingIndicator.setVariant(variant)}});
ipcMain.handle('recording:indicator-state',async(event,input)=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Invalid recording indicator sender');const state=typeof input==='string'?input:input?.state;const requestedMute=typeof input==='object'&&input!==null?input.muteSystemAudio:undefined;if(!['hidden','resting','recording','processing'].includes(state)||(requestedMute!==undefined&&typeof requestedMute!=='boolean'))throw new Error('Invalid recording indicator state');indicatorMuteOverride=requestedMute??null;const nextState=recordingIndicator.setMode(state);const mute=nextState==='recording'&&(indicatorMuteOverride??appSettings.muteSystemAudioWhileRecording);const available=shortcutController.setOutputMuted(mute);if(mute&&!available)recordDiagnostic('audio.output-mute-unavailable','warn',{code:'native-audio-control-unavailable'});if(nextState!=='recording')indicatorMuteOverride=null;flowFeatures?.onIndicatorState(nextState,recordingIndicator.getVariant());return{state:nextState}});
ipcMain.handle('recording:indicator-elapsed',async(_event,seconds)=>{if(!Number.isInteger(seconds)||seconds<0||seconds>86400)throw new Error('Invalid recording duration');recordingIndicator.setElapsed(seconds);return{seconds}});
ipcMain.handle('recording:indicator-level',async(event,level)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof level!=='number'||!Number.isFinite(level)||level<0||level>1)throw new Error('Invalid recording level');recordingIndicator.setLevel(level);return{level}});
ipcMain.on('recording:indicator-action',(event,action)=>recordingIndicator.handleAction(event.sender,action));
ipcMain.handle('meeting:display-capture-enable',async(event,enabled)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof enabled!=='boolean')throw new Error('Invalid meeting capture request');meetingCaptureAllowed=enabled;return{enabled:meetingCaptureAllowed}});
ipcMain.handle('meeting:shortcut-pause',async(event,paused)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof paused!=='boolean')throw new Error('Invalid meeting shortcut state');if(paused===meetingShortcutPaused)return{paused};meetingShortcutPaused=paused;if(paused){shortcutController.stop();recordDiagnostic('shortcut.paused-for-meeting','info',{result:'success'})}else if(!shortcutPaused){const current=await settingsStore.get();shortcutController.start(current.shortcut,current.shortcutMode);activeShortcut=current.shortcut;recordDiagnostic('shortcut.resumed-after-meeting','info',{result:'success'})}return{paused:meetingShortcutPaused}});
ipcMain.handle('meeting-notes:list',async(event,query='')=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof query!=='string'||query.length>500)throw new Error('Invalid meeting notes search');return meetingNotesStore.list(query)});
ipcMain.handle('meeting-notes:create',async(event,title)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof title!=='string'||title.length>200)throw new Error('Invalid meeting title');return meetingNotesStore.create(title)});
ipcMain.handle('meeting-notes:update',async(event,args)=>{if(!mainWindow||event.sender!==mainWindow.webContents||!args||typeof args.id!=='string'||args.id.length>64||!args.patch||typeof args.patch!=='object'||Array.isArray(args.patch))throw new Error('Invalid meeting note update');const patch={...args.patch};if(patch.recordingPath){patch.recordingPath=await resolveRecordingPath(path.join(app.getPath('userData'),'recordings'),patch.recordingPath,fs)}return meetingNotesStore.update(args.id,patch)});
ipcMain.handle('meeting-notes:delete',async(event,id)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof id!=='string'||id.length>64)throw new Error('Invalid meeting note id');return{deleted:await meetingNotesStore.remove(id)}});
ipcMain.handle('meeting-notes:summary',async(event,args)=>{if(!mainWindow||event.sender!==mainWindow.webContents||!args||typeof args.id!=='string'||args.id.length>64||typeof args.providerId!=='string'||args.providerId.length>64||!SUMMARY_GUIDANCE[args.summaryType])throw new Error('Invalid meeting summary request');const note=await meetingNotesStore.get(args.id);if(!note)throw new Error('Meeting note was not found');const result=await meetingNotesAI.summarize(args.providerId,note,args.summaryType);return meetingNotesStore.setSummary(args.id,result.text,args.summaryType)});
ipcMain.handle('meeting-notes:ask',async(event,args)=>{if(!mainWindow||event.sender!==mainWindow.webContents||!args||typeof args.id!=='string'||args.id.length>64||typeof args.providerId!=='string'||args.providerId.length>64||typeof args.question!=='string'||args.question.length>2000)throw new Error('Invalid meeting question');const note=await meetingNotesStore.get(args.id);if(!note)throw new Error('Meeting note was not found');const result=await meetingNotesAI.ask(args.providerId,note,args.question);await meetingNotesStore.appendChat(args.id,{question:args.question,answer:result.text});return result});
ipcMain.handle('meeting-notes:export',async(event,id)=>{if(!mainWindow||event.sender!==mainWindow.webContents||typeof id!=='string'||id.length>64)throw new Error('Invalid meeting note export');const note=await meetingNotesStore.get(id);if(!note)throw new Error('Meeting note was not found');const choice=await dialog.showSaveDialog(mainWindow,{title:'Export meeting note',defaultPath:path.join(app.getPath('documents'),safeFileName(note.title)),filters:[{name:'Markdown',extensions:['md']},{name:'Text',extensions:['txt']}]});if(choice.canceled||!choice.filePath)return{exported:false};await fs.writeFile(choice.filePath,buildMeetingMarkdown(note),{encoding:'utf8',flag:'w'});recordDiagnostic('meeting.exported','info',{result:'success'});return{exported:true,path:choice.filePath}});
// --- Meeting notes: action items, follow-up, translation, cross-meeting Q&A,
// file import, audio deletion, mark-a-moment and meeting detection.
const ownWindow=event=>Boolean(mainWindow&&!mainWindow.isDestroyed()&&event.sender===mainWindow.webContents);
const validMeetingArgs=args=>args&&typeof args.id==='string'&&args.id.length<=64&&typeof args.providerId==='string'&&args.providerId.length<=64;
async function loadMeetingNote(id){const note=await meetingNotesStore.get(id);if(!note)throw new Error('Meeting note was not found');return note}
ipcMain.handle('meeting-notes:actions',async(event,args)=>{if(!ownWindow(event)||!validMeetingArgs(args))throw new Error('Invalid action-items request');const note=await loadMeetingNote(args.id);const result=await meetingNotesAI.actions(args.providerId,note);const previous=new Map((note.actions||[]).map(item=>[item.text.toLocaleLowerCase(),item]));return meetingNotesStore.update(args.id,{actions:result.actions.map(item=>({...item,done:previous.get(item.text.toLocaleLowerCase())?.done===true}))})});
ipcMain.handle('meeting-notes:follow-up',async(event,args)=>{if(!ownWindow(event)||!validMeetingArgs(args))throw new Error('Invalid follow-up request');const note=await loadMeetingNote(args.id);const result=await meetingNotesAI.followUp(args.providerId,note);return meetingNotesStore.update(args.id,{followUp:result.text})});
ipcMain.handle('meeting-notes:translate',async(event,args)=>{if(!ownWindow(event)||!validMeetingArgs(args)||typeof args.language!=='string'||args.language.length>40)throw new Error('Invalid translation request');const note=await loadMeetingNote(args.id);const result=await meetingNotesAI.translate(args.providerId,note,args.language);return meetingNotesStore.update(args.id,{translation:{language:args.language,text:result.text}})});
ipcMain.handle('meeting-notes:ask-all',async(event,args)=>{if(!ownWindow(event)||!args||typeof args.providerId!=='string'||args.providerId.length>64||typeof args.question!=='string'||args.question.length>2000)throw new Error('Invalid question');const notes=await meetingNotesStore.list('');recordDiagnostic('meeting.ask-all','info',{notes:notes.length});return meetingNotesAI.askAll(args.providerId,notes,args.question)});
ipcMain.handle('meeting-notes:import-file',async event=>{if(!ownWindow(event))throw new Error('Invalid import request');const choice=await dialog.showOpenDialog(mainWindow,{title:'Import a recording',properties:['openFile'],filters:[{name:'Audio or video',extensions:IMPORT_EXTENSIONS},{name:'All files',extensions:['*']}]});if(choice.canceled||!choice.filePaths?.[0])return{imported:false};const saved=await importRecordingFile({recordingsDir:path.join(app.getPath('userData'),'recordings'),sourcePath:choice.filePaths[0],io:{...fs,stat:fs.stat,open:fs.open,copyFile:fs.copyFile,mkdir:fs.mkdir}});recordDiagnostic('meeting.imported','info',{bytes:saved.bytes,extension:path.extname(saved.name)});return{imported:true,...saved}});
ipcMain.handle('meeting-notes:delete-audio',async(event,id)=>{if(!ownWindow(event)||typeof id!=='string'||id.length>64)throw new Error('Invalid meeting note id');const note=await loadMeetingNote(id);if(note.recordingPath){try{const target=await resolveRecordingPath(path.join(app.getPath('userData'),'recordings'),note.recordingPath,fs);await fs.unlink(target)}catch(error){if(error?.code!=='ENOENT'&&!/outside app data/.test(String(error?.message)))throw error}}recordDiagnostic('meeting.audio-deleted','info',{result:'success'});return meetingNotesStore.update(id,{recordingPath:'',audioDeleted:true})});
let meetingRecordingActive=false;
const MARK_SHORTCUT='Alt+Shift+M';
ipcMain.handle('meeting:recording-state',async(event,active)=>{if(!ownWindow(event)||typeof active!=='boolean')throw new Error('Invalid meeting recording state');meetingRecordingActive=active;try{if(active){if(!globalShortcut.isRegistered(MARK_SHORTCUT))globalShortcut.register(MARK_SHORTCUT,()=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('meeting:mark',{at:Date.now()})})}else if(globalShortcut.isRegistered(MARK_SHORTCUT))globalShortcut.unregister(MARK_SHORTCUT)}catch{recordDiagnostic('meeting.mark-shortcut-failed','warn',{code:'shortcut-conflict'})}return{active}});
let meetingDetector=null;
function setupMeetingDetector(){if(meetingDetector)return meetingDetector;meetingDetector=createMeetingDetector({getForeground:getForegroundApp,isBusy:()=>meetingRecordingActive,notify:({title,body,onClick})=>{try{const {Notification}=require('electron');if(!Notification.isSupported())return;const note=new Notification({title,body,silent:false,icon:trayIconPath()});note.on('click',onClick);note.show()}catch{}},onAccept:found=>{recordDiagnostic('meeting.detected-accepted','info',{app:found.app});void openNotesPanel().catch(error=>recordDiagnostic('meeting.notes-panel-failed','error',{code:String(error?.message||'unknown').slice(0,80)}))}});return meetingDetector}
ipcMain.handle('history:list',async(_event,query='')=>{if(typeof query!=='string'||query.length>500)throw new Error('Invalid history search');return historyStore.list(query)});
ipcMain.handle('history:delete',async(_event,id)=>{if(typeof id!=='string'||id.length>64)throw new Error('Invalid history id');return{deleted:await historyStore.remove(id)}});
ipcMain.handle('history:clear',async(event)=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('History can only be cleared by the application window');const count=await historyStore.clear();recordDiagnostic('history.cleared','info',{transcriptCount:count});return{cleared:true,count}});
ipcMain.handle('recordings:clear',async(event)=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Recordings can only be cleared by the application window');const clear=createClearRecordingsOperation({recordingsDir:path.join(app.getPath('userData'),'recordings'),io:fs});const count=await clear();recordDiagnostic('recordings.cleared','info',{recordingCount:count});return{cleared:true,count}});
ipcMain.handle('providers:list',async()=>providerVault.list());
ipcMain.handle('providers:save',async(_event,input)=>providerVault.save(input));
ipcMain.handle('providers:set-model',async(_event,{id,model})=>providerVault.setModel(id,model));
ipcMain.handle('providers:remove',async(_event,id)=>{if(typeof id!=='string'||id.length>64)throw new Error('Invalid provider id');return{deleted:await providerVault.remove(id)}});
ipcMain.handle('providers:discover-models',async(_event,id)=>{const provider=(await providerVault.list()).find(item=>item.id===id);if(!provider)throw new Error('Provider was not found');const key=await providerVault.getSecret(id);let response;try{response=await fetch(`${provider.baseUrl}/models`,{headers:{Authorization:`Bearer ${key}`},signal:AbortSignal.timeout(15000)})}catch(error){throw describeProviderFailure(error,provider.baseUrl)}if(!response.ok)throw new Error(`Provider request failed (HTTP ${response.status})`);const body=await response.json();if(!Array.isArray(body.data))throw new Error('Provider returned an unsupported model list');return body.data.filter(model=>model&&typeof model.id==='string').slice(0,500).map(model=>model.id)});
function sanitizeRewriteContext(context){if(!context||typeof context!=='object'||Array.isArray(context))return null;const result={};if(typeof context.appName==='string')result.appName=context.appName.slice(0,80);if(['messaging','work','email','other'].includes(context.category))result.category=context.category;if(['formal','casual','very-casual','excited'].includes(context.style))result.style=context.style;return result}
ipcMain.handle('providers:rewrite',async(_event,args)=>{if(!args||typeof args.id!=='string'||args.id.length>64||typeof args.text!=='string'||args.text.length>100000||!['clean','professional','command'].includes(args.mode)||(args.selectedText!==undefined&&(typeof args.selectedText!=='string'||args.selectedText.length>100000)))throw new Error('Invalid rewrite request');return createRewriteService({providers:providerVault,settings:settingsStore}).rewrite(args.id,args.text,args.mode,{selectedText:args.selectedText||'',context:sanitizeRewriteContext(args.context)})});
ipcMain.handle('selection:capture',async event=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Invalid selection capture request');const appInfo=await getForegroundApp();let context=null;if(appInfo){const category=classifyApplication(appInfo.process,appInfo.title);let style='formal';try{style=normaliseAppStyles((await settingsStore.get()).appStyles)[category]||'formal'}catch{}context={appName:appInfo.process,category,style}}if(!appInfo||isSelectionCopyUnsafe(appInfo.process))return{text:'',app:appInfo,context};let text='';try{text=await textInserter.captureSelection()}catch{text=''}recordDiagnostic('selection.captured','info',{hasSelection:Boolean(text),byteCount:Buffer.byteLength(text,'utf8')});return{text,app:appInfo,context}});
const jobs=new Map();
const modelDir=process.env.HARVIONYX_MODEL_DIR||path.join(app.getPath('userData'),'models');
// GPU pack: optional NVIDIA libraries that let Whisper run on the graphics card.
let workerEnv={};
const systemTar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
const gpuPack=createGpuPack({dir:path.join(app.getPath('userData'),'gpu-pack'),io:fs,run:(command,args)=>new Promise((resolve,reject)=>{if(command!=='tar')return reject(new Error('Unsupported command'));execFile(systemTar,args,{windowsHide:true,timeout:10*60*1000},error=>error?reject(new Error('Could not unpack the GPU pack')):resolve())})});
async function refreshWorkerEnv(){const pack=await gpuPack.status();let enabled=true;try{enabled=(await settingsStore.get()).gpuAcceleration!==false}catch{}workerEnv={HARVIONYX_DEVICE:enabled?'auto':'cpu',...(pack.installed?{HARVIONYX_CUDA_DIR:pack.dir}:{})};return{installed:pack.installed,busy:pack.busy,files:pack.files,enabled}}
const transcriptionWorker=createTranscriptionWorker({spawn,runtime:transcriptionRuntime,modelDir,extraEnv:()=>workerEnv,idleTimeoutMs:120000});
const gpuStatus=async()=>({...(await refreshWorkerEnv()),lastDevice:transcriptionWorker.lastDevice()});
ipcMain.handle('gpu:status',async event=>{if(!ownWindow(event))throw new Error('Invalid GPU request');return gpuStatus()});
ipcMain.handle('gpu:install',async event=>{if(!ownWindow(event))throw new Error('Invalid GPU request');if(process.platform!=='win32')throw new Error('The GPU pack is only available on Windows');recordDiagnostic('gpu.pack-install','info',{status:'started'});try{const result=await gpuPack.install(progress=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('gpu:progress',{stage:String(progress.stage),message:String(progress.message),received:progress.received,total:progress.total})});recordDiagnostic('gpu.pack-install','info',{status:'installed',files:result.files})}catch(error){recordDiagnostic('gpu.pack-install','error',{code:'gpu-pack-install-failed'});throw error}transcriptionWorker.stop();return gpuStatus()});
ipcMain.handle('gpu:remove',async event=>{if(!ownWindow(event))throw new Error('Invalid GPU request');transcriptionWorker.stop();await new Promise(resolve=>setTimeout(resolve,400));await gpuPack.remove();return gpuStatus()});
// Update check: reads the public "latest release" record of this project on GitHub.
const updateChecker=createUpdateChecker({currentVersion:app.getVersion()});
let updateUrl=RELEASES_PAGE;
ipcMain.handle('updates:check',async event=>{if(!ownWindow(event))throw new Error('Invalid update request');const result=await updateChecker.check();updateUrl=result.url;recordDiagnostic('updates.checked','info',{available:result.available});return result});
ipcMain.handle('updates:open',async event=>{if(!ownWindow(event))throw new Error('Invalid update request');if(!updateUrl.startsWith(`https://github.com/${REPO}/releases/`))updateUrl=RELEASES_PAGE;await shell.openExternal(updateUrl);return true});
const cloudTranscriber=createCloudTranscriber({providers:{list:()=>providerVault.list(),getSecret:id=>providerVault.getSecret(id)},readFile:file=>fs.readFile(file),stat:file=>fs.stat(file)});
const dictationPipeline=createDictationPipeline({
  settings:{get:()=>settingsStore.get()},
  localTranscribe:args=>transcriptionWorker.transcribe(args),
  cloud:cloudTranscriber,
  rewrite:(providerId,text,mode,options)=>createRewriteService({providers:providerVault,settings:settingsStore}).rewrite(providerId,text,mode,options),
  history:{append:entry=>historyStore?historyStore.append(entry):Promise.resolve(null)},
  replaceEmoji:replaceSpokenEmojiCommands,
  getAppContext:getForegroundApp,
  takeScreenContext:()=>flowFeatures?flowFeatures.takeScreenContext():null,
});
async function runWhisper(sender,args){const onProgress=message=>{if(!sender.isDestroyed?.())sender.send('transcription:progress',{id:args.id,message})};const result=await dictationPipeline.process({...args,onProgress});for(const warning of result.warnings)recordDiagnostic('transcription.warning','warn',{code:warning.slice(0,120)});recordDiagnostic('transcription.completed','info',{engine:result.engine,purpose:args.purpose||'dictation',polished:result.polished,durationMs:result.durationMs});return result}
ipcMain.handle('transcription:models',async()=>{const modelDir=process.env.HARVIONYX_MODEL_DIR||path.join(app.getPath('userData'),'models');return new Promise((resolve,reject)=>{const p=spawn(transcriptionRuntime.command,[...transcriptionRuntime.prefixArgs,'--list-models'],{windowsHide:true,env:{...process.env,HARVIONYX_MODEL_DIR:modelDir}});let o='',e='';p.stdout.on('data',d=>o+=d);p.stderr.on('data',d=>e+=d);p.on('error',reject);p.on('close',c=>{if(c!==0)return reject(new Error(e||'Transcription runtime unavailable'));try{resolve(JSON.parse(o))}catch{reject(new Error('Model catalog returned invalid JSON'))}})})});
const modelDownloader=createModelDownloader({spawn,jobs,workerRuntime:transcriptionRuntime,script:path.join(__dirname,'../python/transcribe.py'),python:process.env.HARVIONYX_PYTHON||'python',modelDir:process.env.HARVIONYX_MODEL_DIR||path.join(app.getPath('userData'),'models')});
ipcMain.handle('transcription:download',(event,args)=>modelDownloader.download({sender:event.sender,args}));
ipcMain.handle('transcription:run',async(event,args)=>{if(!args||typeof args.id!=='string'||args.id.length>100||!(args.model===''||LOCAL_MODELS.has(args.model))||typeof args.recordingPath!=='string'||!ALLOWED_LANGUAGES.has(args.language||'auto')||!Array.isArray(args.vocabulary)||args.vocabulary.length>200||args.vocabulary.some(item=>typeof item!=='string'||!item.trim()||item.trim().length>80)||(args.purpose!==undefined&&!['dictation','command','meeting'].includes(args.purpose))||(args.durationSeconds!==undefined&&(!Number.isFinite(args.durationSeconds)||args.durationSeconds<0||args.durationSeconds>86400)))throw new Error('Invalid transcription request');const recordings=path.join(app.getPath('userData'),'recordings'),target=await resolveRecordingPath(recordings,args.recordingPath,fs);const st=await fs.stat(target);if(!st.isFile()||!st.size)throw new Error('Recording is missing or empty');return runWhisper(event.sender,{id:args.id,model:args.model,language:args.language||'auto',vocabulary:args.vocabulary,purpose:args.purpose||'dictation',durationSeconds:args.durationSeconds,recordingPath:target})});
ipcMain.handle('transcription:cancel',async(_event,{id})=>{if(transcriptionWorker.cancel(id))return{cancelled:true};const p=jobs.get(id);if(!p){dictationPipeline.cancelQueued(id);return{cancelled:false}}p.kill();jobs.delete(id);return{cancelled:true}});
ipcMain.handle('dictation:paste-last',async event=>{if(!mainWindow||event.sender!==mainWindow.webContents)throw new Error('Invalid paste request');return pasteLastTranscript()});
async function pasteLastTranscript(){const text=dictationPipeline.lastText();if(!text){recordDiagnostic('dictation.paste-last-empty','info',{result:'empty'});return{inserted:false}}try{const result=await textInserter.insert(text);recordDiagnostic('dictation.paste-last','info',{result:'success'});return result}catch(error){recordDiagnostic('text.insert.failed','error',{code:'paste-last-failed'});throw error}}
const PASTE_LAST_ACCELERATOR='Alt+Shift+Z';let pasteLastRegistered=false;
function configurePasteLastShortcut(enabled){try{if(pasteLastRegistered&&!enabled){globalShortcut.unregister(PASTE_LAST_ACCELERATOR);pasteLastRegistered=false}else if(!pasteLastRegistered&&enabled){pasteLastRegistered=globalShortcut.register(PASTE_LAST_ACCELERATOR,()=>{void pasteLastTranscript().catch(()=>{})});if(!pasteLastRegistered)recordDiagnostic('shortcut.paste-last-unavailable','warn',{code:'accelerator-in-use',shortcut:PASTE_LAST_ACCELERATOR})}}catch{pasteLastRegistered=false;recordDiagnostic('shortcut.paste-last-unavailable','warn',{code:'registration-failed'})}}
let registeredAICommandKey=null;
function configureAICommandShortcut(enabled,key){try{if(registeredAICommandKey){globalShortcut.unregister(registeredAICommandKey);registeredAICommandKey=null}const targetKey=key||'Shift+CapsLock';if(enabled&&targetKey&&targetKey!=='Shift+CapsLock'){const ok=globalShortcut.register(targetKey,()=>{emitShortcutEvent({type:'command-toggle'})});if(ok)registeredAICommandKey=targetKey;else recordDiagnostic('shortcut.ai-command-unavailable','warn',{code:'accelerator-in-use',shortcut:targetKey})}}catch{registeredAICommandKey=null}}
ipcMain.handle('recordings:list',async()=>{const dir=path.join(app.getPath('userData'),'recordings');await fs.mkdir(dir,{recursive:true});return(await fs.readdir(dir,{withFileTypes:true})).filter(x=>x.isFile()&&['.webm','.ogg','.wav','.mp3','.m4a','.flac','.mp4','.mov','.mkv'].includes(path.extname(x.name).toLowerCase())).map(x=>({name:x.name,path:path.join(dir,x.name)}))});
ipcMain.handle('recording:read',async(_event,filePath)=>{if(typeof filePath!=='string')throw new Error('Invalid recording path');const root=path.join(app.getPath('userData'),'recordings'),target=await resolveRecordingPath(root,filePath,fs);const b=await fs.readFile(target);if(!b.length||b.length>250*1024*1024)throw new Error('Invalid recording file');return b});
ipcMain.handle('recording:delete',async(_event,filePath)=>{if(typeof filePath!=='string')throw new Error('Invalid recording path');const root=path.join(app.getPath('userData'),'recordings'),target=await resolveRecordingPath(root,filePath,fs);await fs.unlink(target);return{deleted:true}});
ipcMain.handle('clipboard:write',async(_event,text)=>{if(typeof text!=='string'||text.length>1000000)throw new Error('Invalid clipboard text');require('electron').clipboard.writeText(text);return{copied:true}});
ipcMain.handle('text:insert',async(event,text)=>{if(typeof text!=='string'||!text.trim()||text.length>1000000)throw new Error('Invalid text for insertion');if(recordingIndicator.acceptsSender(event.sender)||!BrowserWindow.getAllWindows().some(win=>!win.isDestroyed()&&win.webContents===event.sender))throw new Error('Text insertion request is not from the application window');try{const isDictation=text===dictationPipeline.lastText();const result=await textInserter.insert(text);if(isDictation)void flowFeatures?.afterInsert(text).catch(()=>undefined);else{dictationPipeline.rememberText(text);dictationPipeline.clearUnpolished()}recordDiagnostic('text.insert.success','info',{result:'success',byteCount:Buffer.byteLength(text,'utf8')});return result}catch(error){recordDiagnostic('text.insert.failed','error',{code:'windows-paste-failed'});throw error}});
const DIAGNOSTIC_EVENTS=new Set(['recording.state','recording.failed','transcription.failed','model.download.failed','text.insert.failed']);
ipcMain.handle('diagnostics:record',async(event,payload)=>{if(!BrowserWindow.getAllWindows().some(win=>!win.isDestroyed()&&win.webContents===event.sender)||!payload||!DIAGNOSTIC_EVENTS.has(payload.event)||!['info','warn','error'].includes(payload.level||'info'))throw new Error('Invalid diagnostic event');await diagnostics.record(payload.event,payload.level||'info',payload.details);return{recorded:true}});
ipcMain.handle('diagnostics:get',async()=>{const shortcut=shortcutController.status(),permission=readMicrophonePermissionStatus(systemPreferences);recordDiagnostic('microphone.permission','info',{permission});return{electronVersion:process.versions.electron,platform:process.platform,architecture:process.arch,electronSandbox:true,helper:{available:fsSync.existsSync(hookPath),running:shortcut.helperRunning},shortcut,microphone:{permission}}});
ipcMain.handle('diagnostics:export',async(event)=>{if(!BrowserWindow.getAllWindows().some(win=>!win.isDestroyed()&&win.webContents===event.sender))throw new Error('Invalid diagnostic export request');const source=path.join(app.getPath('userData'),'diagnostics','events.jsonl');let contents='';for(const file of [`${source}.1`,source]){try{contents+=(await fs.readFile(file,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}}const choice=await dialog.showSaveDialog({title:'Export Harvionyx Flow diagnostics',defaultPath:path.join(app.getPath('downloads'),`Harvionyx-Flow-Diagnostics-${new Date().toISOString().slice(0,10)}.jsonl`),filters:[{name:'JSON Lines',extensions:['jsonl']}]});if(choice.canceled||!choice.filePath)return{exported:false};await fs.writeFile(choice.filePath,contents,{encoding:'utf8',flag:'w'});return{exported:true,path:choice.filePath}});
ipcMain.handle('transcription:status',async()=>new Promise(resolve=>{const p=spawn(transcriptionRuntime.command,[...transcriptionRuntime.prefixArgs,'--runtime-status'],{windowsHide:true});let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',e=>resolve({available:false,error:e.message}));p.on('close',code=>{try{const result=JSON.parse(out);resolve({...result,available:code===0&&result.available})}catch{resolve({available:false,error:err.slice(-500)||`Transcription runtime exited ${code}`})}})}));
app.whenReady().then(async()=>{
  if(!hasSingleInstanceLock){app.quit();return}
  testMark('app-ready');
  installApplicationMenu();
  recordDiagnostic('app.ready','info',{version:process.versions.electron});
  session.defaultSession.setPermissionCheckHandler((webContents,permission)=>shouldGrantMediaPermission(webContents,mainWindow,permission,{meetingCaptureAllowed}));
  session.defaultSession.setPermissionRequestHandler((webContents,permission,callback)=>callback(shouldGrantMediaPermission(webContents,mainWindow,permission,{meetingCaptureAllowed})));
  session.defaultSession.setDisplayMediaRequestHandler(async(request,callback)=>{const trustedFrame=request.frame?.top===mainWindow?.webContents.mainFrame;if(!meetingCaptureAllowed||!trustedFrame||!request.audioRequested){callback(null);return}try{const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});if(!sources.length){callback(null);return}callback({video:sources[0],audio:'loopback'})}catch{callback(null)}});
  historyStore=createHistoryStore(path.join(app.getPath('userData'),'history.json'),fs);
  meetingNotesStore=createMeetingNotesStore(path.join(app.getPath('userData'),'meeting-notes.json'),fs);
  scratchpadStore=createScratchpadStore(path.join(app.getPath('userData'),'scratchpad.json'),fs);
  flowFeatures=createFlowFeatures({
    globalShortcut,
    readContext:async()=>{if(process.platform!=='win32'||!fsSync.existsSync(hookPath))return null;const out=(await runHelper(['--context'],2500)).trim();const parsed=JSON.parse(out);return parsed&&typeof parsed==='object'?parsed:null},
    sendUndo:()=>runHelper(['--undo'],3000),
    textInserter,
    pipeline:dictationPipeline,
    getSettings:()=>settingsStore.get(),
    updateSettings:async patch=>{const next=await settingsStore.update(patch);appSettings=next;return next},
    getHistory:()=>historyStore,
    scratchpad:()=>scratchpadStore,
    rewrite:(providerId,text,mode,options)=>createRewriteService({providers:providerVault,settings:settingsStore}).rewrite(providerId,text,mode,options),
    captureSelection:async()=>{const appInfo=await getForegroundApp();let context=null;if(appInfo){const category=classifyApplication(appInfo.process,appInfo.title);let style='formal';try{style=normaliseAppStyles((await settingsStore.get()).appStyles)[category]||'formal'}catch{}context={appName:appInfo.process,category,style}}if(!appInfo||isSelectionCopyUnsafe(appInfo.process))return{text:'',context};let text='';try{text=await textInserter.captureSelection()}catch{text=''}return{text,context}},
    indicator:recordingIndicator,
    notify:({title,body,onClick})=>{try{const {Notification}=require('electron');if(!Notification.isSupported())return;const note=new Notification({title,body,silent:true,icon:trayIconPath()});if(onClick)note.on('click',onClick);note.show()}catch{}},
    sendToRenderer:(channel,payload)=>{if(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.webContents.isLoadingMainFrame())mainWindow.webContents.send(channel,payload)},
    sendRecordingCommand,
    showScratchpad:()=>{void Promise.resolve(showMainWindow()).then(()=>{if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('app:navigate','scratchpad')})},
    diagnostic:(name,level,data)=>recordDiagnostic(name,level,data),
  });
  flowFeatures.registerIpc(ipcMain,sender=>Boolean(mainWindow&&!mainWindow.isDestroyed()&&sender===mainWindow.webContents));
  settingsStore=createSettingsStore(path.join(app.getPath('userData'),'settings.json'),fs);
  providerVault=createProviderVault(path.join(app.getPath('userData'),'providers.json'),safeStorage,fs);
  meetingNotesAI=createMeetingNotesAI({providers:providerVault});
  try{const recovered=await meetingNotesStore.recoverInterrupted();if(recovered)recordDiagnostic('meeting.recovered-interrupted','warn',{count:recovered})}catch{recordDiagnostic('meeting.recovery-failed','error',{code:'meeting-notes-unreadable'})}
  appSettings=await settingsStore.get();
  try{await refreshWorkerEnv()}catch{}
  try { configureWindowsLogin({app,settings:appSettings}); }
  catch(error) { appSettings={...appSettings,launchAtLogin:false};await settingsStore.update({launchAtLogin:false});recordDiagnostic('startup.configuration-failed','error',{code:'login-item-configuration-failed'}); }
  launchHidden=isHiddenStartup({app,argv:process.argv});
  if(appSettings.floatingBarPosition)recordingIndicator.loadPosition(appSettings.floatingBarPosition);
  recordingIndicator.setAICommandEnabled(appSettings.aiCommandShortcutEnabled);
  recordingIndicator.setTheme('dark');
  recordingIndicator.setMode('resting');
  createTray();
  if(launchHidden)recordDiagnostic('app.background-started','info',{source:'windows-login'});
  await createWindow({show:!launchHidden});
  const savedShortcut=appSettings;
  activeShortcut=savedShortcut.shortcut;
  try {
    shortcutController.start(savedShortcut.shortcut,savedShortcut.shortcutMode);
    recordDiagnostic('shortcut.registered','info',{shortcut:savedShortcut.shortcut,mode:savedShortcut.shortcutMode,result:'success',helperAvailable:fsSync.existsSync(hookPath)});
  } catch(error) {
    recordDiagnostic('shortcut.registration-failed','error',{code:'startup-shortcut-failed',shortcut:savedShortcut.shortcut,mode:savedShortcut.shortcutMode});
    emitShortcutEvent({type:'error',message:String(error)});
    const fallback={shortcut:'Control+Shift+Space',shortcutMode:'toggle'};
    await settingsStore.update(fallback);
    appSettings={...appSettings,...fallback};
    activeShortcut=fallback.shortcut;
    try {
      shortcutController.start(fallback.shortcut,fallback.shortcutMode);
      recordDiagnostic('shortcut.fallback-registered','warn',{shortcut:fallback.shortcut,mode:fallback.shortcutMode,result:'success'});
    } catch(fallbackError) {
      recordDiagnostic('shortcut.fallback-failed','error',{code:'default-toggle-conflict'});
      emitShortcutEvent({type:'error',message:String(fallbackError)});
    }
  }
  configurePasteLastShortcut(appSettings.pasteLastShortcutEnabled);
  configureAICommandShortcut(appSettings.aiCommandShortcutEnabled,appSettings.aiCommandShortcutKey);
  flowFeatures?.configure(appSettings);
  setupMeetingDetector().setEnabled(appSettings.meetingDetection!==false);
  recordDiagnostic('keyboard-helper.status','info',{helperAvailable:fsSync.existsSync(hookPath),status:shortcutController.status().helperRunning?'running':'not-running'});
  refreshTrayMenu();
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)void createWindow({show:true});else showMainWindow()});
}).catch(error=>{
  recordDiagnostic('app.startup-failed','error',{code:'app-ready-rejected'});
  testMark(`app-ready-error ${error.stack||error}`);
  process.exitCode=1;
});
app.on('before-quit',()=>{isQuitting=true});
app.on('will-quit',()=>{
  recordDiagnostic('app.shutdown','info',{status:'will-quit'});
  meetingCaptureAllowed=false;
  shortcutController.stop();
  configurePasteLastShortcut(false);
  configureAICommandShortcut(false,null);
  flowFeatures?.dispose();
  recordingIndicator.close();
  if(tray&&!tray.isDestroyed())tray.destroy();
  transcriptionWorker.stop();
  for(const child of jobs.values())child.kill();
  jobs.clear();
});
app.on('window-all-closed',()=>{if(appSettings?.closeToTray)return;if(process.platform!=='darwin')app.quit()});

