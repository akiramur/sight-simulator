// Standalone Cesium view (a dev entry for regression checks). main.ts (Mapbox) is the only production entry.
import { mountSightView } from './components/Cesium/SightView'

const app = document.getElementById('app')!
void mountSightView(app).catch((error: unknown) => {
  const message = document.createElement('p')
  message.textContent = error instanceof Error ? error.message : 'Could not start Sight Mode.'
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'Retry'
  retry.addEventListener('click', () => location.reload())
  app.replaceChildren(message, retry)
})
