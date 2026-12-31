'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const APP_ROOT = __dirname
const RESOURCE_ROOT = process.resourcesPath || path.resolve(__dirname, '..')
const DEFAULT_CONFIG_ROOT = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'WanzhiTalkStudio'
)
const CONFIG_ROOT = path.resolve(process.env.TALK_CONFIG_ROOT || DEFAULT_CONFIG_ROOT)
const RUNTIME_CONFIG = process.env.TALK_RUNTIME_CONFIG || path.join(CONFIG_ROOT, 'runtime.json')
const DATA_ROOT_FILE = path.join(CONFIG_ROOT, 'data-root.txt')

const CONFIG_FIELDS = [
  'ffmpeg',
  'ffprobe',
  'cloudflared',
  'python',
  'localVoiceRoot',
  'localVoicePython',
  'localLipsyncRoot',
  'localTextModule',
  'localTextModel',
  'localAsrModule',
  'digitalHumanDataDir',
  'digitalHumanPort'
]

function absolute(value) {
  if (typeof value !== 'string') return ''
  let text = value.trim()
  if (!text || text.length > 2000 || /[\r\n\0]/.test(text)) return ''
  text = text.replace(/%([^%]+)%/g, (_, name) => process.env[name] || _)
  return path.isAbsolute(text) ? path.normalize(text) : ''
}

function readConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(RUNTIME_CONFIG, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const safe = {}
    for (const key of CONFIG_FIELDS) {
      if (key === 'digitalHumanPort') {
        const port = Number(parsed[key])
        if (Number.isInteger(port) && port >= 1 && port <= 65535) safe[key] = port
      } else {
        const value = absolute(parsed[key])
        if (value) safe[key] = value
      }
    }
    return safe
  } catch {
    return {}
  }
}

const runtimeConfig = readConfig()

function configured(key, envKey) {
  return absolute(process.env[envKey]) || runtimeConfig[key] || ''
}

function existsFile(file) {
  try {
    return !!file && fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function findInPath(names) {
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean)
  for (const name of names) {
    const candidate = path.isAbsolute(name) ? name : null
    if (candidate && existsFile(candidate)) return path.normalize(candidate)
    if (!path.isAbsolute(name)) {
      for (const dir of dirs) {
        const file = path.join(dir, name)
        if (existsFile(file)) return path.normalize(file)
      }
    }
  }
  return ''
}

function firstFile(candidates, pathNames = []) {
  for (const candidate of candidates) {
    if (candidate && existsFile(candidate)) return path.normalize(candidate)
  }
  return findInPath(pathNames)
}

function resource(...parts) {
  return path.join(RESOURCE_ROOT, ...parts)
}

function source(...parts) {
  return path.resolve(APP_ROOT, '..', ...parts)
}

function projectTestRoot() {
  const configuredRoot = absolute(process.env.TALK_TEST_ROOT)
  if (configuredRoot) return configuredRoot
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), '..'),
    path.resolve(process.cwd(), '..', '..'),
    source(),
    path.resolve(__dirname, '..', '..')
  ]
  for (const candidate of candidates) {
    try {
      if (fs.statSync(path.join(candidate, 'testdata')).isDirectory()) return path.normalize(candidate)
    } catch {}
  }
  return CONFIG_ROOT
}

function dataRoot() {
  const explicit = absolute(process.env.TALK_DATA_ROOT)
  if (explicit) return explicit
  try {
    const pointer = absolute(fs.readFileSync(DATA_ROOT_FILE, 'utf8'))
    if (pointer) return pointer
  } catch {}
  return path.join(CONFIG_ROOT, 'data')
}

function testHome() {
  const id = process.env.TALK_TEST_ID
  if (!id || !/^[a-z0-9-]{1,60}$/i.test(id)) return ''
  return path.join(projectTestRoot(), 'testdata', id)
}

function home() {
  return testHome() || dataRoot()
}

const ffmpeg = firstFile(
  [configured('ffmpeg', 'TALK_FFMPEG'), resource('bin', 'ffmpeg.exe'), source('bin', 'ffmpeg.exe')],
  ['ffmpeg.exe']
) || 'ffmpeg.exe'
const ffprobe = firstFile(
  [configured('ffprobe', 'TALK_FFPROBE'), resource('bin', 'ffprobe.exe'), source('bin', 'ffprobe.exe')],
  ['ffprobe.exe']
) || 'ffprobe.exe'
const cloudflared = firstFile(
  [configured('cloudflared', 'TALK_CLOUDFLARED'), resource('bin', 'cloudflared.exe'), source('bin', 'cloudflared.exe')],
  ['cloudflared.exe']
) || 'cloudflared.exe'
const python = firstFile(
  [
    configured('python', 'TALK_PYTHON'),
    resource('python', 'python.exe'),
    source('python', 'python.exe')
  ],
  ['python.exe']
) || 'python.exe'

const localVoiceRoot = configured('localVoiceRoot', 'TALK_LOCAL_VOICE_ROOT')
const localVoicePython = firstFile([
  configured('localVoicePython', 'TALK_LOCAL_VOICE_PYTHON'),
  localVoiceRoot && path.join(localVoiceRoot, '.venv', 'Scripts', 'python.exe')
], []) || python
const localLipsyncRoot = configured('localLipsyncRoot', 'TALK_LOCAL_LIPSYNC_ROOT')
const localTextModule = configured('localTextModule', 'TALK_LOCAL_TEXT_MODULE')
const localTextModel = configured('localTextModel', 'TALK_LOCAL_TEXT_MODEL')
const localAsrModule = configured('localAsrModule', 'TALK_LOCAL_ASR_MODULE')
const digitalHumanDataDir = configured('digitalHumanDataDir', 'TALK_DIGITAL_HUMAN_DATA_DIR')
const digitalHumanPort = Number(process.env.TALK_DIGITAL_HUMAN_PORT) ||
  runtimeConfig.digitalHumanPort || 8383
