import { image } from '@kit.ImageKit';
/** Display resources with unknown release stay held, never silently become a
 * new screenshot budget. OS process teardown is the final fail-closed backstop. */
export class MizarBundleSnapshotLedger {
  private static held: Set<image.PixelMap> = new Set();
  static busy(): boolean { return MizarBundleSnapshotLedger.held.size > 0; }
  static retained(snapshot:image.PixelMap):boolean{return MizarBundleSnapshotLedger.held.has(snapshot);}
  static retain(snapshot: image.PixelMap): void { MizarBundleSnapshotLedger.held.add(snapshot); }
  static async release(snapshot: image.PixelMap): Promise<void> { MizarBundleSnapshotLedger.held.add(snapshot); try { await snapshot.release(); MizarBundleSnapshotLedger.held.delete(snapshot); } catch (_) { /* Preserve the unknown native owner. */ } }
}
