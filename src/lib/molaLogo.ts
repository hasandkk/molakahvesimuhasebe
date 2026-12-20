/**
 * Mola Kahvesi logosu (kare çerçeve içinde uzun "MOLA" harfleri), vektör.
 * Sahibinin verdiği logodan ölçülerek çizildi; her boyutta net kalsın diye
 * görsel yerine bu yollar kullanılır (başlık rozeti, açılış, ikonlar,
 * paylaşım görselleri).
 *
 * Koordinatlar 1200'lük tuvalde; çerçevenin dış kenarı 240..960.
 */
export const LOGO_RENK = '#650019'
export const LOGO_VIEWBOX = '240 180 720 720'

/** Tek parça dolgu yolu (evenodd): çerçeve + M O L A */
export const LOGO_YOL = [
  // Çerçeve (28 kalınlık)
  'M240 180H960V900H240Z M268 208V872H932V208Z',
  // M
  'M303 812V292a30 30 0 0 1 30-30H420a30 30 0 0 1 30 30V812H420V292H390V812H361V292H333V812Z',
  // O
  'M518 262H570a35 35 0 0 1 35 35V777a35 35 0 0 1-35 35H518a35 35 0 0 1-35-35V297a35 35 0 0 1 35-35Z M521 292a8 8 0 0 0-8 8V774a8 8 0 0 0 8 8H567a8 8 0 0 0 8-8V300a8 8 0 0 0-8-8Z',
  // L
  'M643 812V292a30 30 0 0 1 30-30V782H712V455H742V812Z',
  // A
  'M775 812V292a30 30 0 0 1 30-30H862a30 30 0 0 1 30 30V812H862V487H805V812Z M805 292V455H862V292Z',
].join(' ')

/** Tek başına SVG metni (ikon üretimi ve canvas için) */
export function logoSvg(renk = LOGO_RENK, zemin?: string, pay = 0) {
  const [x, y, w, h] = LOGO_VIEWBOX.split(' ').map(Number)
  const vb = `${x - pay} ${y - pay} ${w + pay * 2} ${h + pay * 2}`
  const bg = zemin ? `<rect x="${x - pay}" y="${y - pay}" width="${w + pay * 2}" height="${h + pay * 2}" fill="${zemin}"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${bg}<path fill="${renk}" fill-rule="evenodd" d="${LOGO_YOL}"/></svg>`
}
