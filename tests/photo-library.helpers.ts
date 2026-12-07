import { PreviewProcess } from '../src/main/preview-process'
import { PhotoLibrary as ProductionPhotoLibrary } from '../src/main/library'
import { CatalogWriter } from '../src/main/catalog/writer'
import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

/** Direct-TS service fixtures use the real worker built beside the application bundle. */
export class PhotoLibrary extends ProductionPhotoLibrary {
  private readonly catalogOwner: { value?: CatalogWriter }
  constructor(...args: ConstructorParameters<typeof ProductionPhotoLibrary>) {
    const owner: { value?: CatalogWriter } = {},
      create = args[17]
    args[17] = (path) =>
      (owner.value = create
        ? create(path)
        : new CatalogWriter(path, undefined, resolve('out/main/catalog-worker.js')))
    args[16] ??= new PreviewProcess(resolve('out/main/preview-worker.js'))
    super(...args)
    this.catalogOwner = owner
  }
  /** Supply an isolated external destination for scenarios that exercise import through the service. */
  override async scan(...args: Parameters<ProductionPhotoLibrary['scan']>) {
    const destination = join(dirname(this.root), 'imported-photos')
    await mkdir(destination, { recursive: true })
    const session = await super.scan(...args)
    await this.setImportDestination(session, destination)
    return session
  }
  get catalogCommands(): CatalogWriter {
    if (!this.catalogOwner.value) throw new Error('The fixture catalog owner is not open.')
    return this.catalogOwner.value
  }
}
