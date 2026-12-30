import { pickBestResult } from './asorti/index.js'

// Arama rastgele tohuma duyarlı: aynı dosyada tohuma göre ±2–3 kesim fark çıkabiliyor.
// Bu yüzden aynı işi SABİT tohumlarla birkaç kez çalıştırıp en iyi planı alıyoruz.
// Tohumlar sabit olduğu için sonuç her makinede aynıdır; çok çekirdekli makinede
// worker'lar paralel çalıştığından süre tek çalıştırmaya yakın kalır.
export const SEARCH_SEEDS = [20260717, 20260718, 20260719, 20260720]

const runWorker = (data, seed) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./optimization.worker.js', import.meta.url), { type: 'module' })

    worker.postMessage({
        orderRows: data.orderRows,
        fabricRows: data.fabricRows,
        parameters: {
            avgConsumption: data.avgConsumption,
            consumptionMode: data.consumptionMode,
            sizeConsumptions: data.sizeConsumptions,
            seed
        },
        allocationOverride: data.allocationOverride || null
    })

    worker.onmessage = (e) => {
        const result = e.data
        if (result.progress) return
        worker.terminate()
        if (result.success) resolve(result)
        else reject(new Error(result.error))
    }

    worker.onerror = (err) => {
        worker.terminate()
        reject(err)
    }
})

export const solveAsorti = async (data) => {
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2
    const parallel = Math.max(1, Math.min(SEARCH_SEEDS.length, cores - 1))

    const results = new Array(SEARCH_SEEDS.length).fill(null)
    let firstError = null
    let next = 0
    const lane = async () => {
        while (next < SEARCH_SEEDS.length) {
            const i = next++
            try {
                results[i] = await runWorker(data, SEARCH_SEEDS[i])
            } catch (err) {
                if (!firstError) firstError = err
            }
        }
    }
    await Promise.all(Array.from({ length: parallel }, lane))

    const best = pickBestResult(results)
    if (!best) throw firstError || new Error('Hiçbir senaryo üretilemedi')
    return best
}
