import { expect, test } from '@playwright/test'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { CatalogMutations } from '../src/main/catalog/domain'
import { installPortableBindings } from '../src/main/catalog/portable-edits'
import { installRetouchSchema, RetouchAssets } from '../src/main/retouch/store'
import { EditCheckpointReadStore } from '../src/main/edit-checkpoint-store'
import {
  MaskContentStore,
  prepareMaskMutation,
  prepareMaskBaseReplacement,
} from '../src/main/mask-store'
import { generatedMask } from './helpers/generated-mask'
import { fixtureFolder } from './folder-storage.helpers'
import { PhotoLibrary } from './photo-library.helpers'
import { initialSettings, SETTINGS_VERSION, type EditHistory } from '../src/shared/edits'
import {
  inspectPortableFolder,
  migratePortableFolder,
  migratePortableSettings,
  newPortablePhotoId,
  openPortableFolder,
  PORTABLE_SETTINGS_FILE,
  type PortableBinding,
} from '../src/main/portable-folder'

const at = '2026-11-28T09:00:00Z'
const sourceHash = 'f'.repeat(64)
function profile() {
  const db = new DatabaseSync(':memory:')
  db.exec(
    'CREATE TABLE photos(id TEXT PRIMARY KEY,photo TEXT,processing_identity TEXT); CREATE TABLE edits(id TEXT PRIMARY KEY,data TEXT)',
  )
  installPortableBindings(db)
  new MaskContentStore(db).initialize()
  installRetouchSchema(db)
  new EditCheckpointReadStore(db).initialize()
  return new CatalogMutations(db)
}
function seed(owner: CatalogMutations) {
  const id = newPortablePhotoId(),
    settings = initialSettings()
  owner.db
    .prepare('INSERT INTO photos VALUES (?,?,?)')
    .run(id, JSON.stringify({ id }), settings.processing)
  const history: EditHistory = {
    photoId: id,
    revision: 0,
    settings,
    cursor: 0,
    canUndo: false,
    canRedo: false,
    snapshots: [{ settings, createdAt: at }],
  }
  owner.db.prepare('INSERT INTO edits VALUES (?,?)').run(id, JSON.stringify(history))
  return id
}
function newBinding(directory: string): PortableBinding {
  mkdirSync(directory)
  const { folderId } = inspectPortableFolder(directory, true)!
  return { folderId, directory, photoId: newPortablePhotoId(), filename: 'Photo.arw', sourceHash }
}
function bind(
  owner: CatalogMutations,
  binding: PortableBinding,
  localPhotoId = seed(owner),
  source?: PortableBinding,
) {
  owner.execute({ operation: 'portable.bind', payload: { localPhotoId, binding, source } })
  return localPhotoId
}
function version(owner: CatalogMutations, photoId: string, name: string) {
  owner.execute({
    operation: 'checkpoint.create',
    payload: {
      id: randomUUID(),
      photoId,
      expectedRevision: owner.readEdits(photoId).revision,
      createdAt: at,
      name,
    },
  })
}
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

