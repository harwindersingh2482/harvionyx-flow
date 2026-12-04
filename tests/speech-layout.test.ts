import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {timedLayout,renderPoints,formatEnglish,editProblem}=require('../electron/speech-layout.cjs');
const {createDictationPipeline}=require('../electron/dictation-pipeline.cjs');
const {applyBacktrack}=require('../electron/backtrack.cjs');
const words=[{word:'First',start:0,end:.4},{word:'Second',start:1.6,end:2}];
it('uses word timing within one segment without losing punctuation',()=>{
  expect(timedLayout('First! Second?', [{words}],undefined,'paragraphs',1.1)).toBe('First!\n\nSecond?');
  expect(timedLayout('First! Second?', [],words,'paragraphs',1.5)).toBe('First! Second?');
  expect(timedLayout('First! Second?', [],words,'off',1)).toBe('First! Second?');
});
it('falls back to timed segments and never drops unmatched text',()=>{
  const segments=words.map(w=>({...w,text:w.word}));
  expect(timedLayout('First Second',segments,[],'bullets',1)).toBe('First\n\nSecond');
  expect(timedLayout('First extra Second',segments,[],'bullets',1)).toBe('First extra Second');
});
it('does not double bullet existing lists or force a single point into a list',()=>{
  expect(renderPoints('One','bullets')).toBe('One');
  expect(renderPoints('One\n\n• Two','bullets')).toBe('• One\n• Two');
});
it('formats explicit rupees and narrow nonbreaking time spaces',()=>{
  expect(formatEnglish('Rs. 47,850 and 125750.50 rupees at 2:45\u202fpm')).toBe('₹47,850 and ₹1,25,750.50 at 2:45 PM');
  expect(formatEnglish('USD 125750 and 12.5%')).toBe('USD 125750 and 12.5%');
});
it('reschedules the original event across a pause and preserves other appointments',()=>{
  const a="Please schedule the client presentation for Wednesday at 11:30 am.\n\nActually let's move it to Thursday at 2:45 pm instead.";
  expect(formatEnglish(applyBacktrack(a))).toBe('Please schedule the client presentation for Thursday at 2:45 PM instead.');
  const b='Schedule the call for Monday. Actually, schedule another call for Tuesday.';
  expect(applyBacktrack(b)).toBe(b);
});
it('rejects altered numbers, negation and merged points',()=>{
  expect(editProblem('Pay ₹1,25,750','Pay ₹125,750',true)).toBe('');
  expect(editProblem('Pay 12.5%','Pay 15%',true)).toBeTruthy();
  expect(editProblem('Do not publish','Publish',true)).toBeTruthy();
  expect(editProblem('First\n\nSecond','First, second',true)).toBeTruthy();
  expect(editProblem('Improve productivity. Although it was hard, we finished.','Improve productivity, although it was hard. We finished.',true)).toBeTruthy();
});
it('protects pause structure through AI editing and renders plain text bullets',async()=>{
  const pipeline=createDictationPipeline({
    settings:{get:async()=>({formatting:'clean',pauseLayout:'bullets',aiProviderId:'p'})},
    localTranscribe:async()=>({text:'First. Second.',words,language:'en'}),
    rewrite:async()=>({text:'First and second.'})
  });
  const r=await pipeline.process({recordingPath:'test.wav',model:'base'});
  expect(r.text).toBe('• First.\n• Second.');
  expect(r.polished).toBe(false);
});
it('supports explicit spoken points without timing metadata',async()=>{
  const pipeline=createDictationPipeline({
    settings:{get:async()=>({formatting:'clean',pauseLayout:'bullets'})},
    localTranscribe:async()=>({text:'check inventory new point call the supplier',language:'en'})
  });
  expect((await pipeline.process({recordingPath:'test.wav',model:'base'})).text).toBe('• Check inventory\n• Call the supplier');
});
