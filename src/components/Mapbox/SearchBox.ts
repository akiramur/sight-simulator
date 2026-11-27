import { createSearchSession, type Place, type Suggestion } from '../../services/mapboxSearch'

export interface SearchBoxOptions {
  proximity: () => { lng: number; lat: number }
  onSelect: (p: Place) => void
}

const MIN_CHARS = 2
const DEBOUNCE_MS = 250

export function createSearchBox(container: HTMLElement, opts: SearchBoxOptions) {
  const session = createSearchSession()
  const root = document.createElement('div')
  root.className = 'search-root absolute left-3 top-3 z-10 w-80 max-w-[calc(100%-1.5rem)] text-sm'
  root.innerHTML = `
    <input type="search" placeholder="住所・駅名・施設名を検索" autocomplete="off"
      class="w-full rounded-md border border-gray-300 bg-white px-3 py-2 shadow outline-none focus:border-blue-500" />
    <ul role="listbox" class="mt-1 hidden max-h-80 overflow-auto rounded-md bg-white shadow"></ul>
    <div class="mt-1 hidden rounded-md bg-white px-3 py-2 text-gray-600 shadow" data-msg></div>`
  container.append(root)
  const input = root.querySelector('input')!
  const list = root.querySelector('ul')!
  const msg = root.querySelector<HTMLElement>('[data-msg]')!

  let items: Suggestion[] = []
  let active = -1
  let composing = false
  let timer: ReturnType<typeof setTimeout> | undefined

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
    try {
      opts.onSelect(await session.retrieve(s))
    } catch (e) {
      showMsg('場所を取得できませんでした。もう一度お試しください。')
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
    try {
      const r = await session.suggest(q, opts.proximity())
      if (r === null) return // Aborted by newer input.
      items = r
      showMsg(r.length === 0 ? '該当する場所がありません' : '')
      render()
    } catch (e) {
      close()
      showMsg('検索に失敗しました。通信状況を確認してください。')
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

  return { destroy: () => root.remove() }
}
