import * as Cesium from 'cesium';

const buildingsAssetId = 2602291; // Japan 3D Buildings (PLATEAU)
const terrainAssetId = 1; // Cesium World Terrain
const imageryAssetId = Cesium.IonWorldImageryStyle.AERIAL; // Bing Maps Aerial (asset 2)
// Tokyo Station preset. Local ellipsoid ground height = GSI DEM 3.6 m + geoid 36.78 m.
const station = { longitude: 139.7671, latitude: 35.6812, groundHeight: 40.38 };

const viewer = new Cesium.Viewer('cesiumContainer', {
  baseLayer: false,
  baseLayerPicker: false,
  geocoder: false,
  animation: false,
  homeButton: false,
  timeline: false,
  sceneModePicker: false,
});
viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#556571');
viewer.scene.moon.show = false;

const toolbar = document.getElementById('toolbar') ?? document.body.appendChild(document.createElement('div'));
const panel = document.createElement('section');
panel.setAttribute('aria-label', 'Tokyo Station camera');
panel.style.cssText = 'display:grid;gap:8px;padding:12px;max-width:min(320px,80vw);background:#172536;color:#fff;border-radius:8px;font:14px system-ui,sans-serif';
toolbar.style.cssText = 'position:absolute;top:12px;left:12px;z-index:1';
panel.innerHTML = `
  <strong>Tokyo Station · Japan 3D Buildings</strong>
  <div id="ion-load-controls">
    <label for="ion-token">Cesium ion access token</label><br>
    <input id="ion-token" type="password" autocomplete="off" spellcheck="false">
    <button type="button">Load scene</button>
  </div>
  <label>Floor: <output id="floor-value" for="floor">15F</output>
    <input id="floor" type="range" min="1" max="150" value="15" style="width:100%">
  </label>
  <label>Heading: <output id="heading-value" for="heading">270°</output>
    <input id="heading" type="range" min="0" max="359" value="270" style="width:100%">
  </label>
  <div id="building-status" role="status">Enter a Cesium ion read token.</div>
  <div id="ground-status" role="status" hidden></div>`;
toolbar.append(panel);

const loadControls = panel.querySelector('#ion-load-controls');
const tokenInput = panel.querySelector('#ion-token');
const loadButton = loadControls.querySelector('button');
const floor = panel.querySelector('#floor');
const heading = panel.querySelector('#heading');
const status = panel.querySelector('#building-status');
const groundStatus = panel.querySelector('#ground-status');

function placeCamera() {
  const eyeAboveGround = (floor.valueAsNumber - 1) * 3 + 1.5;
  panel.querySelector('#floor-value').value = `${floor.value}F (${eyeAboveGround.toFixed(1)} m above ground)`;
  panel.querySelector('#heading-value').value = `${heading.value}°`;
  viewer.camera.setView({
    destination: Cesium.Cartesian3.fromDegrees(
      station.longitude, station.latitude, station.groundHeight + eyeAboveGround,
    ),
    orientation: { heading: Cesium.Math.toRadians(heading.valueAsNumber), pitch: 0, roll: 0 },
  });
  viewer.camera.frustum.fov = Cesium.Math.toRadians(55);
}

async function loadGroundLayers(accessToken) {
  groundStatus.hidden = false;
  groundStatus.textContent = 'Loading terrain and aerial imagery…';
  const [terrain, imagery] = await Promise.allSettled([
    Cesium.IonResource.fromAssetId(terrainAssetId, { accessToken })
      .then((resource) => Cesium.CesiumTerrainProvider.fromUrl(resource))
      .then((provider) => { viewer.terrainProvider = provider; }),
    Cesium.IonImageryProvider.fromAssetId(imageryAssetId, { accessToken }).then((provider) => {
      viewer.imageryLayers.addImageryProvider(provider);
    }),
  ]);
  const unavailable = [];
  if (terrain.status === 'rejected') unavailable.push(`Cesium World Terrain (${terrainAssetId})`);
  if (imagery.status === 'rejected') unavailable.push(`Bing Maps Aerial (${imageryAssetId})`);
  if (unavailable.length) {
    groundStatus.textContent = `Ground data unavailable: ${unavailable.join(', ')}. Check access to those assets and run the sample again.`;
  } else {
    groundStatus.hidden = true;
  }
}

floor.addEventListener('input', placeCamera);
heading.addEventListener('input', placeCamera);

// Sandcastle's preview iframe allows scripts, but blocks HTML form submission.
loadButton.addEventListener('click', async () => {
  const accessToken = tokenInput.value.trim();
  if (!accessToken) {
    status.textContent = 'Enter a Cesium ion read token.';
    tokenInput.focus();
    return;
  }

  loadButton.disabled = true;
  tokenInput.disabled = true;
  tokenInput.value = '';
  status.textContent = 'Connecting to Japan 3D Buildings…';
  try {
    const resource = await Cesium.IonResource.fromAssetId(buildingsAssetId, { accessToken });
    const tileset = await Cesium.Cesium3DTileset.fromUrl(resource, { enableCollision: false });
    tileset.tileFailed.addEventListener(() => {
      status.textContent = 'Some building tiles could not load. Check the connection and run the sample again.';
    });
    tileset.initialTilesLoaded.addEventListener(() => {
      status.textContent = 'Japan 3D Buildings · Move either slider to change the view.';
    });
    viewer.scene.primitives.add(tileset);
    placeCamera();
    loadControls.hidden = true;
    status.textContent = 'Loading buildings around Tokyo Station…';
    void loadGroundLayers(accessToken);
  } catch (error) {
    const response = Number.isInteger(error?.statusCode) ? ` (HTTP ${error.statusCode})` : '';
    status.textContent = `Could not load asset ${buildingsAssetId}${response}. Check My Assets, assets:read, and the allowed URL (${location.origin}), then try again.`;
    loadButton.disabled = false;
    tokenInput.disabled = false;
    tokenInput.focus();
  }
});
tokenInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') loadButton.click();
});
placeCamera();
