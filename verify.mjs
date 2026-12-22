import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
const [filename,stats] = process.argv.slice(2)
const expected=JSON.parse(execFileSync('python3',['economics.py',stats],{encoding:'utf8'}))
const wb=await SpreadsheetFile.importXlsx(await FileBlob.load(filename))
const cell=(sheet,ref)=>wb.worksheets.getItem(sheet).getRange(ref)
const get=(sheet,ref)=>cell(sheet,ref).values[0][0]
const check=(a,b)=>{
  if(typeof b==='number') assert.ok(typeof a==='number' && Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' != '+b)
  else assert.equal(a,b)
}
function reconcile(){
  for(const [i,t] of expected.entries()){
    const c='CDE'[Math.floor(i/8)], j=i%2
    check(get('Policies','IJ'[j]+(8+Math.floor(i/2))),t.equality??'Never')
    check(get('Policies','F'+(8+Math.floor(i/2))),t.capacity)
    if(t.arm==='base'){
      check(get('Summary',c+(15+9*j)),t.equality??'Never')
      check(get('Summary',c+(16+9*j)),t.first??(t.equality===null?'Never':'Beyond limit'))
      check(get('Summary',c+(18+9*j)),t.decision)
      check(get('Summary',c+(14+9*j)),t.api_cost)
      check(get('Summary',c+10),t.decision==='Over capacity'?'Over capacity':t.cost)
    }
  }
}
wb.recalculate()
reconcile()
const data=JSON.parse(await fs.readFile(stats,'utf8'))
for(const [j,arm] of ['base','fp8','small','route','cold','reuse'].entries()){
  for(const [i,key] of ['unique','n','correct','tokens','generated','cached','seconds','escalated','truncated','unstable','request_hit'].entries()){
    check(get('Evidence','CDEFGH'[j]+(6+i)),data[arm][key])
  }
}
const independent=get('Evidence','H20')
function test(input,v,ref,expected){
  const source=cell('Inputs',input)
  const old=source.values
  source.values=[[v]]
  wb.recalculate()
  check(get('Summary',ref),expected)
  check(get('Evidence','H20'),independent)
  source.values=old
  wb.recalculate()
}
test('C8',20000,'C18','Buy')
test('C8',null,'C18','Check inputs')
test('C8',0,'C18','Build')
test('C30',0,'C9','n.a.')
test('D27',1000,'D18','Over capacity')
test('E30',null,'C18','Build')
test('C14',0,'E15','Never')
test('D26',1,'D18','Check inputs')
test('C10',1e8,'C16','Beyond limit')
reconcile()
console.log('All 24 policy/API thresholds reconciled. Missing, zero, high cost, rate, invalid share and capacity tests passed.')
