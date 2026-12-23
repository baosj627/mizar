/** Private immutable-image transport. It is not an arbitrary file or URL port. */
export interface EditorAssetPort {
  editorAssetAvailable?(): boolean;
  prepareEditorImage?(wire: { requestId: string; fileId: string }): Promise<unknown>;
  bindEditorImages?(wire: { requestId: string; assetIds: string[] }): Promise<unknown>;
  releaseEditorImages?(wire: { assetIds: string[] }): Promise<unknown>;
}
export interface ReleaseEditorImagesOptions { assetIds: readonly string[] }
