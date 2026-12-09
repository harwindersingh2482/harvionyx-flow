import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {ReadAloudPanel} from '../src/ui/ReadAloudPanel';

it('shows the current passage and keeps automatic listening opt-in',async()=>{
  const info={
    downloaded:true,loading:false,state:'playing',voices:[],indicVoices:[],podcastLanguages:[],
    preferences:{spokenReplies:true,continuous:false,speed:1,readingMode:'natural',latinLanguage:'en',pronunciations:''},
    playback:{current:'Second passage.',index:1,total:3,remaining:7},answer:'An answer on screen.'
  };
  const speechControl=vi.fn(async()=>info);
  const setSpeechPreferences=vi.fn(async()=>info);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('flow',{speechInfo:async()=>info,speechControl,setSpeechPreferences});
  const host=document.createElement('div');
  const root=createRoot(host);
  try{
    await act(async()=>root.render(<ReadAloudPanel onMessage={()=>{}}/>));
    expect(host.querySelector('mark')?.textContent).toBe('Second passage.');
    expect(host.textContent).toContain('An answer on screen.');
    const next=[...host.querySelectorAll('button')].find(button=>button.textContent==='Next');
    await act(async()=>next!.click());
    expect(speechControl).toHaveBeenCalledWith('next');
    const follow=[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find(input=>input.closest('label')?.textContent?.includes('Automatically listen'))!;
    expect(follow.checked).toBe(false);
    await act(async()=>follow.click());
    expect(setSpeechPreferences).toHaveBeenCalledWith({continuous:true});
  }finally{
    await act(async()=>root.unmount());
    vi.unstubAllGlobals();
  }
});
