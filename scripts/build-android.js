import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const variant = process.argv[2]
if (variant !== 'debug' && variant !== 'release') {
  throw new Error('Choose the debug or release Android build variant.')
}

const wrapper = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'
const result = spawnSync(wrapper, [`assemble${variant[0].toUpperCase()}${variant.slice(1)}`], {
  cwd: resolve('android'),
  shell: process.platform === 'win32',
  stdio: 'inherit',
})

if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)

const apkPath = resolve('android', 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`)
if (!existsSync(apkPath)) throw new Error(`Gradle completed without producing ${apkPath}.`)

const outputDirectory = resolve('build-output')
mkdirSync(outputDirectory, { recursive: true })
copyFileSync(apkPath, resolve(outputDirectory, `LoveGallery-${variant}.apk`))
