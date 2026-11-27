import { SITES, type Site } from '../../config'
import { createSearchSession, type Place, type Suggestion } from '../../services/mapboxSearch'

export interface SearchBoxOptions {
  proximity: () => { lng: number; lat: number }
  onSelect: (p: Place) => void
  onPresetSelect: (site: Site) => void
}

const MIN_CHARS = 2
const DEBOUNCE_MS = 250

export function createSearchBox(container: HTMLElement, opts: SearchBoxOptions) {
  const session = createSearchSession()
  const root = document.createElement('div')
  root.className = 'search-root absolute left-3 top-3 z-10 w-80 max-w-[calc(100%-1.5rem)] text-sm'
  root.innerHTML = `
    <input type="search" aria-label="Search locations" placeholder="Search addresses, stations, or places" autocomplete="off"
      class="w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow outline-none focus:border-blue-500" />
    <ul role="listbox" class="mt-1 hidden max-h-80 overflow-auto rounded-md bg-white shadow"></ul>
    <div class="mt-1 hidden rounded-md bg-white px-3 py-2 text-gray-600 shadow" data-msg></div>
    <select aria-label="Preset location"
      class="mt-2 w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow outline-none focus:border-blue-500">
      <option value="" disabled selected>Select a preset location</option>
      ${SITES.map((site) => `<option value="${site.id}">${site.name}</option>`).join('')}
    </select>`
  container.append(root)
  const input = root.querySelector('input')!
  const list = root.querySelector('ul')!
  const msg = root.querySelector<HTMLElement>('[data-msg]')!
  const preset = root.querySelector('select')!

  let items: Suggestion[] = []
  let active = -1
  let composing = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let selectionRevision = 0

  const showMsg = (t: string) => {
    msg.textContent = t
    msg.classList.toggle('hidden', !t)
  }
  const close = () => {
    list.classList.add('hidden')
    list.replaceChildren()
    items = []
    active = -1
  }
  const highlight = (i: number) => {
    active = i
    list.querySelectorAll('li').forEach((li, k) => li.classList.toggle('bg-blue-50', k === i))
  }
  const render = () => {
    list.replaceChildren(
      ...items.map((s, i) => {
        const li = document.createElement('li')
        li.setAttribute('role', 'option')
        li.className = 'cursor-pointer px-3 py-2 hover:bg-blue-50'
        const name = document.createElement('div')
        name.className = 'font-medium'
        name.textContent = s.name
        const detail = document.createElement('div')
        detail.className = 'truncate text-xs text-gray-500'
        detail.textContent = s.detail
        li.append(name, detail)
        // Select on mousedown; with click, the input blurs first and removes the suggestion.
        li.addEventListener('mousedown', (e) => {
          e.preventDefault()
          void choose(i)
        })
        return li
      }),
    )
    list.classList.toggle('hidden', items.length === 0)
    highlight(-1)
  }
  const choose = async (i: number) => {
    const s = items[i]
    if (!s) return
    close()
    showMsg('')
    input.value = s.name
    const revision = ++selectionRevision
    try {
      const place = await session.retrieve(s)
      if (revision === selectionRevision) opts.onSelect(place)
    } catch (e) {
      if (revision !== selectionRevision) return
      showMsg('Could not load this location. Try again.')
      console.warn(e)
    }
  }
  const search = async () => {
    const q = input.value.trim()
    if (q.length < MIN_CHARS) {
      close()
      showMsg('')
      return
    }
    const revision = selectionRevision
    try {
      const r = await session.suggest(q, opts.proximity())
      if (r === null || revision !== selectionRevision) return
      items = r
      showMsg(r.length === 0 ? 'No matching locations.' : '')
      render()
    } catch (e) {
      if (revision !== selectionRevision) return
      close()
      showMsg('Search failed. Check your connection and try again.')
      console.warn(e)
    }
  }

  input.addEventListener('compositionstart', () => (composing = true))
  input.addEventListener('compositionend', () => {
    composing = false
    clearTimeout(timer)
    timer = setTimeout(search, DEBOUNCE_MS)
  })
  input.addEventListener('input', () => {
    if (composing) return // Do not search while IME composition is active.
    clearTimeout(timer)
    timer = setTimeout(search, DEBOUNCE_MS)
  })
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return // Do not mistake Enter used to confirm composition for search selection.
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault()
      highlight((active + 1) % items.length)
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault()
      highlight((active - 1 + items.length) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      void choose(active >= 0 ? active : 0)
    } else if (e.key === 'Escape') close()
  })
  input.addEventListener('blur', () => setTimeout(close, 100))
  preset.addEventListener('change', () => {
    const site = SITES.find((s) => s.id === preset.value)
    if (!site) return
    ++selectionRevision
    clearTimeout(timer)
    close()
    showMsg('')
    input.value = ''
    opts.onPresetSelect(site)
  })

  return {
    setPreset: (id?: string) => { preset.value = id ?? '' },
    destroy: () => root.remove(),
  }
}
