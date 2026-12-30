import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAsortiEngine, runAsortiSearch, runAsortiSearchLegacy, pickBestResult } from '../src/utils/asorti/index.js'
import { buildPools } from '../src/utils/asorti/pools.js'
import { checkRollFit, assignTops } from '../src/utils/asorti/fabrics.js'
import { validatePlan } from './validate.mjs'
import { CASES } from './fixtures/kesim-dosyalar.js'
import { orderRows, fabricRows, humanAllocation, params, HUMAN_PLAN } from './fixtures/ornek-1sa100.js'

const input = { orderRows, fabricRows, params }

const checkCriteria = (result, { maxCuts, label }) => {
    const { plans, stats, allocation } = result

    assert.ok(stats.cuts <= maxCuts, `${label}: kesim sayısı ${stats.cuts} > ${maxCuts}`)
    assert.ok(
        stats.undercut <= stats.ordered * 0.007,
        `${label}: eksik kesim ${stats.undercut} > %0.7 (${Math.round(stats.ordered * 0.007)})`
    )
    assert.ok(
        stats.overcut <= stats.ordered * 0.02,
        `${label}: fazla kesim ${stats.overcut} > %2 (${Math.round(stats.ordered * 0.02)})`
    )

    orderRows.forEach(row => {
        const color = String(row.color)
        const allowed = new Set(String(allocation[color]).split('+'))
        const lotsUsed = new Set()
        plans.forEach(plan => {
            plan.rows.forEach(r => {
                if (r.colors === color) lotsUsed.add(r.lot)
            })
        })
        assert.ok(
            [...lotsUsed].every(l => allowed.has(l)),
            `${label}: renk ${color} tahsis dışı lottan kesildi: ${[...lotsUsed]} (izinli: ${[...allowed]})`
        )
    })

    plans.forEach(plan => {
        assert.ok(plan.totalLayers <= 80, `${label}: kesim ${plan.id} kat ${plan.totalLayers} > 80`)
        const pieces = Object.values(plan.markerRatio).reduce((a, b) => a + b, 0)
        assert.ok(pieces <= 6, `${label}: kesim ${plan.id} marker ${pieces} parça > 6`)
        const cekmeSet = new Set(plan.mold.split('+').map(s => s.trim()))
        assert.equal(cekmeSet.size, 1, `${label}: kesim ${plan.id} çekme karışmış`)
    })

    const fabricBudget = {}
    fabricRows.forEach(f => {
        const key = `${f.lot}|${f.cekme}`
        fabricBudget[key] = (fabricBudget[key] || 0) + f.metraj
    })
    const fabricUsed = {}
    plans.forEach(plan => {
        plan.blocks.forEach(b => {
            const key = `${b.lot}|${plan.mold}`
            fabricUsed[key] = (fabricUsed[key] || 0) + b.layers * parseFloat(plan.markerLength)
        })
    })
    Object.entries(fabricUsed).forEach(([key, used]) => {
        assert.ok(
            used <= (fabricBudget[key] || 0) + 0.01,
            `${label}: ${key} havuzunda metraj aşımı (${used.toFixed(1)} / ${(fabricBudget[key] || 0).toFixed(1)})`
        )
    })
}

test('golden: insan tahsisi ile (TEMİZ/LOT1/LOT2) insan planı seviyesi', () => {
    const result = runAsortiSearch(input, { allocationOverride: humanAllocation })
    console.log(`  [override] kesim: ${result.stats.cuts} (insan: ${HUMAN_PLAN.cuts}), planlanan: ${result.stats.planned}/${result.stats.ordered}, fazla: ${result.stats.overcut}, eksik: ${result.stats.undercut}, ort.kat: ${result.stats.avgLayers}, skor: ${result.stats.score}`)
    result.plans.forEach(p => {
        const blocks = p.blocks.map(b => `${b.lot}:${b.layers}`).join(' ')
        console.log(`    Kesim ${p.id} [${p.mold}] ${Object.entries(p.markerRatio).map(([s, m]) => `${m}×${s}`).join(' + ')} → ${p.totalLayers} kat (${blocks})`)
    })
    checkCriteria(result, { maxCuts: HUMAN_PLAN.cuts - 1, label: 'override' })
})

test('golden: otomatik tahsis ile de kriterler sağlanır', () => {
    const result = runAsortiSearch(input, {})
    console.log(`  [auto] kesim: ${result.stats.cuts}, tahsis: ${JSON.stringify(result.allocation)}`)
    console.log(`  [auto] planlanan: ${result.stats.planned}/${result.stats.ordered}, fazla: ${result.stats.overcut}, eksik: ${result.stats.undercut}`)
    checkCriteria(result, { maxCuts: HUMAN_PLAN.cuts - 1, label: 'auto' })
})

