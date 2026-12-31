'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const {DatabaseSync} = require('node:sqlite')
const {randomUUID} = require('node:crypto')
const {setup} = require('../app/library.cjs')

function fixture(t) {
  const testRoot = path.join(__dirname, '..', 'testdata')
  fs.mkdirSync(testRoot, {recursive: true})
  const home = fs.mkdtempSync(path.join(testRoot, 'library-'))
  const db = new DatabaseSync(path.join(home, 'isolated.sqlite'))
  t.after(() => db.close())
  db.exec('CREATE TABLE media(token TEXT PRIMARY KEY,kind TEXT,file TEXT,bytes INTEGER,stamp REAL)')
  const query = (sql,...args) => db.prepare(sql).get(...args)
  const insert = (sql,...args) => db.prepare(sql).run(...args)
  const fileRow = key => query('SELECT * FROM media WHERE token=?', key)
  function unchanged(row) {
    try {
      const st = fs.statSync(row.file)
      return st.size === row.bytes && st.mtimeMs === row.stamp
    } catch {return false}
  }
  function register(kind, file) {
    const st = fs.statSync(file), token = randomUUID()
    insert('INSERT INTO media VALUES(?,?,?,?,?)', token, kind, file, st.size, st.mtimeMs)
    return {token, name:path.basename(file), seconds:0}
  }
  function project(id, text='fixture', at='2026-12-25T01:00:00.000Z') {
    const p = {id, rights:{}}
    const dir = path.join(home, id)
    fs.mkdirSync(dir)
    for (const kind of ['voice','avatar']) {
      const file = path.join(dir, kind + '.webm')
      fs.writeFileSync(file, kind + text, {flag:'wx'})
      p[kind] = {...register(kind, file), seconds:kind === 'voice' ? 30 : 60}
      p.rights[kind] = {key:p[kind].token, at}
    }
    return p
  }
  const start = (hook=register) => setup({home, fileRow, unchanged, register:hook, query, insert})
  const ledger = () => JSON.parse(query('SELECT body FROM personal_library WHERE id=1').body)
  return {home, start, register, fileRow, project, ledger}
}

test('没有授权、缺少确认时间或素材不匹配时不复制', async t => {
  const f = fixture(t), lib = f.start(), p = f.project('p')
  delete p.rights.voice
  p.rights.avatar.key = p.voice.token
  assert.equal((await lib.sync({projects:[p]})).saved, 0)
  p.rights.avatar = {key:p.avatar.token}
  await lib.sync({projects:[p]})
  assert.deepEqual(await lib.defaults(), {})
  assert.equal(fs.existsSync(path.join(f.home, '本人素材库')), false)
})

test('独立副本保存授权记录，反复保存不重拷，重建实例及原件移走后仍可取用', async t => {
  const f = fixture(t), lib = f.start(), p = f.project('original'), state = {projects:[p]}
  const before = structuredClone(state)
  const [first, second] = await Promise.all([lib.sync(state), lib.sync(state)])
  assert.deepEqual(first, {saved:2, errors:[]})
  assert.equal(second.saved, 0)
  assert.deepEqual(state, before)
  const defaults = await lib.defaults()
  for (const kind of ['voice','avatar']) {
    const {media,right} = defaults[kind]
    const source = f.fileRow(p[kind].token), copy = f.fileRow(media.token)
    assert.notEqual(media.token, p[kind].token)
    assert.deepEqual(right, {key:media.token, at:p.rights[kind].at, inherited:true,
      originProject:p.id, originToken:p[kind].token})
    assert.equal(media.seconds, p[kind].seconds)
    assert.equal(path.dirname(copy.file), path.join(f.home,'本人素材库'))
    assert.deepEqual(fs.readFileSync(copy.file), fs.readFileSync(source.file))
    const entry = f.ledger().assets.find(a => a.token === media.token)
    assert.equal(entry.bytes, source.bytes)
    assert.equal(entry.sha256.length, 64)
    assert.ok(Date.parse(entry.savedAt))
    fs.renameSync(source.file, source.file + '.moved')
  }
  const again = f.start()
  await again.sync(state)
  assert.deepEqual(await again.defaults(), defaults)
  assert.equal(fs.readdirSync(path.join(f.home,'本人素材库')).length, 2)
})

