(function () {
  'use strict'
  if (window.__sporttvTvRemote) return
  var doc = document
  var html = doc.documentElement
  var lastFocus = null
  var lastMenuFocus = null
  var state = { dialog: false, paused: false, results: false, paired: false }
  var ARROW = { 37: -1, 38: -1, 39: 1, 40: 1 }
  var CONFIRM = { 13: 1, 10: 1, 23: 1, 66: 1, 160: 1 }

  function text(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim()
  }
  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false
    var rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    if (window.getComputedStyle) {
      var style = window.getComputedStyle(el)
      if (style && (style.display === 'none' || style.visibility === 'hidden')) return false
    }
    return true
  }
  function dialog() {
    return doc.querySelector('dialog[open]')
  }
  function insideDialog(el) {
    var node = el
    while (node) {
      if (node.tagName && node.tagName.toUpperCase() === 'DIALOG') return true
      node = node.parentNode
    }
    return false
  }
  function buttons() {
    return Array.prototype.slice.call(doc.querySelectorAll('button'))
  }
  function namedButton(names) {
    var list = buttons()
    for (var i = 0; i < list.length; i++) {
      var button = list[i]
      if (!button.disabled && visible(button) && names.indexOf(text(button)) >= 0)
        return button
    }
    return null
  }
  function isPaused() {
    return !!namedButton(['继续对拉', '继续训练', '继续'])
  }
  function isResults() {
    return !!doc.querySelector('.drill-results')
  }
  function isPhonePaired() {
    return !!namedButton(['回中']) || !!namedButton(['断开手机'])
  }
  function hasGameSurface() {
    return !!doc.querySelector('.rally, .aim-panel, .drill-results')
  }
  function menuMode() {
    return !!dialog() || isPaused() || isResults() || isPhonePaired() || !hasGameSurface()
  }
  function focusables() {
    var root = dialog() || doc
    var raw = root.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
    var list = []
    for (var i = 0; i < raw.length; i++) {
      if (!raw[i].hidden && visible(raw[i])) list.push(raw[i])
    }
    return list
  }
  function defaultFocus() {
    var open = dialog()
    if (open) {
      var dismiss = open.querySelector('.dismiss, button[aria-label="关闭"], button')
      if (dismiss && visible(dismiss)) return dismiss
      return focusables()[0] || null
    }
    if (isPaused())
      return namedButton(['继续对拉', '继续训练', '继续']) || focusables()[0] || null
    if (isResults())
      return namedButton(['再来一组', '自由试挥']) || focusables()[0] || null
    if (isPhonePaired())
      return namedButton(['回中', '暂停']) || focusables()[0] || null
    if (!hasGameSurface())
      return namedButton(['AI 对拉', '接球训练', '连接手机']) || focusables()[0] || null
    return null
  }
  function moveFocus(direction) {
    var list = focusables()
    if (!list.length) return false
    var active = doc.activeElement
    var index = list.indexOf(active)
    if (index < 0) {
      var first = defaultFocus()
      if (first && list.indexOf(first) >= 0) {
        first.focus()
        return true
      }
      list[direction > 0 ? 0 : list.length - 1].focus()
      return true
    }
    list[(index + direction + list.length) % list.length].focus()
    return true
  }
  function activate() {
    var active = doc.activeElement
    if (!active || active === doc.body || !visible(active)) {
      var first = defaultFocus() || focusables()[0]
      if (first) {
        first.focus()
        return true
      }
      return false
    }
    var tag = (active.tagName || '').toUpperCase()
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false
    if (
      tag === 'BUTTON' ||
      tag === 'A' ||
      (active.getAttribute && active.getAttribute('role') === 'button')
    ) {
      active.click()
      return true
    }
    return false
  }
  function back() {
    var open = dialog()
    if (open) {
      open.close()
      return 'handled'
    }
    if (isPaused()) {
      var resume = namedButton(['继续对拉', '继续训练', '继续'])
      if (resume) {
        resume.click()
        return 'handled'
      }
    }
    if (isResults()) {
      var free = namedButton(['自由试挥', '退出训练', '退出对拉'])
      if (free) {
        free.click()
        return 'handled'
      }
    }
    if (hasGameSurface()) {
      var pause = namedButton(['暂停'])
      if (pause) {
        pause.click()
        return 'handled'
      }
    }
    return 'none'
  }
  function onKey(e) {
    var code = e.keyCode || e.which
    var isArrow = Object.prototype.hasOwnProperty.call(ARROW, code)
    var isConfirm = Object.prototype.hasOwnProperty.call(CONFIRM, code)
    if (!isArrow && !isConfirm) return
    html.setAttribute('data-tv-input', 'remote')
    if (isArrow) {
      if (!menuMode()) return
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
      moveFocus(ARROW[code])
      return
    }
    if (menuMode()) {
      var active = doc.activeElement
      var tag = active && active.tagName ? active.tagName.toUpperCase() : ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
      activate()
      return
    }
    // Active gameplay without a phone: Enter/Space are handled by the game.
    // Some Android TV remotes report OK as keyCode 23 only, so translate it
    // into the same Space keydown the game listens for.
    if (code === 23) {
      e.preventDefault()
      e.stopPropagation()
      if (e.stopImmediatePropagation) e.stopImmediatePropagation()
      var synthetic
      try {
        synthetic = new KeyboardEvent('keydown', {
          key: ' ',
          code: 'Space',
          bubbles: true,
          cancelable: true,
        })
      } catch (error) {
        synthetic = doc.createEvent('Event')
        synthetic.initEvent('keydown', true, true)
      }
      window.dispatchEvent(synthetic)
    }
  }
  function syncState() {
    var next = {
      dialog: !!dialog(),
      paused: isPaused(),
      results: isResults(),
      paired: isPhonePaired(),
    }
    if (next.dialog && !state.dialog) {
      lastFocus = lastMenuFocus || doc.activeElement
      if (insideDialog(lastFocus)) lastFocus = lastMenuFocus
      var dialogFocus = defaultFocus()
      if (dialogFocus) dialogFocus.focus()
    } else if (!next.dialog && state.dialog) {
      if (lastFocus && doc.documentElement.contains(lastFocus) && visible(lastFocus))
        lastFocus.focus()
      else {
        var fallback = defaultFocus()
        if (fallback) fallback.focus()
      }
      lastFocus = null
    } else if (next.paused && !state.paused) {
      var resume = namedButton(['继续对拉', '继续训练', '继续'])
      if (resume) resume.focus()
    } else if (next.results && !state.results) {
      var again = namedButton(['再来一组', '自由试挥'])
      if (again) again.focus()
    }
    state = next
  }
  var style = doc.createElement('style')
  style.type = 'text/css'
  style.appendChild(
    doc.createTextNode(
      'html[data-tv-input="remote"] :focus { outline: 4px solid #43e0a0 !important; outline-offset: 4px !important; box-shadow: 0 0 0 3px rgba(67,224,160,.45) !important; border-radius: 4px; }'
    )
  )
  ;(doc.head || doc.documentElement).appendChild(style)
  doc.addEventListener(
    'focusin',
    function (e) {
      var target = e.target
      if (target && !insideDialog(target) && visible(target)) lastMenuFocus = target
    },
    true
  )
  window.addEventListener('keydown', onKey, true)
  syncState()
  if (window.MutationObserver) {
    var observer = new MutationObserver(syncState)
    observer.observe(doc.body || doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'disabled', 'hidden'],
    })
  }
  window.__sporttvTvRemote = {
    back: back,
    menuMode: menuMode,
    focusables: focusables,
    defaultFocus: defaultFocus,
  }
})()
