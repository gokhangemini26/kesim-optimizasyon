# Kesim ve Pastal Optimizasyonu

Konfeksiyon siparişlerini (renk × beden adetleri) eldeki kumaş lotlarıyla eşleştirip kesim planı (pastal, asorti, kat sayısı) çıkaran web uygulaması.

## Nasıl çalışır

- Optimizasyon tamamen **tarayıcıda** çalışır (`src/utils/asorti/`, bir Web Worker içinde). Ayrı bir sunucu ya da Python servisi yoktur.
- Kullanıcı girişi, müşteriler ve kullanım kayıtları **Supabase**'te tutulur (`supabase_schema.sql`, satır düzeyi güvenlik açık).
- Algoritmanın kuralları ve puanlama formülü `OPTIMIZATION_LOGIC.md` içinde anlatılıyor.
- Sonuçlar PDF olarak dışa aktarılabilir (jsPDF).

## Çalıştırma

```bash
npm install
# .env.local dosyasına aşağıdaki iki değişkeni ekle
npm run dev
```

Gerekli ortam değişkenleri (sadece tarayıcıya açık olması güvenli olan Supabase anon anahtarı):

```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

## Testler

```bash
npm test
```

`test/golden.test.js`, gerçek bir sipariş örneğinde kesim sayısı, eksik/fazla kesim oranları ve renk–lot tahsisinin kriterleri sağladığını; aynı tohumla (seed) aynı planın üretildiğini kontrol eder. Ek paket gerektirmez (Node'un yerleşik test aracı).

## Yayın

Vercel'de statik site olarak yayınlanır (`vercel.json` tüm adresleri `index.html`'e yönlendirir).
