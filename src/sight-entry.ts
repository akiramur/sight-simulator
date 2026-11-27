// Standalone Cesium view (a dev entry for regression checks). main.ts (Mapbox) is the only production entry.
import { mountSightView } from './components/Cesium/SightView'

void mountSightView(document.getElementById('app')!)
