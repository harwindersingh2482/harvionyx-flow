import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {SoftwareUpdate} from '../src/ui/SoftwareUpdate';

const base={current:'1.0.2',latest:'1.1.0',available:true,url:'',notes:'## Highlights\n- **Automatic** updates',size:239075328};
const preferences={checkForUpdates:true,autoDownload:true,installOnExit:true,updateNotifications:true};
let root:ReturnType<typeof createRoot>|null=null,host:HTMLElement|null=null;

async function show(info:Record<string,unknown>|null,props:Record<string,unknown>={},flow:Record<string,unknown>={}){
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;
  (window as unknown as {flow:Record<string,unknown>}).flow=flow;
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>{root!.render(<SoftwareUpdate info={info as never} {...props}/>)});
  return host;
}
const button=(name:string)=>[...host!.querySelectorAll('button')].find(item=>item.textContent===name) as HTMLButtonElement|undefined;
afterEach(async()=>{await act(async()=>root?.unmount());host?.remove();root=null;host=null});

it('shows download progress as a labelled progress bar with the size',async()=>{
  const view=await show({...base,stage:'downloading',progress:42});
  const bar=view.querySelector('[role="progressbar"]')!;
  expect(bar.getAttribute('aria-valuenow')).toBe('42');
  expect(bar.getAttribute('aria-label')).toBe('Update download');
  expect(view.querySelector('.sw-progress i')!.getAttribute('style')).toContain('42%');
  expect(view.querySelector('[role="status"]')!.textContent).toContain('42% of 228 MB');
  expect(button('Download update')).toBeUndefined();
  expect(button('Restart and update')).toBeUndefined();
});

it('offers Restart and update once the download is verified, and reports a refusal',async()=>{
  const installUpdate=vi.fn(async()=>{throw new Error("Error invoking remote method 'updates:install': Error: Finish recording or processing before updating.")});
  const view=await show({...base,stage:'ready',ready:true,autoInstall:true,progress:100},{},{installUpdate});
  expect(view.querySelector('[role="status"]')!.textContent).toContain('downloaded and verified');
  await act(async()=>{button('Restart and update')!.click()});
  expect(installUpdate).toHaveBeenCalledOnce();
  expect(view.querySelector('[role="alert"]')!.textContent).toBe('Finish recording or processing before updating.');
});

it('renders release notes as formatted text, never as HTML',async()=>{
  const view=await show({...base,stage:'ready',ready:true,autoInstall:true,notes:'## Highlights\n- **Automatic** updates\n\n<img src=x onerror=alert(1)>'});
  const notes=view.querySelector('.update-notes')!;
  expect(notes.querySelector('summary')!.textContent).toBe('What’s new in 1.1.0');
  expect(notes.querySelector('strong')!.textContent).toBe('Automatic');
  expect(notes.querySelector('img')).toBeNull();
});

it('lets a failed download be retried and a manual download be started',async()=>{
  const downloadUpdate=vi.fn(async()=>({}));
  let view=await show({...base,stage:'error',error:'The download did not finish.'},{},{downloadUpdate});
  expect(view.querySelector('.update-error')!.textContent).toBe('The download did not finish.');
  await act(async()=>{button('Retry download')!.click()});
  expect(downloadUpdate).toHaveBeenCalledOnce();
  await act(async()=>root!.unmount());host!.remove();
  view=await show({...base,stage:'available'},{},{downloadUpdate});
  expect(view.querySelector('[role="status"]')!.textContent).toContain('Syllorbit 1.1.0 is available');
  expect(button('Download update')).toBeDefined();
});

it('saves each preference and checks on request in Settings',async()=>{
  const save=vi.fn(),checkForUpdates=vi.fn(async()=>({}));
  const view=await show({current:'1.1.0',latest:'1.1.0',available:false,url:'',notes:'',stage:'current',checked:Date.UTC(2026,11,11,9,30)},{preferences,save},{checkForUpdates});
  expect(view.querySelector('h2')!.textContent).toBe('Software updates');
  expect(view.textContent).toContain('Version 1.1.0');
  expect(view.querySelector('[role="status"]')!.textContent).toContain('You have the latest version');
  const boxes=[...view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  expect(boxes.map(box=>box.getAttribute('aria-label'))).toEqual(['Check for updates automatically','Download updates in the background','Install downloaded updates when I quit Syllorbit','Notify me when an update is ready']);
  await act(async()=>{boxes[1].click()});
  expect(save).toHaveBeenCalledWith({autoDownload:false});
  await act(async()=>{button('Check for updates')!.click()});
  expect(checkForUpdates).toHaveBeenCalledOnce();
  expect(view.querySelector('.mac-install-guide')).toBeNull();
});

it('guides a Mac that cannot replace itself through the six manual steps',async()=>{
  const guideUpdate=vi.fn(async()=>true),revealUpdate=vi.fn(async()=>true);
  const view=await show({...base,stage:'ready',ready:true,mac:true,autoInstall:false},{},{guideUpdate,revealUpdate});
  expect(button('Restart and update')).toBeUndefined();
  const steps=[...view.querySelectorAll('.mac-install-guide ol li')].map(item=>item.textContent||'');
  expect(steps).toHaveLength(6);
  expect(steps.join(' ')).toMatch(/Quit Syllorbit.*Applications.*Replace.*Reopen.*Microphone.*Accessibility/s);
  const guide=view.querySelector('.mac-install-guide')!.textContent||'';
  expect(guide).toContain('Privacy & Security');
  expect(guide).toContain('not notarized by Apple');
  await act(async()=>{button('Open installer')!.click()});
  await act(async()=>{button('Show in Finder')!.click()});
  expect(guideUpdate).toHaveBeenCalledOnce();
  expect(revealUpdate).toHaveBeenCalledOnce();
});

it('offers both the automatic and the guided install on a Mac in Applications',async()=>{
  const view=await show({...base,stage:'ready',ready:true,mac:true,autoInstall:true});
  expect(button('Restart and update')).toBeDefined();
  expect(button('Open installer')).toBeDefined();
  expect(view.querySelector('.mac-install-guide')!.hasAttribute('open')).toBe(false);
});

it('can be hidden from the banner and stays quiet when there is nothing to say',async()=>{
  const dismiss=vi.fn();
  const view=await show({...base,stage:'available'},{dismiss});
  await act(async()=>{button('Hide')!.click()});
  expect(dismiss).toHaveBeenCalledOnce();
  await act(async()=>root!.unmount());host!.remove();
  const empty=await show(null,{preferences,save:vi.fn()});
  expect(empty.textContent).toContain('Version …');
  expect(empty.querySelector('[role="alert"]')).toBeNull();
});
