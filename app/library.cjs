'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {createHash, randomUUID} = require('node:crypto')

async function fingerprint(file) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

const kinds = ['voice', 'avatar']
const now = () => new Date().toISOString()
const sameGrant = (a, b) => a.project === b.project && a.kind === b.kind &&
  a.source === b.source && a.at === b.at

function confirmed(state) {
  const entries = []
  for (const p of state.projects) {
    for (const kind of kinds) {
      const media = p[kind], right = p.rights?.[kind]
      // New projects can use the original grant, but must never extend its lifetime.
      if (!p.id || !media?.token || right?.key !== media.token || right.inherited ||
          right.originProject || !Number.isFinite(Date.parse(right.at))) continue
      entries.push({project:p.id, kind, source:media.token, at:right.at, seconds:media.seconds})
    }
  }
  return entries
}

function setup({home, fileRow, unchanged, register, query, insert}) {
  const folder = path.join(home, '本人素材库')
  const inFlight = new Set()
  let ledger, pending = Promise.resolve(), revision = 0

  // The owner opens SQLite later, once the Electron app is ready.
  function load() {
    if (ledger) return
    insert('CREATE TABLE IF NOT EXISTS personal_library(id INTEGER PRIMARY KEY, body TEXT NOT NULL)')
    const data = query('SELECT body FROM personal_library WHERE id=1')
    ledger = data ? JSON.parse(data.body) : {grants:[], assets:[]}
  }
  function persist(next) {
    insert('INSERT OR REPLACE INTO personal_library VALUES(1,?)', JSON.stringify(next))
    ledger = next
    revision++
  }
  function active(g) {
    return ledger.grants.find(item => !item.revokedAt && sameGrant(item, g))
  }
  async function intact(asset) {
    const row = fileRow(asset.token)
    if (row?.kind !== asset.kind || path.dirname(row.file) !== folder ||
        row.bytes !== asset.bytes || !unchanged(row)) return false
    try {
      return await fingerprint(row.file) === asset.sha256 && unchanged(row)
    } catch { return false }
  }
  async function archive(g) {
    if (!active(g) || active(g).asset) return false
    const source = fileRow(g.source)
    if (source?.kind !== g.kind || !unchanged(source)) throw Error('source')
    const sha256 = await fingerprint(source.file)
    if (!unchanged(source)) throw Error('source')
    if (!active(g)) return false
    let asset
    for (const candidate of ledger.assets) {
      if (candidate.kind === g.kind && candidate.sha256 === sha256 && await intact(candidate)) {
        asset = candidate
        break
      }
    }
    if (!asset) {
      await fs.promises.mkdir(folder, {recursive:true})
      if (!active(g)) return false
      const file = path.join(folder, randomUUID() + path.extname(source.file))
      await fs.promises.copyFile(source.file, file, fs.constants.COPYFILE_EXCL)
      if (!active(g)) return false
      const media = await register(g.kind, file)
      if (!media?.token) throw Error('register')
      asset = {kind:g.kind, token:media.token, name:path.basename(source.file),
        seconds:media.seconds || g.seconds, bytes:source.bytes, sha256, savedAt:now()}
      if (!await intact(asset)) throw Error('copy')
    }
    if (!unchanged(source) || await fingerprint(source.file) !== sha256 || !unchanged(source))
      throw Error('source')
    if (!active(g)) return false
    persist({
      assets:ledger.assets.includes(asset) ? ledger.assets : [...ledger.assets, asset],
      grants:ledger.grants.map(item => sameGrant(item, g) ? {...item, asset:asset.token, linkedAt:now()} : item)
    })
    return true
  }
  async function sync(state) {
    load()
    const entries = confirmed(state)
    // Revoke synchronously, even while a previous save is copying a large video.
    // A delayed old snapshot cannot reopen the same authorization timestamp.
    let changed = false
    const grants = ledger.grants.map(g => {
      if (g.revokedAt || entries.some(e => sameGrant(e, g))) return g
      changed = true
      return {...g, revokedAt:now()}
    })
    for (const e of entries) {
      if (grants.some(g => sameGrant(g, e))) continue
      changed = true
      grants.push({...e, observedAt:now()})
    }
    if (changed) persist({...ledger, grants})
    // Typing in another field can trigger many saves while ffprobe is running.
    const missing = grants.filter(g => !g.revokedAt && !g.asset && !inFlight.has(g))
    const result = {saved:0, errors:[]}
    if (!missing.length) return result
    for (const g of missing) inFlight.add(g)
    pending = pending.then(async () => {
      for (const g of missing) {
        try {
          if (await archive(g)) result.saved++
        } catch {
          if (active(g)) result.errors.push((g.kind === 'voice' ? '声音' : '肖像') +
            '素材未存入本人素材库，请检查原文件及磁盘空间后重试。')
        } finally { inFlight.delete(g) }
      }
      return result
    })
    return pending
  }
  async function defaults() {
    load()
    for (;;) {
      await pending
      const start = revision, result = {}
      const sorted = ledger.grants.filter(g => !g.revokedAt && g.asset)
        .reverse().sort((a,b) => Date.parse(b.at) - Date.parse(a.at))
      for (const g of sorted) {
        if (result[g.kind]) continue
        const asset = ledger.assets.find(a => a.token === g.asset && a.kind === g.kind)
        if (!asset || !await intact(asset)) continue
        const {token, name, seconds} = asset
        result[g.kind] = {media:{token, name, seconds}, right:{key:token, at:g.at,
          inherited:true, originProject:g.project, originToken:g.source}}
      }
      // A revocation might have arrived while the copy was being checked.
      if (start === revision) return result
    }
  }
  // Resolve a source to its verified copy, even if the original is moved later.
  function stored(token) {
    load()
    const g=ledger.grants.find(x=>!x.revokedAt&&x.asset&&x.source===token)
    return g ? fileRow(g.asset) : undefined
  }
  function valid(p,kind){
    load()
    const r=p?.rights?.[kind],key=p?.[kind]?.token
    if(!key||r?.key!==key||!r.at)return false
    return ledger.grants.some(g=>!g.revokedAt&&g.at===r.at&&g.kind===kind&&
      (r.inherited ? g.asset===key&&g.project===r.originProject&&g.source===r.originToken :
      g.project===p.id&&g.source===key))
  }
  async function verify(p,kind){
    await pending
    if(!valid(p,kind))return false
    const r=p.rights[kind],src=r.inherited?r.originToken:r.key
    const asset=ledger.assets.find(a=>a.token===stored(src)?.token&&a.kind===kind)
    return !!asset&&await intact(asset)&&valid(p,kind)
  }
  return {sync, defaults, valid, verify, stored}
}
module.exports = {setup}