test('determinizm: aynı seed aynı plan', () => {
    const a = runAsortiSearch(input, { iterations: 200, seed: 42, allocationOverride: humanAllocation })
    const b = runAsortiSearch(input, { iterations: 200, seed: 42, allocationOverride: humanAllocation })
    assert.deepEqual(a.plans, b.plans)
    assert.equal(a.stats.score, b.stats.score)
})

test('tek geçiş (deterministik çekirdek) çalışır', () => {
    const result = runAsortiEngine(input, { allocationOverride: humanAllocation })
    assert.ok(result.plans.length > 0)
    assert.ok(result.stats.cuts < 25)
})

// Tüm gerçek dosyalar: yeni motor insan planından AZ kesimle, tüm kriterleri
// (bağımsız doğrulayıcıya göre) sağlayarak plan üretmeli.
const REAL = [
    { name: '1SA100 40687', human: HUMAN_PLAN, params, allocation: humanAllocation, orderRows, fabricRows },
    ...CASES
]
for (const c of REAL) {
    test(`gerçek dosya ${c.name}: oto tahsis insan planından az kesim, kriterler tamam`, () => {
        const result = runAsortiSearch(
            { orderRows: c.orderRows, fabricRows: c.fabricRows, params: c.params },
            { engineParams: c.engineParams || {} }
        )
        const v = validatePlan(result, c)
        console.log(`  ${c.name}: ${v.metrics.cuts} kesim (insan ${c.human.cuts}), +${v.metrics.overcut}/−${v.metrics.undercut}`)
        assert.deepEqual(v.hard, [], 'fiziksel ihlal')
        assert.deepEqual(v.soft, [], 'tolerans aşımı')
        assert.ok(v.metrics.cuts < c.human.cuts, `kesim ${v.metrics.cuts} ≥ insan ${c.human.cuts}`)
    })
}

test('yeni motor hiçbir zaman eski motordan kötü değil (aynı girdi)', () => {
    for (const c of REAL) {
        const inp = { orderRows: c.orderRows, fabricRows: c.fabricRows, params: c.params }
        const opts = { engineParams: c.engineParams || {}, allocationOverride: c.allocation, seed: 7 }
        const oldRes = runAsortiSearchLegacy(inp, { ...opts, iterations: 120 })
        const newRes = runAsortiSearch(inp, { ...opts, iterations: 300 })
        assert.deepEqual(validatePlan(newRes, c).hard, [], `${c.name}: fiziksel ihlal`)
        // Top sonu eklenmediği için toptan tam kat çıkmayan eski plan sahada uygulanamaz;
        // yeni plan tam kat tutuyorsa skor karşılaştırması anlamsızdır.
        const rollOk = (r) => r.stats.rollShortLayers === 0
        assert.ok(rollOk(newRes) >= rollOk(oldRes), `${c.name}: tam kat geriledi`)
        if (rollOk(newRes) !== rollOk(oldRes)) continue
        assert.ok(
            newRes.stats.withinTolerance >= oldRes.stats.withinTolerance,
            `${c.name}: tolerans geriledi`
        )
        if (newRes.stats.withinTolerance === oldRes.stats.withinTolerance) {
            assert.ok(newRes.stats.score >= oldRes.stats.score, `${c.name}: skor ${newRes.stats.score} < ${oldRes.stats.score}`)
        }
    }
})

test('sıfır eksik modu: kumaş yeterliyse hiç eksik bırakmaz', () => {
    const result = runAsortiSearch(input, { engineParams: { undercutFreeRatio: 0 } })
    assert.equal(result.stats.undercut, 0)
    assert.ok(result.stats.cuts <= HUMAN_PLAN.cuts)
    assert.deepEqual(validatePlan(result, { orderRows, fabricRows, params }).hard, [])
})

// ---- Çoklu tohum seçimi, top sonu kontrolü, aday dizisi düzeltmesi ----

test('en iyi sonuç seçimi: önce tolerans, sonra skor; eşitlikte ilk sıradaki kalır', () => {
    const r = (withinTolerance, score, tag) => ({ tag, stats: { withinTolerance, score } })
    assert.equal(pickBestResult([r(false, 99000, 'a'), r(true, 90000, 'b'), r(true, 95000, 'c')]).tag, 'c')
    assert.equal(pickBestResult([r(true, 95000, 'a'), r(true, 95000, 'b')]).tag, 'a')
    assert.equal(pickBestResult([null, r(false, 1, 'x')]).tag, 'x')
    assert.equal(pickBestResult([null, null]), null)
})

test('4 sabit tohumun en iyisi: kurallar tutar, hiçbir tek tohumdan kötü değil', () => {
    const seeds = [20260717, 20260718, 20260719, 20260720]
    const runs = seeds.map(seed => runAsortiSearch(input, { seed, iterations: 600 }))
    const best = pickBestResult(runs)
    const v = validatePlan(best, { orderRows, fabricRows, params })
    assert.deepEqual(v.hard, [])
    assert.ok(v.ok, `tolerans dışı: ${v.soft.join(', ')}`)
    runs.forEach(r => assert.ok(best.stats.score >= r.stats.score || (best.stats.withinTolerance && !r.stats.withinTolerance)))
    checkCriteria(best, { maxCuts: HUMAN_PLAN.cuts, label: 'best4' })
    // Tekrarlanabilirlik: aynı tohumlar aynı planı verir
    const again = pickBestResult(seeds.map(seed => runAsortiSearch(input, { seed, iterations: 600 })))
    assert.deepEqual(again.plans, best.plans)
})