const node = process.execPath

function childEnv(extra = {}) {
  const pathRoots = [
    path.dirname(ffmpeg),
    path.dirname(python),
    resource('bin'),
    resource('python')
  ].filter(item => item && path.isAbsolute(item))
  return {
    ...process.env,
    TALK_FFMPEG: ffmpeg,
    TALK_FFPROBE: ffprobe,
    TALK_CLOUDFLARED: cloudflared,
    TALK_PYTHON: python,
    TALK_LOCAL_VOICE_ROOT: localVoiceRoot,
    TALK_LOCAL_VOICE_PYTHON: localVoicePython,
    TALK_LOCAL_LIPSYNC_ROOT: localLipsyncRoot,
    TALK_LOCAL_TEXT_MODULE: localTextModule,
    TALK_LOCAL_TEXT_MODEL: localTextModel,
    TALK_LOCAL_ASR_MODULE: localAsrModule,
    TALK_DIGITAL_HUMAN_DATA_DIR: digitalHumanDataDir,
    TALK_DIGITAL_HUMAN_PORT: String(digitalHumanPort),
    TALK_NODE: node,
    PATH: [...new Set([...pathRoots, process.env.PATH || ''].filter(Boolean))].join(path.delimiter),
    ...extra
  }
}

function fileState(file, optional = false) {
  const available = existsFile(file)
  return {
    available,
    optional,
    file: available ? path.normalize(file) : String(file || '')
  }
}

function state() {
  return {
    version: require('./package.json').version,
    portable: !!process.resourcesPath,
    configRoot: CONFIG_ROOT,
    configFile: RUNTIME_CONFIG,
    dataRoot: home(),
    dataRootIsTest: !!testHome(),
    tools: {
      ffmpeg: fileState(ffmpeg),
      ffprobe: fileState(ffprobe),
      cloudflared: fileState(cloudflared),
      python: fileState(python)
    },
    optional: {
      localVoiceRoot: fileState(localVoiceRoot, true),
      localVoicePython: fileState(localVoicePython, true),
      localLipsyncRoot: fileState(localLipsyncRoot, true),
      localTextModule: fileState(localTextModule, true),
      localTextModel: fileState(localTextModel, true),
      localAsrModule: fileState(localAsrModule, true),
      digitalHumanDataDir: fileState(digitalHumanDataDir, true)
    },
    digitalHumanPort,
    values: {
      ffmpeg: runtimeConfig.ffmpeg || '',
      ffprobe: runtimeConfig.ffprobe || '',
      cloudflared: runtimeConfig.cloudflared || '',
      python: runtimeConfig.python || '',
      localVoiceRoot: runtimeConfig.localVoiceRoot || '',
      localVoicePython: runtimeConfig.localVoicePython || '',
      localLipsyncRoot: runtimeConfig.localLipsyncRoot || '',
      localTextModule: runtimeConfig.localTextModule || '',
      localTextModel: runtimeConfig.localTextModel || '',
      localAsrModule: runtimeConfig.localAsrModule || '',
      digitalHumanDataDir: runtimeConfig.digitalHumanDataDir || '',
      digitalHumanPort: runtimeConfig.digitalHumanPort || 8383
    }
  }
}

function saveConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(Error('配置格式无效。'), { userMessage: '配置格式无效。' })
  }
  const next = {}
  for (const key of CONFIG_FIELDS) {
    const raw = input[key]
    if (key === 'digitalHumanPort') {
      const port = Number(raw)
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw Object.assign(Error('数字人服务端口应为 1 至 65535。'), { userMessage: '数字人服务端口应为 1 至 65535。' })
      }
      next[key] = port
      continue
    }
    if (raw === undefined || raw === null || String(raw).trim() === '') continue
    const value = absolute(String(raw))
    if (!value) {
      throw Object.assign(Error('请填写 Windows 完整绝对路径，不要填写命令、网址或密钥。'), {
        userMessage: '请填写 Windows 完整绝对路径，不要填写命令、网址或密钥。'
      })
    }
    next[key] = value
  }
  fs.mkdirSync(CONFIG_ROOT, { recursive: true })
  const temp = RUNTIME_CONFIG + '.tmp'
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temp, RUNTIME_CONFIG)
  for (const key of Object.keys(runtimeConfig)) delete runtimeConfig[key]
  Object.assign(runtimeConfig, readConfig())
  // The module is long-lived; a restart is required before saved paths take effect.
  return state()
}

module.exports = {
  APP_ROOT,
  RESOURCE_ROOT,
  CONFIG_ROOT,
  RUNTIME_CONFIG,
  DATA_ROOT_FILE,
  CONFIG_FIELDS,
  home,
  dataRoot,
  testHome,
  ffmpeg,
  ffprobe,
  cloudflared,
  python,
  localVoiceRoot,
  localVoicePython,
  localLipsyncRoot,
  localTextModule,
  localTextModel,
  localAsrModule,
  digitalHumanDataDir,
  digitalHumanPort,
  node,
  resource,
  childEnv,
  state,
  saveConfig
}
