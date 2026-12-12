import { supabase } from './supabase'
import { ask } from './asistan'
import { kurallarMetni } from './prim'
import type { Oneri } from './karsilastirma'

/**
 * Prim önerilerinin durumu (yıldız / sil) ve yapay zekadan yeni öneri.
 * Kural tabanlı öneriler her açılışta yeniden hesaplanır; yalnız kullanıcının
 * dokunduğu ve yapay zekanın verdiği öneriler tabloya yazılır.
 */
export type Durum = 'yeni' | 'favori' | 'gizli'
export type KayitliOneri = Oneri & { key: string; kaynak: 'kural' | 'yapay'; durum: Durum; created_at?: string }

export const kuralKey = (o: Oneri) => `kural:${o.baslik}`

export async function fetchKayitli(): Promise<KayitliOneri[]> {
  const { data, error } = await supabase.from('prim_onerileri').select('*').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({
    key: r.key,
    kaynak: r.kaynak,
    durum: r.durum,
    baslik: r.baslik,
    neden: r.neden ?? '',
    prim: r.prim ?? '',
    created_at: r.created_at,
  }))
}

export async function setDurum(o: KayitliOneri, durum: Durum) {
  const { error } = await supabase
    .from('prim_onerileri')
    .upsert({ key: o.key, kaynak: o.kaynak, baslik: o.baslik, neden: o.neden, prim: o.prim, durum }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

/** "BAŞLIK: … / NEDEN: … / ÖNERİ: …" bloklarını ayıklar */
export function parseOneriler(text: string): Oneri[] {
  const out: Oneri[] = []
  for (const blok of text.replace(/\*\*/g, '').split(/\n\s*-{3,}\s*\n|\n\s*\n(?=\s*(?:\d+[.)]\s*)?BAŞLIK)/i)) {
    const al = (k: string) => new RegExp(`(?:${k})\\s*:\\s*(.+)`, 'i').exec(blok)?.[1]?.trim() ?? ''
    const baslik = al('BAŞLIK|BASLIK')
    const prim = al('ÖNERİ|ONERI')
    if (baslik && prim) out.push({ baslik, neden: al('NEDEN'), prim })
  }
  return out
}

/** Asistandan, görülmüş/silinmiş önerileri tekrar etmeyen 3 yeni öneri ister */
export async function yeniOneriIste(gorulen: KayitliOneri[]): Promise<KayitliOneri[]> {
  const fav = gorulen.filter((o) => o.durum === 'favori').map((o) => `- ${o.baslik}: ${o.prim}`)
  const sil = gorulen.filter((o) => o.durum === 'gizli').map((o) => `- ${o.baslik}`)
  const diger = gorulen.filter((o) => o.durum === 'yeni').map((o) => `- ${o.baslik}`)
  const soru = [
    'Son 8 haftanın satışlarına (satis_ozeti aracıyla, bugünden geriye 56 gün) bakarak bana 3 YENİ prim önerisi ver.',
    'Şu an uyguladığım kademe primi sistemi (bunu tekrar önerme, onu tamamlayan öneriler ver):',
    kurallarMetni(),
    fav.length ? `Beğendiğim öneriler (bunlara benzer yönde düşün ama aynısını verme):\n${fav.join('\n')}` : '',
    sil.length ? `Beğenmediğim öneriler (bunlara benzer önerme):\n${sil.join('\n')}` : '',
    diger.length ? `Zaten gördüklerim (tekrar etme):\n${diger.join('\n')}` : '',
    'Her öneriyi rakamla gerekçelendir. Cevabı TAM bu biçimde ver, başka hiçbir şey yazma, öneriler arasına --- koy:',
    'BAŞLIK: kısa başlık\nNEDEN: veriden rakamlı gerekçe\nÖNERİ: ne yapılmalı, kaç ₺',
  ]
    .filter(Boolean)
    .join('\n\n')
  const cevap = await ask([{ role: 'user', text: soru }])
  const yeni = parseOneriler(cevap)
  if (!yeni.length) throw new Error('Asistan öneri biçiminde cevap vermedi, tekrar dene.')
  const rows = yeni.slice(0, 3).map((o) => ({ ...o, key: `yapay:${crypto.randomUUID()}`, kaynak: 'yapay' as const, durum: 'yeni' as Durum }))
  const { error } = await supabase.from('prim_onerileri').insert(rows.map((r) => ({ key: r.key, kaynak: r.kaynak, baslik: r.baslik, neden: r.neden, prim: r.prim, durum: r.durum })))
  if (error) throw new Error(error.message)
  return rows
}
