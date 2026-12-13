import { app, protocol } from 'electron'
import { existsSync, promises as fs } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { log } from './logger'

/**
 * 自定义协议：把 assets/ 暴露成 amadeus://assets/...
 *
 * 为什么不用 IPC 传文件：Cubism 模型是「json + 多张贴图 + motion」几十个文件，
 * pixi 的加载器需要普通 URL 才能解析相对路径。走协议之后渲染进程侧
 * 就是标准 fetch，不需要自己拼 base64 或缓存。
 */

export const ASSETS_SCHEME = 'amadeus'

const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.moc3': 'application/octet-stream',
  '.moc': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg'
}

/**
 * 资源根：
 * 1. 环境变量 AMADEUS_ASSETS_DIR（启动器与开发环境用）
 * 2. 打包后：exe 同级的 assets/；portable 版要用 PORTABLE_EXECUTABLE_DIR
 *    （portable 会先解压到临时目录再运行，exe 路径不在用户目录里）
 * 3. 开发模式：应用目录下的 assets/
 */
export function assetsRoot(): string {
  const fromEnv = process.env['AMADEUS_ASSETS_DIR']
  if (fromEnv && fromEnv.length > 0) return resolve(fromEnv)

  if (app.isPackaged) {
    const portableDir = process.env['PORTABLE_EXECUTABLE_DIR']
    if (portableDir && portableDir.length > 0) return resolve(portableDir, 'assets')
    return resolve(dirname(app.getPath('exe')), 'assets')
  }

  return resolve(app.getAppPath(), 'assets')
}

/** 必须在 app ready 之前调用 */
export function registerAssetsScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSETS_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
        bypassCSP: true
      }
    }
  ])
}

/** 在 app ready 之后调用 */
export function handleAssetsProtocol(): void {
  const root = assetsRoot()
  log('info', '资源根目录', { root, exists: existsSync(root) })

  protocol.handle(ASSETS_SCHEME, async (request) => {
    let rel: string
    try {
      const url = new URL(request.url)
      // amadeus://assets/live2d/hiyori/Hiyori.model3.json
      rel = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    } catch (e) {
      return new Response(`bad url: ${String(e)}`, { status: 400 })
    }

    if (rel.length === 0) {
      return new Response('no path', { status: 400 })
    }

    const target = resolve(join(root, rel))
    // 目录穿越防护：必须严格位于资源根之下
    if (target !== root && !target.startsWith(root + sep)) {
      log('warn', '拒绝越界的资源请求', { rel })
      return new Response('forbidden', { status: 403 })
    }

    try {
      const buf = await fs.readFile(target)
      const type = MIME[extname(target).toLowerCase()] ?? 'application/octet-stream'
      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: {
          'content-type': type,
          'access-control-allow-origin': '*',
          'cache-control': 'no-cache'
        }
      })
    } catch {
      log('warn', '资源不存在', { rel })
      return new Response('not found', { status: 404 })
    }
  })
}
