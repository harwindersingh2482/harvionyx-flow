import {it,expect} from 'vitest';
import {createRequire} from 'node:module';
import {wordError} from '../src/ui/ReviewPanel';
const require=createRequire(import.meta.url);
const {correctVocabulary}=require('../electron/vocabulary-correction.cjs');
const {applyBacktrack}=require('../electron/backtrack.cjs');
const {learnCorrections}=require('../electron/correction-learning.cjs');
const {createDictationPipeline}=require('../electron/dictation-pipeline.cjs');

it.each(['Haryonix','Haryvionics','Harvionix','Harvey Onyx'])('recovers %s from the dictionary', heard=>{
  expect(correctVocabulary(heard+' Flow',['Harvionyx']).text).toBe('Harvionyx Flow');
});
it('leaves uncertain screen names, ordinary words and competing names alone',()=>{
  expect(correctVocabulary('Haryonix',['Harvionyx'],{personal:[]}).text).toBe('Haryonix');
  expect(correctVocabulary('haryonix',['Harvionyx']).text).toBe('haryonix');
  expect(correctVocabulary('Haryonix',['Harvionyx','Harvionix']).text).toBe('Haryonix');
});
it.each([' actually.\n\nLets',", actually, let's",' — sorry, let’s'])('recognises a restarted launch date across %s',cue=>{
  expect(applyBacktrack('I was thinking we should launch the website on Friday'+cue+' launch it on Monday instead.')).toBe('I was thinking we should launch the website on Monday instead.');
});
it('preserves different actions and ordinary uses of actually',()=>{
  const t='Launch the website on Friday. Actually, review it on Monday.';
  expect(applyBacktrack(t)).toBe(t);
});
it('learns two variants in one correction',()=>{
  expect(learnCorrections('Try Haryonix here and Haryvionics there today','Try Harvionyx here and Harvionyx there today',['Harvionyx'])).toHaveLength(2);
});
it('measures substitutions, insertions and deletions against verbatim words',()=>{
  expect(wordError("Let's meet on Monday.",'Lets talk Monday please')).toEqual({errors:3,words:4});
  expect(wordError('','anything')).toBeNull();
});
it.each([true,false])('keeps stage history only on request (%s)',async qualityReview=>{
  let row:any;
  const pipeline=createDictationPipeline({
    settings:{get:async()=>({qualityReview,formatting:'clean',vocabulary:['Harvionyx'],aiProviderId:'test'})},
    localTranscribe:async()=>({text:'Haryonix at 3.45pm',language:'en'}),
    rewrite:async()=>({text:'Harvionix at 3.45pm.'}),
    history:{append:async(value:any)=>{row=value;return {id:'1'}}}
  });
  await pipeline.process({recordingPath:'sample.wav',model:'base'});
  expect(row.text).toBe('Harvionyx at 3:45 PM.');
  expect(row.review).toEqual(qualityReview?{raw:'Haryonix at 3.45pm',cleaned:'Harvionyx at 3.45pm',editor:'Applied',engine:'local',model:'base'}:undefined);
});
