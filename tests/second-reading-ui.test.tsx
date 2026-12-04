// @vitest-environment jsdom
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import {SecondReading} from '../src/ui/SecondReading';

it('compares locally and copies only explicitly selected changes',async()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  const secondReading=vi.fn(async()=>({
    draft:'Send to Ravi.',alternate:'Send to Rabi.',
    suggestions:[{start:8,from:'Ravi',to:'Rabi',reason:'Local recording comparison'}]
  }));
  const copyText=vi.fn(async()=>true);
  const previous=window.flow;
  Object.assign(window,{flow:{secondReading,copyText}});
  const el=document.createElement('div');
  document.body.appendChild(el);
  const root=createRoot(el);
  try {
    await act(async()=>root.render(<SecondReading id="sample" models={['base','medium']}/>));
    await act(async()=>el.querySelector('button')!.click());
    expect(secondReading).toHaveBeenCalledWith('sample','medium');
    const copy=el.querySelectorAll('button')[1];
    await act(async()=>copy.click());
    expect(copyText).toHaveBeenLastCalledWith('Send to Ravi.');
    await act(async()=>el.querySelector('input')!.click());
    await act(async()=>copy.click());
    expect(copyText).toHaveBeenLastCalledWith('Send to Rabi.');
  } finally {
    await act(async()=>root.unmount());
    el.remove();
    Object.assign(window,{flow:previous});
  }
});
