import {Workbook, SpreadsheetFile} from '@oai/artifact-tool'
import fs from 'node:fs/promises'

const [statsPath, out] = process.argv.slice(2)
const read = async file => JSON.parse(await fs.readFile(file,'utf8'))
const s = await read(statsPath), p = await read('pricing.json')
function expectKeys(obj,keys){
  if(Object.keys(obj).join(' ')!==keys)throw new Error('Expected ordered keys '+keys)
}
expectKeys(p.billing,'hours gpus reserved_month_eur usd_per_eur ops_month variable_busy_hour input_factor output_factor batch_rate_factor')
expectKeys(p.workloads,'Steady Bursty Batch')
for(const w of Object.values(p.workloads))expectKeys(w,'agent_share reuse_sessions api_read api_write peak window headroom requests')
expectKeys(p.rates,'GPT-6.3 Astra GPT-6.2 Sol')
const wb = Workbook.create()
const names = ['Summary','Inputs','Economics','Policies','Evidence']
const [S,I,E,P,M] = names.map(name => wb.worksheets.add(name))
const navy='#233B50', teal='#336B87', green='#008040', gray='#F2F2F2', black='#000000'
const num='#,##0;(#,##0);"-"', dec='#,##0.000;(#,##0.000);"-"', pct='0.0000%;(0.0000%);0.0000%', rate='0.0%;(0.0%);0.0%'
const usd='"$"#,##0.00;("$"#,##0.00);"-"', money='"$"#,##0.0000;("$"#,##0.0000);"-"'
const font=(color=navy,bold=false,size=10)=>({name:'Helvetica Neue',size,color,bold})
const cols='ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const R=(sheet,ref)=>sheet.getRange(ref)
const value=(sheet,ref,v)=>R(sheet,ref).values=[[v]]
const row=(sheet,r,values)=>R(sheet,'B'+r+':'+cols[values.length]+r).values=[values]
const fmt=(sheet,ref,f)=>R(sheet,ref).setNumberFormat(f)
function formula(sheet,ref,expr,f){
  const cell=R(sheet,ref)
  if ((f===rate || f===pct) && expr.includes('/') && !expr.includes('IFERROR(')) expr='IFERROR('+expr+',"n.a.")'
  cell.formulas=[['='+expr]]
  cell.format.font.color=sheet===S?navy:expr.includes('!')?green:black
  cell.format.horizontalAlignment='right'
  if(f) cell.setNumberFormat(f)
}
const extents=new Map()
function setup(sheet,title,widths,last,freeze=0){
  const end=cols[widths.length]
  extents.set(sheet,end+last)
  sheet.showGridLines=false
  const body=R(sheet,'A2:'+end+last)
  body.format.font=font()
  body.format.verticalAlignment='center'
  body.format.rowHeight=14
  ;[2.83203125,...widths].forEach((n,i)=>R(sheet,cols[i]+'2').format.columnWidth=n)
  value(sheet,'B2',title)
  const top=R(sheet,'B2:'+end+'2')
  top.format.font=font(navy,true,14)
  top.format.rowHeight=23
  top.format.borders={bottom:{style:'thin',color:'#96BBCB'}}
  value(sheet,'B3',sheet.name)
  R(sheet,'B3').format.font=font(teal,true)
  if(freeze){sheet.freezePanes.freezeRows(freeze);sheet.freezePanes.freezeColumns(2)}
}
function header(sheet,r,values){
  row(sheet,r,values)
  const c=R(sheet,'B'+r+':'+cols[values.length]+r)
  c.format.fill=gray
  c.format.font=font(navy,true)
  c.format.horizontalAlignment='center'
}
function band(sheet,r,label,end='E'){
  value(sheet,'A'+r,'x')
  R(sheet,'A'+r).format.font.color='#BECBD1'
  value(sheet,'B'+r,label)
  const c=R(sheet,'B'+r+':'+end+r)
  c.format.fill='#DCEBF2'
  c.format.font=font(navy,true)
}
function emph(sheet,r,end='E'){
  const x=R(sheet,'B'+r+':'+end+r)
  x.format.font.bold=true
  x.format.borders={top:{style:'thin',color:'#9ABDCB'}}
}
function note(sheet,r,text){
  value(sheet,'B'+r,text)
  R(sheet,'B'+r).format.font.italic=true
}
function input(ref,f){
  const c=R(I,ref)
  c.format.fill='#FFF2C6'
  c.format.font=font('#124CCC')
  c.format.horizontalAlignment='right'
  c.setNumberFormat(f)
}
function flag(sheet,ref,phrase){
  R(sheet,ref).conditionalFormats.addCustom('='+ref.split(':')[0]+'="'+phrase+'"',{fill:'#FCE0DB',font:{color:'#A43828',bold:true}})
}
const workloads=Object.keys(p.workloads), W=['C','D','E']
const arms=['base','fp8','small','route','cold','reuse']
const labels=['1.7B BF16','1.7B FP8','0.6B BF16','Small first','Cold agent','Warm agent']
setup(S,'Build vs. buy for one month of inference',[45,23,23,23],37)
S.tabColor=navy
setup(I,'Reservation, API prices and traffic assumptions',[38,17,17,17,17,3,33],39)
I.tabColor=teal
setup(E,'Cost per request and capacity by workload',[43,22,22,22],65,5)
setup(P,'Short-task policies and utilization at cost parity',[25,17,15,16,17,16,16,16,16],38)
setup(M,'DGX Spark measurements with vLLM',[32,16,16,16,16,16,16],36)
M.tabColor='#CFBCA3'
header(M,5,['Qwen3 configuration',...labels])
const statsRows=[
  ['Distinct prompts','unique',num],['Scored responses','n',num],['Exact matches','correct',num],
  ['Input tokens incl. cache¹','tokens',num],['Generated tokens¹','generated',num],
  ['Reused tokens¹','cached',num],['Batch time, seconds¹','seconds',dec],
  ['Escalations','escalated',num],['Final answers at token limit','truncated',num],
  ['Prompts with varying answers','unstable',num],['Calls with any cache hit','request_hit',rate]]