test('原授权撤回后继承项目和旧快照不能重新启用，重新确认可以复用现有副本', async t => {
  const f = fixture(t), lib = f.start(), p = f.project('a'), old = structuredClone(p)
  await lib.sync({projects:[p]})
  const {voice} = await lib.defaults()
  const derived = {id:'b',voice:voice.media,rights:{voice:voice.right}}
  await lib.sync({projects:[derived,p]})
  delete p.rights.voice
  await lib.sync({projects:[derived,p]})
  const again = f.start()
  await again.sync({projects:[old]})
  assert.equal((await again.defaults()).voice, undefined)
  assert.ok((await again.defaults()).avatar)
  assert.ok(f.ledger().grants.find(g => g.kind === 'voice').revokedAt)
  assert.ok(fs.existsSync(f.fileRow(voice.media.token).file))
  p.rights.voice = {key:p.voice.token,at:'2026-12-25T01:01:00.000Z'}
  await again.sync({projects:[p]})
  assert.equal((await again.defaults()).voice.media.token, voice.media.token)
  assert.equal(f.ledger().assets.length, 2)
})

test('复制中撤回授权及时生效，旧操作完成后也不会重新启用', async t => {
  const f = fixture(t), p = f.project('a')
  delete p.rights.avatar
  const started = Promise.withResolvers(), resume = Promise.withResolvers()
  const lib = f.start(async (...args) => {
    started.resolve()
    await resume.promise
    return f.register(...args)
  })
  const save = lib.sync({projects:[p]})
  await started.promise
  const defaults = lib.defaults()
  delete p.rights.voice
  await lib.sync({projects:[p]})
  assert.ok(f.ledger().grants[0].revokedAt)
  resume.resolve()
  assert.equal((await save).saved, 0)
  assert.deepEqual(await defaults, {})
  assert.deepEqual(await f.start().defaults(), {})
})

test('来源文件中途改变时停用，另一种素材仍可用', async t => {
  const f = fixture(t), p = f.project('p')
  const lib = f.start((kind, file) => {
    if (kind === 'voice') fs.appendFileSync(f.fileRow(p.voice.token).file,'changed')
    return f.register(kind, file)
  })
  const result = await lib.sync({projects:[p]})
  assert.equal(result.saved, 1)
  assert.equal(result.errors.length, 1)
  assert.deepEqual(Object.keys(await lib.defaults()), ['avatar'])
})

test('同名不同内容各有副本，同内容跨项目不重复复制，损坏时回退至其他已授权素材', async t => {
  const f = fixture(t), lib = f.start()
  const a = f.project('a'), b = f.project('b', 'new', '2026-12-25T01:02:00.000Z')
  const c = f.project('c', 'new', '2026-12-25T01:04:00.000Z')
  await lib.sync({projects:[a,b,c]})
  assert.equal(f.ledger().assets.length, 4)
  assert.equal(fs.readdirSync(path.join(f.home,'本人素材库')).length, 4)
  const {voice} = await lib.defaults()
  assert.equal(voice.right.originProject, 'c')
  fs.appendFileSync(f.fileRow(voice.media.token).file, 'damaged')
  const restored = await lib.defaults()
  assert.equal(restored.voice.right.originProject, 'a')
  assert.equal(restored.avatar.right.originProject, 'c')
})

test('文件大小和修改时间不变但内容已变时，指纹校验仍能停用副本', async t => {
  const f = fixture(t), p = f.project('a'), stamp = 1712345678
  delete p.rights.avatar
  const lib = f.start((kind, file) => {
    fs.utimesSync(file, stamp, stamp)
    return f.register(kind, file)
  })
  await lib.sync({projects:[p]})
  const {voice} = await lib.defaults()
  const copy = f.fileRow(voice.media.token)
  fs.writeFileSync(copy.file, Buffer.alloc(copy.bytes, 70))
  fs.utimesSync(copy.file, stamp, stamp)
  assert.equal(fs.statSync(copy.file).mtimeMs, copy.stamp)
  assert.equal(fs.statSync(copy.file).size, copy.bytes)
  assert.deepEqual(await lib.defaults(), {})
})

test('同一授权连续 20 次保存遇到媒体读取错误，只执行一次尝试', async t => {
  const f = fixture(t), p = f.project('a')
  delete p.rights.avatar
  let calls = 0
  const lib = f.start(() => {
    calls++
    return {error:'fixture'}
  })
  const results = await Promise.all(Array.from({length:20}, () => lib.sync({projects:[p]})))
  assert.equal(calls, 1)
  assert.equal(results.flatMap(r => r.errors).length, 1)
  assert.deepEqual(await lib.defaults(), {})
})
