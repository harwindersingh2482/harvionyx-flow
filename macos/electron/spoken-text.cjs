// Only change the spoken copy. Never rewrite source text or clipboard contents.
const symbols = {
  '.':'dot', ',':'comma', ':':'colon', ';':'semicolon', '?':'question mark', '!':'exclamation mark',
  '@':'at', '#':'hash', '$':'dollar', '₹':'rupee', '%':'percent', '&':'and', '*':'asterisk',
  '+':'plus', '-':'minus', '=':'equals', '<':'less than', '>':'greater than', '/':'slash',
  '\\':'backslash', '_':'underscore', '|':'pipe', '~':'tilde', '^':'caret', '→':'right arrow',
  '←':'left arrow', '(':'open parenthesis', ')':'close parenthesis', '[':'open bracket',
  ']':'close bracket', '{':'open brace', '}':'close brace', '"':'quote', "'":'apostrophe',
  '\x60':'backtick', '≤':'less than or equal to', '≥':'greater than or equal to', '≠':'not equal to'
};
const emoji = /(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{1,2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}])*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*|[\uFE0F\u20E3])/gu;
function money(_, sign, amount, fraction) {
  const [major, minor] = ({'₹':['rupee','paisa'],'$':['dollar','cent'],'€':['euro','cent'],'£':['pound','penny']})[sign];
  const n = amount.replaceAll(',', '');
  const cents = Number((fraction || '').padEnd(2,'0'));
  return n+' '+major+(Number(n)===1?'':'s')+(cents?' and '+cents+' '+(cents===1?minor:({paisa:'paise',penny:'pence'}[minor]||'cents')):'');
}
function natural(s) {
  return s
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g,'$1')
    .replace(/\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g,'$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,!?;:)\]]/gi,'link')
    .replace(/^[ \t]*(?:[-*_=\s|:]){3,}$/gm,'')
    .replace(/^[ \t]*(?:#{1,6}|>+|[-•–—*+])[ \t]+/gm,'')
    .replace(/^[ \t]*(\d+)[.)][ \t]+/gm,'$1, ')
    .replace(/^[ \t]*\[([ xX])\]\s*/gm,(_,v)=>v.trim()?'Completed. ':'Pending. ')
    .replace(/(?:--?>|=>|[→➔➜➝➞➟➠➡⇒⟶➤])\uFE0F?/gu,'\uE000')
    .replace(/←/g,' from ').replace(/↔/g,' both ways ')
    .replace(/[\u2190-\u21FF\u2794-\u27BF\u2900-\u297F]/gu,' ')
    .replace(/\b(\d+(?:\.\d+)?)\s*×\s*(?=\d)/g,'$1 times ')
    .replace(/(\d)\s*°([CF])\b/g,(_,n,u)=>n+' degrees '+(u==='C'?'Celsius':'Fahrenheit'))
    .replace(/❌\s*(?=(?:supported|available|allowed|enabled)\b)/gi,'not ')
    .replace(emoji,' ')
    .replace(/^[ \t\uE000]+|[ \t\uE000]+$/gm,'')
    .replace(/\uE000(?:[ \t]*\uE000)*/g,', then ')
    .replace(/[•▪◆◇●○■□✓✔☑★☆✦✧─━│┃]+/g,' ')
    .replace(/\bC\+\+/gi,'C plus plus').replace(/\b([CF])#/gi,'$1 sharp')
    .replace(/\b([\w.+-]+)@([\w.-]+\.[a-z]{2,})\b/gi,(_,name,domain)=>name.replaceAll('.',' dot ')+' at '+domain.replaceAll('.',' dot '))
    .replace(/([₹$€£])\s*(\d[\d,]*\d|\d)(?:\.(\d{1,2}))?(?!\d|\.\d)/g,money)
    .replace(/(\d)\s*%/g,'$1 percent')
    .replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g,(raw,y,m,d)=>{
      const date=new Date(Date.UTC(+y,+m-1,+d));
      return date.getUTCMonth()===+m-1&&date.getUTCDate()===+d
        ?date.toLocaleDateString('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}):raw;
    })
    .replace(/(\d)\s*[–—]\s*(?=\d)/g,'$1 to ')
    .replace(/\b(\d{1,2}):([0-5]\d)\s*([ap])\.?m\b\.?/gi,(all,h,m,a)=>h+' '+(m==='00'?'':m.startsWith('0')?'oh '+m:m)+' '+a.toUpperCase()+' M'+(all.endsWith('.')?'.':''))
    .replace(/\b(\d{1,2}):([0-5]\d)\b/g,(_,h,m)=>h+' '+(m==='00'?"o'clock":m.startsWith('0')?'oh '+m:m))
    .replace(/\b(Dr|Mr|Mrs|Prof|e\.g|i\.e)\./gi,(_,v)=>({dr:'Doctor',mr:'Mister',mrs:'Missus',prof:'Professor','e.g':'for example','i.e':'that is'})[v.toLowerCase()])
    .replace(/\b(?:AI|API|CEO|URL|GPU|CPU|USB|HTML|HTTP|PDF|SQL|UI|UX)\b/g,v=>[...v].join(' '))
    .replace(/>=|<=|!=|[<>≤≥≠=&]/g,v=>' '+({'>=':symbols['≥'],'<=':symbols['≤'],'!=':symbols['≠']}[v]||symbols[v])+' ')
    .replace(/(\d)\s*\+\s*(?=\d)/g,'$1 plus ')
    .replace(/[ \t]*\|[ \t]*/g,', ').replace(/^[, ]+|[, ]+$/gm,'')
    .replace(/[*_#\x60~^\\]+/g,' ');
}
function cleanForSpeech(text, options={}) {
  let s=String(text||'').replace(/\r/g,'');
  if(options.readingMode==='exact') {
    s=Array.from(s,c=>symbols[c]?' '+symbols[c]+' ':c).join('');
  } else {
    s=natural(s);
    const names=new Map([['harvionyx','Har vee on ix']]);
    for(const row of String(options.pronunciations||'').split('\n').slice(0,100)){
      const [key,value]=row.split('=').map(x=>x.trim());
      if(key && value && key.length<=80 && value.length<=100)names.set(key.toLowerCase(),value);
    }
    const pattern=[...names.keys()].sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('|');
    s=s.replace(new RegExp('(?<![\\p{L}\\p{N}])('+pattern+')(?![\\p{L}\\p{N}])','giu'),m=>names.get(m.toLowerCase())||m);
  }
  return s.replace(/[ \t]+/g,' ').replace(/ +([.,!?;:])/g,'$1').replace(/^ +| +$/gm,'').trim();
}

const sentences=new Intl.Segmenter('en',{granularity:'sentence'});
function splitForSpeech(text,max=240,options={}){
  max=Math.max(2,max);
  const pieces=[];
  for(const line of cleanForSpeech(text,options).split(/\n+/)){
    for(const {segment} of sentences.segment(line)){
      let rest=segment.trim();
      while(rest.length>max){
        let cut=rest.lastIndexOf(' ',max);
        if(cut<1)cut=Math.max(2,max)-(/[\uD800-\uDBFF]/.test(rest[max-1])?1:0);
        pieces.push(rest.slice(0,cut).trim());
        rest=rest.slice(cut).trim();
      }
      if(rest)pieces.push(rest);
    }
  }
  return pieces.filter(x=>/[\p{L}\p{N}]/u.test(x));
}

// Switch voices at script boundaries, keeping punctuation with its preceding phrase.
function languageRuns(text,latin='en'){
  const runs=[];
  let start=0,language='';
  for(const match of text.matchAll(/\p{L}/gu)){
    const c=match[0];
    const next=/\p{Script=Latin}/u.test(c)?latin:/\p{Script=Devanagari}/u.test(c)?'hi':/\p{Script=Gurmukhi}/u.test(c)?'pa':'unsupported';
    if(language && language!==next){runs.push({text:text.slice(start,match.index).trim(),language});start=match.index;}
    language=next;
  }
  runs.push({text:text.slice(start).trim(),language:language||'en'});
  return runs;
}
module.exports={cleanForSpeech,splitForSpeech,languageRuns};
