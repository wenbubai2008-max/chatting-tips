const fs=require('fs'),read=x=>require('../../data/'+x+'.json');
const topics=read('reply-topics'),lexicon=read('lexicon-id')
const bundle={topics,lexicon,settings:read('settings'),rules:read('rules'),scoring:read('scoring'),phrases:read('chat-phrases').phrases,openers:read('openers'),polish:read('polish-templates')}
const engine=require('../../js/matcher').createEngine(bundle)
const cases=require('../../tests/fixtures/v31-eval500-frozen.json')
const pref={stage:2,personality:'auto',goal:'auto'}
const run=(t,web=false)=>engine.matchReply(t.msg,pref,'',web?{}:{prevMessage:t.prev})
module.exports={topics,engine,cases,run,bundle,pref}
if(require.main===module){
const old=fs.readFileSync('scripts/test-v30-eval500.js','utf8')
const a=old.indexOf('function buildEval500()'),b=old.indexOf('const EVAL_500 =')
if(a<0||b<a)throw Error('wrong baseline')
const dev=Function(old.slice(a,b)+';return buildEval500()')()
const train=[]
for(const t of topics)for(const k of t.keys)if(/[a-z]/i.test(k)&&!/[\u3400-\u9fff]/.test(k))train.push([k,t.id])
for(const t of lexicon.concepts)if(t.topics.length==1)for(const k of t.terms)train.push([k,t.topics[0]])
for(const t of dev)train.push([t.msg,t.expected[0]])
fs.writeFileSync('scripts/ml/train.json',JSON.stringify(train))
for(const [name,cs] of [['v31',cases],['dev',dev]]){
let rs=cs.map(t=>{let r=run(t);return {...t,actual:r.topic?.id||r.status,layer:r.matchLayer||r.status,web:t.prev?(run(t,true).topic?.id||'-'):null}})
console.log(name,rs.length,rs.filter(t=>t.expected.includes(t.actual)).length)
fs.writeFileSync('scripts/ml/'+name+'.json',JSON.stringify(rs))}
}
