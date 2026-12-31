'use strict'

function create(db, safe) {
  db.exec('CREATE TABLE IF NOT EXISTS service_secrets(name TEXT PRIMARY KEY, secret BLOB NOT NULL)')
  const get = name => db.prepare('SELECT secret FROM service_secrets WHERE name=?').get(name)
  const status = name => ({ ok: true, saved: !!get(name)?.secret?.length })

  function action(op, data = {}) {
    try {
      const name = String(data.name || 'vidu')
      if (!/^[a-z][a-z0-9_-]{1,30}$/i.test(name)) throw Object.assign(Error('invalid'), { userMessage: '配置项无效。' })
      if (op === 'read') return status(name)
      if (op === 'clear') {
        db.prepare('DELETE FROM service_secrets WHERE name=?').run(name)
        return status(name)
      }
      if (op !== 'save') throw Object.assign(Error('invalid'), { userMessage: '未识别的密钥操作。' })
      const key = String(data.key || '').trim()
      if (key.length < 6 || key.length > 4096 || /[^!-~]/.test(key)) {
        throw Object.assign(Error('invalid'), { userMessage: '请填写有效的 API Key，不要包含空格或换行。' })
      }
      if (!safe.isEncryptionAvailable()) {
        throw Object.assign(Error('encryption'), { userMessage: '当前系统加密不可用，未保存密钥。' })
      }
      db.prepare('INSERT OR REPLACE INTO service_secrets VALUES(?,?)')
        .run(name, safe.encryptString(key))
      return status(name)
    } catch (error) {
      return { ok: false, saved: !!get(String(data?.name || 'vidu'))?.secret?.length, message: error.userMessage || '密钥保存失败。' }
    }
  }

  function credential(name = 'vidu') {
    try {
      const row = get(name)
      if (!row?.secret?.length || !safe.isEncryptionAvailable()) return ''
      return safe.decryptString(Buffer.from(row.secret))
    } catch {
      return ''
    }
  }

  return { action, credential }
}

module.exports = { create }
