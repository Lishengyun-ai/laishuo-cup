import test from 'node:test'
import assert from 'node:assert/strict'
import { contest } from '../src/contest.js'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const key = randomUUID()
const player = {op:'join',name:'小诗',grade:'一年级',consent:'yes'}
const grades = ['一年级','二年级','三年级','四年级','五年级','六年级','初一','初二','初三','高一','高二','高三']
const bank = new Map()
for (const section of readFileSync('data/poems.txt','utf8').trim().split('[').slice(1)) {
  const [header,...lines] = section.trim().split(/\r?\n/)
  bank.set(header.slice(0,-1), lines.map(s=>s.split(' ')))
}
const open = {op:'settings',key,signup:false,exam:true}
const solve = (qs,grade=player.grade) => qs.map(q=>{
  const poems = bank.get(grade)
  assert.equal(new Set(q.options.map(s=>s.length)).size,1)
  assert.ok(q.options.every(s=>poems.some(p=>p[2]===s || p[4]===s)))
  assert.equal(new Set(q.options).size,3)
  assert.equal('answer' in q,false)
  const poem=poems.find(p=>p[0]===q.title)
  assert.ok(poem, grade+'不含'+q.title)
  assert.ok(q.line===poem[1] || q.line===poem[3])
  const i = q.options.indexOf(q.line===poem[1] ? poem[2] : poem[4])
  assert.ok(i>=0)
  return i
})

test('报名校验与管理权限',()=>{
  const app=contest(':memory:',key)
  const {run}=app
  assert.ok(run({...player,consent:null}).error)
  assert.ok(run({...player,grade:'高四'}).error)
  assert.ok(run({...player,name:'  '}).error)
  assert.ok(run({op:'list'}).error)
  assert.ok(run({...open,key:'wrong'}).error)
  assert.ok(run({op:'get',code:'0123456789012345'}).error)
  assert.equal(run({...player,grade:'二年级'}).qs.length,0)
  assert.equal(run({op:'list',key}).rows.length,1)
  app.close()
})

test('先报名，后开放海选，手动晋级复试',()=>{
  const app=contest(':memory:',key)
  const {run}=app
  const {code,qs}=run(player)
  assert.equal(qs.length,0)
  const get=()=>run({op:'get',code})
  const promote={op:'pass',code,key,pass:true}
  const submit={op:'submit',code,round:1,answers:Array(10).fill(1)}
  assert.ok(run(promote).error)
  assert.ok(run(submit).error)
  run(open)
  assert.ok(run(player).error)
  const first=get().qs
  assert.equal(first.length,10)
  assert.deepEqual(get().qs,first)
  assert.ok(run({...submit,answers:[1]}).error)
  assert.equal(run({...submit,answers:solve(first)}).s1,100)
  assert.ok(run(submit).error)
  assert.ok(run({...submit,round:2}).error)
  assert.ok(run({...promote,key:null}).error)
  run({...open,exam:false})
  assert.ok(run(promote).ok)
  const second=get().qs
  assert.equal(new Set([...first,...second].map(q=>q.title)).size,20)
  run({...promote,pass:false})
  assert.equal(get().qs.length,0)
  run(promote)
  assert.deepEqual(get().qs,second)
  const answers=solve(second)
  answers[0]=(answers[0]+1)%3
  assert.equal(run({...submit,round:2,answers}).s2,90)
  assert.ok(run({...submit,round:2}).error)
  assert.ok(run({...promote,pass:false}).error)
  assert.equal(run({op:'list',key}).rows[0].s2,90)
  app.close()
})

test('数据库重启后保留选手及赛事设置',()=>{
  const dir=mkdtempSync(join(tmpdir(),'laishuo-test-'))
  const file=join(dir,'test.sqlite')
  let app=contest(file,key)
  const {code}=app.run(player)
  app.run(open)
  app.close()
  app=contest(file,key)
  assert.equal(app.run({op:'get',code}).qs.length,10)
  app.close()
  rmSync(file)
  // 仅清理本用例创建的空临时目录
  const {rmdirSync}=process.getBuiltinModule('node:fs')
  rmdirSync(dir)
})

test('十二个年级的诗库互不重复，报名示例和管理端目录与题库一致',()=>{
  const app=contest(':memory:',key)
  const {samples}=app.run({op:'status'})
  const {poems}=app.run({op:'list',key})
  assert.deepEqual([...bank.keys()],grades)
  assert.deepEqual(Object.keys(samples),grades)
  assert.deepEqual(Object.keys(poems),grades)
  const titles = new Set()
  const lines = new Set()
  for (const [grade,group] of bank) {
    assert.equal(group.length,24)
    assert.deepEqual(poems[grade],group.map(p=>p[0]))
    assert.deepEqual(samples[grade],poems[grade].slice(0,3))
    for (const [title,...verses] of group) {
      assert.equal(titles.has(title),false,title)
      titles.add(title)
      assert.equal(verses.length,4)
      for (const line of verses) {
        assert.equal(lines.has(line),false,line)
        lines.add(line)
      }
    }
  }
  app.close()
})

test('十二个年级两轮各十首，按报名年级抽题和生成选项，交卷时不能改年级',()=>{
  const app=contest(':memory:',key)
  const {run}=app
  run({...open,signup:true})
  for (const grade of grades) {
    const {code,qs:first}=run({...player,grade})
    const get=()=>run({op:'get',code,grade:'高四'})
    assert.equal(get().grade,grade)
    assert.equal(first.length,10)
    assert.deepEqual(get().qs,first)
    const submit={op:'submit',code,grade:'高四'}
    assert.equal(run({...submit,round:1,answers:solve(first,grade)}).s1,100)
    assert.ok(run({op:'pass',code,key,pass:true,grade:'高四'}).ok)
    const second=get().qs
    assert.equal(second.length,10)
    assert.equal(new Set([...first,...second].map(q=>q.title)).size,20)
    assert.equal(run({...submit,round:2,answers:solve(second,grade)}).s2,100)
  }
  assert.deepEqual(run({op:'list',key}).rows.map(x=>x.grade).sort(),[...grades].sort())
  app.close()
})
