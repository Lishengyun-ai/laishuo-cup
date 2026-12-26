import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { contest } from './contest.js'

const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '127.0.0.1'
const password = process.env.CUP_PASSWORD
if ((process.env.NODE_ENV === 'production' || host !== '127.0.0.1') && (!password || password.length < 16)) {
  throw Error('部署前请设置至少 16 位的 CUP_PASSWORD')
}
const secret = password || randomBytes(12).toString('hex')
if (!password) console.log('本机临时管理密码', secret)
mkdirSync('storage',{recursive:true})
const database = 'storage/contest.sqlite'
const fresh = !existsSync(database)
const app = contest(database,secret)
// Keep signup and the preliminary round open on fresh trial instances only.
if (process.env.RENDER_SERVICE_ID === 'srv-dcnkktmc6qcc73dn64qg' && !process.env.RENDER_DISK_ID && process.env.CUP_TRIAL !== '0') {
  if (fresh) app.run({op:'settings',key:secret,signup:true,exam:true})
  const {rows,signup,exam} = app.run({op:'list',key:secret})
  console.log('Contest startup', {players:rows.length,signup,exam})
}
const files = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]])
const counters = new Map()
setInterval(() => counters.clear(),60000).unref()

createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('X-Frame-Options','DENY')
  res.setHeader('Referrer-Policy','no-referrer')
  const reply = (obj, status = 200) => {
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
    res.end(JSON.stringify(obj))
  }
  try {
    const path = req.url.split('?')[0]
    if (path === '/health' && req.method === 'GET') return reply({ok:true})
    if (files.has(path) && req.method === 'GET') {
      const [file, mime] = files.get(path)
      res.setHeader('Content-Type',mime+'; charset=utf-8')
      let page = readFileSync(new URL('../public/'+file,import.meta.url),'utf8')
      if(file==='index.html' && (process.env.CUP_TRIAL==='1' || (process.env.RENDER && !process.env.RENDER_DISK_ID && process.env.CUP_TRIAL!=='0'))){
        page=page.replace('<main>','<main><p role="note">试用环境 · 仅限虚拟昵称，请勿填写真实姓名。服务重启后报名和成绩可能丢失。</p>')
      }
      return res.end(page)
    }
    if (path !== '/api' || req.method !== 'POST') return reply({error:'路径有误'},404)
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply({error:'格式有误'},415)
    let body = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      body += chunk
      if (body.length > 8192) return reply({error:'请求过长'},413)
    }
    const data = JSON.parse(body)
    if (!data || typeof data.op !== 'string') return reply({error:'请求无效'},400)
    const ip = process.env.TRUST_PROXY === '1' ? req.headers['x-real-ip'] || req.socket.remoteAddress : req.socket.remoteAddress
    const group = ['pass','list','settings'].includes(data.op) && data.key !== secret ? 'login' : data.op === 'join' ? 'signup' : 'api'
    const id = ip + '/' + group
    const count = (counters.get(id) || 0) + 1
    counters.set(id,count)
    if (count > {login:10,signup:100,api:600}[group]) return reply({error:'请求频繁，请稍后重试'},429)
    reply(app.run(data))
  } catch (e) {
    reply({error:'请求处理失败，请核对信息后重试'}, e instanceof SyntaxError ? 400 : 500)
  }
}).listen(port,host,() => console.log('服务地址 http://'+host+':'+port))
