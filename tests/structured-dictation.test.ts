import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
import {selectedText} from '../src/ui/SecondReading';
const require=createRequire(import.meta.url);
const {formatLists}=require('../electron/list-format.cjs');
const {pauseLayout}=require('../electron/speech-layout.cjs');
const {editProblem}=require('../electron/edit-guard.cjs');
const {secondReading}=require('../electron/second-reading.cjs');
const {repairSpeech}=require('../electron/speech-repair.cjs');

it('recognizes a qualified count and uses sentence case',()=>{
  const r=formatLists('There are four things we need to improve. Customer acquisition, Employee Productivity, Financial Management and Technical Infrastructure.');
  expect(r.text).toBe('There are four things we need to improve:\n- Customer acquisition.\n- Employee productivity.\n- Financial management.\n- Technical infrastructure.');
});
it('recognizes a missing colon without losing product casing',()=>{
  expect(formatLists('Three areas we must review GitHub Actions, support costs and customer retention.').text)
    .toContain('review:\n- GitHub Actions.');
});
it('joins only a consecutive spoken run across pauses',()=>{
  const r=formatLists('Keep this.\n\nFirst, check inventory. Second, call suppliers.\n\nThird, order materials. Finally, confirm delivery. We start tomorrow.');
  expect(r.text).toBe('Keep this.\n\n1. Check inventory.\n2. Call suppliers.\n3. Order materials.\n4. Confirm delivery.\n\nWe start tomorrow.');
});
it('preserves nonconsecutive ordinals',()=>{
  const s='First, check inventory.\n\nThird, order materials.';
  expect(formatLists(s).text).toBe(s);
});
it('formats two independent lists in the same paragraph',()=>{
  const s='Three goals: hire engineers, improve onboarding and lower costs. First, review applications. Second, conduct interviews. Third, send offers.';
  expect(formatLists(s).lists).toHaveLength(2);
});
it('detects an editor changing the type of a sentence',()=>{
  expect(editProblem('Our team is expanding.','Is our team expanding?',true)).toMatch(/question/);
  expect(editProblem('Are companies hiring?','Are companies hiring?',true)).toBe('');
});
it('offers competing audio evidence without silently rewriting a real question',()=>{
  const s='Send it to Sindeep. Are companies expecting growth of 15%?';
  expect(secondReading(s,'Are companies expecting growth?').suggestions).toEqual([]);
  const r=secondReading(s,'Send it to Sandeep. Our company is expecting growth.');
  expect(r.draft).toBe(s);
  expect(selectedText(r.draft,r.suggestions)).toBe('Send it to Sandeep. Our company is expecting growth of 15%.');
});
it('distinguishes possible surnames from spellings heard by the second model',()=>{
  const r=secondReading('Meet Jasprit Kaur and Aditya Narayan.','Meet Jaspreet Kaur and Aditya Narayan.');
  expect(r.suggestions).toContainEqual(expect.objectContaining({to:'Narayanan',reason:'Possible name spelling'}));
  expect(r.suggestions).toContainEqual(expect.objectContaining({to:'Jaspreet',reason:'Local recording comparison'}));
});
it('ignores similar words spoken in unrelated parts of the recording',()=>{
  expect(secondReading('Talk to Shreya.','Talk to Shreya. Sorry, try again.').suggestions).toEqual([]);
});
it('bridges a brief noise burst only inside a confirmed word gap',()=>{
  const timeline={duration:4,speech:{start:0,end:4},pauses:[{start:1,end:1.56},{start:1.72,end:2.32}]};
  const words=[{word:'Ready',start:0,end:1},{word:'Continue',start:2.32,end:4}];
  expect(pauseLayout('Ready Continue',{timeline,words,mode:'strict',threshold:1.1}).text).toContain('\n\n');
  expect(pauseLayout('Ready Continue',{timeline,words:[],mode:'strict',threshold:1.1}).text).not.toContain('\n\n');
});
it('removes unfinished requests and preserves genuine conditions',()=>{
  expect(repairSpeech('Will you, would you call the supplier?').text).toBe('Would you call the supplier?');
  expect(repairSpeech('If we want to, we should cancel the order.').text).toBe('If we want to, we should cancel the order.');
});
