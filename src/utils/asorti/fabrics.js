import { subpoolKey } from './pools.js'
import { markerLengthOf } from './common.js'

export const assignTops = (columns, subpools, cons) => {
    columns.forEach(col => {
        const markerLen = markerLengthOf(col.ratio, cons)
        col.markerLength = markerLen
        col.blocks.forEach(block => {
            const sp = subpools.get(subpoolKey(block.lot, col.cekme))
            let need = block.layers * markerLen
            block.metraj = need
            const used = []
            if (sp) {
                for (const top of sp.tops) {
                    if (need <= 0.001) break
                    if (top.remaining <= 0.001) continue
                    const take = Math.min(top.remaining, need)
                    top.remaining -= take
                    need -= take
                    used.push(top.topNo)
                }
            }
            block.tops = used
        })
        col.fabrics = [...new Set(col.blocks.flatMap(b => b.tops))].join(', ')
    })
    return columns
}

// Top sonu kontrolü (yalnızca bilgi; planı değiştirmez).
// Motor kumaşı lot×çekme havuzu toplamıyla kontrol eder. Sahada her kat tek bir toptan
// serilir ve top sonu ekleme yapılmazsa, topun boyuna sığmayan artık parça kat çıkarmaz.
// Bu fonksiyon her havuzun toplarını TAM KAT olarak böler (uzun pastaldan başlayarak, en
// dolu toptan alarak) ve tam katla karşılanamayan kat sayısını döndürür. Sezgisel bir
// yerleştirme olduğu için sonuç "olası eksik"tir; ekleme yapılıyorsa bu eksik oluşmaz.
export const checkRollFit = (plans, subpools, cons) => {
    const rolls = new Map()
    subpools.forEach((sp, key) => rolls.set(key, sp.tops.map(t => t.metraj)))
    const items = []
    plans.forEach(plan => {
        const len = markerLengthOf(plan.markerRatio, cons)
        plan.blocks.forEach(b => items.push({ cut: plan.id, lot: b.lot, cekme: plan.mold, len, layers: b.layers }))
    })
    items.sort((a, b) => b.len - a.len || a.cut - b.cut)
    const short = []
    let shortLayers = 0
    for (const it of items) {
        const list = rolls.get(subpoolKey(it.lot, it.cekme)) || []
        list.sort((a, b) => b - a)
        let need = it.layers
        for (let i = 0; i < list.length && need > 0; i++) {
            const n = Math.min(need, Math.floor(list[i] / it.len + 1e-9))
            list[i] -= n * it.len
            need -= n
        }
        if (need > 0) {
            shortLayers += need
            short.push({ cut: it.cut, lot: it.lot, layers: need })
        }
    }
    short.sort((a, b) => a.cut - b.cut)
    return { shortLayers, short }
}
