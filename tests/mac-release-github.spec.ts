import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { hash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { GitHubPilot } from '../scripts/release/mac-release-github.ts'

// Each test runs the real transport in a fresh process. Only this fake gh and
// node exist on its PATH, and it has no inherited credentials or CLI config.
const fake = `
const fs=require('node:fs'), assert=require('node:assert/strict'), crypto=require('node:crypto')
const path=process.env.HOME+'/server.json'
const server=JSON.parse(fs.readFileSync(path))
const [api,host,hostname,methodFlag,method,url,...args]=process.argv.slice(2)
assert.deepEqual([api,host,hostname,methodFlag],['api','--hostname','github.com','--method'])
const {release,mode}=server
const repo='repos/IrodoriApp/Irodori', releases=repo+'/releases'
const tag='v0.3.17', commit='a'.repeat(40)
const json=()=>JSON.parse(fs.readFileSync(0,'utf8'))
let response,lost=false
if(method!=='GET')server.writes.push(method+' '+url)
if(method==='GET' && url===repo){
 response={id:mode==='wrongRepo'?1:1373470999,owner:{id:376478603},full_name:'IrodoriApp/Irodori',visibility:'public',archived:false,fork:false,permissions:{push:true}}
}else if(method==='GET'&&url===repo+'/git/commits/'+commit){
 response={sha:mode==='wrongCommit'?'b'.repeat(40):commit}
}else if(method==='GET'&&url===repo+'/git/ref/tags/'+tag){
 const wrong=mode==='wrongTag'||(mode==='tagMoved'&&release?.assets.length)||(mode==='lateMove'&&release&&!release.draft)
 if(mode==='missingTag')throw Error('Missing tag')
 response={ref:'refs/tags/'+tag,object:{type:'commit',sha:wrong?'e'.repeat(40):commit}}
}else if(method==='GET'&&url===releases+'?per_page=100'){
 assert(args.includes('--paginate')&&args.includes('--slurp'))
 response=[[{tag_name:'v0.3.16'}],release?[release]:[]]
 if(mode==='duplicate')response[1].push(release)
}else if(method==='POST'&&url===releases){
 assert(!release)
 const body=json()
 assert(body.draft===true && body.prerelease===true && body.make_latest==='false' && body.target_commitish===commit)
 response=server.release={id:35,assets:[],...body}
 lost=mode==='lostCreation'
}else if(method==='GET'&&url===releases+'/35'){
 response=release
 if(mode==='badListing')response={...release,body:'modified'}
}else if(method==='POST'&&url.startsWith('https://uploads.github.com/'+releases+'/35/assets?name=')){
 assert(release.draft && args.includes('Content-Type: application/octet-stream'))
 assert.equal(args[args.indexOf('--input')+1],'-')
 const data=fs.readFileSync(0)
 assert(args.includes('Content-Length: '+data.length))
 const name=new URL(url).searchParams.get('name')
 assert(!release.assets.some(item=>item.name===name))
 response={name,size:data.length,digest:'sha256:'+crypto.hash('sha256',data),state:'uploaded'}
 release.assets.push(response)
 lost=mode==='lostUpload'
 if(mode==='corruptUpload')response.digest='sha256:'+'1'.repeat(64)
 if(mode==='extraAsset'&&release.assets.length===5)release.assets.push({...response,name:'wrong'})
}else if(method==='PATCH'&&url===releases+'/35'){
 if(mode==='unsent')throw Error('interrupted before PATCH')
 assert.equal(release.assets.length,5)
 assert.deepEqual(json(),{draft:false,prerelease:true,make_latest:'false'})
 release.draft=false
 release.html_url='https://github.com/IrodoriApp/Irodori/releases/tag/'+tag
 response=release
 lost=mode==='lostPublication'
}else if(method==='GET'&&url===releases+'/tags/'+tag){
 response=mode==='wrongURL'?{...release,html_url:'https://example.invalid'}:release
}else throw Error('Unsupported request')
fs.writeFileSync(path,JSON.stringify(server))
if(lost)throw Error('Simulated restricted diagnostic')
console.log(JSON.stringify(response))
`

const script = pathToFileURL(resolve('scripts/release/mac-release-github.ts')).href
const zip = 'Irodori-0.3.17-macos-arm64.zip'
const url = 'https://github.com/IrodoriApp/Irodori/releases/tag/v0.3.17'
let root: string, downloads: string, state: string, remote: string, plan: GitHubPilot

test.beforeEach(() => {
  root = mkdtempSync(join(realpathSync(tmpdir()), 'irodori-publisher-'))
  downloads = join(root, 'downloads')
  state = join(root, 'state')
  remote = join(root, 'server.json')
  mkdirSync(downloads, { mode: 0o700 })
  mkdirSync(state, { mode: 0o700 })
  symlinkSync(process.execPath, join(root, 'node'))
  writeFileSync(join(root, 'gh'), '#!/bin/sh\nexec node "$HOME/fake.cjs" "$@"\n', { mode: 0o700 })
  writeFileSync(join(root, 'fake.cjs'), fake)
  writeFileSync(remote, JSON.stringify({ writes: [] }))
  const names = [
    zip,
    zip + '.sha256',
    'Irodori-0.3.17-linux-x64-sources.tar.zst',
    'ffmpeg-2b68d2ba.tar.gz',
    'SHA256SUMS',
  ]
  plan = {
    version: '0.3.17',
    commit: 'a'.repeat(40),
    name: 'Irodori 0.3.17 · Mac update pilot',
    body: 'For testing.\n',
    assets: names.map((name) => {
      const data = Buffer.from(name)
      writeFileSync(join(downloads, name), data, { mode: 0o600 })
      return { name, size: data.length, sha256: hash('sha256', data) }
    }),
  }
})
test.afterEach(() => rmSync(root, { recursive: true, force: true }))

const server = () => JSON.parse(readFileSync(remote, 'utf8'))
function run(mode = '', operation: 'publish' | 'retry' | 'verify' = 'publish') {
  writeFileSync(remote, JSON.stringify({ ...server(), mode }))
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import {publishGitHubPilot,verifyPublicPilot} from ${JSON.stringify(script)}
 const plan=JSON.parse(process.argv[1])
 const approve=async (_,word)=>process.argv[4]==='retry'&&word==='RETRY '+plan.version
 try { console.log(process.argv[4]==='verify' ? await verifyPublicPilot(plan,process.argv[3]) : await publishGitHubPilot(plan,process.argv[2],process.argv[3],approve)) }
 catch(error){console.error(error.message);process.exitCode=1}`,
      JSON.stringify(plan),
      downloads,
      state,
      operation,
    ],
    {
      cwd: root,
      env: { HOME: root, PATH: root },
      encoding: 'utf8',
      timeout: 15000,
    },
  )
  expect(child.error).toBeUndefined()
  expect(child.stderr).not.toContain('restricted diagnostic')
  if (mode) {
    expect(child.status, child.stderr).toBe(1)
    return child.stderr
  }
  expect(child.status, child.stderr).toBe(0)
  expect(child.stdout.trim()).toBe(url)
  return ''
}

test('retries use the pinned draft, skip confirmed bytes and recover a lost publication response', () => {
  expect(run('lostUpload')).toContain('GitHub request failed')
  expect(server().release.assets).toHaveLength(1)
  const body = plan.body
  plan.body += 'Changed after owner review.'
  expect(run('differentPlan')).toContain('different publication')
  plan.body = body
  expect(run('lostPublication')).toContain('GitHub request failed')
  run()
  expect(server().writes).toHaveLength(7)
  expect(server().writes.filter((item: string) => item.startsWith('PATCH '))).toHaveLength(1)
  expect(server().release).toMatchObject({ draft: false, prerelease: true, make_latest: 'false' })
  expect(run('wrongURL')).toContain('URL mismatch')
  expect(server().writes).toHaveLength(7)
})

test('a pinned unpublished draft requires fresh approval to retry a lost PATCH', () => {
  expect(run('unsent')).toContain('GitHub request failed')
  expect(server().release.draft).toBe(true)
  expect(run('declined')).toContain('requires owner approval')
  expect(server().writes).toHaveLength(6)
  run('', 'retry')
  expect(server().writes).toHaveLength(7)
  expect(server().release.draft).toBe(false)
})

test('the final public check is read-only and rejects moved tags and replaced assets', () => {
  run()
  run('', 'verify')
  expect(run('lateMove', 'verify')).toContain('release tag')
  const data = server()
  data.release.assets[0].digest = 'sha256:' + 'cd'.repeat(32)
  writeFileSync(remote, JSON.stringify(data))
  expect(run('changed', 'verify')).toContain('incomplete GitHub asset')
  expect(server().writes).toHaveLength(7)
})

test('local file or destination conflicts block creation before uploading anything', () => {
  expect(run('wrongRepo')).toContain('writable public')
  expect(run('wrongCommit')).toContain('reviewed commit')
  expect(run('missingTag')).toContain('GitHub request failed')
  expect(run('wrongTag')).toContain('release tag')
  writeFileSync(
    remote,
    JSON.stringify({ writes: [], release: { tag_name: 'v0.3.17', draft: false } }),
  )
  expect(run('collision')).toContain('Release exists')
  writeFileSync(join(downloads, zip), 'x'.repeat(zip.length))
  expect(run('tamper')).toContain('digest mismatch')
  unlinkSync(join(downloads, zip))
  symlinkSync(remote, join(downloads, zip))
  expect(run('symlink')).toContain('ownership')
  plan.assets[0].name = '../unexpected'
  expect(run('badPath')).toContain('Unexpected publication assets')
  expect(server().writes).toEqual([])
})

test('a lost draft creation response cannot cause another draft or unsolicited adoption', () => {
  expect(run('lostCreation')).toContain('GitHub request failed')
  expect(run('stale')).toContain('creation is uncertain')
  writeFileSync(remote, JSON.stringify({ writes: server().writes }))
  expect(run('missing')).toContain('creation is uncertain')
  expect(server().writes).toHaveLength(1)
})

test('refuses partial, conflicting or substituted uploads and a replacement draft', () => {
  expect(run('corruptUpload')).toContain('incomplete GitHub asset')
  expect(run('retry')).toContain('incomplete GitHub asset')
  expect(run('duplicate')).toContain('Multiple matching releases')
  const data = server()
  data.release.id++
  writeFileSync(remote, JSON.stringify(data))
  expect(run('replacement')).toContain('replaced GitHub release')
  expect(server().writes).toHaveLength(2)
})

test('checks release details and tag before publication and after the remote change', () => {
  expect(run('badListing')).toContain('differs from the approved pilot')
  expect(run('tagMoved')).toContain('release tag')
  expect(server().release.draft).toBe(true)
  expect(server().writes).toHaveLength(6)
  expect(run('lateMove')).toContain('release tag')
  expect(server().writes).toHaveLength(7)
})

test('an extra asset cannot enter the public prerelease', () => {
  expect(run('extraAsset')).toContain('incomplete GitHub asset')
  expect(server().release.draft).toBe(true)
  expect(server().writes).toHaveLength(6)
})