statsRows.forEach(([name,k,f],i)=>{
  row(M,i+6,[name,...arms.map(a=>s[a][k])])
  fmt(M,'C'+(i+6)+':H'+(i+6),f)
})
band(M,18,'Quality and throughput','H')
const metric=(r,label,expr,f,letters='CDEFGH')=>{
  value(M,'B'+r,label)
  for(const c of letters) formula(M,c+r,expr.replaceAll('@',c),f)
}
metric(19,'Exact match rate','@8/@7',rate)
metric(20,'Token hit rate','@11/@9',rate)
metric(21,'Requests per second','@7/@12',dec)
metric(22,'Output tokens per second','@10/@12',dec)
metric(23,'Seconds per request','@12/@7','0.000000')
metric(24,'Input tokens per request¹','@9/@7',dec)
metric(25,'Output tokens per request¹','@10/@7',dec)
metric(26,'Escalation rate','@13/@7',rate,'F')
band(M,28,'Exact match by task family','H')
;['lookup','dispatch','inventory','filter'].forEach((k,i)=>{
  row(M,i+29,[k[0].toUpperCase()+k.slice(1),...arms.slice(0,4).map(a=>s[a].by_task[k])])
  fmt(M,'C'+(i+29)+':F'+(i+29),rate)
})
note(M,34,'¹ Small first includes the work of both stages. Only the last answer for each request counts toward accuracy.')
note(M,35,'Each prompt ran three times. Cold resets each turn. Warm starts cold and retains prefixes through turn four.')
note(M,36,'Source is the bundled GB10 run. The shared GPU served batches of eight short requests or four agent turns.')
band(I,5,'Monthly reservation and billing assumptions','F')
const costs=['Hours per month','Reserved GB10 units','Monthly rental per unit (€)','USD per euro','Fixed operations per month','Variable cost per busy GPU hour','API input tokens / Qwen tokens','API output tokens / Qwen tokens','Batch share of standard rate']
const types=[num,num,'"€"#,##0',usd,usd,usd,dec,dec,rate]
costs.forEach((label,i)=>{
  row(I,6+i,[label,Object.values(p.billing)[i]])
  input('C'+(6+i),types[i])
})
value(I,'H8','Sayob Spark Single, before VAT')
value(I,'H9','Illustrative exchange rate')
value(I,'H10','Assumed support allocation')
value(I,'H11','Assumed incremental expense')
value(I,'H13','Include reasoning tokens here')
band(I,16,'API prices per million tokens in USD','F')
R(I,'B17').format.rowHeight=6
header(I,18,['Short context','Input','Read','30 min write','Output'])
Object.entries(p.rates).forEach(([n,v],i)=>{row(I,19+i,[n,...v]);input('C'+(19+i)+':F'+(19+i),usd)})
value(I,'H19','OpenAI standard and batch')
value(I,'H20','Rates checked '+p.as_of)
for(const ref of ['H8','H19']){
  R(I,ref).format.font.color=teal
  R(I,ref).format.font.underline='single'
}
header(I,22,['Demand assumptions',...workloads])
const traffic=['Agent share of requests','Sessions retaining local prefixes','Agent input billed as cache reads','Agent input billed as cache writes','Peak / mean during service window','Available share of month','Capacity held in reserve','Requests per month']
const trafficFmt=[rate,rate,rate,rate,dec,rate,rate,num]
traffic.forEach((name,i)=>{
  row(I,23+i,[name,...workloads.map(k=>Object.values(p.workloads[k])[i])])
  input('C'+(23+i)+':E'+(23+i),trafficFmt[i])
})
value(I,'B32','Reservation and price inputs')
formula(I,'C32','IF(AND(COUNT(C6:C14)=9,COUNT(C19:F20)=8,MIN(C6:C14)>=0,MIN(C19:F20)>=0,C6>0,C7>=1,INT(C7)=C7,C9>0,C12>0,C13>0,C14<=1),"OK","Check inputs")')
value(I,'B33','Workload inputs')
for(const c of W) formula(I,c+33,'IF(AND(COUNT(@23:@30)=8,MIN(@23:@30)>=0,MAX(@23:@24)<=1,SUM(@25:@26)<=1,@27>=1,@28>0,@28<=1,@29<1,INT(@30)=@30),"OK","Check inputs")'.replaceAll('@',c))
flag(I,'C32:E33','Check inputs')
note(I,35,'All traffic assumptions are illustrative. API reads and writes apply only to long prompts and cannot exceed 100% together.')
note(I,36,'Enter a monthly price per reserved Spark. A USD quote works with the exchange rate set to 1.')
note(I,37,'Input and output multipliers convert Qwen counts into estimated billable API tokens. Replace them with measured ratios.')
note(I,38,'Batch assumes independent replay jobs can wait. Live turns with dependencies may need standard pricing.')
note(I,39,'No tax, network transfer, extra tools or setup fees are included. Add recurring costs to operations.')
header(E,5,['Qwen3 1.7B BF16',...workloads])
function line(r,label,expr,f){
  value(E,'B'+r,label)
  W.forEach((c,i)=>formula(E,c+r,(typeof expr==='string'?expr:expr[i]).replaceAll('@',c),f))
}
traffic.forEach((label,i)=>line(i+6,label,'Inputs!@'+(23+i),trafficFmt[i]))
line(14,'Input status','IF(AND(Inputs!$C$32="OK",Inputs!@33="OK"),"OK","Check inputs")')
flag(E,'C14:E14','Check inputs')
band(E,15,'Reserved capacity')
costs.slice(0,8).forEach((label,i)=>line(i+16,label,'Inputs!$C$'+(6+i),types[i]))
line(24,'API rate multiplier',['1','1','Inputs!$C$14'],rate)
line(25,'Fixed monthly cost','@17*@18*@19+@20',usd)
line(26,'Reserved GPU seconds','@16*@17*3600',num)
line(27,'Utilization ceiling','IFERROR((1-@12)*@11/@10,"n.a.")',rate)
emph(E,25)
band(E,28,'Blended service time and token counts')
line(29,'Long request, seconds','@7*Evidence!$H$23+(1-@7)*Evidence!$G$23',dec)
line(30,'Short request, seconds','Evidence!$C$23',dec)
line(31,'Seconds per blended request','@6*@29+(1-@6)*@30','0.000000')
line(32,'Requests at full utilization','@26/@31',num)
line(33,'Serviceable requests','IF(@14="OK",INT(@32*@27),"Check inputs")',num)
line(34,'Long input per blended request','@6*Evidence!$H$24*@22',dec)
line(35,'API cache reads','@34*@8',dec)
line(36,'API cache writes','@34*@9',dec)
line(37,'API ordinary input, long and short','@34-@35-@36+(1-@6)*Evidence!$C$24*@22',dec)
line(38,'Estimated billable output','(@6*Evidence!$H$25+(1-@6)*Evidence!$C$25)*@23',dec)
line(39,'Variable cost per 1,000 requests','@21*@31/3600*1000',money)
line(40,'Utilization at planned volume','IFERROR(@13/@32,"n.a.")',pct)
line(41,'Build cost at planned volume','IF(@14<>"OK","Check inputs",IF(@13>@33,"Over capacity",@25+@13*@39/1000))',usd)
line(42,'Build cost per 1,000 requests','IF(@14<>"OK","Check inputs",IF(@13>@33,"Over capacity",IFERROR(@41*1000/@13,"n.a.")))',money)
emph(E,41)
const apiNames=Object.keys(p.rates)
for(let i=0;i<2;i++){
  const a=44+11*i,n=19+i
  band(E,a,apiNames[i]+' cost comparison')
  line(a+1,'API cost per 1,000 requests','IF(@14<>"OK","Check inputs",(@37*Inputs!$C$'+n+'+@35*Inputs!$D$'+n+'+@36*Inputs!$E$'+n+'+@38*Inputs!$F$'+n+')*@24/1000)',money)
  line(a+2,'API cost at planned volume','IF(@14="OK",@'+(a+1)+'*@13/1000,"Check inputs")',usd)
  line(a+3,'Savings per 1,000 before fixed costs','IF(@14<>"OK","Check inputs",@'+(a+1)+'-@39)',money)
  line(a+4,'Requests at cost parity','IF(@14<>"OK","Check inputs",IF(@'+(a+3)+'<=0,"Never",@25*1000/@'+(a+3)+'))',dec)
  line(a+5,'Utilization at cost parity','IF(@14<>"OK","Check inputs",IF(@'+(a+3)+'<=0,"Never",@'+(a+4)+'/@32))',pct)
  line(a+6,'First cheaper request count','IF(@14<>"OK","Check inputs",IF(@'+(a+3)+'<=0,"Never",IF(INT(@'+(a+4)+')+1>@33,"Beyond limit",INT(@'+(a+4)+')+1)))',num)
  line(a+7,'Monthly savings from building','IF(@14<>"OK","Check inputs",IF(@13>@33,"Over capacity",@'+(a+2)+'-@41))',usd)
  line(a+8,'Lower cost at planned volume','IF(@14<>"OK","Check inputs",IF(@13>@33,"Over capacity",IF(@'+(a+7)+'>0,"Build",IF(@'+(a+7)+'=0,"Tie","Buy"))))')
  emph(E,a+5)
  emph(E,a+8)
}
note(E,65,'Utilization divides busy GPU seconds by all reserved seconds. The ceiling allows for peaks, headroom and service hours.')
header(S,5,['Qwen3 1.7B BF16',...workloads])
function show(r,label,src,f){
  value(S,'B'+r,label)
  for(const c of W)formula(S,c+r,'Economics!'+c+src,f)
}
show(6,'Planned requests',13,num)
show(7,'Planned utilization',40,pct)
show(8,'Utilization ceiling',27,rate)
show(9,'Build cost per 1,000 requests',42,money)
show(10,'Monthly build cost',41,usd)
for(let i=0;i<2;i++){
  const r=12+9*i,a=44+11*i
  band(S,r,'Compared with '+apiNames[i])
  show(r+1,'API cost per 1,000 requests',a+1,money)
  show(r+2,'Monthly API cost',a+2,usd)
  show(r+3,'Utilization at cost parity',a+5,pct)
  show(r+4,'First cheaper monthly volume',a+6,num)
  show(r+5,'Monthly savings from building',a+7,usd)
  show(r+6,'Lower cost at planned volume',a+8)
  emph(S,r+3)
  emph(S,r+6)
}
flag(S,'C6:E27','Check inputs')
flag(S,'C6:E27','Over capacity')
band(S,29,'How to read the comparison')
note(S,30,'Build costs less above parity within the utilization ceiling. The volume row gives the first whole request that saves money.')
note(S,31,'A reserved GB10 serves both long and short prompts. The Policies tab varies the model handling short requests.')
note(S,32,'These are cost comparisons. The APIs were priced only. Validate quality and latency before switching traffic.')
value(S,'B34','Short-task exact match')
formula(S,'C34','Evidence!C19',rate)
value(S,'B35','Long-context exact match')
formula(S,'C35','Evidence!H19',rate)
value(S,'B36','Warm session token hit rate')
formula(S,'C36','Evidence!H20',rate)
note(S,37,'Change costs and workload assumptions on Inputs. All currency amounts are USD unless marked otherwise.')
note(P,5,'Long prompts always use 1.7B BF16. The percentages show the share of reserved time needed to match each API bill.')
header(P,7,['Workload','Short policy','Short score','Seconds / req','Full volume','Use at plan','Limit','Astra parity','Sol parity'])
for(let j=0;j<3;j++){
  const c=W[j]
  for(let k=0;k<4;k++){
    const r=8+j*4+k,t=cols[2+k]
    row(P,r,[workloads[j],labels[k]])
    formula(P,'D'+r,'Evidence!'+t+'19',rate)
    if(k===0){
      ;[31,32,40,27,49,60].forEach((src,i)=>formula(P,cols[4+i]+r,'Economics!'+c+src,[dec,num,pct,rate,pct,pct][i]))
    }else{
      formula(P,'E'+r,'Economics!'+c+'6*Economics!'+c+'29+(1-Economics!'+c+'6)*Evidence!'+t+'23',dec)
      formula(P,'F'+r,'Economics!'+c+'26/E'+r,num)
      formula(P,'G'+r,'IFERROR(Economics!'+c+'13/F'+r+',"n.a.")',pct)
      formula(P,'H'+r,'Economics!'+c+'27',rate)
      for(const [col,src] of [['I',45],['J',56]]){
        const net='Economics!'+c+src+'*F'+r+'/1000-Economics!'+c+'21*Economics!'+c+'26/3600'
        formula(P,col+r,'IF(Economics!'+c+'14<>"OK","Check inputs",IF('+net+'<=0,"Never",Economics!'+c+'25/('+net+')))',pct)
      }
    }
    if(k===0)R(P,'B'+r+':J'+r).format.fill='#EAF2F7'
  }
}
for(const x of ['G','I','J']) R(P,x+'8:'+x+'19').conditionalFormats.addCustom('='+x+'8>$H8',{fill:'#FCE0DB',font:{color:'#A43828',bold:true}})
band(P,21,'Measured short-task tradeoffs','J')
R(P,'B22').format.rowHeight=6
header(P,23,['Policy','Exact match','Requests/s','Output tok/s','Escalation','Time vs. BF16','Score change','Low req/s','High req/s'])
for(let i=0;i<4;i++){
  const r=i+24,c=cols[2+i]
  value(P,'B'+r,labels[i])
  ;[19,21,22].forEach((src,j)=>formula(P,cols[2+j]+r,'Evidence!'+c+src,j?dec:rate))
  if(i===3)formula(P,'F'+r,'Evidence!F26',rate)
  formula(P,'G'+r,'$D$24/D'+r+'-1',rate)
  formula(P,'H'+r,'(C'+r+'-$C$24)*100','0.00" pts";(0.00" pts");0.00" pts"')
  const trials=s[arms[i]].by_repeat_rps
  rowAt(P,'I'+r+':J'+r,[Math.min(...trials),Math.max(...trials)],dec)
}
function rowAt(sheet,ref,values,f){R(sheet,ref).values=[values];fmt(sheet,ref,f)}
note(P,29,'Small first sends all short tasks to 0.6B. It forwards arithmetic and invalid formats to 1.7B BF16. Both generation times count.')
note(P,30,'Routing uses separate stage replays. End-to-end serving, model swaps and queuing can add latency. Low and high are the extremes of three runs.')
note(P,31,'Full volume assumes continuous service. Red percentages exceed the workload limit. The API comparison keeps the same token counts for every policy.')
band(P,33,'Long-context prefix caching','J')
R(P,'B34').format.rowHeight=6
header(P,35,['Agent replay','Token hits','Request hits','Requests/s','Exact match','Speed ratio'])
for(const [i,c] of ['G','H'].entries()){
  const r=36+i
  value(P,'B'+r,i?'Retain across turns':'Reset each turn')
  ;[20,16,21,19].forEach((src,j)=>formula(P,cols[2+j]+r,'Evidence!'+c+src,j===2?dec:rate))
  formula(P,'G'+r,'E'+r+'/$E$36','0.00"x"')
}
wb.recalculate()
console.log((await wb.inspect({kind:'table',range:'Summary!B12:E18',include:'values,formulas',tableMaxRows:7,tableMaxCols:4})).ndjson)
console.log((await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!',options:{useRegex:true,maxResults:8}})).ndjson)
await fs.mkdir('.preview',{recursive:true})
for(const sheet of [S,I,E,P,M]){
  const image=await wb.render({sheetName:sheet.name,range:'A1:'+extents.get(sheet),scale:1,format:'png'})
  await fs.writeFile('.preview/'+sheet.name+'.png',new Uint8Array(await image.arrayBuffer()))
}
await (await SpreadsheetFile.exportXlsx(wb)).save(out)

