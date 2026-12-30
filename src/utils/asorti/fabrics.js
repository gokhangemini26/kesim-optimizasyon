import { subpoolKey } from './pools.js'
import { markerLengthOf } from './common.js'

const ratioSig = (ratio) => Object.entries(ratio).sort(([a], [b]) => String(a).localeCompare(String(b))).map(([k, v]) => `${k}:${v}`).join(',')

// Tam kat yerleşimi: top sonu eklemesi yapılmadığında her kat TEK bir toptan serilir, topun
// pastal boyuna yetmeyen artığı kat çıkarmaz. Bloklar uzun pastaldan kısaya, her blok için
// toplar en doludan başlanarak doldurulur (artık parçalar daha kısa pastallara kalır).
// Sıra yalnızca bloğun içeriğine bağlıdır; aynı plan her zaman aynı yerleşimi verir.
// items: { lot, cekme, len, layers, sig } → her item'a rolls: [{ topNo, layers }] ve short eklenir.
export const packWholeLayers = (items, subpools) => {
    const rolls = new Map()
    subpools.forEach((sp, key) => rolls.set(key, sp.tops.map(t => ({ topNo: t.topNo, left: t.metraj }))))
    const order = items.map((_, i) => i).sort((x, y) => {
        const a = items[x], b = items[y]
        return (b.len - a.len) || a.cekme.localeCompare(b.cekme) || a.lot.localeCompare(b.lot) ||
            a.sig.localeCompare(b.sig) || (b.layers - a.layers)
    })
    for (const i of order) {
        const it = items[i]
        const list = rolls.get(subpoolKey(it.lot, it.cekme)) || []
        list.sort((a, b) => (b.left - a.left) || String(a.topNo).localeCompare(String(b.topNo)))
        let need = it.layers
        it.rolls = []
        for (const r of list) {
            if (need <= 0) break
            const n = Math.min(need, Math.floor(r.left / it.len + 1e-9))
            if (n <= 0) continue
            r.left -= n * it.len
            need -= n
            it.rolls.push({ topNo: r.topNo, layers: n })
        }
        it.short = need
    }
    return items
}

export const assignTops = (columns, subpools, cons, { wholeLayers = false } = {}) => {
    if (wholeLayers) {
        const items = []
        columns.forEach(col => {
            const len = markerLengthOf(col.ratio, cons)
            col.markerLength = len
            const sig = ratioSig(col.ratio)
            col.blocks.forEach(block => {
                block.metraj = block.layers * len
                items.push({ block, lot: block.lot, cekme: col.cekme, len, layers: block.layers, sig })
            })
        })
        packWholeLayers(items, subpools)
        items.forEach(it => {
            it.block.tops = it.rolls.map(r => r.topNo)
            it.block.topLayers = it.rolls
            it.block.rollShort = it.short
        })
        // Serimci için top başına kat: "12 (30), 14 (28)"
        columns.forEach(col => { col.fabrics = col.blocks.flatMap(b => b.topLayers.map(r => `${r.topNo} (${r.layers})`)).join(', ') })
        return columns
    }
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

// Tam kat kontrolü: planın bloklarını toplara TAM KAT olarak yerleştirir ve toptan çıkmayan
// katları döndürür. wholeLayersPerRoll açıkken motor bu sayıyı sıfıra indirmeye çalışır;
// kapalıyken (top sonu eklenen atölyeler) yalnızca bilgi olarak verilir.
export const checkRollFit = (plans, subpools, cons) => {
    const items = []
    plans.forEach(plan => {
        const len = markerLengthOf(plan.markerRatio, cons)
        const sig = ratioSig(plan.markerRatio)
        plan.blocks.forEach(b => items.push({ cut: plan.id, lot: b.lot, cekme: plan.mold, len, layers: b.layers, sig }))
    })
    packWholeLayers(items, subpools)
    const short = items
        .filter(it => it.short > 0)
        .map(it => ({ cut: it.cut, lot: it.lot, cekme: it.cekme, layers: it.short, metraj: Math.round(it.short * it.len * 100) / 100 }))
        .sort((a, b) => a.cut - b.cut || a.lot.localeCompare(b.lot))
    return { shortLayers: short.reduce((s, x) => s + x.layers, 0), short }
}