test('portable connections allow brief lock contention but never take over an active writer', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-save-lock-'))
  try {
    const binding = newBinding(join(root, 'photos'))
    const owner = openPortableFolder(binding.directory, true).db
    try {
      owner.exec('BEGIN IMMEDIATE')
      const peer = openPortableFolder(binding.directory, true).db
      try {
        expect(peer.prepare('PRAGMA busy_timeout').get()?.timeout).toBe(50)
        expect(() => peer.exec('BEGIN IMMEDIATE')).toThrow(/locked/)
        owner.exec('ROLLBACK')
        peer.exec('BEGIN IMMEDIATE; ROLLBACK')
      } finally {
        peer.close()
      }
    } finally {
      owner.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('portable history, redo, named Versions, generated masks and Retouch pixels reopen, copy independently and reject stale writes', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-portable-edits-')),
    first = profile(),
    second = profile()
  try {
    const binding = newBinding(join(root, 'card'))
    const firstId = bind(first, binding)
    const maskId = randomUUID(),
      base = generatedMask(8, 8, (x) => (x < 4 ? 255 : 0))
    const mask = prepareMaskMutation([], {
      operations: [
        { kind: 'create', id: maskId, name: 'Subject' },
        {
          kind: 'update',
          id: maskId,
          color: {
            vibrance: 9,
            colorMixer: { ranges: { orange: { saturation: -17 } } },
            colorGrading: { tones: { midtones: { hue: 22.5, saturation: 11 } } },
          },
        },
        {
          kind: 'stroke',
          id: maskId,
          stroke: { mode: 'add', radius: 0.1, feather: 0.5, points: [{ x: 0.5, y: 0.5 }] },
        },
      ],
    })
    const assetId = randomUUID()
    const coverage = new Uint8Array(32 * 32).fill(255)
    const snapshot = first.readEdits(firstId)
    snapshot.settings = {
      ...snapshot.settings,
      exposureEv: 1.5,
      maskStack: prepareMaskBaseReplacement(mask.stack, maskId, base),
      retouch: [
        {
          id: randomUUID(),
          name: 'Repair',
          enabled: true,
          mode: 'remove',
          prompt: '',
          bounds: { x: 0, y: 0, size: 32 },
          assetId,
          targetFeatherPx: 0,
          protectFeatherPx: 0,
        },
      ],
    }
    snapshot.snapshots.push({ settings: snapshot.settings, createdAt: at })
    snapshot.cursor = 1
    first.execute({
      operation: 'edits.commit',
      payload: {
        history: snapshot,
        expectedRevision: 0,
        maskChunks: mask.chunks,
        maskBases: [base],
        retouchAsset: {
          id: assetId,
          coverage,
          target: coverage,
          protect: new Uint8Array(32 * 32),
          patch: Uint8Array.of(1, 2, 3),
        },
      },
    })
    version(first, firstId, 'Portrait')
    const history = first.readEdits(firstId)
    history.cursor = 0
    history.settings = history.snapshots[0].settings
    first.execute({ operation: 'edits.commit', payload: { history, expectedRevision: 1 } })
    const moved = join(root, 'new mount')
    renameSync(binding.directory, moved)
    binding.directory = moved
    const secondId = bind(second, binding)
    const opened = second.readEdits(secondId)
    expect(opened).toMatchObject({ revision: 2, cursor: 0, canRedo: true })
    const saved = second.checkpoints.list(secondId).checkpoints[0]
    expect(saved.name).toBe('Portrait')
    const restored = second.checkpoints.get(secondId, saved.id)
    expect(restored.settings.exposureEv).toBe(1.5)
    expect(restored.settings.maskStack[0].color).toEqual(mask.stack[0].color)
    expect(opened.snapshots[1].settings.maskStack[0].color).toEqual(mask.stack[0].color)
    expect(new MaskContentStore(second.db).bases(secondId, restored.settings.maskStack)).toEqual([
      base,
    ])
    expect(
      new RetouchAssets(second.db, '').read(secondId, restored.settings.retouch![0]).patch,
    ).toEqual(Uint8Array.of(1, 2, 3))
    const dest = newBinding(join(root, 'imports')),
      copiedId = bind(second, dest, seed(second), binding)
    expect(second.readEdits(copiedId)).toMatchObject({ revision: 2, canRedo: true })
    const copied = second.checkpoints.list(copiedId).checkpoints[0]
    expect(copied.id).not.toBe(saved.id)
    second.execute({
      operation: 'checkpoint.delete',
      payload: { photoId: copiedId, checkpointId: copied.id, expectedCheckpointRevision: 1 },
    })
    expect(second.checkpoints.list(secondId).checkpoints).toHaveLength(1)
    bind(first, binding, firstId)
    version(second, secondId, 'Another save')
    expect(() => version(first, firstId, 'Stale')).toThrow(/changed on disk/)
    expect(first.checkpoints.list(firstId).checkpoints).toHaveLength(1)
    expect(readdirSync(moved)).toEqual([PORTABLE_SETTINGS_FILE])
    const file = join(moved, PORTABLE_SETTINGS_FILE)
    const damaged = new DatabaseSync(file)
    const corrupted = Buffer.from(base.pngBase64, 'base64')
    corrupted[corrupted.length - 1] ^= 1
    damaged.prepare('UPDATE mask_base_content SET png=? WHERE hash=?').run(corrupted, base.hash)
    damaged.close()
    const original = digest(file),
      cached = second.readEdits(secondId)
    expect(() => bind(second, binding, secondId)).toThrow(/mask PNG hash or encoding mismatch/)
    expect(second.readEdits(secondId)).toEqual(cached)
    expect(digest(file)).toBe(original)
    const restoredFile = new DatabaseSync(file)
    restoredFile
      .prepare('UPDATE mask_base_content SET png=? WHERE hash=?')
      .run(Buffer.from(base.pngBase64, 'base64'), base.hash)
    restoredFile.exec('UPDATE retouch_assets SET patch=zeroblob(length(patch))')
    restoredFile.close()
    expect(() => bind(second, binding, secondId)).toThrow(/Retouch pixels failed integrity/)
    expect(second.readEdits(secondId)).toEqual(cached)
  } finally {
    first.db.close()
    second.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
test('failed saves and unsupported or damaged settings preserve the last successful save', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-portable-fail-')),
    owner = profile()
  try {
    const binding = newBinding(join(root, 'photos')),
      id = bind(owner, binding),
      path = join(binding.directory, PORTABLE_SETTINGS_FILE)
    version(owner, id, 'Saved')
    const before = digest(path)
    chmodSync(path, 0o444)
    expect(inspectPortableFolder(binding.directory, false)?.readOnly).toBe(true)
    expect(() => version(owner, id, 'Failed')).toThrow(/read-only/)
    expect(digest(path)).toBe(before)
    expect(owner.checkpoints.list(id).checkpoints).toHaveLength(1)
    chmodSync(path, 0o600)
    const side = new DatabaseSync(path)
    side.exec('PRAGMA user_version=45')
    side.close()
    const newer = digest(path)
    expect(() => inspectPortableFolder(binding.directory, true)).toThrow(/newer/)
    expect(digest(path)).toBe(newer)
    const missing = new DatabaseSync(path)
    missing.exec(
      'PRAGMA user_version=1; DELETE FROM edit_checkpoints; DELETE FROM edits; DELETE FROM photos',
    )
    missing.close()
    const partial = digest(path)
    expect(() => bind(owner, binding, id)).toThrow(/saved photo record is missing/)
    expect(owner.checkpoints.list(id).checkpoints).toHaveLength(1)
    expect(digest(path)).toBe(partial)
  } finally {
    owner.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
test('migration retains a byte-identical backup and rolls back failed validation', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-portable-migrate-'))
  try {
    const binding = newBinding(join(root, 'photos')),
      path = join(binding.directory, PORTABLE_SETTINGS_FILE),
      before = digest(path)
    const { db } = openPortableFolder(binding.directory, true)
    try {
      const apply = (conn: DatabaseSync) => conn.exec('ALTER TABLE photos ADD COLUMN test INTEGER')
      expect(() =>
        migratePortableFolder(db, path, 1, 2, [
          {
            from: 1,
            apply,
            validate: () => {
              throw new Error('incomplete')
            },
          },
        ]),
      ).toThrow('incomplete')
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
      expect(digest(path)).toBe(before)
      const backups = readdirSync(binding.directory).filter((x) => x.endsWith('.bak'))
      expect(backups).toHaveLength(1)
      expect(digest(join(binding.directory, backups[0]))).toBe(before)
      migratePortableFolder(db, path, 1, 2, [
        {
          from: 1,
          apply,
          validate: (conn) => {
            conn.prepare('SELECT test FROM photos').all()
          },
        },
      ])
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
    } finally {
      db.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('two independently edited copies at the same generation cannot overwrite one another', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-folder-branch-')),
    a = profile(),
    b = profile()
  try {
    const binding = newBinding(join(root, 'first')),
      id = bind(a, binding),
      file = join(binding.directory, PORTABLE_SETTINGS_FILE)
    const branch = { ...binding, directory: join(root, 'branch') }
    mkdirSync(branch.directory)
    const other = join(branch.directory, PORTABLE_SETTINGS_FILE)
    copyFileSync(file, other)
    const branchId = bind(b, branch)
    version(a, id, 'First version')
    version(b, branchId, 'Second version')
    copyFileSync(other, file)
    expect(() => version(a, id, 'Stale save')).toThrow(/changed on disk/)
    bind(a, binding, id)
    expect(a.checkpoints.list(id).checkpoints.map((entry) => entry.name)).toEqual([
      'Second version',
    ])
  } finally {
    a.db.close()
    b.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('an existing profile reloads edits and Versions saved by another profile while closed', async () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-startup-edits-')),
    directory = join(root, 'photos'),
    other = profile(),
    id = newPortablePhotoId()
  const make = () =>
    new PhotoLibrary(
      join(root, 'profile'),
      {
        process: async () => {
          throw new Error('Unexpected decoding.')
        },
        close: async () => {},
      },
      () => {},
    )
  let library = make()
  try {
    await library.open()
    const publish = await fixtureFolder(library.catalogCommands, directory)
    await publish(
      {
        id,
        filename: 'Photo.jpg',
        width: 8,
        height: 8,
        bytes: 1,
        format: 'JPG',
        importedAt: at,
        thumbnailUrl: '',
        previewUrl: '',
        previewSource: 'image',
      },
      Uint8Array.of(1),
    )
    expect((await library.getEdits(id)).revision).toBe(0)
    await library.close()
    const file = inspectPortableFolder(directory, false)!
    const otherId = bind(other, { ...file.photos[0], folderId: file.folderId, directory })
    const h = other.readEdits(otherId)
    h.settings = { ...h.settings, exposureEv: 1.5 }
    h.snapshots.push({ settings: h.settings, createdAt: at })
    h.cursor++
    other.execute({ operation: 'edits.commit', payload: { history: h, expectedRevision: 0 } })
    version(other, otherId, 'On another device')
    library = make()
    await library.open()
    expect(await library.getEdits(id)).toMatchObject({ revision: 1, settings: { exposureEv: 1.5 } })
    expect((await library.listEditCheckpoints(id)).checkpoints.map((v) => v.name)).toEqual([
      'On another device',
    ])
  } finally {
    await library.close()
    other.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('settings migration validates every saved revision and named version and leaves a recoverable prior file', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-settings-migrate-')),
    owner = profile()
  try {
    const binding = newBinding(join(root, 'photos')),
      id = bind(owner, binding)
    const h = owner.readEdits(id)
    h.settings = { ...h.settings, exposureEv: 1 }
    h.snapshots.push({ settings: h.settings, createdAt: at })
    h.cursor++
    owner.execute({ operation: 'edits.commit', payload: { history: h, expectedRevision: 0 } })
    version(owner, id, 'First look')
    const undo = owner.readEdits(id)
    undo.cursor = 0
    undo.settings = undo.snapshots[0].settings
    owner.execute({ operation: 'edits.commit', payload: { history: undo, expectedRevision: 1 } })
    const file = join(binding.directory, PORTABLE_SETTINGS_FILE),
      { db } = openPortableFolder(binding.directory, true)
    try {
      const original = digest(file)
      const history = () =>
        JSON.parse(
          String(db.prepare('SELECT data FROM edits WHERE id=?').get(binding.photoId)?.data),
        )
      const checkpoint = () =>
        JSON.parse(
          String(
            db.prepare('SELECT data FROM edit_checkpoints WHERE photo_id=?').get(binding.photoId)
              ?.data,
          ),
        )
      const oldHistory = history(),
        oldVersion = checkpoint()
      const newVersion = SETTINGS_VERSION + 1
      let validated = 0
      const step = {
        from: SETTINGS_VERSION,
        validatePrevious: (s: unknown) => expect(s).toMatchObject({ version: SETTINGS_VERSION }),
        transform: (s: Record<string, unknown>) => ({ ...s, version: newVersion, newControl: 0 }),
        validate: (s: unknown) => {
          validated++
          expect(s).toMatchObject({ version: newVersion, newControl: 0 })
        },
      }
      expect(() =>
        migratePortableSettings(db, file, SETTINGS_VERSION, newVersion, [
          {
            ...step,
            validate: (s) => {
              step.validate(s)
              if (validated === 3) throw new Error('Rejected named version migration.')
            },
          },
        ]),
      ).toThrow(/named version/)
      expect(history()).toEqual(oldHistory)
      expect(checkpoint()).toEqual(oldVersion)
      expect(digest(file)).toBe(original)
      validated = 0
      migratePortableSettings(db, file, SETTINGS_VERSION, newVersion, [step])
      expect(validated).toBe(3)
      expect(history()).toMatchObject({
        revision: 2,
        cursor: 0,
        canRedo: true,
        settings: { exposureEv: 0, newControl: 0 },
        snapshots: [
          { settings: { exposureEv: 0, newControl: 0 } },
          { settings: { exposureEv: 1, newControl: 0 } },
        ],
      })
      expect(checkpoint()).toMatchObject({
        id: oldVersion.id,
        settings: { version: newVersion, exposureEv: 1, newControl: 0 },
      })
      for (const backup of readdirSync(binding.directory).filter((name) => name.endsWith('.bak')))
        expect(digest(join(binding.directory, backup))).toBe(original)
    } finally {
      db.close()
    }
    expect(() => inspectPortableFolder(binding.directory, true)).toThrow(/newer/)
  } finally {
    owner.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('opening a version 20 folder migrates every snapshot and named version to native working size', () => {
  const root = mkdtempSync(join(tmpdir(), 'irodori-folder-upscaling-'))
  const owner = profile()
  try {
    const binding = newBinding(join(root, 'photos'))
    const id = bind(owner, binding)
    const h = owner.readEdits(id)
    h.settings = { ...h.settings, contrast: 12 }
    h.snapshots.push({ settings: h.settings, createdAt: at })
    h.cursor++
    owner.execute({ operation: 'edits.commit', payload: { history: h, expectedRevision: 0 } })
    version(owner, id, 'Native')
    const file = join(binding.directory, PORTABLE_SETTINGS_FILE)
    const old = new DatabaseSync(file)
    try {
      old.exec(`UPDATE folder SET settings_version=20;
        UPDATE edits SET data=json_remove(json_set(data,'$.settings.version',20,'$.snapshots[0].settings.version',20,'$.snapshots[1].settings.version',20),'$.settings.upscaling','$.snapshots[0].settings.upscaling','$.snapshots[1].settings.upscaling');
        UPDATE edit_checkpoints SET data=json_remove(json_set(data,'$.settings.version',20),'$.settings.upscaling');`)
    } finally {
      old.close()
    }
    const original = digest(file)
    const { db } = openPortableFolder(binding.directory, true)
    try {
      const current = JSON.parse(String(db.prepare('SELECT data FROM edits').get()!.data))
      expect(current.revision).toBe(1)
      expect(current.cursor).toBe(1)
      expect(current.settings.contrast).toBe(12)
      for (const row of current.snapshots)
        expect(row.settings).toMatchObject({
          version: SETTINGS_VERSION,
          upscaling: { version: 1, method: 'lanczos3', scale: 1 },
        })
      const saved = JSON.parse(String(db.prepare('SELECT data FROM edit_checkpoints').get()!.data))
      expect(saved).toMatchObject({ name: 'Native', settings: current.settings })
      const backups = readdirSync(binding.directory).filter((name) => name.endsWith('.bak'))
      expect(backups).toHaveLength(1)
      expect(digest(join(binding.directory, backups[0]))).toBe(original)
    } finally {
      db.close()
    }
  } finally {
    owner.db.close()
    rmSync(root, { recursive: true, force: true })
  }
})
