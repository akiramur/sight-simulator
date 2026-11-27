import * as Cesium from 'cesium'

/** PLATEAU の建物を一意に識別するプロパティ (CityGML の gml:id) */
const ID_PROP = 'gml:id'

/** 内外判定の光線をカメラの何 m 上から飛ばすか (スカイツリー 634m + 標高を超える値) */
const RAY_START_ABOVE_CAMERA = 1000

/** Scene#pickFromRay は実装されているが型定義に無い (@private 扱い) */
interface RayPicker {
  pickFromRay(
    ray: Cesium.Ray,
    objectsToExclude?: object[],
  ): { object: unknown; position?: Cesium.Cartesian3 } | undefined
}

/** 読み込みが終わるまで待つ (timeoutMs で諦める)。既に読み込み済みなら即座に返る */
function waitAllLoaded(tileset: Cesium.Cesium3DTileset, timeoutMs: number): Promise<void> {
  if (tileset.tilesLoaded) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(done, timeoutMs)
    const remove = tileset.allTilesLoaded.addEventListener(done)
    function done() {
      clearTimeout(timer)
      remove()
      resolve()
    }
  })
}

/** n フレーム描画されるまで待つ (スタイル変更が描画・ピックに反映されるのを待つため) */
function waitFrames(viewer: Cesium.Viewer, n: number): Promise<void> {
  return new Promise((resolve) => {
    let left = n
    // requestRenderMode では描画が起きないと postRender が来ないため、明示的に描画を要求し、タイムアウトも付ける
    const timer = setTimeout(finish, 2000)
    const remove = viewer.scene.postRender.addEventListener(() => {
      if (--left <= 0) finish()
      else viewer.scene.requestRender()
    })
    function finish() {
      clearTimeout(timer)
      remove()
      resolve()
    }
    viewer.scene.requestRender()
  })
}

/** 直近の判定結果。同じ位置・高さなら再判定しない (非表示にした建物は再判定で当たらなくなり、表示が戻ってしまうため) */
let last: { tileset: Cesium.Cesium3DTileset; key: string; count: Promise<number> } | undefined

/**
 * カメラが建物の内側 (真上に屋根がある) にいるとき、その建物だけを非表示にする。
 * 3D Tiles の建物 1 棟 = 1 feature なので、スタイルの show 条件で該当の建物だけを消せる。
 * 返り値は非表示にした建物の数。
 *
 * 上空から真下へ光線を飛ばし、当たった屋根のうちカメラより高いものを「カメラの上にある建物」とみなす。
 * (壁の裏面は描画・ピックされないため、カメラ位置からは判定できない)
 */
export function hideOwnBuilding(
  viewer: Cesium.Viewer,
  tileset: Cesium.Cesium3DTileset,
  lon: number,
  lat: number,
  cameraHeight: number,
): Promise<number> {
  const key = `${lon},${lat},${cameraHeight.toFixed(2)}`
  if (last && last.tileset === tileset && last.key === key) return last.count // 実行中の判定も共有する
  const count = compute(viewer, tileset, lon, lat, cameraHeight)
  last = { tileset, key, count }
  count.catch(() => {
    if (last?.count === count) last = undefined
  })
  return count
}

async function compute(
  viewer: Cesium.Viewer,
  tileset: Cesium.Cesium3DTileset,
  lon: number,
  lat: number,
  cameraHeight: number,
): Promise<number> {

  await waitAllLoaded(tileset, 8000)
  // 前回の非表示を解除し、建物が見える状態で屋根を探す
  tileset.style = undefined
  await waitFrames(viewer, 3)

  // 光線の始点は建物の屋根より上でなければならない (内側から飛ばすと壁・屋根の裏面に当たらず空振りする)。
  // 日本の最高層 (東京スカイツリー 634m) より十分高い位置から飛ばす
  const origin = Cesium.Cartesian3.fromDegrees(lon, lat, cameraHeight + RAY_START_ABOVE_CAMERA)
  const target = Cesium.Cartesian3.fromDegrees(lon, lat, cameraHeight)
  const direction = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.subtract(target, origin, new Cesium.Cartesian3()),
    new Cesium.Cartesian3(),
  )
  const ray = new Cesium.Ray(origin, direction)

  // 当たった物を除外しながら繰り返し、真上から順に最大 8 件の屋根を調べる 
  const ids = new Set<string>()
  const excluded: object[] = []
  for (let i = 0; i < 8; i++) {
    const hit = (viewer.scene as unknown as RayPicker).pickFromRay(ray, excluded)
    if (!hit) break
    excluded.push(hit.object as object)
    const feature = hit.object
    if (!(feature instanceof Cesium.Cesium3DTileFeature) || feature.tileset !== tileset) continue
    if (!hit.position) continue
    const roof = Cesium.Cartographic.fromCartesian(hit.position).height
    const id = feature.getProperty(ID_PROP) as string | undefined
    if (id && roof > cameraHeight) ids.add(id)
  }

  tileset.style =
    ids.size === 0
      ? undefined
      : new Cesium.Cesium3DTileStyle({
          show: [...ids].map((id) => `\${feature['${ID_PROP}']} !== '${id}'`).join(' && '),
        })
  return ids.size
}

/** 非表示を解除する */
export function showAllBuildings(tileset: Cesium.Cesium3DTileset): void {
  last = undefined
  tileset.style = undefined
}
