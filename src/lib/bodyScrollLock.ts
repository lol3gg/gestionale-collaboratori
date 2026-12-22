/** Contatore per overlay annidati (drawer + modal) senza lasciare body bloccato. */
let lockCount = 0
let lockedScrollY = 0

function clearBodyLockStyles() {
  document.body.style.overflow = ''
  document.body.style.position = ''
  document.body.style.top = ''
  document.body.style.left = ''
  document.body.style.right = ''
  document.body.style.width = ''
}

export function lockBodyScroll() {
  lockCount += 1
  if (lockCount === 1) {
    lockedScrollY = window.scrollY
    // position:fixed evita lo scroll sotto i sheet su iOS Safari
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${lockedScrollY}px`
    document.body.style.left = '0'
    document.body.style.right = '0'
    document.body.style.width = '100%'
  }
}

export function unlockBodyScroll() {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount === 0) {
    clearBodyLockStyles()
    window.scrollTo(0, lockedScrollY)
  }
}

/** Reset di emergenza (es. ingresso in una pagina lunga dopo navigazione). */
export function forceUnlockBodyScroll() {
  lockCount = 0
  clearBodyLockStyles()
}
