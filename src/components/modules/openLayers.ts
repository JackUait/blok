import { Module } from '../__module';
import { LayerChanged } from '../events';
import { watchLayers } from '../utils/open-layers';

/** Tells the host what this editor has open over the page. Blok leaves the browser's history to the host. */
export class OpenLayers extends Module {
  private stop: (() => void) | null = null;

  public prepare(): void {
    this.stop = watchLayers(() => this.Blok.UI.nodes.wrapper, (layer) => this.eventsDispatcher.emit(LayerChanged, layer));
  }

  /** Tells that the open layers are gone: the listeners of the host are still there. */
  public destroy(): void {
    this.stop?.();
    this.stop = null;
  }
}