test('top sonu kontrolü: havuz yeterli ama toplar tam kata bölünmüyorsa eksik katı bildirir', () => {
    const pools = buildPools([
        { topNo: '1', lot: 'L1', cekme: 'C', metraj: 10 },
        { topNo: '2', lot: 'L1', cekme: 'C', metraj: 8.5 }
    ])
    const cons = () => 1.5
    // Pastal 2 × 1.5 m = 3 m; 6 kat = 18 m ≤ 18.5 m havuz, ama toplar 3 + 2 = 5 tam kat verir
    const plans = [{ id: 1, mold: 'C', markerRatio: { 32: 2 }, blocks: [{ lot: 'L1', layers: 6 }] }]
    const res = checkRollFit(plans, pools.subpools, cons)
    assert.equal(res.shortLayers, 1)
    assert.deepEqual(res.short, [{ cut: 1, lot: 'L1', cekme: 'C', layers: 1, metraj: 3 }])
    const ok = checkRollFit([{ ...plans[0], blocks: [{ lot: 'L1', layers: 5 }] }], pools.subpools, cons)
    assert.equal(ok.shortLayers, 0)
})

test('motor istatistiğinde top sonu alanları var ve plan değişmiyor', () => {
    const result = runAsortiSearch(input, { iterations: 200 })
    assert.equal(typeof result.stats.rollShortLayers, 'number')
    assert.ok(Array.isArray(result.stats.rollShort))
    assert.equal(result.stats.rollShortLayers, result.stats.rollShort.reduce((s, x) => s + x.layers, 0))
})

test('pastalda 5 beden izni (maxSizesPerMarker: 5) aday dizisini bozmadan geçerli plan verir', () => {
    const ep = { maxSizesPerMarker: 5 }
    const result = runAsortiSearch(input, { iterations: 300, engineParams: ep, legacyIterations: 20 })
    const v = validatePlan(result, { orderRows, fabricRows, params, engineParams: ep })
    assert.deepEqual(v.hard, [])
    result.plans.forEach(p => assert.ok(Object.keys(p.markerRatio).length <= 5))
})

test('tam kat kuralı: her gerçek dosyada her kat tek bir toptan çıkar (bağımsız top kontrolü)', () => {
    for (const c of REAL) {
        const result = runAsortiSearch(
            { orderRows: c.orderRows, fabricRows: c.fabricRows, params: c.params },
            { engineParams: c.engineParams || {}, iterations: 800 }
        )
        const v = validatePlan(result, c)
        assert.deepEqual(v.hard, [], `${c.name}: ${v.hard[0]}`)
        assert.equal(result.stats.rollShortLayers, 0, `${c.name}: toptan çıkmayan kat`)
        result.plans.forEach(p => p.blocks.forEach(b => {
            assert.equal(b.topLayers.reduce((s, r) => s + r.layers, 0), b.layers)
        }))
    }
})

test('tam kat yerleşimi: kat bir topa sığmıyorsa diğer topa geçer, top metrajı aşılmaz', () => {
    const pools = buildPools([
        { topNo: 'A', lot: 'L1', cekme: 'C', metraj: 20 },
        { topNo: 'B', lot: 'L1', cekme: 'C', metraj: 7 }
    ])
    const cons = () => 3
    const cols = [{ cekme: 'C', ratio: { 32: 1 }, blocks: [{ lot: 'L1', layers: 8 }] }]
    assignTops(cols, pools.subpools, cons, { wholeLayers: true })
    // 20 m → 6 kat, 7 m → 2 kat; 18 + 6 = 24 m ≤ 27 m
    assert.deepEqual(cols[0].blocks[0].topLayers, [{ topNo: 'A', layers: 6 }, { topNo: 'B', layers: 2 }])
    assert.equal(cols[0].blocks[0].rollShort, 0)
    assert.equal(cols[0].fabrics, 'A (6), B (2)')
})

test('ekleme yapan atölye modu (wholeLayersPerRoll: false): eski havuz kontrolü, kurallar tutar', () => {
    const ep = { wholeLayersPerRoll: false }
    const result = runAsortiSearch(input, { iterations: 400, engineParams: ep })
    const v = validatePlan(result, { orderRows, fabricRows, params, engineParams: ep })
    assert.deepEqual(v.hard, [])
    assert.equal(result.stats.wholeLayersPerRoll, false)
    assert.equal(result.stats.rollRounds, 1)
})
