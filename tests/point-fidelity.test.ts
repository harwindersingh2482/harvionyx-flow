import { it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {createDictationPipeline} = require('../electron/dictation-pipeline.cjs');
const {applyKnownTerms} = require('../electron/known-terms.cjs');
const {formatLists} = require('../electron/list-format.cjs');
const {editProblem} = require('../electron/edit-guard.cjs');
const {attachDiscussionTopic} = require('../electron/topic-boundary.cjs');

const discussion = 'This morning, I had a detailed discussion with Prabhjot Singh, Vaishnavi Iyer, and Raghav Chaturvedi.';
const tools = 'Regarding our upcoming expansion strategy, our development team is currently experimenting with LangChain, Pinecone, PostgreSQL, and N10 to build an intelligent customer support system.';
const intro = 'I think we should prioritize three things.';
const items = 'Improving operational efficiency, strengthening customer relationships, and reducing unnecessary expenses.';
async function run(text:string, prefs={}) {
  const pipeline=createDictationPipeline({
    settings:{get:async()=>({formatting:'clean',pauseLayout:'paragraphs',pauseMode:'smart',vocabulary:[],...prefs})},
    localTranscribe:async()=>({text,language:'en',segments:[]})
  });
  return (await pipeline.process({recordingPath:'example.wav',model:'base'})).text;
}
it('repairs the reported transcript through the offline pipeline',async()=>{
  const text=await run([discussion,tools,intro,items].join('\n\n'));
  expect(text).toContain('Chaturvedi regarding our upcoming expansion strategy.\n\nOur development team');
  expect(text).toContain('PostgreSQL, and n8n to build');
  expect(text).toContain('three things:\n- Improving operational efficiency.\n- Strengthening customer relationships.\n- Reducing unnecessary expenses.');
});
it('respects strict boundaries and disabled features',async()=>{
  const text=await run([discussion,tools,intro,items].join('\n\n'),{pauseMode:'strict',knownTerms:false,autoLists:false});
  expect(text).toContain('Chaturvedi.\n\nRegarding');
  expect(text).toContain('N10');
  expect(text).not.toContain('\n- ');
});
it('keeps legitimate topic openings',async()=>{
  const text='We finished early.\n\nRegarding our budget, our team will review it tomorrow.';
  expect(await run(text)).toBe(text);
});
it('respects aligned pauses but joins a stranded topic on the same side',()=>{
  const measured = discussion+'\n\n'+tools;
  expect(attachDiscussionTopic(measured,false)).toBe(measured);
  expect(attachDiscussionTopic(discussion+' Regarding our budget.\n\nWork starts tomorrow.',false))
    .toContain('Chaturvedi regarding our budget.\n\nWork starts tomorrow.');
});
it('catches a clause moved by the editor despite unchanged paragraph count',()=>{
  expect(editProblem('We met about the new plan.\n\nThey started work.', 'We met.\n\nAbout the new plan, they started work.',true)).toMatch(/moved/);
});
it.each(['Take the N10 bus.', 'Use model N10 with PostgreSQL and Pinecone.', 'Compare N10 and N11.', 'See /N10 in PostgreSQL and Pinecone.'])('leaves identifiers alone in %s',s=>{
  expect(applyKnownTerms(s).text).toBe(s);
});
it('honors a personal N10 spelling',()=>{
  expect(applyKnownTerms(tools,{vocabulary:['N10']}).text).toContain('N10');
});
it('handles another software context without learning a global replacement',()=>{
  expect(applyKnownTerms('Integrate Anatan with Salesforce.').text).toBe('Integrate n8n with Salesforce.');
  expect(applyKnownTerms('I spoke with Anatan.').text).toBe('I spoke with Anatan.');
});
it('preserves prices and the sentence after a separate list',()=>{
  const text='Three goals.\n\nSave ₹1,25,000, raise margins by 2.5%, and hire two engineers. We start tomorrow.';
  expect(formatLists(text).text).toBe('Three goals:\n- Save ₹1,25,000.\n- Raise margins by 2.5%.\n- Hire two engineers.\n\nWe start tomorrow.');
});
it('does not consume a mismatched enumeration',()=>{
  const text='Four goals.\n\n'+items;
  expect(formatLists(text).text).toBe(text);
});
