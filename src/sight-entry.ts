// Cesium 単体ビュー (退行確認用の dev エントリ)。本番の入口は main.ts (Mapbox) のみ。
import { mountSightView } from './components/Cesium/SightView'

void mountSightView(document.getElementById('app')!)
