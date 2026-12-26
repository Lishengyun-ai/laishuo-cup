import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'

const grades = ['一年级','二年级','三年级','四年级','五年级','六年级','初一','初二','初三','高一','高二','高三']
const banks = new Map(grades.map(grade => [grade, []]))
const titles = new Set()
const prompts = new Set()
let currentGrade
for (const line of readFileSync(new URL('../data/poems.txt', import.meta.url), 'utf8').trim().split(/\r?\n/)) {
  const header = line.match(/^\[(.+)\]$/)
  if (header) {
    currentGrade = header[1]
    if (!banks.has(currentGrade) || banks.get(currentGrade).length) throw Error('诗库年级有误：' + line)
    continue
  }
  const [title, a, b, c, d, extra] = line.trim().split(/\s+/)
  if (!currentGrade || !d || extra || titles.has(title) || a === c || prompts.has(a) || prompts.has(c)) {
    throw Error('诗目缺少分组、格式有误或重复：' + title)
  }
  titles.add(title)
  prompts.add(a).add(c)
  banks.get(currentGrade).push({title, pairs:[[a,b],[c,d]]})
}

const catalog = Object.fromEntries(grades.map(grade => {
  const poems = banks.get(grade)
  if (poems.length < 20) throw Error(grade + '诗目不足两轮')
  // 词曲上下句可以不等长，按正确下句的字数匹配本年级的备选项。
  const answers = [...new Set(poems.flatMap(p => p.pairs.map(([,answer]) => answer)))]
  for (const poem of poems) {
    poem.pairs = poem.pairs.map(([line,answer]) => {
      const wrong = answers.filter(s => s !== answer && s.length === answer.length)
      if (wrong.length < 2) throw Error(grade + '备选诗句不足：' + poem.title)
      return {line,answer,wrong}
    })
  }
  return [grade, poems.map(p => p.title)]
}))
const samples = Object.fromEntries(grades.map(grade => [grade, catalog[grade].slice(0,3)]))

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function draw(grade, used = []) {
  const available = banks.get(grade).filter(p => !used.includes(p.title))
  return shuffle(available).slice(0, 10).map(({title,pairs}) => {
    const {line,answer,wrong} = pairs[randomInt(pairs.length)]
    const options = shuffle([answer, ...shuffle([...wrong]).slice(0, 2)])
    return { title, line, answer, options }
  })
}

const fail = error => ({ error })
export function contest(filename, password) {
  if (!password) throw Error('缺少管理密码')
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS players(code TEXT PRIMARY KEY, entry TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, signup INTEGER, exam INTEGER);
    INSERT OR IGNORE INTO settings VALUES(1,1,0);`)
  const flags = () => db.prepare('SELECT signup,exam FROM settings WHERE id=1').get()
  const write = (code, r) => db.prepare('UPDATE players SET entry=? WHERE code=?').run(JSON.stringify(r), code)
  const publicRow = ({ name, grade, pass, s1, s2, created }) => ({ name, grade, pass, s1, s2, created })

  function dispatch({ op, code, key, name, grade, consent, round, answers, pass, signup, exam }) {
    if (['list','pass','settings'].includes(op) && key !== password) return fail('请核对管理密码')
    const status = flags()
    if (op === 'status') return { ...status, samples }
    if (op === 'settings') {
      if (![signup,exam].every(v => typeof v === 'boolean')) return fail('开关设置有误')
      db.prepare('UPDATE settings SET signup=?,exam=? WHERE id=1').run(+signup,+exam)
      return flags()
    }
    if (op === 'list') {
      const rows = db.prepare('SELECT code,entry FROM players').all()
        .map(x => ({ id:x.code, ...publicRow(JSON.parse(x.entry)) }))
      return { rows, poems:catalog, ...status }
    }

    let r
    if (op === 'join') {
      if (!status.signup) return fail('报名已关闭')
      if (consent !== 'yes') return fail('请由监护人确认报名')
      if (typeof name !== 'string' || !name.trim() || name.length > 16 ||
          !banks.has(grade)) return fail('请填写姓名和年级')
      code = randomBytes(8).toString('hex').toUpperCase()
      r = { name:name.trim(), grade, consent, created:new Date().toISOString(),
        first:draw(grade), pass:false, s1:null, s2:null }
      db.prepare('INSERT INTO players VALUES(?,?)').run(code,JSON.stringify(r))
    } else {
      if (!['get','submit','pass'].includes(op)) return fail('未知请求')
      if (typeof code !== 'string' || !/^[A-F0-9]{16}$/.test(code)) return fail('请输入完整的 16 位参赛码')
      const row = db.prepare('SELECT entry FROM players WHERE code=?').get(code)
      if (!row) return fail('请核对参赛码')
      r = JSON.parse(row.entry)
    }

    if (op === 'pass') {
      if (r.s1 === null || r.s2 !== null || typeof pass !== 'boolean') return fail('当前无法变更晋级状态')
      r.pass = pass
      if (pass && !r.second) r.second = draw(r.grade, r.first.map(q => q.title))
      write(code,r)
      return { ok:true }
    }

    // 复试由个人晋级状态控制，关闭海选不影响已晋级选手。
    const current = () => r.s1 === null ? (status.exam ? 1 : 0) : (r.pass && r.s2 === null ? 2 : 0)
    if (op === 'submit') {
      if (!current() || round !== current()) return fail('本轮已结束或未开放，请刷新状态')
      if (!Array.isArray(answers) || answers.length !== 10 ||
          !answers.every(x => [0,1,2].includes(x))) return fail('请完成全部题目')
      const questions = round === 1 ? r.first : r.second
      r['s'+round] = questions.reduce((sum,q,i) => sum + (q.options[answers[i]] === q.answer ? 10 : 0),0)
      write(code,r)
    }
    const selected = current() === 1 ? r.first : current() === 2 ? r.second : []
    return { ...publicRow(r), code, qs:selected.map(({title,line,options}) => ({title,line,options})) }
  }

  return {
    close: () => db.close(),
    run(input) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = dispatch(input)
        db.exec('COMMIT')
        return result
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }
  }
}